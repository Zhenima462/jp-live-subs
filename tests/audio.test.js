import { describe, expect, test } from "vitest";
import {
  PcmBuffer,
  encodeWav,
  hasSpeech,
  planFlush,
  planNextCut,
  resampleLinear,
  resolveTiming,
  rms,
} from "../src/lib/audio.js";

function speechOf(samples, threshold = 0.008) {
  return (start, end) => hasSpeech(samples, start, end, 2, threshold);
}

describe("audio timing", () => {
  test("clamps chunk and keeps overlap inside the chunk", () => {
    expect(resolveTiming(1, 2)).toMatchObject({ chunkSec: 2, overlapSec: 1.5 });
    expect(resolveTiming(4, 0.6)).toMatchObject({ chunkSec: 4, overlapSec: 0.6 });
    const tight = resolveTiming(2, 1.9);
    expect(tight.overlapSec).toBeLessThan(tight.chunkSec);
  });

  test("rms distinguishes silence from a tone", () => {
    expect(rms(new Float32Array(160))).toBe(0);
    const tone = new Float32Array(160);
    tone.fill(0.25);
    expect(rms(tone)).toBeGreaterThan(0.2);
    expect(hasSpeech(tone, 0, tone.length, 20, 0.008)).toBe(true);
    expect(hasSpeech(new Float32Array(160), 0, 160, 20, 0.008)).toBe(false);
  });

  test("resamples 48 kHz down to 16 kHz", () => {
    const input = new Float32Array(480);
    for (let i = 0; i < input.length; i++) input[i] = Math.sin(i / 8);
    const output = resampleLinear(input, 48000, 16000);
    expect(output.length).toBe(160);
    expect(rms(output)).toBeGreaterThan(0.1);
  });

  test("writes a mono 16-bit wav header", () => {
    const wav = encodeWav(new Float32Array([0, 0.5, -1]), 16000);
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe("RIFF");
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe("WAVE");
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(6);
    expect(wav.length).toBe(50);
    expect(view.getInt16(44, true)).toBe(0);
    expect(view.getInt16(46, true)).toBe(16383);
    expect(view.getInt16(48, true)).toBe(-32768);
  });
});

describe("chunk planner", () => {
  const timing = {
    sampleRate: 100,
    chunkSec: 1,
    overlapSec: 0.2,
    maxExtendSec: 0.5,
    silenceSec: 0.1,
  };

  test("waits until a full chunk exists", () => {
    const samples = new Float32Array(50);
    expect(
      planNextCut({ length: samples.length, emittedUntil: 0, ...timing, isSpeech: speechOf(samples) }),
    ).toBeNull();
  });

  test("skips a silent chunk without overlap", () => {
    const samples = new Float32Array(200);
    expect(
      planNextCut({ length: samples.length, emittedUntil: 0, ...timing, isSpeech: speechOf(samples) }),
    ).toEqual({ start: 0, end: 100, speech: false });
  });

  test("extends past the chunk until a short silence", () => {
    const samples = new Float32Array(130);
    samples.fill(0.4, 0, 110);
    const cut = planNextCut({
      length: samples.length,
      emittedUntil: 0,
      ...timing,
      isSpeech: speechOf(samples),
    });
    expect(cut.speech).toBe(true);
    expect(cut.start).toBe(0);
    expect(cut.end).toBeGreaterThanOrEqual(100);
    expect(cut.end).toBeLessThanOrEqual(110);
  });

  test("forces a cut when speech never pauses, and the next window overlaps", () => {
    const samples = new Float32Array(200);
    samples.fill(0.4);
    const first = planNextCut({
      length: samples.length,
      emittedUntil: 0,
      ...timing,
      isSpeech: speechOf(samples),
    });
    expect(first).toEqual({ start: 0, end: 150, speech: true });
    const second = planNextCut({
      length: samples.length,
      emittedUntil: first.end,
      ...timing,
      isSpeech: speechOf(samples),
    });
    expect(second).toBeNull();
  });

  test("flush keeps a spoken tail and its overlap", () => {
    const samples = new Float32Array(80);
    samples.fill(0.4, 20);
    const cut = planFlush({
      length: 80,
      emittedUntil: 40,
      sampleRate: 100,
      overlapSec: 0.2,
      minFlushSec: 0.3,
      isSpeech: speechOf(samples),
    });
    expect(cut).toEqual({ start: 20, end: 80, speech: true });
  });
});

describe("PcmBuffer", () => {
  test("slices across chunks and drops the prefix", () => {
    const buffer = new PcmBuffer();
    buffer.append(new Float32Array([0, 1, 2]));
    buffer.append(new Float32Array([3, 4]));
    expect(Array.from(buffer.slice(1, 4))).toEqual([1, 2, 3]);
    buffer.discardBefore(2);
    expect(buffer.base).toBe(2);
    expect(Array.from(buffer.slice(2, 5))).toEqual([2, 3, 4]);
    expect(buffer.slice(0, 2).length).toBe(0);
  });
});
