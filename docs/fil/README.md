<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../images/OpenCreator_logo_vector_dark.svg" />
    <img src="../images/OpenCreator_logo_vector.svg" alt="OpenCreator" width="380" />
  </picture>
  <br />
  Open-source na AI workspace at Skills para sa mga creator
</h1>

<p>Pagsamahin ang mga biswal na setting, muling magagamit na Skills, at Agents para sa script, video, larawan, boses, pagsasalin, at pag-edit—lahat sa iisang workspace.</p>

<p><strong>Dating kilala ang OpenCreator bilang KrillinAI.</strong></p>

<a href="https://trendshift.io/repositories/13360" target="_blank"><img src="https://trendshift.io/api/badge/repositories/13360" alt="OpenCreator, dating KrillinAI: nangungunang repository ng araw sa Trendshift" width="250" height="55" /></a>

[English](../../README.md) | [简体中文](../zh/README.md) | [日本語](../ja/README.md) | [한국어](../ko/README.md) | [Bahasa Indonesia](../id/README.md) | [Español](../es/README.md) | [Français](../fr/README.md) | [Deutsch](../de/README.md) | [Português](../pt/README.md) | [Русский](../ru/README.md) | [العربية](../ar/README.md) | [ภาษาไทย](../th/README.md) | [Türkçe](../tr/README.md) | [हिन्दी](../hi/README.md) | [বাংলা](../bn/README.md) | [اردو](../ur/README.md) | [Tiếng Việt](../vi/README.md) | **Filipino**

[![GitHub Stars](https://badgen.net/github/stars/krillinai/OpenCreator?icon=github&label=Stars&color=EAB308)](https://github.com/krillinai/OpenCreator/stargazers)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Bilibili](https://img.shields.io/badge/dynamic/json?label=Bilibili&query=%24.data.follower&suffix=%E7%B2%89%E4%B8%9D&url=https%3A%2F%2Fapi.bilibili.com%2Fx%2Frelation%2Fstat%3Fvmid%3D242124650&logo=bilibili&color=00A1D6&labelColor=FE7398&logoColor=FFFFFF)](https://space.bilibili.com/242124650)
[![AtomGit G-Star](https://img.shields.io/badge/AtomGit-G--Star-DA203E?style=flat)](https://atomgit.com/krillinai/OpenCreator)
[![X](https://img.shields.io/badge/X-Follow-000000?logo=x&logoColor=white)](https://x.com/OpenCreatorHQ)
[![QQ Group](https://img.shields.io/badge/QQ-Join%20Group-12B7F5?logo=qq&logoColor=white)](https://qm.qq.com/q/kc2cNpQ42A)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white)](https://discord.gg/wnzKcJntQ)

<p>
  <a href="https://github.com/krillinai/OpenCreator/releases/latest"><img src="https://img.shields.io/badge/Download-Desktop%20App-111827?style=for-the-badge&logo=github&logoColor=white" height="32" alt="I-download ang Desktop App" /></a>
  &nbsp;
  <a href="https://www.open-creator.ai/"><img src="https://img.shields.io/badge/Without%20A%20Key%3F-Try%20Our%20Models-EA580C?style=for-the-badge" height="32" alt="Walang API Key? Subukan ang Aming mga Modelo" /></a>
</p>

[Pangkalahatang ideya](#overview) · [Mabilis na pagsisimula](#quick-start) · [Mga AI tool](#ai-creator-tools) · [Mga halimbawa](#examples) · [Mga modelo](#supported-ai-models) · [Skills at MCP](#skills-and-mcp) · [Pag-develop](#architecture-and-development) · [Dokumentasyon](#documentation) · [Komunidad](#community) · [Mga sponsor](#sponsors)

</div>

![Dashboard ng OpenCreator AI creator workspace para sa pagsasalin ng video, pagbuo ng video at larawan, at pag-download ng video](../images/opencreator-home-en.png)

<a id="sponsors"></a>

## Mga sponsor

> Mga bayad na sponsor na paglalagay. Ang Metaso at Swiftproxy ay mga bayad na sponsor ng OpenCreator.

### Video Generation API | Metaso

<a href="https://metaso.cn/minimax-h3/?s=opcre" target="_blank">
  <img src="../images/sponsors/metaso-logo.png" alt="Metaso — Video Generation API" width="280" />
</a>

- **MiniMax H3**: Paggawa ng video mula **¥0.01/segundo**, sinusuportahan ng 8,000 GPU — **768P mula ¥0.01/segundo**, **1080P mula ¥0.016/segundo**. Gumawa nang diretso ng video na hanggang 30 segundo gamit ang OpenAI-compatible API at ComfyUI support—mas mura kaysa sa lokal na deployment.
- **HappyWan**: Limitadong oras na diskwento — **42% diskwento**!

[Magrehistro gamit ang eksklusibong link](https://metaso.cn/minimax-h3/?s=opcre) para sa bonus na credit at eksklusibong diskwento.

---

### Swiftproxy

<a href="https://www.swiftproxy.net/?ref=opencreator" target="_blank">
  <img src="../images/sponsors/swiftproxy-banner.png" alt="Swiftproxy" width="640" />
</a>

**[Swiftproxy](https://www.swiftproxy.net/?ref=opencreator)** nag-aalok ng rotating at static residential proxies sa mahigit 220 lokasyon, na tumutulong sa mga creator na mag-access ng global content, mag-download ng media, at mag-manage ng mga online workflow ayon sa rehiyon. Mag-enjoy ng flexible na geo-targeting, non-expiring traffic, at libreng testing.

<a id="overview"></a>

## Pangkalahatang ideya

Ang OpenCreator ay isang local-first at open-source na AI creator studio na binuo sa **Codex CLI**. Pinagsasama nito ang mga biswal na tool at awtonomong Agent workflow para sa **AI video translation**, **bilingguwal na subtitle**, **AI dubbing**, **pag-download ng video**, **pagbuo ng video at larawan gamit ang AI**, **text-to-speech**, muling magagamit na **Skills**, at mga integrasyong **Model Context Protocol (MCP)**—lahat sa iisang shared **React Web** at **Electron Desktop** app.

- **Codex-Native Agent at MCP**: Muling ginagamit ang Codex CLI agent loop, reasoning, tool calls, lokal na `SKILL.md` Skills, at Codex-native MCP.
- **Desktop App na Handang Gamitin**: Kasama na ang Codex CLI para sa macOS at Windows; magsimula sa **Sign-in mode** (**100** libreng trial credit, hindi kailangan ng API key) o **Local mode** (ChatGPT sign-in, Codex API key, o OpenAI-compatible providers).
- **Mga Biswal na Tool + Pag-uusap sa Agent**: Magtrabaho sa nakalaang creator workspace o gamit ang natural na wika sa iisang naka-sync na workflow state na may hindi mapanirang version history.
- **Multimodal na Paglikha at Mga Template**: Pagsasalin ng video, pag-edit ng subtitle, pag-download ng video, pagbuo ng video/larawan/pabalat, voiceover, clipping, transcription, at mga piling prompt template.
- **Local-First na Privacy**: Lokal na nananatili bilang default ang mga proyekto, media output, credential, at nilinis na log (tingnan ang [Gabay ng User](../opencreator-user-guide-and-troubleshooting.md) para sa backup at storage).
- **43 Wika ng Interface at Suporta sa RTL**: Awtomatikong pagtukoy sa wika ng system at RTL layout para sa Arabic, Persian, Urdu, at Hebrew.

<a id="quick-start"></a>

## Mabilis na pagsisimula

### I-download ang Desktop App

I-download ang installer para sa macOS (Apple Silicon / Intel) o Windows x64 mula sa [pinakabagong OpenCreator release](https://github.com/krillinai/OpenCreator/releases/latest). Hindi kailangan ang Node.js o pnpm—kasama na ang Codex CLI at kusang nagsisimula ang lokal na Runtime.

- **Sign-in mode (Hindi kailangan ng API Key)**: Mag-sign in sa `https://www.open-creator.ai/device` upang makuha ang **100 libreng trial credit** at magamit agad ang opisyal na cloud models.
- **Local mode (BYOK / Lokal na Codex)**: Ginagamit muli ang kasalukuyang lokal na ChatGPT sign-in o Codex API key, o kumokonekta sa anumang OpenAI-compatible provider sa **Settings → AI Services** (kasama ang native Edge TTS na walang key).

![Screen ng setup ng OpenCreator Desktop para ikonekta ang lokal na Codex o OpenAI-compatible AI model providers](../images/product/opencreator-codex-setup.png)

Kailangan ng tulong? Tingnan ang [gabay ng user at pag-aayos ng problema](../opencreator-user-guide-and-troubleshooting.md).

### Patakbuhin mula sa Source

Kailangan ang **Node.js 22+**, **pnpm 9.15.0**, at **Codex CLI** sa `PATH`:

```bash
git clone https://github.com/krillinai/OpenCreator.git
cd OpenCreator
corepack enable
pnpm install
pnpm web:dev
```

Buksan ang `http://127.0.0.1:19861/`. Gamitin ang `pnpm web:restart` para sa malinis na restart habang pinananatili ang lokal na datos, o `pnpm desktop:dev` upang patakbuhin ang Electron Desktop app sa development mode.

<a id="ai-creator-tools"></a>

## Mga AI Tool para sa Creator

Nakadepende ang mga magagamit na modelo sa access ng iyong OpenCreator account, lokal na Codex setup, o configuration sa **Settings → AI Services**.

| Kategorya | Workspace | Mga kakayahan |
| --- | --- | --- |
| Video | **Pagsasalin ng video** | Pagsasalin ng lokal/pampublikong video o SRT lamang; Whisper / FunASR transcription; LLM subtitle alignment at pagsasalin sa **123 pinagmulang wika at 124 target na opsyon (kasama ang Pinyin)**; bilingguwal na subtitle, waveform subtitle editor, AI dubbing o sariling voice sample, at pahalang / 9:16 patayong export. |
| Video | **Video Downloader** | Suriin at i-download ang indibidwal na pampublikong video mula sa 10 platform (YouTube, Bilibili, X / Twitter, TikTok, Instagram, Douyin, Facebook, Xiaohongshu, Pinterest, Reddit) gamit ang `yt-dlp`; mag-export ng MP4 video, MP3 audio, o platform SRT subtitle. Maaaring kailanganin ng cookie sa ilang source. |
| Video | **Pagbuo ng video** | Text-to-video at image-to-video gamit ang Seedance, Kling, o Veo mula sa prompt at reference media; i-preview, buuing muli, at i-download ang bawat bersyon. |
| Video | **Mga video clip** | AI highlight detection at auto-clipping upang gawing maiikling clip na madaling ibahagi ang mahahabang video. |
| Video / Audio | **Transcription** | Speech-to-text transcription ng video at audio na may malinis na teksto at nada-download na SRT subtitle export. |
| Larawan | **Pagbuo ng larawan** | Text-to-image at reference generation gamit ang GPT Image, Seedream, Kling Image, o Gemini; itakda ang aspect ratio, resolution, at bilang. |
| Larawan | **Cover Generator** | Pagbuo ng video thumbnail at pabalat mula sa style preset o sariling prompt na may multilingual na kontrol sa pamagat. |
| Audio | **Text to Speech** | AI voiceover na may mapipiling boses, bilis, at emosyon, kasama ang native Edge TTS na walang kailangang key. |
| Teksto | **Script ng maikling video** | Nahating script na handang kunan ayon sa platform, audience, tagal, at tono; i-edit, kopyahin, o i-download. |

- **123 pinagmulang wika at 124 target na opsyon (kasama ang Pinyin na output)**: Maghanap ayon sa katutubong pangalan, Ingles, Tsino, o code ng wika. Nakadepende sa napiling modelo ang saklaw ng ASR at dubbing.
- **Pagsasalin ng SRT lang at waveform subtitle editor**: Isalin ang SRT nang walang source video, o ayusin ang oras, hatiin/pagsamahin ang linya, maghanap/magpalit, at i-preview ang estilo sa timeline na kasabay ng playback.
- **Kasamang fallback font at RTL**: Maaasahang rendering ng subtitle para sa komplikadong script at kanan-pakaliwang wika, na may live na bilang ng natapos/kabuuan kapag available.

## Mga template para sa paglikha

Mag-browse ng muling magagamit na AI prompt template para sa pagbuo ng larawan, video, at pabalat mula sa OpenCreator at mga independiyenteng creator (may kredito sa gumawa at link sa sanggunian). I-preview ang halimbawang output, prompt, at setting, saka i-click ang **Use this template** upang i-customize ito.

![Detalye ng template ng larawan na may halimbawang resulta, setting, at prompt](../images/product/creation-templates-detail-apex-summit-en.png)

<a id="examples"></a>

## Mga halimbawa

### Pagsasalin ng video

Nagawa noong KrillinAI pa ang pangalan ng OpenCreator, ang alignment result sa ibaba ay nabuo mula sa 46-minutong lokal na video sa isang pagtakbo nang walang manu-manong pag-edit—kumpletong saklaw, walang nagsasapawang linya, at natural na paghahati.

![Halimbawa ng subtitle alignment ng OpenCreator](../images/examples/krillinai-subtitle-alignment.png)

<table width="100%">
<tr>
<td width="33%">

#### Pagsasalin ng subtitle

https://github.com/user-attachments/assets/bba1ac0a-fe6b-4947-b58d-ba99306d0339

</td>
<td width="33%">

#### Dubbing

https://github.com/user-attachments/assets/0b32fad3-c3ad-4b6a-abf0-0865f0dd2385

</td>
<td width="33%">

#### Patayong mode

https://github.com/user-attachments/assets/c2c7b528-0ef8-4ba9-b8ac-f9f92f6d4e71

</td>
</tr>
</table>

> Ginawa ang mga video at larawan ng subtitle alignment noong KrillinAI pa ang pangalan ng OpenCreator.

#### Editor ng subtitle

Magkatabing source at isinaling subtitle na may naka-sync na video preview, waveform timeline, at nako-customize na estilo ng subtitle.

![Editor ng subtitle ng OpenCreator](../images/examples/video-translation-subtitle-editor-en.png)

### Video Downloader

Suriin ang pampublikong video link mula sa 10 platform, ihambing ang format, at i-download ang MP4, MP3, o SRT subtitle diretso sa iyong proyekto. Nag-iiba ang availability ayon sa video at rehiyon; maaaring kailanganin ng platform cookie sa ilang source.

<table align="center">
  <tr>
    <td align="center" width="48"><img src="../images/platforms/youtube.png" alt="YouTube" width="24" height="24" /><br /><small><small>YouTube</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/bilibili.png" alt="Bilibili" width="24" height="24" /><br /><small><small>Bilibili</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/x.png" alt="X" width="24" height="24" /><br /><small><small>X</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/tiktok.png" alt="TikTok" width="24" height="24" /><br /><small><small>TikTok</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/instagram.png" alt="Instagram" width="24" height="24" /><br /><small><small>Instagram</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/douyin.png" alt="Douyin" width="24" height="24" /><br /><small><small>Douyin</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/facebook.png" alt="Facebook" width="24" height="24" /><br /><small><small>Facebook</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/xiaohongshu.png" alt="Xiaohongshu" width="24" height="24" /><br /><small><small>Xiaohongshu</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/pinterest.png" alt="Pinterest" width="24" height="24" /><br /><small><small>Pinterest</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/reddit.png" alt="Reddit" width="24" height="24" /><br /><small><small>Reddit</small></small></td>
  </tr>
</table>

![Pagpili ng format sa OpenCreator Video Downloader](../images/examples/video-downloader-formats-and-subtitles-en.png)

### Pagbuo ng video

Gumawa ng AI video mula sa text prompt o reference image gamit ang Seedance, na may kontrol sa aspect ratio, resolution, at tagal at may bersyong preview at download.

![Pagbuo ng video sa OpenCreator gamit ang Seedance](../images/examples/video-generation-seedance-en.png)

<a id="supported-ai-models"></a>

## Mga sinusuportahang AI model

Kumonekta sa pamamagitan ng **Opisyal na Serbisyo ng OpenCreator** (walang kailangang API key), **katalogo ng Codex CLI / OpenAI-compatible providers**, o **Settings → AI Services** (BYOK). Nakadepende ang mga halimbawa sa ibaba sa credential, access ng account, at platform.

### Mga language model

<table>
<tr>
<td align="center" width="20%"><img src="../images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>GPT</strong></td>
<td align="center" width="20%"><img src="../images/models/deepseek.png" alt="DeepSeek" width="40" height="40" /><br /><strong>DeepSeek</strong></td>
<td align="center" width="20%"><img src="https://github.com/QwenLM.png?size=80" alt="Qwen" width="40" height="40" /><br /><strong>Qwen</strong></td>
<td align="center" width="20%"><img src="https://github.com/MoonshotAI.png?size=80" alt="Kimi" width="40" height="40" /><br /><strong>Kimi</strong></td>
<td align="center" width="20%"><img src="https://github.com/zai-org.png?size=80" alt="Z.ai" width="40" height="40" /><br /><strong>GLM</strong></td>
</tr>
<tr>
<td align="center" width="20%"><img src="https://github.com/xai-org.png?size=80" alt="xAI" width="40" height="40" /><br /><strong>Grok</strong></td>
<td align="center" width="20%"><img src="../images/models/doubao.svg" alt="Doubao" width="40" height="40" /><br /><strong>Doubao</strong></td>
<td align="center" width="20%"><img src="../images/models/ernie.png" alt="ERNIE" width="40" height="40" /><br /><strong>ERNIE</strong></td>
<td align="center" width="20%"><img src="https://github.com/Tencent-Hunyuan.png?size=80" alt="Tencent Hunyuan" width="40" height="40" /><br /><strong>Hunyuan</strong></td>
<td align="center" width="20%"><img src="https://github.com/MiniMax-AI.png?size=80" alt="MiniMax" width="40" height="40" /><br /><strong>MiniMax</strong></td>
</tr>
</table>

### Larawan

<table>
<tr>
<td align="center" width="25%"><img src="../images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>GPT Image</strong></td>
<td align="center" width="25%"><img src="../images/models/jimeng.png" alt="Jimeng" width="40" height="40" /><br /><strong>Seedream 4.0</strong><br />Jimeng</td>
<td align="center" width="25%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1</strong><br />Kling Image</td>
<td align="center" width="25%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Nano Banana</strong><br />Gemini 2.5 Flash Image</td>
</tr>
</table>

### Video

<table>
<tr>
<td align="center" width="33%"><img src="../images/models/seedance.png" alt="Seedance" width="40" height="40" /><br /><strong>Seedance 2.5</strong></td>
<td align="center" width="33%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1 Master</strong></td>
<td align="center" width="33%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Veo 3.1</strong></td>
</tr>
</table>

### Boses at transcription

<table>
<tr>
<td align="center" width="16%"><img src="../images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>Whisper</strong></td>
<td align="center" width="16%"><img src="../images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>OpenAI TTS</strong></td>
<td align="center" width="16%"><img src="https://github.com/MiniMax-AI.png?size=80" alt="MiniMax" width="40" height="40" /><br /><strong>MiniMax</strong></td>
<td align="center" width="16%"><img src="https://github.com/microsoft.png?size=80" alt="Microsoft" width="40" height="40" /><br /><strong>Edge TTS</strong></td>
<td align="center" width="16%"><img src="https://github.com/aliyun.png?size=80" alt="Alibaba Cloud" width="40" height="40" /><br /><strong>Aliyun Speech</strong></td>
<td align="center" width="16%"><img src="https://github.com/volcengine.png?size=80" alt="Volcengine" width="40" height="40" /><br /><strong>Volcengine Speech</strong></td>
</tr>
</table>

Sinusuportahan din ng lokal na transcription ang faster-whisper, WhisperKit, whisper.cpp, at FunASR kung magagamit.

<a id="skills-and-mcp"></a>

## Skills at MCP

Naglalaman ang direktoryong [`skills/`](../../skills/) ng muling magagamit na tagubilin para sa mga Agent na nagpapatakbo ng naka-embed na KrillinAI CLI:

| Skill | Mga kakayahan |
| --- | --- |
| [KrillinAI CLI](../../skills/krillinai-cli/SKILL.md) | Pumili ng command, suriin ang configuration, at basahin ang progreso, manifest, output, at error |
| [Subtitle](../../skills/krillinai-subtitle/SKILL.md) | Mag-download ng platform caption o mag-transcribe ng media, magsalin ng subtitle, at gumawa ng bilingguwal o maikling patayong subtitle |
| [TTS](../../skills/krillinai-tts/SKILL.md) | Gumawa ng dubbing sa target na wika mula sa subtitle at opsyonal na gumawa ng dubbed video |
| [Pahalang na Render](../../skills/krillinai-render-horizontal/SKILL.md) | Mag-render ng pahalang na video na may bilingguwal na subtitle o dubbed audio at target-language subtitle |
| [Patayong Render](../../skills/krillinai-render-vertical/SKILL.md) | Bumuo ng patayong video na may pamagat, bilingguwal na subtitle, o dubbing |
| [Pabalat](../../skills/krillinai-cover/SKILL.md) | Gumawa ng cover image mula sa kumpletong text prompt at i-save ang larawan at huling prompt |
| [Plano ng Pipeline](../../skills/krillinai-pipeline/SKILL.md) | Patunayan ang multi-stage output plan sa dry-run mode; isagawa ang aktuwal na trabaho gamit ang indibidwal na stage Skills |

- **Custom na `SKILL.md` Skills**: I-browse ang Skill marketplace at tawagin ang anumang naka-install na lokal na Skill mula sa composer gamit ang `/` o add menu.
- **Codex-Native MCP**: Ikonekta ang panlabas na tool gamit ang karaniwang Codex MCP command at configuration sa halip na hiwalay na engine.
- **Mga Proyekto at Naka-iskedyul na Gawain**: Ayusin ang usapan sa Agent ayon sa proyekto, i-queue o ihinto ang background Runs, suriin ang pag-apruba sa Timeline, at patakbuhin ang paulit-ulit na gawain sa nakalaang thread.

<a id="architecture-and-development"></a>

## Arkitektura at pag-develop

```text
Browser Access  /  Desktop Host (Shared Web build + Electron)
                              │
                              ▼
       Karanasan ng Creator (apps/web · React · Vite)
                              │
      Core ng Pakikipagtulungan (Shared state · Mga bersyon)
                              │  Runtime API + SSE
      Lokal na Runtime (apps/daemon · Fastify · Iskedyul)
            ┌─────────────────┼─────────────────┐
            ▼                 ▼                 ▼
     Lokal na Datos      Codex Engine     Media Toolchain
     SQLite · Files   CLI · Skills · MCP  FFmpeg · yt-dlp · Whisper
```

```text
OpenCreator/
├── apps/       # web (React UI), daemon (Fastify Runtime), desktop (Electron), harness
├── packages/   # config, protocol, skill-market, writing-templates
├── runtime/    # krillinai (naka-embed na Go media & subtitle CLI/engine)
├── skills/     # Muling magagamit na KrillinAI video workflow Skills
├── template/   # Mga template (image-generation, video-generation, cover-generator)
├── docs/       # Mga design doc, API reference, runbook, localization, at ulat ng pagsubok
└── scripts/    # Mga script sa build, packaging, at beripikasyon
```

| Command | Layunin |
| --- | --- |
| `pnpm web:dev` | Simulan ang Web dev server (`http://127.0.0.1:19861/`) kasama ang on-demand na lokal na daemon |
| `pnpm desktop:dev` | I-build ang dependency at simulan ang Electron Desktop sa dev mode |
| `pnpm desktop:dist` | Gumawa ng Desktop installer para sa kasalukuyang platform |
| `pnpm test` / `pnpm typecheck` / `pnpm build` | Patakbuhin ang tests, TypeScript checks, at workspace builds |
| `pnpm e2e` | Patakbuhin ang Web Playwright E2E tests |

Tingnan ang [CONTRIBUTING.md](../../CONTRIBUTING.md#what-reviewers-check) para sa pamantayan ng pagsusuri at beripikasyon, at ang [Desktop release runbook](../operations/opencreator-desktop-release-runbook.md) para sa signing, notarization, at release packaging.

<a id="documentation"></a>

## Dokumentasyon

- **Gamitin ang OpenCreator:** [Mabilis na pagsisimula](#quick-start) · [Gabay ng user at pag-aayos ng problema](../opencreator-user-guide-and-troubleshooting.md)
- **Pag-develop at pagpapalawak:** [Gabay sa kontribusyon](../../CONTRIBUTING.md) · [Alituntunin sa asal](../../CODE_OF_CONDUCT.md) · [Pag-ambag ng Skill](../contributing/skills-contributing.md) · [Pag-ambag ng template](../contributing/templates-contributing.md) · [Runtime API v1](../runtime-api-for-ui-v1.md) · [Gabay sa UI component](../visual-component-guidelines.md)
- **Pagpapanatili at release:** [Disenyo ng Codex-native Runtime](../2026-07-03-codex-native-agent-runtime-design.md) · [Desktop release runbook](../operations/opencreator-desktop-release-runbook.md) · [Gabay sa Windows Desktop release](../operations/opencreator-desktop-windows-release.md)

<a id="community"></a>

## Komunidad

<p>May GitHub user mula sa <strong>hindi bababa sa 110 bansa at rehiyon</strong> na nag-star sa OpenCreator.</p>

<img src="../images/star-coverage-map.svg" alt="Mapa ng mga bansa at rehiyon na may nag-star sa OpenCreator sa GitHub" width="760" />

### Mga nag-ambag

Salamat sa lahat ng nag-ambag ng code, dokumentasyon, puna, ulat ng problema, Skills, ilustrasyon, at ideya. Hiwalay na pinananatili ang listahang ito sa awtomatikong Contributors graph ng GitHub.

<div>
  <a href="https://github.com/maranello-o"><img src="../images/contributors/maranello-o.svg" width="48" height="48" alt="maranello-o" /></a>
  <a href="https://github.com/wulien"><img src="../images/contributors/wulien.svg" width="48" height="48" alt="wulien" /></a>
  <a href="https://github.com/puji4810"><img src="../images/contributors/puji4810.svg" width="48" height="48" alt="puji4810" /></a>
  <a href="https://github.com/krillinai"><img src="../images/contributors/krillinai.svg" width="48" height="48" alt="krillinai" /></a>
  <a href="https://github.com/PairZhu"><img src="../images/contributors/pairzhu.svg" width="48" height="48" alt="PairZhu" /></a>
  <a href="https://github.com/Mijaelx"><img src="../images/contributors/mijaelx.svg" width="48" height="48" alt="Mijaelx" /></a>
  <a href="https://github.com/OutisLi"><img src="../images/contributors/outisli.svg" width="48" height="48" alt="OutisLi" /></a>
  <a href="https://github.com/yeager"><img src="../images/contributors/yeager.svg" width="48" height="48" alt="yeager" /></a>
  <a href="https://github.com/catwithtudou"><img src="../images/contributors/catwithtudou.svg" width="48" height="48" alt="catwithtudou" /></a>
  <a href="https://github.com/newdee"><img src="../images/contributors/newdee.svg" width="48" height="48" alt="newdee" /></a>
  <a href="https://github.com/scwf"><img src="../images/contributors/scwf.svg" width="48" height="48" alt="scwf" /></a>
  <a href="https://github.com/xiaheyuan"><img src="../images/contributors/xiaheyuan.svg" width="48" height="48" alt="xiaheyuan" /></a>
  <a href="https://github.com/hbxugang"><img src="../images/contributors/hbxugang.svg" width="48" height="48" alt="hbxugang" /></a>
  <a href="https://github.com/kapil971390"><img src="../images/contributors/kapil971390.svg" width="48" height="48" alt="kapil971390" /></a>
  <a href="https://github.com/octo-patch"><img src="../images/contributors/octo-patch.svg" width="48" height="48" alt="octo-patch" /></a>
  <a href="https://github.com/yuanjinghh"><img src="../images/contributors/yuanjinghh.svg" width="48" height="48" alt="yuanjinghh" /></a>
  <a href="https://github.com/DLe-kb"><img src="../images/contributors/dle-kb.svg" width="48" height="48" alt="DLe-kb" /></a>
  <a href="https://github.com/liupig"><img src="../images/contributors/liupig.svg" width="48" height="48" alt="liupig" /></a>
  <a href="https://github.com/alextavares" title="alextavares"><img src="../images/contributors/alextavares.svg" width="48" height="48" alt="alextavares" /></a>
  <a href="https://github.com/krillinai/OpenCreator/commit/a89cff0ac5d91540f03e361af50b286ee57691ae" title="卡皮巴拉"><img src="../images/contributors/kapibala.svg" width="48" height="48" alt="卡皮巴拉" /></a>
  <a href="https://github.com/mifan100g" title="mifan100g (米饭二两)"><img src="../images/contributors/mifan100g.svg" width="48" height="48" alt="mifan100g (米饭二两)" /></a>
  <a href="https://github.com/askalf"><img src="../images/contributors/askalf.svg" width="48" height="48" alt="askalf" /></a>
  <a href="https://github.com/Yi-111-a"><img src="../images/contributors/yi-111-a.svg" width="48" height="48" alt="Yi-111-a" /></a>
</div>

### Pag-ambag

| Uri | Maiaambag | Lokasyon | Laki ng PR |
| --- | --- | --- | --- |
| Code | Pag-aayos ng bug, creator workflow, shared feature | `apps/web/`, `apps/daemon/` | Isang nakatuong PR na may tests |
| Skills | Muling magagamit na Agent workflow | [`skills/`](../../skills/) | Isang folder na may `SKILL.md` at opsyonal na sanggunian → [gabay](../contributing/skills-contributing.md) |
| Mga template | Muling magagamit na preset ng larawan, video, o pabalat | [`template/`](../../template/) | Isang folder na may `template.json` at asset → [gabay](../contributing/templates-contributing.md) |
| Ilustrasyon at disenyo | Orihinal na ilustrasyon, icon, o UI design | Napagkasunduang lokasyon ng asset | Isang PR na may preview, source file, at lisensya |
| Third-party service integration | Suporta sa AI o media provider | Kaugnay na Web o Daemon module | Isang PR na may error handling, ligtas na credential, at tests |
| Dokumentasyon at pagsasalin | Pagpapahusay ng dokumento o bagong wika | `README.md`, `docs/`, `docs/<locale>/` | Isang PR |

Tingnan ang [CONTRIBUTING.md](../../CONTRIBUTING.md) (available sa English at 10 salin) para sa lokal na setup, review criteria, at karaniwang dahilan ng pagtanggi. **Patakaran sa pagsasalin:** ang root na `README.md` ang kanonikong dokumento sa English; nasa `docs/<locale>/README.md` ang pinananatiling salin at idinaragdag lamang sa language switcher kapag kumpleto na ang salin at naka-sync.

## Kasaysayan ng star

Dating KrillinAI ang OpenCreator. Saklaw ng chart ang buong kasaysayan ng repository bago at pagkatapos ng pagpapalit ng pangalan.

[![Kasaysayan ng star ng OpenCreator](https://api.star-history.com/svg?repos=krillinai/OpenCreator&type=date)](https://www.star-history.com/?type=date&repos=krillinai%2FOpenCreator)

## Mga kaugnay na proyekto

| Proyekto | Tungkulin |
| --- | --- |
| [OpenAI Codex](https://github.com/openai/codex) | Ang Agent execution engine sa likod ng access sa modelo, reasoning, tool call, session, Skills, at MCP integration. |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Sinusuri ang sinusuportahang pampublikong media link, inililista ang format, at nagda-download ng video o audio para sa creator workflow. |
| [FFmpeg](https://ffmpeg.org/) | Pinamamahalaan ng FFmpeg at ffprobe ang media conversion, komposisyon, pagkuha ng frame, at pagpapatunay ng output. |
| [Whisper](https://github.com/openai/whisper), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [faster-whisper](https://github.com/SYSTRAN/faster-whisper) at [WhisperKit](https://github.com/argmaxinc/WhisperKit) | Cloud at platform-specific na lokal na speech transcription na pinipili ayon sa kakayahan ng Runtime. |
| [React](https://react.dev/) | Ang pundasyon ng iisang user interface para sa Web at Desktop. |
| [Fastify](https://fastify.dev/) | Ang pundasyon ng HTTP at API ng lokal na Runtime. |
| [Electron](https://www.electronjs.org/) | Ang Desktop host para sa native system capability, lifecycle ng app, at packaging. |
| [SQLite](https://www.sqlite.org/) | Lokal na imbakan para sa proyekto, usapan, Runs, iskedyul, memorya, at iba pang datos ng workspace. |
| [Model Context Protocol](https://modelcontextprotocol.io/) | Ang bukas na protocol na ginagamit upang ikonekta ang panlabas na tool at serbisyo sa Agent workspace. |

---

<div align="center">

**OpenCreator · Lumikha nang lokal, magtrabaho nang tuloy-tuloy.**

</div>
