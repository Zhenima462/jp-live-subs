import { describe, expect, test } from "vitest";
import {
  RESPONSES_URL,
  STT_MODEL,
  STT_URL,
  TRANSLATE_MODEL,
  buildSttForm,
  buildTranslateBody,
  captionChunk,
  extractTranscript,
  extractTranslation,
  safeErrorMessage,
  xaiFetch,
} from "../src/lib/xai.js";

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

describe("xAI request shape", () => {
  test("uses the documented speech and responses endpoints", () => {
    expect(STT_URL).toBe("https://api.x.ai/v1/stt");
    expect(RESPONSES_URL).toBe("https://api.x.ai/v1/responses");
    expect(STT_MODEL).toBe("grok-voice-transcribe-2.0");
    expect(TRANSLATE_MODEL).toBe("grok-4.7");
  });

  test("puts the wav file last on the speech form", () => {
    const form = buildSttForm(new Uint8Array([1, 2, 3, 4]));
    expect([...form.keys()]).toEqual(["model", "language", "format", "file"]);
    expect(form.get("language")).toBe("ja");
    expect(form.get("format")).toBe("true");
    expect(form.get("file")).toBeInstanceOf(Blob);
  });

  test("asks for a short unstored translation", () => {
    const body = buildTranslateBody("こんにちは");
    expect(body.store).toBe(false);
    expect(body.model).toBe("grok-4.7");
    expect(body.reasoning).toEqual({ effort: "low" });
    expect(body.input[1]).toEqual({ role: "user", content: "こんにちは" });
    expect(JSON.stringify(body)).not.toContain("xai-");
  });

  test("reads transcript text and response output_text", () => {
    expect(extractTranscript({ text: " 今日は " })).toBe("今日は");
    expect(
      extractTranslation({
        output: [
          { type: "reasoning", summary: [] },
          { type: "message", content: [{ type: "output_text", text: "今天" }] },
        ],
      }),
    ).toBe("今天");
  });
});

describe("caption pipeline", () => {
  test("transcribes then translates only the new Japanese", async () => {
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push({ url, init });
      if (url === STT_URL) return jsonResponse({ text: "世界は広いです", language: "ja", duration: 2 });
      return jsonResponse({
        output: [{ type: "message", content: [{ type: "output_text", text: "「世界很宽广」" }] }],
      });
    };

    const result = await captionChunk({
      wavBytes: new Uint8Array([0, 1]),
      previousTranscript: "こんにちは世界",
      apiKey: "xai-test-key",
      fetchImpl,
    });

    expect(result.japanese).toBe("は広いです");
    expect(result.chinese).toBe("世界很宽广");
    expect(result.skipped).toBe(false);
    expect(calls.map((call) => call.url)).toEqual([STT_URL, RESPONSES_URL]);
    expect(calls[0].init.headers.Authorization).toBe("Bearer xai-test-key");
    expect(calls[0].init.credentials).toBe("omit");
    expect(calls[0].init.referrerPolicy).toBe("no-referrer");
    expect(calls[1].init.body).toContain("は広いです");
    expect(calls[1].init.body).not.toContain("xai-test-key");
    expect(JSON.stringify(calls)).not.toMatch(/api\.(?!x\.ai)/);
  });

  test("does not translate silence or a repeated chunk", async () => {
    const urls = [];
    const fetchImpl = async (url) => {
      urls.push(url);
      return jsonResponse({ text: "   " });
    };
    const silent = await captionChunk({
      wavBytes: new Uint8Array([1]),
      previousTranscript: "",
      apiKey: "xai-test-key",
      fetchImpl,
    });
    expect(silent.skipped).toBe(true);
    expect(urls).toEqual([STT_URL]);

    const repeated = await captionChunk({
      wavBytes: new Uint8Array([1]),
      previousTranscript: "同じ",
      apiKey: "xai-test-key",
      fetchImpl: async () => jsonResponse({ text: "同じ" }),
    });
    expect(repeated.skipped).toBe(true);
    expect(repeated.japanese).toBe("");
  });

  test("strips the key from upstream errors and refuses other hosts", async () => {
    const fetchImpl = async () =>
      jsonResponse({ error: { message: "invalid key xai-secret-value" } }, 401);
    await expect(
      captionChunk({
        wavBytes: new Uint8Array([1]),
        apiKey: "xai-secret-value",
        fetchImpl,
      }),
    ).rejects.toSatisfy((error) => {
      expect(error.status).toBe(401);
      expect(error.message).not.toContain("xai-secret-value");
      expect(error.message).toContain("invalid key");
      return true;
    });

    expect(safeErrorMessage(new Error("bad xai-secret-value"), "xai-secret-value")).toBe("bad …");
    await expect(xaiFetch("https://example.com/v1/stt", "xai-secret-value", {}, fetchImpl)).rejects.toThrow(
      /non-xAI/,
    );
  });

  test("marks a failed fetch as a network error without calling another host", async () => {
    const error = await captionChunk({
      wavBytes: new Uint8Array([1]),
      apiKey: "xai-test-key",
      fetchImpl: async () => {
        throw new TypeError("Failed to fetch");
      },
    }).catch((caught) => caught);
    expect(error.code).toBe("network");
    expect(error.message).not.toContain("xai-test-key");
  });
});
