export const TARGET_RATE = 16000;
export const SPEECH_RMS = 0.008;

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function resolveTiming(chunkSec, overlapSec) {
  const chunk = clamp(Number(chunkSec) || 4, 2, 8);
  const overlap = clamp(Math.min(Number(overlapSec) || 0.6, chunk - 0.4), 0.2, 1.5);
  return {
    chunkSec: chunk,
    overlapSec: overlap,
    maxExtendSec: 1,
    silenceSec: 0.22,
    threshold: SPEECH_RMS,
    minFlushSec: 0.45,
  };
}

export function rms(samples, start = 0, end = samples.length) {
  const n = end - start;
  if (n <= 0) return 0;
  let acc = 0;
  for (let i = start; i < end; i++) acc += samples[i] * samples[i];
  return Math.sqrt(acc / n);
}

export function hasSpeech(samples, start, end, frameN, threshold) {
  if (end - start <= 0) return false;
  const step = Math.max(1, frameN | 0);
  for (let i = start; i < end; i += step) {
    const j = Math.min(end, i + step);
    if (rms(samples, i, j) >= threshold) return true;
  }
  return false;
}

export function resampleLinear(input, fromRate, toRate) {
  if (input.length === 0 || fromRate === toRate) return input;
  const outLen = Math.max(1, Math.round((input.length * toRate) / fromRate));
  const out = new Float32Array(outLen);
  const scale = (input.length - 1) / Math.max(1, outLen - 1);
  for (let i = 0; i < outLen; i++) {
    const x = i * scale;
    const i0 = Math.floor(x);
    const i1 = Math.min(input.length - 1, i0 + 1);
    const t = x - i0;
    out[i] = input[i0] * (1 - t) + input[i1] * t;
  }
  return out;
}

export function encodeWav(samples, sampleRate) {
  const dataBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const write = (offset, text) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };

  write(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return new Uint8Array(buffer);
}

export class PcmBuffer {
  constructor() {
    this.chunks = [];
    this.base = 0;
    this.length = 0;
  }

  append(samples) {
    if (!samples || samples.length === 0) return;
    this.chunks.push(samples);
    this.length += samples.length;
  }

  discardBefore(absIndex) {
    let drop = absIndex - this.base;
    if (drop <= 0) return;
    while (this.chunks.length > 0 && drop >= this.chunks[0].length) {
      drop -= this.chunks[0].length;
      this.base += this.chunks[0].length;
      this.chunks.shift();
    }
    if (drop > 0 && this.chunks.length > 0) {
      this.chunks[0] = this.chunks[0].subarray(drop);
      this.base += drop;
    }
  }

  slice(start, end) {
    const from = Math.max(start, this.base);
    const to = Math.min(end, this.length);
    const out = new Float32Array(Math.max(0, to - from));
    if (out.length === 0) return out;

    let abs = this.base;
    let written = 0;
    for (const chunk of this.chunks) {
      const chunkEnd = abs + chunk.length;
      if (chunkEnd > from && abs < to) {
        const readFrom = Math.max(0, from - abs);
        const readTo = Math.min(chunk.length, to - abs);
        out.set(chunk.subarray(readFrom, readTo), written);
        written += readTo - readFrom;
      }
      abs = chunkEnd;
      if (abs >= to) break;
    }
    return out;
  }
}

function speechAt(isSpeech, start, end) {
  if (end <= start) return false;
  return isSpeech(start, end);
}

export function planNextCut({
  length,
  emittedUntil,
  sampleRate,
  chunkSec,
  overlapSec,
  maxExtendSec,
  silenceSec,
  isSpeech,
}) {
  const chunkN = Math.round(chunkSec * sampleRate);
  const overlapN = Math.round(overlapSec * sampleRate);
  const extendN = Math.round(maxExtendSec * sampleRate);
  const silenceN = Math.max(1, Math.round(silenceSec * sampleRate));
  const frameN = Math.max(1, Math.round(0.02 * sampleRate));

  if (length - emittedUntil < chunkN) return null;

  const chunkEnd = emittedUntil + chunkN;
  if (!speechAt(isSpeech, emittedUntil, chunkEnd)) {
    return { start: emittedUntil, end: chunkEnd, speech: false };
  }

  const earliest = chunkEnd;
  const latest = chunkEnd + extendN;
  let cut = null;

  if (length >= earliest + silenceN) {
    const lastSearch = Math.min(latest, length - silenceN);
    for (let pos = earliest; pos <= lastSearch; pos += frameN) {
      if (!speechAt(isSpeech, pos, pos + silenceN)) {
        cut = pos;
        break;
      }
    }
  }

  if (cut == null) {
    if (length < latest) return null;
    cut = latest;
  }

  return {
    start: Math.max(0, emittedUntil - overlapN),
    end: cut,
    speech: true,
  };
}

export function planFlush({
  length,
  emittedUntil,
  sampleRate,
  overlapSec,
  minFlushSec,
  isSpeech,
}) {
  const remain = length - emittedUntil;
  if (remain < Math.round(minFlushSec * sampleRate)) return null;
  if (!speechAt(isSpeech, emittedUntil, length)) return null;
  const overlapN = Math.round(overlapSec * sampleRate);
  return {
    start: Math.max(0, emittedUntil - overlapN),
    end: length,
    speech: true,
  };
}
