<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/images/OpenCreator_logo_vector_dark.svg" />
    <img src="./docs/images/OpenCreator_logo_vector.svg" alt="OpenCreator" width="380" />
  </picture>
  <br />
  The open-source AI workspace & Skills for creators
</h1>

</div>

> [!IMPORTANT]
> The application currently doesn't support English / localization. See https://github.com/krillinai/OpenCreator/issues/364 to track progress.

<div align="center">

<p>Bring visual settings, reusable Skills, and Agents together for scripts, video, images, voice, translation, and editing—all in one workspace.</p>

<p><strong>OpenCreator was formerly known as KrillinAI.</strong></p>

<a href="https://trendshift.io/repositories/13360" target="_blank"><img src="https://trendshift.io/api/badge/repositories/13360" alt="OpenCreator, formerly KrillinAI: #1 Repository of the Day on Trendshift" width="250" height="55" /></a>

**English** | [简体中文](./docs/zh/README.md) | [日本語](./docs/ja/README.md) | [한국어](./docs/ko/README.md) | [Bahasa Indonesia](./docs/id/README.md) | [Español](./docs/es/README.md) | [Français](./docs/fr/README.md) | [Deutsch](./docs/de/README.md) | [Português](./docs/pt/README.md) | [Русский](./docs/ru/README.md) | [العربية](./docs/ar/README.md) | [ภาษาไทย](./docs/th/README.md) | [Türkçe](./docs/tr/README.md) | [हिन्दी](./docs/hi/README.md) | [বাংলা](./docs/bn/README.md) | [اردو](./docs/ur/README.md) | [Tiếng Việt](./docs/vi/README.md) | [Filipino](./docs/fil/README.md)

[![GitHub Stars](https://badgen.net/github/stars/krillinai/OpenCreator?icon=github&label=Stars&color=EAB308)](https://github.com/krillinai/OpenCreator/stargazers)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Bilibili](https://img.shields.io/badge/dynamic/json?label=Bilibili&query=%24.data.follower&suffix=%E7%B2%89%E4%B8%9D&url=https%3A%2F%2Fapi.bilibili.com%2Fx%2Frelation%2Fstat%3Fvmid%3D242124650&logo=bilibili&color=00A1D6&labelColor=FE7398&logoColor=FFFFFF)](https://space.bilibili.com/242124650)
[![AtomGit G-Star](https://img.shields.io/badge/AtomGit-G--Star-DA203E?style=flat)](https://atomgit.com/krillinai/OpenCreator)
[![X](https://img.shields.io/badge/X-Follow-000000?logo=x&logoColor=white)](https://x.com/OpenCreatorHQ)
[![QQ Group](https://img.shields.io/badge/QQ-Join%20Group-12B7F5?logo=qq&logoColor=white)](https://qm.qq.com/q/kc2cNpQ42A)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white)](https://discord.gg/wnzKcJntQ)

<p>
  <a href="https://github.com/krillinai/OpenCreator/releases/latest"><img src="https://img.shields.io/badge/Download-Desktop%20App-111827?style=for-the-badge&logo=github&logoColor=white" height="32" alt="Download Desktop App" /></a>
  &nbsp;
  <a href="https://www.open-creator.ai/"><img src="https://img.shields.io/badge/Without%20A%20Key%3F-Try%20Our%20Models-EA580C?style=for-the-badge" height="32" alt="Without A Key? Try Our Models" /></a>
</p>

[Overview](#overview) · [Quick Start](#quick-start) · [AI Creator Tools](#ai-creator-tools) · [Examples](#examples) · [Supported Models](#supported-ai-models) · [Skills & MCP](#skills-and-mcp) · [Development](#architecture-and-development) · [Docs](#documentation) · [Community](#community) · [Sponsors](#sponsors)

</div>

![OpenCreator AI creator workspace dashboard for video translation, video generation, image generation, and video downloading](./docs/images/opencreator-home-en.png)

## Sponsors

> Sponsored placements. Metaso and Swiftproxy are paid sponsors of OpenCreator.

### Video Generation API | Metaso

<a href="https://metaso.cn/minimax-h3/?s=opcre" target="_blank">
  <img src="./docs/images/sponsors/metaso-logo.png" alt="Metaso — Video Generation API" width="280" />
</a>

- **MiniMax H3**: Video generation from **¥0.01/s**, backed by 8,000 GPUs — **768P from ¥0.01/s**, **1080P from ¥0.016/s**. Generate up to 30-second videos directly with an OpenAI-compatible API and ComfyUI support—cheaper than self-hosting.
- **HappyWan**: Limited-time discount — **42% off**!

[Sign up via our partner link](https://metaso.cn/minimax-h3/?s=opcre) for bonus credits and exclusive discounts.

---

### Swiftproxy

<a href="https://www.swiftproxy.net/?ref=opencreator" target="_blank">
  <img src="./docs/images/sponsors/swiftproxy-banner.png" alt="Swiftproxy" width="640" />
</a>

**[Swiftproxy](https://www.swiftproxy.net/?ref=opencreator)** offers rotating and static residential proxies across 220+ locations, helping creators access global content, download media, and manage region-specific online workflows. Enjoy flexible geo-targeting, non-expiring traffic, and free testing.

## Overview

OpenCreator is a local-first open-source AI creator studio built on **Codex CLI**. It combines visual tools and autonomous Agent workflows for **AI video translation**, **bilingual subtitles**, **AI dubbing**, **video downloading**, **AI video and image generation**, **text-to-speech**, reusable **Skills**, and **Model Context Protocol (MCP)** integrations—delivered through one shared **React Web** and **Electron Desktop** app.

- **Codex-Native Agent & MCP**: Reuses the Codex CLI agent loop, reasoning, tool calls, local `SKILL.md` Skills, and Codex-native MCP.
- **Ready-to-Use Desktop App**: Bundled Codex CLI for macOS and Windows; start with **Sign-in mode** (100 free trial credits, no API key required) or **Local mode** (ChatGPT sign-in, Codex API key, or OpenAI-compatible providers).
- **Visual Tools + Agent Conversation**: Work in dedicated creator workspaces or natural language over one synchronized workflow state with non-destructive version history.
- **Multimodal Creation & Templates**: Video translation, subtitle editing, video downloading, AI video/image/cover generation, voiceovers, clipping, transcription, and curated prompt templates.
- **Local-First Privacy**: Projects, media outputs, credentials, and redacted logs stay local by default (see the [User Guide](./docs/opencreator-user-guide-and-troubleshooting.md) for backup and storage details).
- **43 Interface Languages & RTL Support**: Automatic system-language detection plus RTL layouts for Arabic, Persian, Urdu, and Hebrew.

## Quick Start

### Download the Desktop App

Download the installer for macOS (Apple Silicon / Intel) or Windows x64 from the [latest OpenCreator release](https://github.com/krillinai/OpenCreator/releases/latest). No Node.js or pnpm required—Codex CLI is bundled and the local Runtime starts automatically.

- **Sign-in mode (No API Key needed)**: Sign in via `https://www.open-creator.ai/device` to claim **100 free trial credits** and use official cloud models immediately.
- **Local mode (BYOK / Local Codex)**: Reuses existing local ChatGPT sign-in or Codex API key, or connects any OpenAI-compatible provider in **Settings → AI Services** (zero-key native Edge TTS included).

![OpenCreator Desktop setup screen for connecting local Codex or OpenAI-compatible AI model providers](./docs/images/product/opencreator-codex-setup.png)

Need help? See the [user guide and troubleshooting](./docs/opencreator-user-guide-and-troubleshooting.md).

### Run from Source

Requires **Node.js 22+**, **pnpm 9.15.0**, and **Codex CLI** in `PATH`:

```bash
git clone https://github.com/krillinai/OpenCreator.git
cd OpenCreator
corepack enable
pnpm install
pnpm web:dev
```

Open `http://127.0.0.1:19861/`. Use `pnpm web:restart` to restart cleanly while keeping local data, or `pnpm desktop:dev` to launch the Electron Desktop app in development mode.

## AI Creator Tools

Available models depend on your OpenCreator account access, local Codex setup, or **Settings → AI Services** configuration.

| Category | Workspace | Capabilities |
| --- | --- | --- |
| Video | **Video Translation** | Local/public video or SRT-only translation; Whisper / FunASR transcription; LLM subtitle alignment and translation across **123 source languages and 124 target options (including Pinyin)**; bilingual subtitles, immersive waveform subtitle editor, AI dubbing or custom voice samples, and landscape / 9:16 portrait export. |
| Video | **Video Downloader** | Analyze and download individual public videos from 10 platforms (YouTube, Bilibili, X / Twitter, TikTok, Instagram, Douyin, Facebook, Xiaohongshu, Pinterest, Reddit) via `yt-dlp`; export MP4 video, MP3 audio, or platform SRT subtitles. Some sources may require cookies. |
| Video | **Video Generation** | Text-to-video and image-to-video generation with Seedance, Kling, or Veo from prompts and reference media; preview, regenerate, and download each version. With official services, compatible image-to-video models support adding multiple reference images up to the limit shown in the UI. Switching to a model with a lower limit keeps the earliest uploaded images in order. Drafts with an existing single-image attachment must remove it before switching to multi-image upload. |
| Video | **Video Clips** | AI highlight detection and auto-clipping to turn long-form videos into shareable short clips. |
| Video / Audio | **Transcription** | Video and audio speech-to-text transcription with clean text and downloadable SRT subtitle export. |
| Image | **Image Generation** | Text-to-image and image-to-image/reference generation with GPT Image, Seedream, Kling Image, or Gemini; configure aspect ratio, resolution, and count. |
| Image | **Cover Generator** | Video thumbnail and cover generation from style presets or custom prompts with multilingual title controls. |
| Audio | **Text to Speech** | AI voiceovers with selectable voices, pacing, and emotion controls, including zero-key native Edge TTS. |
| Text | **Short Video Script** | Shoot-ready segmented scripts tailored to platform, audience, duration, and tone; edit, copy, or download. |

- **123 source languages & 124 target options (including Pinyin output)**: Search by native, English, Chinese name, or code. Actual ASR and dubbing coverage depends on the selected model.
- **SRT-only translation & waveform subtitle editor**: Translate SRT files without a source video, or edit timing, split/merge cues, find/replace, and live-preview styles on a playback-linked timeline.
- **Bundled fallback fonts & RTL**: Reliable subtitle rendering for complex scripts and right-to-left languages, with live completed/total item counts where available.

## Creation Templates

Browse reusable AI prompt templates for image generation, video generation, and cover design created by OpenCreator and independent creators (with creator credit and source links). Preview the example output, prompt, and settings, then click **Use this template** to customize it.

![Image creation template detail with example result, settings, and prompt](./docs/images/product/creation-templates-detail-apex-summit-en.png)

## Examples

### Video Translation

Produced when OpenCreator was still named KrillinAI, the alignment result below was generated from a 46-minute local video in one run without manual edits—complete coverage, no overlapping lines, and natural segmentation.

![OpenCreator subtitle alignment example](./docs/images/examples/krillinai-subtitle-alignment.png)

<table width="100%">
<tr>
<td width="33%">

#### Subtitle Translation

https://github.com/user-attachments/assets/bba1ac0a-fe6b-4947-b58d-ba99306d0339

</td>
<td width="33%">

#### Dubbing

https://github.com/user-attachments/assets/0b32fad3-c3ad-4b6a-abf0-0865f0dd2385

</td>
<td width="33%">

#### Portrait Mode

https://github.com/user-attachments/assets/c2c7b528-0ef8-4ba9-b8ac-f9f92f6d4e71

</td>
</tr>
</table>

> These video examples and the subtitle alignment image were produced while OpenCreator still used the KrillinAI name.

#### Subtitle Editor

Side-by-side source and translated subtitles with synchronized video preview, waveform timeline, and customizable subtitle styles.

![OpenCreator subtitle editor](./docs/images/examples/video-translation-subtitle-editor-en.png)

### Video Downloader

Analyze public video links from 10 platforms, compare formats, and download MP4, MP3, or SRT subtitles directly into your project. Availability varies by video and region; some sources may require platform cookies.

<table align="center">
  <tr>
    <td align="center" width="48"><img src="./docs/images/platforms/youtube.png" alt="YouTube" width="24" height="24" /><br /><small><small>YouTube</small></small></td>
    <td align="center" width="48"><img src="./docs/images/platforms/bilibili.png" alt="Bilibili" width="24" height="24" /><br /><small><small>Bilibili</small></small></td>
    <td align="center" width="48"><img src="./docs/images/platforms/x.png" alt="X" width="24" height="24" /><br /><small><small>X</small></small></td>
    <td align="center" width="48"><img src="./docs/images/platforms/tiktok.png" alt="TikTok" width="24" height="24" /><br /><small><small>TikTok</small></small></td>
    <td align="center" width="48"><img src="./docs/images/platforms/instagram.png" alt="Instagram" width="24" height="24" /><br /><small><small>Instagram</small></small></td>
    <td align="center" width="48"><img src="./docs/images/platforms/douyin.png" alt="Douyin" width="24" height="24" /><br /><small><small>Douyin</small></small></td>
    <td align="center" width="48"><img src="./docs/images/platforms/facebook.png" alt="Facebook" width="24" height="24" /><br /><small><small>Facebook</small></small></td>
    <td align="center" width="48"><img src="./docs/images/platforms/xiaohongshu.png" alt="Xiaohongshu" width="24" height="24" /><br /><small><small>Xiaohongshu</small></small></td>
    <td align="center" width="48"><img src="./docs/images/platforms/pinterest.png" alt="Pinterest" width="24" height="24" /><br /><small><small>Pinterest</small></small></td>
    <td align="center" width="48"><img src="./docs/images/platforms/reddit.png" alt="Reddit" width="24" height="24" /><br /><small><small>Reddit</small></small></td>
  </tr>
</table>

![OpenCreator Video Downloader format selection](./docs/images/examples/video-downloader-formats-and-subtitles-en.png)

### Video Generation

Generate AI videos from text prompts or reference images with Seedance, configuring aspect ratio, resolution, and duration with versioned previews and downloads.

![OpenCreator Video Generation with Seedance](./docs/images/examples/video-generation-seedance-en.png)

## Supported AI Models

Connect via **OpenCreator Official Services** (no API key needed), the **Codex CLI catalog / OpenAI-compatible providers**, or **Settings → AI Services** (BYOK). Examples below depend on credentials, account access, and platform.

### Language Models

<table>
<tr>
<td align="center" width="20%"><img src="./docs/images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>GPT</strong></td>
<td align="center" width="20%"><img src="./docs/images/models/deepseek.png" alt="DeepSeek" width="40" height="40" /><br /><strong>DeepSeek</strong></td>
<td align="center" width="20%"><img src="https://github.com/QwenLM.png?size=80" alt="Qwen" width="40" height="40" /><br /><strong>Qwen</strong></td>
<td align="center" width="20%"><img src="https://github.com/MoonshotAI.png?size=80" alt="Kimi" width="40" height="40" /><br /><strong>Kimi</strong></td>
<td align="center" width="20%"><img src="https://github.com/zai-org.png?size=80" alt="Z.ai" width="40" height="40" /><br /><strong>GLM</strong></td>
</tr>
<tr>
<td align="center" width="20%"><img src="https://github.com/xai-org.png?size=80" alt="xAI" width="40" height="40" /><br /><strong>Grok</strong></td>
<td align="center" width="20%"><img src="./docs/images/models/doubao.svg" alt="Doubao" width="40" height="40" /><br /><strong>Doubao</strong></td>
<td align="center" width="20%"><img src="./docs/images/models/ernie.png" alt="ERNIE" width="40" height="40" /><br /><strong>ERNIE</strong></td>
<td align="center" width="20%"><img src="https://github.com/Tencent-Hunyuan.png?size=80" alt="Tencent Hunyuan" width="40" height="40" /><br /><strong>Hunyuan</strong></td>
<td align="center" width="20%"><img src="https://github.com/MiniMax-AI.png?size=80" alt="MiniMax" width="40" height="40" /><br /><strong>MiniMax</strong></td>
</tr>
</table>

### Image

<table>
<tr>
<td align="center" width="25%"><img src="./docs/images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>GPT Image</strong></td>
<td align="center" width="25%"><img src="./docs/images/models/jimeng.png" alt="Jimeng" width="40" height="40" /><br /><strong>Seedream 4.0</strong><br />Jimeng</td>
<td align="center" width="25%"><img src="./docs/images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1</strong><br />Kling Image</td>
<td align="center" width="25%"><img src="./docs/images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Nano Banana</strong><br />Gemini 2.5 Flash Image</td>
</tr>
</table>

### Video

<table>
<tr>
<td align="center" width="33%"><img src="./docs/images/models/seedance.png" alt="Seedance" width="40" height="40" /><br /><strong>Seedance 2.5</strong></td>
<td align="center" width="33%"><img src="./docs/images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1 Master</strong></td>
<td align="center" width="33%"><img src="./docs/images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Veo 3.1</strong></td>
</tr>
</table>

### Voice and Transcription

<table>
<tr>
<td align="center" width="16%"><img src="./docs/images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>Whisper</strong></td>
<td align="center" width="16%"><img src="./docs/images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>OpenAI TTS</strong></td>
<td align="center" width="16%"><img src="https://github.com/MiniMax-AI.png?size=80" alt="MiniMax" width="40" height="40" /><br /><strong>MiniMax</strong></td>
<td align="center" width="16%"><img src="https://github.com/microsoft.png?size=80" alt="Microsoft" width="40" height="40" /><br /><strong>Edge TTS</strong></td>
<td align="center" width="16%"><img src="https://github.com/aliyun.png?size=80" alt="Alibaba Cloud" width="40" height="40" /><br /><strong>Aliyun Speech</strong></td>
<td align="center" width="16%"><img src="https://github.com/volcengine.png?size=80" alt="Volcengine" width="40" height="40" /><br /><strong>Volcengine Speech</strong></td>
</tr>
</table>

Local transcription also supports faster-whisper, WhisperKit, whisper.cpp, and FunASR where available.

## Skills and MCP

The [`skills/`](./skills/) directory includes reusable instructions for Agents operating the embedded KrillinAI CLI:

| Skill | Capabilities |
| --- | --- |
| [KrillinAI CLI](./skills/krillinai-cli/SKILL.md) | Choose commands, check configuration, and interpret progress, manifests, outputs, and errors |
| [Subtitle](./skills/krillinai-subtitle/SKILL.md) | Download platform captions or transcribe media, translate subtitles, and produce bilingual or short portrait subtitles |
| [TTS](./skills/krillinai-tts/SKILL.md) | Generate target-language dubbing from subtitles and optionally produce a dubbed video |
| [Landscape Render](./skills/krillinai-render-horizontal/SKILL.md) | Render landscape videos with bilingual subtitles or dubbed audio and target-language subtitles |
| [Portrait Render](./skills/krillinai-render-vertical/SKILL.md) | Compose portrait videos with titles, bilingual subtitles, or dubbing |
| [Cover](./skills/krillinai-cover/SKILL.md) | Generate a cover image from a complete text prompt and save the image and final prompt |
| [Pipeline Plan](./skills/krillinai-pipeline/SKILL.md) | Validate a multi-stage output plan in dry-run mode; execute actual work through the individual stage Skills |

- **Custom `SKILL.md` Skills**: Browse the Skill marketplace and invoke any installed local Skill from the composer with `/` or the add menu.
- **Codex-Native MCP**: Connect external tools through standard Codex MCP commands and configuration rather than a separate engine.
- **Projects & Scheduled Tasks**: Organize Agent conversations by project, queue or interrupt background Runs, inspect approvals in the Timeline, and run recurring tasks in dedicated threads.

## Architecture and Development

```text
Browser Access  /  Desktop Host (Shared Web build + Electron)
                              │
                              ▼
         Creator Experience (apps/web · React · Vite)
                              │
         Collaboration Core (Shared state · Versions)
                              │  Runtime API + SSE
       Local Runtime (apps/daemon · Fastify · Schedules)
            ┌─────────────────┼─────────────────┐
            ▼                 ▼                 ▼
       Local Data       Codex Engine      Media Toolchain
     SQLite · Files    CLI · Skills · MCP  FFmpeg · yt-dlp · Whisper
```

```text
OpenCreator/
├── apps/       # web (React UI), daemon (Fastify Runtime), desktop (Electron), harness
├── packages/   # config, protocol, skill-market, writing-templates
├── runtime/    # krillinai (embedded Go media & subtitle CLI/engine)
├── skills/     # Reusable KrillinAI video workflow Skills
├── template/   # Creation templates (image-generation, video-generation, cover-generator)
├── docs/       # Design docs, API references, runbooks, localization, and test reports
└── scripts/    # Build, packaging, and verification scripts
```

| Command | Purpose |
| --- | --- |
| `pnpm web:dev` | Start Web dev server (`http://127.0.0.1:19861/`) with on-demand local daemon |
| `pnpm desktop:dev` | Build dependencies and launch Electron Desktop in dev mode |
| `pnpm desktop:dist` | Build a Desktop installer for the current platform |
| `pnpm test` / `pnpm typecheck` / `pnpm build` | Run tests, TypeScript checks, and workspace builds |
| `pnpm e2e` | Run Web Playwright E2E tests |

See [CONTRIBUTING.md](./CONTRIBUTING.md#what-reviewers-check) for review and verification criteria, and the [Desktop release runbook](./docs/operations/opencreator-desktop-release-runbook.md) for signing, notarization, and release packaging.

## Documentation

- **Use OpenCreator:** [Quick Start](#quick-start) · [User guide and troubleshooting](./docs/opencreator-user-guide-and-troubleshooting.md)
- **Develop and extend:** [Contributing guide](./CONTRIBUTING.md) · [Code of Conduct](./CODE_OF_CONDUCT.md) · [Contributing a Skill](./docs/contributing/skills-contributing.md) · [Contributing a creation template](./docs/contributing/templates-contributing.md) · [Runtime API v1](./docs/runtime-api-for-ui-v1.md) · [Visual component guidelines](./docs/visual-component-guidelines.md)
- **Maintain and release:** [Codex-native Runtime design](./docs/2026-07-03-codex-native-agent-runtime-design.md) · [Desktop release runbook](./docs/operations/opencreator-desktop-release-runbook.md) · [Windows Desktop release guide](./docs/operations/opencreator-desktop-windows-release.md)

## Community

<p>GitHub users from <strong>at least 110 countries and regions</strong> have starred OpenCreator.</p>

<img src="./docs/images/star-coverage-map.svg" alt="World map highlighting countries and regions with OpenCreator GitHub Stars" width="760" />

### Contributors

Thanks to everyone who has taken part through code, documentation, feedback, issue reports, Skills, illustrations, and ideas. This README list is maintained separately from GitHub's automatically generated Contributors graph.

<div>
  <a href="https://github.com/maranello-o"><img src="./docs/images/contributors/maranello-o.svg" width="48" height="48" alt="maranello-o" /></a>
  <a href="https://github.com/wulien"><img src="./docs/images/contributors/wulien.svg" width="48" height="48" alt="wulien" /></a>
  <a href="https://github.com/puji4810"><img src="./docs/images/contributors/puji4810.svg" width="48" height="48" alt="puji4810" /></a>
  <a href="https://github.com/krillinai"><img src="./docs/images/contributors/krillinai.svg" width="48" height="48" alt="krillinai" /></a>
  <a href="https://github.com/PairZhu"><img src="./docs/images/contributors/pairzhu.svg" width="48" height="48" alt="PairZhu" /></a>
  <a href="https://github.com/Mijaelx"><img src="./docs/images/contributors/mijaelx.svg" width="48" height="48" alt="Mijaelx" /></a>
  <a href="https://github.com/OutisLi"><img src="./docs/images/contributors/outisli.svg" width="48" height="48" alt="OutisLi" /></a>
  <a href="https://github.com/yeager"><img src="./docs/images/contributors/yeager.svg" width="48" height="48" alt="yeager" /></a>
  <a href="https://github.com/catwithtudou"><img src="./docs/images/contributors/catwithtudou.svg" width="48" height="48" alt="catwithtudou" /></a>
  <a href="https://github.com/newdee"><img src="./docs/images/contributors/newdee.svg" width="48" height="48" alt="newdee" /></a>
  <a href="https://github.com/scwf"><img src="./docs/images/contributors/scwf.svg" width="48" height="48" alt="scwf" /></a>
  <a href="https://github.com/xiaheyuan"><img src="./docs/images/contributors/xiaheyuan.svg" width="48" height="48" alt="xiaheyuan" /></a>
  <a href="https://github.com/hbxugang"><img src="./docs/images/contributors/hbxugang.svg" width="48" height="48" alt="hbxugang" /></a>
  <a href="https://github.com/kapil971390"><img src="./docs/images/contributors/kapil971390.svg" width="48" height="48" alt="kapil971390" /></a>
  <a href="https://github.com/octo-patch"><img src="./docs/images/contributors/octo-patch.svg" width="48" height="48" alt="octo-patch" /></a>
  <a href="https://github.com/yuanjinghh"><img src="./docs/images/contributors/yuanjinghh.svg" width="48" height="48" alt="yuanjinghh" /></a>
  <a href="https://github.com/DLe-kb"><img src="./docs/images/contributors/dle-kb.svg" width="48" height="48" alt="DLe-kb" /></a>
  <a href="https://github.com/liupig"><img src="./docs/images/contributors/liupig.svg" width="48" height="48" alt="liupig" /></a>
  <a href="https://github.com/alextavares" title="alextavares"><img src="./docs/images/contributors/alextavares.svg" width="48" height="48" alt="alextavares" /></a>
  <a href="https://github.com/krillinai/OpenCreator/commit/a89cff0ac5d91540f03e361af50b286ee57691ae" title="卡皮巴拉"><img src="./docs/images/contributors/kapibala.svg" width="48" height="48" alt="卡皮巴拉" /></a>
  <a href="https://github.com/mifan100g" title="mifan100g (米饭二两)"><img src="./docs/images/contributors/mifan100g.svg" width="48" height="48" alt="mifan100g (米饭二两)" /></a>
  <a href="https://github.com/askalf"><img src="./docs/images/contributors/askalf.svg" width="48" height="48" alt="askalf" /></a>
  <a href="https://github.com/Yi-111-a"><img src="./docs/images/contributors/yi-111-a.svg" width="48" height="48" alt="Yi-111-a" /></a>
</div>

### Contributing

| Type | What to contribute | Where it lives | Ship size |
| --- | --- | --- | --- |
| Code | Bug fixes, creator workflows, shared features | `apps/web/`, `apps/daemon/` | One focused PR with tests |
| Skills | Reusable Agent workflows | [`skills/`](./skills/) | One folder with `SKILL.md` and optional references → [guide](./docs/contributing/skills-contributing.md) |
| Creation templates | Reusable image, video, or cover presets | [`template/`](./template/) | One folder with `template.json` plus assets → [guide](./docs/contributing/templates-contributing.md) |
| Illustration and design | Original illustrations, icons, or UI designs | An agreed asset location | One PR with previews, source files, and license |
| Third-party service integrations | AI or media provider support | Relevant Web or Daemon modules | One PR with error handling, credential safety, and tests |
| Documentation and translations | Docs improvements or new locales | `README.md`, `docs/`, `docs/<locale>/` | One PR |

See [CONTRIBUTING.md](./CONTRIBUTING.md) (available in English and 10 translations) for local setup, review criteria, and common rejection patterns. **Translation convention:** the root `README.md` is the canonical English document; maintained translations live at `docs/<locale>/README.md` and are added to the language switcher only once fully translated and synchronized.

## Star History

OpenCreator was formerly named KrillinAI. This chart covers the repository's full history across the rename.

[![OpenCreator Star History](https://api.star-history.com/svg?repos=krillinai/OpenCreator&type=date)](https://www.star-history.com/?type=date&repos=krillinai%2FOpenCreator)

## Related Projects

| Project | Role |
| --- | --- |
| [OpenAI Codex](https://github.com/openai/codex) | The Agent execution engine behind model access, reasoning, tool calls, sessions, Skills, and MCP integration. |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Inspects supported public media links, lists available formats, and downloads video or audio for creator workflows. |
| [FFmpeg](https://ffmpeg.org/) | FFmpeg and ffprobe handle media conversion, composition, frame extraction, and output validation. |
| [Whisper](https://github.com/openai/whisper), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [faster-whisper](https://github.com/SYSTRAN/faster-whisper), and [WhisperKit](https://github.com/argmaxinc/WhisperKit) | Cloud and platform-specific local speech-transcription options selected according to available Runtime capabilities. |
| [React](https://react.dev/) | The shared user interface foundation for the Web and Desktop experiences. |
| [Fastify](https://fastify.dev/) | The HTTP and API foundation of the local Runtime. |
| [Electron](https://www.electronjs.org/) | The Desktop host for native system capabilities, application lifecycle, and packaging. |
| [SQLite](https://www.sqlite.org/) | Local persistence for projects, conversations, Runs, schedules, memory, and other workspace data. |
| [Model Context Protocol](https://modelcontextprotocol.io/) | The open protocol used to connect external tools and services to the Agent workspace. |

---

<div align="center">

**OpenCreator · Create locally, work continuously.**

</div>
