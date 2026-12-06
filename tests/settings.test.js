import { describe, expect, test } from "vitest";
import { messages } from "../src/i18n.js";
import { loadSettings, saveSettings, storageKeys } from "../src/settings.js";

function memory(init = {}) {
  const values = new Map(Object.entries(init));
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

describe("settings", () => {
  test("stores the key only in the given storage and forgets an empty value", () => {
    const storage = memory();
    saveSettings(storage, { apiKey: "  xai-local  ", lang: "en", showJa: false, chunkSec: 3.5 });
    expect(storage.getItem(storageKeys.apiKey)).toBe("xai-local");
    expect(loadSettings(storage)).toMatchObject({
      apiKey: "xai-local",
      lang: "en",
      showJa: false,
      chunkSec: 3.5,
    });
    saveSettings(storage, { apiKey: "  " });
    expect(storage.getItem(storageKeys.apiKey)).toBeNull();
  });

  test("falls back to Chinese defaults", () => {
    expect(loadSettings(memory())).toMatchObject({
      apiKey: "",
      lang: "zh",
      showJa: true,
      chunkSec: 4,
      overlapSec: 0.6,
    });
  });
});

describe("i18n", () => {
  test("Chinese and English expose the same strings", () => {
    expect(Object.keys(messages.zh).sort()).toEqual(Object.keys(messages.en).sort());
    for (const value of Object.values(messages.zh)) expect(value.length).toBeGreaterThan(0);
    for (const value of Object.values(messages.en)) expect(value.length).toBeGreaterThan(0);
  });
});
