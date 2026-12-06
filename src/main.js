import "./style.css";
import { getLang, setLang, t } from "./i18n.js";
import { openPip, pipSupported, pipWindow } from "./pip.js";
import { loadSettings, saveSettings } from "./settings.js";
import { createSession } from "./session.js";
import { safeErrorMessage } from "./lib/xai.js";

const $ = (id) => document.getElementById(id);

const apiKey = $("api-key");
const chunk = $("chunk");
const overlap = $("overlap");
const showJa = $("show-ja");
const captionRoot = $("caption-root");
const stageWrap = $("stage-wrap");
const historyEl = $("history");
const currentEl = $("current");
const currentZh = $("current-zh");
const currentJa = $("current-ja");
const placeholder = $("placeholder");
const statusEl = $("status");
const statusText = $("status-text");
const errorEl = $("error");
const noticeEl = $("notice");
const levelEl = $("level");
const pipBtn = $("pip");
const pipNote = $("pip-note");
const startBtn = $("start");
const stopBtn = $("stop");

const lines = [];
let statusCode = "idle";
let errorKey = "";
let noticeTimer = 0;

const statusKeys = {
  idle: "idle",
  "need-key": "needKey",
  requesting: "requesting",
  cancelled: "cancelled",
  "no-audio": "noAudio",
  live: "live",
  working: "working",
  stopped: "stopped",
  ended: "ended",
};

function applyStaticText() {
  document.documentElement.lang = getLang() === "en" ? "en" : "zh-CN";
  document.title = `jp-live-subs · ${t("title")}`;
  $("lang-group").setAttribute("aria-label", t("langLabel"));
  for (const el of document.querySelectorAll("[data-i18n]")) {
    el.textContent = t(el.dataset.i18n);
  }
  apiKey.placeholder = t("keyPlaceholder");
  $("lang-zh").setAttribute("aria-pressed", getLang() === "zh" ? "true" : "false");
  $("lang-en").setAttribute("aria-pressed", getLang() === "en" ? "true" : "false");
  updateTimingLabels();
  updateKeyState();
  renderStatus();
  if (errorKey) errorEl.textContent = t(errorKey);
  if (!noticeEl.hidden && noticeEl.dataset.key) noticeEl.textContent = t(noticeEl.dataset.key);
  updatePipButton();
}

function updateTimingLabels() {
  $("chunk-out").textContent = `${Number(chunk.value).toFixed(1)} ${t("seconds")}`;
  $("overlap-out").textContent = `${Number(overlap.value).toFixed(1)} ${t("seconds")}`;
}

function updateKeyState() {
  const stored = loadSettings(localStorage).apiKey;
  $("key-state").textContent = stored ? t("keyStored") : t("keyMissing");
}

function renderStatus() {
  const key = statusCode === "live" && lines.length === 0 ? "waiting" : statusKeys[statusCode] || "idle";
  statusText.textContent = t(key);
  const state =
    statusCode === "working" ? "busy" :
    statusCode === "live" ? "live" :
    statusCode === "no-audio" || statusCode === "ended" || errorKey ? "error" :
    "idle";
  statusEl.dataset.state = state;
}

function setStatus(code) {
  statusCode = code;
  if (code === "live" || code === "working" || code === "requesting") setError("");
  renderStatus();
}

function setError(key) {
  errorKey = key || "";
  errorEl.hidden = !errorKey;
  errorEl.textContent = errorKey ? t(errorKey) : "";
  renderStatus();
}

function showNotice(key) {
  noticeEl.dataset.key = key;
  noticeEl.dataset.tone = key === "dropped" ? "warn" : "ok";
  noticeEl.hidden = false;
  noticeEl.textContent = t(key);
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    noticeEl.hidden = true;
  }, 3600);
}

function renderLines() {
  const past = lines.slice(0, -1).slice(-3);
  const current = lines.at(-1);
  historyEl.replaceChildren(...past.map((line) => lineNode(line, "past")));
  if (!current) {
    currentEl.hidden = true;
    placeholder.hidden = false;
    return;
  }
  placeholder.hidden = true;
  currentEl.hidden = false;
  currentZh.textContent = current.zh;
  currentJa.textContent = current.ja && current.ja !== current.zh ? current.ja : "";
}

function lineNode(line, className) {
  const wrap = document.createElement("div");
  wrap.className = className;
  const zh = document.createElement("p");
  zh.className = "zh";
  zh.textContent = line.zh;
  wrap.append(zh);
  if (line.ja && line.ja !== line.zh) {
    const ja = document.createElement("p");
    ja.className = "ja";
    ja.textContent = line.ja;
    wrap.append(ja);
  }
  return wrap;
}

function pushCaption({ ja, zh }) {
  const chinese = (zh || "").trim();
  const japanese = (ja || "").trim();
  if (!chinese && !japanese) return;
  lines.push({ ja: japanese, zh: chinese || japanese });
  if (lines.length > 12) lines.shift();
  renderLines();
  renderStatus();
}

function updatePipButton() {
  const open = Boolean(pipWindow());
  pipBtn.textContent = t(open ? "pipClose" : "pip");
}

function setRunning(on) {
  startBtn.disabled = on;
  stopBtn.disabled = !on;
  pipBtn.disabled = !on || !pipSupported();
}

const session = createSession({
  video: $("keep-alive"),
  getSettings() {
    return {
      apiKey: apiKey.value.trim(),
      chunkSec: Number(chunk.value),
      overlapSec: Number(overlap.value),
    };
  },
  onStatus: setStatus,
  onCaption: pushCaption,
  onLevel(value) {
    levelEl.style.width = `${Math.round(value * 100)}%`;
  },
  onError(error) {
    if (error?.status === 401 || error?.status === 403) {
      setError("err401");
      return;
    }
    if (error?.code === "network") {
      setError("errNetwork");
      return;
    }
    const message = safeErrorMessage(error, apiKey.value.trim());
    errorKey = "errGeneric";
    errorEl.hidden = false;
    errorEl.textContent = message && message !== "request failed" ? `${t("errGeneric")}：${message}` : t("errGeneric");
    renderStatus();
  },
  onNotice: showNotice,
  onRunning: setRunning,
});

function useLang(lang) {
  setLang(lang);
  saveSettings(localStorage, { lang });
  applyStaticText();
}

$("settings").addEventListener("submit", (event) => event.preventDefault());

$("save-key").addEventListener("click", () => {
  saveSettings(localStorage, { apiKey: apiKey.value });
  updateKeyState();
  showNotice("saved");
});

$("forget-key").addEventListener("click", () => {
  apiKey.value = "";
  saveSettings(localStorage, { apiKey: "" });
  updateKeyState();
  showNotice("forgotten");
});

apiKey.addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  saveSettings(localStorage, { apiKey: apiKey.value });
  updateKeyState();
  showNotice("saved");
});

chunk.addEventListener("input", () => {
  updateTimingLabels();
  saveSettings(localStorage, { chunkSec: Number(chunk.value) });
});

overlap.addEventListener("input", () => {
  updateTimingLabels();
  saveSettings(localStorage, { overlapSec: Number(overlap.value) });
});

showJa.addEventListener("change", () => {
  captionRoot.classList.toggle("hide-ja", !showJa.checked);
  saveSettings(localStorage, { showJa: showJa.checked });
});

$("lang-zh").addEventListener("click", () => useLang("zh"));
$("lang-en").addEventListener("click", () => useLang("en"));

startBtn.addEventListener("click", () => {
  const key = apiKey.value.trim();
  if (key) saveSettings(localStorage, { apiKey: key });
  updateKeyState();
  session.start();
});

stopBtn.addEventListener("click", () => session.stop("stopped"));

$("clear").addEventListener("click", () => {
  lines.length = 0;
  renderLines();
  renderStatus();
});

pipBtn.addEventListener("click", async () => {
  if (!pipSupported()) return;
  const open = pipWindow();
  if (open) {
    open.close();
    return;
  }
  try {
    const win = await openPip(captionRoot);
    pipNote.hidden = false;
    updatePipButton();
    win.addEventListener("pagehide", () => {
      stageWrap.append(captionRoot);
      pipNote.hidden = true;
      updatePipButton();
    });
  } catch {
    pipNote.hidden = true;
    updatePipButton();
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") session.resume();
});

window.addEventListener("pagehide", () => session.stop("stopped"));

function boot() {
  const stored = loadSettings(localStorage);
  setLang(stored.lang);
  apiKey.value = stored.apiKey;
  chunk.value = String(stored.chunkSec);
  overlap.value = String(stored.overlapSec);
  showJa.checked = stored.showJa;
  captionRoot.classList.toggle("hide-ja", !stored.showJa);
  if (!pipSupported()) $("pip-unsupported").hidden = false;
  setRunning(false);
  applyStaticText();
  setStatus("idle");
}

boot();
