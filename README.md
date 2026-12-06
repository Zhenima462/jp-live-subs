# jp-live-subs

在另一个浏览器标签页里播放日语，这个页面滚动显示简体中文字幕。不用安装软件。

Play Japanese in another browser tab. This page shows rolling Simplified Chinese captions. Nothing to install.

![界面：正在听，字幕为「今天天气真好」 / Listening, with the caption 今天天气真好](docs/preview.png)

本项目使用 Grok 搭建（xAI API，由 Grok Build 完成）。

Built with Grok (the xAI API, made with Grok Build).

线上地址 / Pages: https://zhenima462.github.io/jp-live-subs/

桌面版 Chrome 是目标浏览器。识别尽量快、大致准确；翻译只求能看懂。

Desktop Chrome is the browser this is built for. Recognition should be fast and roughly right. The translation only has to be readable.

## 这是什么

给没有字幕的日语视频用。页面本身不播放视频。你在别的标签页照常看，这里只接收那一个标签页的声音，切成几秒一段，交给 xAI 做日语转写，再译成简体中文。

字幕在按下「开始」之前不会出现。随时可以「停止」。Chrome 里还可以把字幕弹出成一个浮在视频上面的小窗（Document Picture-in-Picture）。没有这个能力的浏览器就把字幕留在本页。

## What it is

It is for Japanese videos that have no subtitles. This page does not play the video. You keep watching in the other tab. The page captures that tab's audio, cuts it into a few-second chunks, asks xAI to transcribe the Japanese, then translates it into Simplified Chinese.

Captions stay off until you press Start. Stop is always available. In Chrome, Float captions opens a small always-on-top window (Document Picture-in-Picture) that you can put over the video. Browsers without that API keep the captions on this page.

## 怎么工作

1. 按下「开始」。在 Chrome 的分享框里选中正在播放的标签页，并勾选「分享标签页音频」（`getDisplayMedia`，要带音频）。
2. 页面用 AudioWorklet 收下音轨，重采样成 16 kHz 单声道。每隔几秒切一段，段与段之间有一小段重叠。能量很低的静音不上传。如果切点还落在说话中间，就再多等最多大约一秒，直到出现短暂停顿。
3. 每一段打成 WAV，`POST https://api.x.ai/v1/stt`。模型是 `grok-voice-transcribe-2.0`，`language=ja`，`format=true`。这是文档里的语音转写接口，WAV 和浏览器里常见的 WebM 都在支持的格式里。这里用 WAV，是为了每一段都是完整文件，不会被 MediaRecorder 的分片切坏。
4. 新的一句和上一句重叠的日语会被去掉，只把新的部分 `POST https://api.x.ai/v1/responses`。模型是 `grok-4.7`，`reasoning.effort` 为 `low`，并且 `store: false`。官方现在推荐 Responses API，而不是旧的 Chat Completions。
5. 简体中文显示成大字，日语原文可以关掉。处理如果落后，会丢掉还在排队的旧片段，只留最新的，避免字幕越来越晚。
6. 「停止」会立刻关掉采集，并取消还没回来的请求。

xAI 也有流式转写 `wss://api.x.ai/v1/stt`，但浏览器的 WebSocket 不能设置 `Authorization` 头，而文档要求用 Bearer 密钥。没有自己的后端就签不了临时令牌，所以这里走上面的 REST 接口。文档：

- 语音转写：<https://docs.x.ai/developers/model-capabilities/audio/speech-to-text>
- 文本 Responses：<https://docs.x.ai/developers/model-capabilities/text/generate-text>

第一句大约要一个片段的长度（默认 4 秒，说话连着不歇时还会再多大约 1 秒），再加上两次 API 的时间。片段可以在页面上调到 2–8 秒。

## How it works

1. Press Start. In Chrome's share dialog, pick the tab that is playing and turn on Share tab audio (`getDisplayMedia` with audio).
2. An AudioWorklet records the track and resamples it to 16 kHz mono. Every few seconds it cuts a chunk, with a short overlap so words on the boundary are not lost. Near-silent stretches are not uploaded. If the cut still lands in the middle of speech, it waits up to about a second for a brief pause.
3. Each chunk is a WAV file, `POST https://api.x.ai/v1/stt`. The model is `grok-voice-transcribe-2.0`, with `language=ja` and `format=true`. That is the documented speech-to-text endpoint. WAV and browser WebM are both supported containers. WAV is used so every chunk is a complete file, instead of a MediaRecorder slice with a missing header.
4. Japanese that repeats the previous chunk is trimmed. Only the new part is sent with `POST https://api.x.ai/v1/responses`, model `grok-4.7`, `reasoning.effort` `low`, and `store: false`. The Responses API is the current documented way to call Grok. Chat Completions is the older one.
5. Simplified Chinese is the large line. The Japanese line can be hidden. If transcription falls behind, older queued chunks are dropped so the captions do not drift later and later.
6. Stop ends capture immediately and aborts requests that have not returned.

xAI also documents streaming transcription at `wss://api.x.ai/v1/stt`. A browser WebSocket cannot set the `Authorization` header, and the docs require a Bearer token. An ephemeral client secret needs a backend, which this app does not have, so it uses the REST endpoint above. Docs:

- Speech to text: <https://docs.x.ai/developers/model-capabilities/audio/speech-to-text>
- Text responses: <https://docs.x.ai/developers/model-capabilities/text/generate-text>

The first line takes about one chunk (4 seconds by default, plus about a second when speech does not pause) and then the two API calls. The chunk length on the page can be set from 2 to 8 seconds.

## 隐私

- API 密钥只写在这台浏览器的 `localStorage`（键名 `jp-live-subs.apiKey`）。它不会进仓库，也不会出现在地址栏里。
- 音频和文字只发往 `https://api.x.ai`。请求使用 `credentials: "omit"` 和 `referrerPolicy: "no-referrer"`。
- 翻译请求带 `store: false`。Responses API 默认会把对话在 xAI 侧保存 30 天；关掉之后，这段字幕对话不会为了续写而被存下来。
- 没有自建服务器。GitHub Pages 只托管静态文件。xAI 仍会按他们自己的政策处理到达 `api.x.ai` 的内容。

## Privacy

- The API key is stored only in this browser's `localStorage` (key `jp-live-subs.apiKey`). It is never committed and never put in the URL.
- Audio and text are sent only to `https://api.x.ai`. Requests use `credentials: "omit"` and `referrerPolicy: "no-referrer"`.
- Translation requests set `store: false`. The Responses API otherwise stores a conversation on xAI's side for 30 days. With storage off, these caption turns are not kept for follow-up calls.
- There is no app server. GitHub Pages only hosts the static files. xAI still handles whatever arrives at `api.x.ai` under their own policy.

## 本地开发

```bash
npm install
npm test
npm run dev
```

打开 <http://localhost:5173> 。用桌面 Chrome。准备一把 xAI API 密钥（[控制台](https://console.x.ai/)），贴进页面再按开始。密钥可以先不测：流水线的转写、去重和翻译有 mock 测试，不需要真的密钥。

`npm run build` 打出站点根目录用的 `dist/`。`npm run build:pages` 用 `/jp-live-subs/` 作为基路径，和上面的 Pages 地址一致。

## Local development

```bash
npm install
npm test
npm run dev
```

Open <http://localhost:5173> in desktop Chrome. Create an xAI API key in the [console](https://console.x.ai/), paste it, and press Start. You can skip a live key: the transcribe, dedupe, and translate pipeline is covered by mock tests.

`npm run build` writes a `dist/` for a site hosted at the domain root. `npm run build:pages` sets the base path to `/jp-live-subs/`, which matches the Pages URL above.

## 部署

`.github/workflows/pages.yml` 在 `main` 上跑测试、执行 `npm run build:pages`，再用 GitHub Pages 官方 action 发布 `dist`。

仓库如果还没开 Pages，需要手动做一次：

1. 打开仓库的 Settings → Pages。
2. Build and deployment 的 Source 选 **GitHub Actions**（不要选 Deploy from a branch）。
3. 把这个改动合并进 `main`。工作流只会在默认分支上发布。
4. 如果部署任务报找不到 Pages 站点，就是第 2 步还没做。个别账号第一次还会要求批准 `github-pages` 环境，批准之后重跑工作流即可。

做完之后的地址是 <https://zhenima462.github.io/jp-live-subs/> 。

## Deploy

`.github/workflows/pages.yml` runs the tests on `main`, runs `npm run build:pages`, and publishes `dist` with the official GitHub Pages actions.

If Pages is not on yet, do this once by hand:

1. Open the repo's Settings → Pages.
2. Under Build and deployment, set Source to **GitHub Actions** (not Deploy from a branch).
3. Merge this into `main`. The workflow only publishes from the default branch.
4. If the deploy job says the Pages site does not exist, step 2 has not been done. Some accounts also ask you to approve the `github-pages` environment the first time. Approve it and rerun the workflow.

The site is then <https://zhenima462.github.io/jp-live-subs/> .

## 许可 / License

[MIT](LICENSE)
