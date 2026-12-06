const DROP = new Set(
  Array.from(" \t\n\r、。！？!?，,．.…・「」『』“”\"'（）()【】[]〜~"),
);

export function normalizeJa(value) {
  let out = "";
  for (const ch of value || "") {
    if (!DROP.has(ch)) out += ch;
  }
  return out;
}

export function isSpeakable(value) {
  return normalizeJa(value).length > 0;
}

function stripEdges(value) {
  const chars = Array.from(value);
  let start = 0;
  let end = chars.length;
  while (start < end && DROP.has(chars[start])) start += 1;
  while (end > start && DROP.has(chars[end - 1])) end -= 1;
  return chars.slice(start, end).join("");
}

function sliceAfterSignificant(raw, skip) {
  if (skip <= 0) return stripEdges(raw);
  let seen = 0;
  const chars = Array.from(raw);
  for (let i = 0; i < chars.length; i++) {
    if (DROP.has(chars[i])) continue;
    seen += 1;
    if (seen === skip) return stripEdges(chars.slice(i + 1).join(""));
  }
  return "";
}

export function trimRepeatedPrefix(previousRaw, currentRaw) {
  const current = (currentRaw || "").trim();
  const previous = (previousRaw || "").trim();
  if (!current) return "";
  if (!previous) return current;

  const prevN = normalizeJa(previous);
  const currN = normalizeJa(current);
  if (!currN) return "";
  if (currN === prevN || (currN.length >= 2 && prevN.endsWith(currN))) return "";

  const limit = Math.min(prevN.length, currN.length);
  let best = 0;
  for (let n = limit; n >= 2; n--) {
    if (prevN.slice(-n) === currN.slice(0, n)) {
      best = n;
      break;
    }
  }
  if (best < 2) return current;
  return sliceAfterSignificant(current, best);
}

export function cleanTranslation(value) {
  let text = (value || "").trim();
  text = text.replace(/^(译文|翻译|简体中文|translation)\s*[:：]\s*/i, "");
  const pairs = [
    ['"', '"'],
    ["「", "」"],
    ["『", "』"],
    ["“", "”"],
  ];
  for (const [open, close] of pairs) {
    if (text.startsWith(open) && text.endsWith(close) && text.length > open.length + close.length) {
      text = text.slice(open.length, -close.length).trim();
      break;
    }
  }
  return text;
}
