import { describe, expect, test } from "vitest";
import { cleanTranslation, isSpeakable, trimRepeatedPrefix } from "../src/lib/text.js";

describe("overlap trim", () => {
  test("returns the whole line when there is no history", () => {
    expect(trimRepeatedPrefix("", "こんにちは")).toBe("こんにちは");
  });

  test("drops a prefix already heard at the end of the previous line", () => {
    expect(trimRepeatedPrefix("こんにちは、世界。", "世界、は広い")).toBe("は広い");
  });

  test("drops a chunk that only repeats the previous line", () => {
    expect(trimRepeatedPrefix("今日はいい天気ですね", "今日はいい天気ですね")).toBe("");
    expect(trimRepeatedPrefix("猫が好きです", "好きです")).toBe("");
  });

  test("keeps a short new line that does not continue the previous one", () => {
    expect(trimRepeatedPrefix("猫が好きです", "はい")).toBe("はい");
  });

  test("ignores a tiny accidental overlap on a long line", () => {
    const previous = "あいうえおかきくけこさしすせそ";
    const current = "そたちはるが来たので窓を開けた";
    expect(trimRepeatedPrefix(previous, current)).toBe(current);
  });

  test("punctuation alone is not speakable", () => {
    expect(isSpeakable("。、 ")).toBe(false);
    expect(isSpeakable("あ")).toBe(true);
  });
});

describe("translation cleanup", () => {
  test("strips a label and wrapping quotes", () => {
    expect(cleanTranslation("译文：今天天气很好")).toBe("今天天气很好");
    expect(cleanTranslation("「今天天气很好」")).toBe("今天天气很好");
    expect(cleanTranslation("  你好 ")).toBe("你好");
  });
});
