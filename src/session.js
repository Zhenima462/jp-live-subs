import {
  PcmBuffer,
  TARGET_RATE,
  encodeWav,
  hasSpeech,
  planFlush,
  planNextCut,
  resampleLinear,
  resolveTiming,
  rms,
} from "./lib/audio.js";
import { createSerialQueue } from "./lib/queue.js";
import { captionChunk } from "./lib/xai.js";

async function captureTab() {
  const preferred = {
    video: true,
    audio: true,
    selfBrowserSurface: "exclude",
    monitorTypeSurfaces: "exclude",
  };
  try {
    return await navigator.mediaDevices.getDisplayMedia(preferred);
  } catch (error) {
    if (error?.name === "NotAllowedError" || error?.name === "AbortError") throw error;
    return navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
  }
}

function createContext() {
  try {
    return new AudioContext({ sampleRate: TARGET_RATE });
  } catch {
    return new AudioContext();
  }
}

export function createSession({ video, onStatus, onCaption, onLevel, onError, onNotice, onRunning, getSettings }) {
  let running = false;
  let epoch = 0;
  let ctx = null;
  let stream = null;
  let node = null;
  let buffer = null;
  let emittedUntil = 0;
  let previousTranscript = "";
  let queue = null;
  const controllers = new Set();

  function isSpeech(start, end, threshold) {
    const slice = buffer.slice(start, end);
    const frame = Math.max(1, Math.round(0.02 * TARGET_RATE));
    return hasSpeech(slice, 0, slice.length, frame, threshold);
  }

  function submit(pcm, myEpoch) {
    queue.push(async () => {
      if (epoch !== myEpoch) return;
      const controller = new AbortController();
      controllers.add(controller);
      onStatus("working");
      try {
        const { apiKey } = getSettings();
        const result = await captionChunk({
          wavBytes: encodeWav(pcm, TARGET_RATE),
          previousTranscript,
          apiKey,
          signal: controller.signal,
        });
        if (epoch !== myEpoch || controller.signal.aborted) return;
        if (result.transcript) previousTranscript = result.transcript;
        if (!result.skipped) onCaption({ ja: result.japanese, zh: result.chinese });
      } catch (error) {
        if (error?.name === "AbortError" || epoch !== myEpoch) return;
        onError(error);
        if (error.status === 401 || error.status === 403) stop("stopped");
      } finally {
        controllers.delete(controller);
        if (epoch === myEpoch) onStatus("live");
      }
    });
  }

  function pumpCuts(myEpoch, { flush = false } = {}) {
    if (epoch !== myEpoch || !buffer) return;
    const timing = resolveTiming(getSettings().chunkSec, getSettings().overlapSec);
    const speech = (start, end) => isSpeech(start, end, timing.threshold);
    let guard = 0;
    while (guard++ < 8) {
      const cut = flush
        ? planFlush({
            length: buffer.length,
            emittedUntil,
            sampleRate: TARGET_RATE,
            overlapSec: timing.overlapSec,
            minFlushSec: timing.minFlushSec,
            isSpeech: speech,
          })
        : planNextCut({
            length: buffer.length,
            emittedUntil,
            sampleRate: TARGET_RATE,
            chunkSec: timing.chunkSec,
            overlapSec: timing.overlapSec,
            maxExtendSec: timing.maxExtendSec,
            silenceSec: timing.silenceSec,
            isSpeech: speech,
          });
      if (!cut) break;
      emittedUntil = cut.end;
      if (cut.speech) submit(buffer.slice(cut.start, cut.end), myEpoch);
      const overlapN = Math.round(timing.overlapSec * TARGET_RATE);
      buffer.discardBefore(Math.max(0, emittedUntil - overlapN));
      if (flush) break;
    }
  }

  async function shutdown() {
    try {
      node?.port.postMessage("flush");
    } catch {
      /* worklet already gone */
    }
    try {
      node?.disconnect();
    } catch {
      /* already disconnected */
    }
    node = null;
    if (ctx && ctx.state !== "closed") await ctx.close().catch(() => {});
    ctx = null;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    if (video) video.srcObject = null;
  }

  function stop(reason = "stopped") {
    if (!running) return;
    running = false;
    epoch += 1;
    queue?.close();
    for (const controller of controllers) controller.abort();
    controllers.clear();
    void shutdown();
    onRunning(false);
    onLevel(0);
    onStatus(reason);
  }

  async function start() {
    if (running) return;
    const { apiKey } = getSettings();
    if (!apiKey) {
      onStatus("need-key");
      return;
    }

    running = true;
    epoch += 1;
    const myEpoch = epoch;
    previousTranscript = "";
    emittedUntil = 0;
    buffer = new PcmBuffer();
    queue = createSerialQueue({
      maxPending: 2,
      onDrop() {
        if (epoch === myEpoch) onNotice("dropped");
      },
    });

    onRunning(true);
    onStatus("requesting");

    try {
      stream = await captureTab();
      if (!running || epoch !== myEpoch) {
        stream.getTracks().forEach((track) => track.stop());
        stream = null;
        return;
      }

      if (stream.getAudioTracks().length === 0) {
        stop("no-audio");
        return;
      }

      video.srcObject = stream;
      video.muted = true;
      // play() keeps the capture attached, but it can stall. Don't block captions on it.
      await Promise.race([
        video.play().catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 800)),
      ]);
      if (!running || epoch !== myEpoch) return;
      for (const track of stream.getTracks()) {
        track.addEventListener("ended", () => {
          if (epoch === myEpoch) stop("ended");
        });
      }

      ctx = createContext();
      if (ctx.state !== "running") {
        await Promise.race([
          ctx.resume().catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 800)),
        ]);
      }
      const workletUrl = new URL(`${import.meta.env.BASE_URL}capture-worklet.js`, window.location.href);
      await ctx.audioWorklet.addModule(workletUrl);
      if (!running || epoch !== myEpoch) {
        await shutdown();
        return;
      }

      const source = ctx.createMediaStreamSource(stream);
      node = new AudioWorkletNode(ctx, "capture-processor");
      const mute = ctx.createGain();
      mute.gain.value = 0;
      source.connect(node);
      node.connect(mute);
      mute.connect(ctx.destination);
      node.port.onmessage = (event) => {
        if (epoch !== myEpoch || !running) return;
        const native = event.data;
        const samples =
          ctx.sampleRate === TARGET_RATE ? native : resampleLinear(native, ctx.sampleRate, TARGET_RATE);
        buffer.append(samples);
        onLevel(Math.min(1, rms(samples, 0, samples.length) / 0.08));
        pumpCuts(myEpoch);
      };

      onStatus("live");
    } catch (error) {
      if (!running || epoch !== myEpoch) return;
      stop("idle");
      if (error?.name === "NotAllowedError" || error?.name === "AbortError") {
        onStatus("cancelled");
        return;
      }
      onError(error);
    }
  }

  function flush() {
    if (!running) return;
    pumpCuts(epoch, { flush: true });
  }

  function resume() {
    if (running && ctx?.state === "suspended") ctx.resume().catch(() => {});
  }

  return { start, stop, flush, resume };
}
