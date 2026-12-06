import { cleanTranslation, isSpeakable, trimRepeatedPrefix } from "./text.js";

export const XAI_ORIGIN = "https://api.x.ai";
export const STT_URL = "https://api.x.ai/v1/stt";
export const RESPONSES_URL = "https://api.x.ai/v1/responses";
export const STT_MODEL = "grok-voice-transcribe-2.0";
export const TRANSLATE_MODEL = "grok-4.7";

const TRANSLATE_SYSTEM = [
  "Translate the user's spoken Japanese into Simplified Chinese for live captions.",
  "Reply with only the translation.",
  "No quotes, labels, notes, or Japanese.",
  "If there is nothing to translate, reply with an empty string.",
].join(" ");

export function safeErrorMessage(error, apiKey) {
  let message = error?.message || "request failed";
  if (apiKey && message.includes(apiKey)) message = message.split(apiKey).join("…");
  return message;
}

export function buildSttForm(wavBytes) {
  const form = new FormData();
  form.append("model", STT_MODEL);
  form.append("language", "ja");
  form.append("format", "true");
  form.append("file", new Blob([wavBytes], { type: "audio/wav" }), "chunk.wav");
  return form;
}

export function buildTranslateBody(japanese) {
  return {
    model: TRANSLATE_MODEL,
    store: false,
    reasoning: { effort: "low" },
    input: [
      { role: "system", content: TRANSLATE_SYSTEM },
      { role: "user", content: japanese },
    ],
  };
}

export function extractTranscript(payload) {
  return typeof payload?.text === "string" ? payload.text.trim() : "";
}

export function extractTranslation(payload) {
  const parts = [];
  for (const item of payload?.output || []) {
    if (item?.type !== "message" || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (part?.type === "output_text" && typeof part.text === "string") parts.push(part.text);
    }
  }
  if (parts.length > 0) return parts.join("").trim();
  if (typeof payload?.output_text === "string") return payload.output_text.trim();
  return "";
}

async function readError(response, apiKey) {
  let detail = "";
  try {
    const data = await response.json();
    detail = data?.error?.message || data?.message || "";
  } catch {
    detail = "";
  }
  const error = new Error(safeErrorMessage(new Error(detail || `HTTP ${response.status}`), apiKey));
  error.status = response.status;
  return error;
}

export async function xaiFetch(url, apiKey, init, fetchImpl) {
  if (!url.startsWith(`${XAI_ORIGIN}/`)) {
    throw new Error("refusing to send the API key to a non-xAI host");
  }
  let response;
  try {
    response = await fetchImpl(url, {
      ...init,
      headers: {
        ...(init.headers || {}),
        Authorization: `Bearer ${apiKey}`,
      },
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    const wrapped = new Error(safeErrorMessage(error, apiKey));
    wrapped.code = "network";
    throw wrapped;
  }
  if (!response.ok) throw await readError(response, apiKey);
  return response.json();
}

export async function transcribeWav({ wavBytes, apiKey, fetchImpl = fetch, signal }) {
  const payload = await xaiFetch(
    STT_URL,
    apiKey,
    { method: "POST", body: buildSttForm(wavBytes), signal },
    fetchImpl,
  );
  return extractTranscript(payload);
}

export async function translateJa({ japanese, apiKey, fetchImpl = fetch, signal }) {
  const payload = await xaiFetch(
    RESPONSES_URL,
    apiKey,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildTranslateBody(japanese)),
      signal,
    },
    fetchImpl,
  );
  return cleanTranslation(extractTranslation(payload));
}

export async function captionChunk({
  wavBytes,
  previousTranscript = "",
  apiKey,
  fetchImpl = fetch,
  signal,
}) {
  const transcript = await transcribeWav({ wavBytes, apiKey, fetchImpl, signal });
  if (!isSpeakable(transcript)) {
    return { transcript, japanese: "", chinese: "", skipped: true };
  }

  const japanese = trimRepeatedPrefix(previousTranscript, transcript);
  if (!isSpeakable(japanese)) {
    return { transcript, japanese: "", chinese: "", skipped: true };
  }

  const chinese = await translateJa({ japanese, apiKey, fetchImpl, signal });
  return { transcript, japanese, chinese, skipped: false };
}
