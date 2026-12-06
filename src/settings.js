import { clamp } from "./lib/audio.js";

export const storageKeys = {
  apiKey: "jp-live-subs.apiKey",
  lang: "jp-live-subs.lang",
  showJa: "jp-live-subs.showJa",
  chunkSec: "jp-live-subs.chunkSec",
  overlapSec: "jp-live-subs.overlapSec",
};

function num(value, fallback) {
  if (value == null || value === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function loadSettings(storage) {
  return {
    apiKey: storage.getItem(storageKeys.apiKey) || "",
    lang: storage.getItem(storageKeys.lang) === "en" ? "en" : "zh",
    showJa: storage.getItem(storageKeys.showJa) !== "0",
    chunkSec: clamp(num(storage.getItem(storageKeys.chunkSec), 4), 2, 8),
    overlapSec: clamp(num(storage.getItem(storageKeys.overlapSec), 0.6), 0.2, 1.5),
  };
}

export function saveSettings(storage, patch) {
  if ("apiKey" in patch) {
    const key = (patch.apiKey || "").trim();
    if (key) storage.setItem(storageKeys.apiKey, key);
    else storage.removeItem(storageKeys.apiKey);
  }
  if ("lang" in patch) storage.setItem(storageKeys.lang, patch.lang === "en" ? "en" : "zh");
  if ("showJa" in patch) storage.setItem(storageKeys.showJa, patch.showJa ? "1" : "0");
  if ("chunkSec" in patch) storage.setItem(storageKeys.chunkSec, String(patch.chunkSec));
  if ("overlapSec" in patch) storage.setItem(storageKeys.overlapSec, String(patch.overlapSec));
  return loadSettings(storage);
}
