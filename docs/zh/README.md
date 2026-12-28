<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../images/OpenCreator_logo_vector_dark.svg" />
    <img src="../images/OpenCreator_logo_vector.svg" alt="OpenCreator" width="380" />
  </picture>
  <br />
  面向创作者的开源 AI 工作台与 Skills
</h1>

<p>将可视化创作工具、可复用 Skills 与 Agent 融合在一个工作空间内，完成脚本、视频、图像、语音、翻译与剪辑。</p>

<p><strong>OpenCreator 原名 KrillinAI。</strong></p>

<a href="https://trendshift.io/repositories/13360" target="_blank"><img src="https://trendshift.io/api/badge/repositories/13360" alt="OpenCreator（原 KrillinAI）：Trendshift 单日排名第一仓库" width="250" height="55" /></a>

[English](../../README.md) | **简体中文** | [日本語](../ja/README.md) | [한국어](../ko/README.md) | [Bahasa Indonesia](../id/README.md) | [Español](../es/README.md) | [Français](../fr/README.md) | [Deutsch](../de/README.md) | [Português](../pt/README.md) | [Русский](../ru/README.md) | [العربية](../ar/README.md) | [ภาษาไทย](../th/README.md) | [Türkçe](../tr/README.md) | [हिन्दी](../hi/README.md) | [বাংলা](../bn/README.md) | [اردو](../ur/README.md) | [Tiếng Việt](../vi/README.md) | [Filipino](../fil/README.md)

[![GitHub Stars](https://badgen.net/github/stars/krillinai/OpenCreator?icon=github&label=Stars&color=EAB308)](https://github.com/krillinai/OpenCreator/stargazers)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Bilibili](https://img.shields.io/badge/dynamic/json?label=Bilibili&query=%24.data.follower&suffix=%E7%B2%89%E4%B8%9D&url=https%3A%2F%2Fapi.bilibili.com%2Fx%2Frelation%2Fstat%3Fvmid%3D242124650&logo=bilibili&color=00A1D6&labelColor=FE7398&logoColor=FFFFFF)](https://space.bilibili.com/242124650)
[![AtomGit G-Star](https://img.shields.io/badge/AtomGit-G--Star-DA203E?style=flat)](https://atomgit.com/krillinai/OpenCreator)
[![X](https://img.shields.io/badge/X-Follow-000000?logo=x&logoColor=white)](https://x.com/OpenCreatorHQ)
[![QQ Group](https://img.shields.io/badge/QQ-Join%20Group-12B7F5?logo=qq&logoColor=white)](https://qm.qq.com/q/kc2cNpQ42A)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white)](https://discord.gg/wnzKcJntQ)

<p>
  <a href="https://github.com/krillinai/OpenCreator/releases/latest"><img src="https://img.shields.io/badge/Download-Desktop%20App-111827?style=for-the-badge&logo=github&logoColor=white" height="32" alt="下载桌面版" /></a>
  &nbsp;
  <a href="https://www.open-creator.ai/"><img src="https://img.shields.io/badge/Without%20A%20Key%3F-Try%20Our%20Models-EA580C?style=for-the-badge" height="32" alt="免配 Key？试用官方模型" /></a>
</p>

[介绍](#项目介绍) · [快速开始](#快速开始) · [AI 创作工具](#ai-创作工具) · [案例](#案例展示) · [支持模型](#支持的-ai-模型) · [Skills 与 MCP](#skills-与-mcp) · [架构与开发](#系统架构与开发) · [文档](#文档) · [社区](#社区) · [赞助商](#赞助商)

</div>

![OpenCreator 开源 AI 创作工作台：集成视频翻译、视频生成、图像生成与视频下载](../images/opencreator-home-en.png)

## 赞助商

> 以下为付费赞助位。秘塔科技与 Swiftproxy 是 OpenCreator 的付费赞助商。

### 视频生成 API｜秘塔科技

<a href="https://metaso.cn/minimax-h3/?s=opcre" target="_blank">
  <img src="../images/sponsors/metaso-logo.png" alt="Metaso — Video Generation API" width="280" />
</a>

- **【MiniMax H3】** 视频生成 1 分钱一秒，配备 8,000 张 GPU 支撑服务：**768P 低至 0.01 元/秒**，**1080P 低至 0.016 元/秒**。支持直出 30 秒视频、API 兼容 OpenAI 协议与 ComfyUI，比本地部署还便宜。
- **【HappyWan】** 限时折扣：**5.8 折**！

通过 [专属链接注册](https://metaso.cn/minimax-h3/?s=opcre)，即可享受赠送额度及专属优惠。

---

### Swiftproxy

<a href="https://www.swiftproxy.net/?ref=opencreator" target="_blank">
  <img src="../images/sponsors/swiftproxy-banner.png" alt="Swiftproxy" width="640" />
</a>

**[Swiftproxy](https://www.swiftproxy.net/?ref=opencreator)** 在 220 多个地区提供动态和静态住宅代理，帮助创作者访问全球内容、下载媒体并处理具有区域限制的在线工作流。支持灵活的地域定向、永不过期的流量，并可免费测试。

## 项目介绍

OpenCreator 是基于 **Codex CLI** 的本地优先开源 AI 创作工作台，将可视化工具与自主 Agent 工作流融为一体，覆盖 **AI 视频翻译**、**双语字幕**、**AI 配音**、**视频下载**、**AI 视频生成**、**AI 图像生成**、**文本转语音**、可复用 **Skills** 与 **Model Context Protocol (MCP)** 集成，通过统一的 **React Web** 与 **Electron Desktop** 应用交付。

- **Codex 原生 Agent 与 MCP**：直接复用 Codex CLI 的 Agent loop、推理、工具调用、本地 `SKILL.md` Skills 与 Codex 原生 MCP。
- **桌面端开箱即用**：macOS 与 Windows 内置 Codex CLI；支持**登录模式**（送 **100 免费试用积分**，免配 API Key）与**本地模式**（ChatGPT 登录态、Codex API Key 或 OpenAI 兼容服务商）。
- **可视化工具 + Agent 对话**：同一套状态机驱动可视化工作台与自然语言对话，步骤与进度实时同步，每次修订生成独立版本。
- **多模态创作与精选模板**：涵盖视频翻译、字幕编辑、视频下载、AI 视频/图像/封面生成、配音、切片、转录及可复用提示词模板。
- **本地优先与隐私保护**：项目、媒体产物、凭据与脱敏日志默认留在本机（备份与存储说明详见[用户指南](../opencreator-user-guide-and-troubleshooting.md)）。
- **43 种界面语言与 RTL 布局**：自动识别系统语言，支持阿拉伯语、波斯语、乌尔都语和希伯来语从右到左排版。

## 快速开始

### 下载桌面版

从 [最新版本](https://github.com/krillinai/OpenCreator/releases/latest)下载 macOS（Apple Silicon / Intel）或 Windows x64 安装包。无需安装 Node.js 或 pnpm，内置 Codex CLI 并自动拉起本地 Runtime。

- **登录模式（免配 API Key）**：在浏览器打开 `https://www.open-creator.ai/device` 登录即可领取 **100 免费试用积分**，直接使用官方云端模型。
- **本地模式（自带 Key / 复用本机 Codex）**：自动复用本机 ChatGPT 登录态或 Codex API Key，也可在 **设置 → AI 服务** 中连接任意 OpenAI 兼容服务商（内置免 Key 原生 Edge TTS）。

![OpenCreator 桌面端模型服务配置界面：支持连接本机 Codex 或 OpenAI 兼容服务商](../images/product/opencreator-codex-setup.png)

遇到问题？请参阅[用户指南与故障排查](../opencreator-user-guide-and-troubleshooting.md)。

### 从源码启动

需要 **Node.js 22+**、**pnpm 9.15.0** 及终端可用的 **Codex CLI**：

```bash
git clone https://github.com/krillinai/OpenCreator.git
cd OpenCreator
corepack enable
pnpm install
pnpm web:dev
```

打开 `http://127.0.0.1:19861/`。使用 `pnpm web:restart` 可在保留本地数据的前提下重启服务，使用 `pnpm desktop:dev` 可启动 Electron 桌面端开发模式。

## AI 创作工具

实际可用的模型取决于 OpenCreator 账号权限、本机 Codex 环境或 **设置 → AI 服务** 配置。

| 分类 | 工作区 | 核心能力 |
| --- | --- | --- |
| 视频 | **视频翻译** | 本地/公开视频或 SRT 字幕翻译；支持 Whisper / FunASR 转写与 LLM 上下文断句对齐，覆盖 **123 种源语言和 124 种目标选项（含拼音输出）**；提供双语字幕、沉浸式波形字幕编辑器、AI 配音或自定义音色样本及横屏 / 9:16 竖屏导出。 |
| 视频 | **视频下载** | 基于 `yt-dlp` 解析并下载 YouTube、Bilibili、X / Twitter、TikTok、Instagram、抖音、Facebook、小红书、Pinterest、Reddit 等 10 个平台的单个公开视频，导出 MP4 视频、MP3 音频或平台 SRT 字幕；部分来源可能需要 Cookie。 |
| 视频 | **视频生成** | 使用 Seedance、Kling 或 Veo 基于提示词与参考素材进行文生视频与图生视频，支持版本预览、重新生成与下载。官方服务下，支持多图的图生视频模型可按界面标注的上限添加多张参考图片。切换到上限更低的模型时按上传顺序保留前几张。已有单图附件的草稿需先移除原附件才能切换到多图上传。 |
| 视频 | **视频切片** | 通过 AI 自动识别长视频高光片段，一键生成可分享的短视频切片。 |
| 视频 / 音频 | **音视频转录** | 将视频与音频语音转文字，输出清晰文本与可下载的 SRT 字幕。 |
| 图像 | **图像生成** | 使用 GPT Image、Seedream、Kling Image 或 Gemini 进行文生图与图生图/参考图生成，支持设置画幅、分辨率与数量。 |
| 图像 | **封面生成** | 基于风格预设或自定义提示词生成视频封面与缩略图，支持多语言标题控制。 |
| 音频 | **文本转语音** | 将脚本生成自然 AI 配音，支持音色、语速与情绪控制，内置免 Key 原生 Edge TTS。 |
| 文本 | **短视频脚本** | 按平台、受众、时长与语气生成可直接拍摄的分段脚本，支持编辑、复制与下载。 |

- **123 种源语言与 124 种目标选项（含拼音输出）**：支持按原生名、英文、中文或代码搜索；语音识别与配音覆盖范围取决于所选模型。
- **SRT 字幕翻译与波形字幕编辑器**：无需视频源即可直接翻译 SRT，或在联动播放的时间轴上调整起止时间、拆分合并、查找替换并实时预览字幕样式。
- **内置回退字体与 RTL 渲染**：改善复杂文字与从右到左语言字幕排版，并在可用时显示已完成/总条目进度。

## 创作模板

浏览由 OpenCreator 与独立创作者提供的可复用 AI 提示词模板，涵盖图像生成、视频生成与封面设计（第三方模板注明作者与来源链接）。预览案例效果、提示词与参数后，点击 **使用这个模板** 即可开始自定义创作。

![图像创作模板详情，包括案例效果、模板设置和提示词](../images/product/creation-templates-detail-apex-summit-en.png)

## 案例展示

### 视频翻译

以下案例制作于 OpenCreator 仍使用 KrillinAI 名称的阶段：对一段 46 分钟的本地视频一次运行完成字幕对齐与翻译，全程无人工调整，覆盖完整、无重叠行、断句自然。

![OpenCreator 字幕对齐案例](../images/examples/krillinai-subtitle-alignment.png)

<table width="100%">
<tr>
<td width="33%">

#### 字幕翻译

https://github.com/user-attachments/assets/bba1ac0a-fe6b-4947-b58d-ba99306d0339

</td>
<td width="33%">

#### 智能配音

https://github.com/user-attachments/assets/0b32fad3-c3ad-4b6a-abf0-0865f0dd2385

</td>
<td width="33%">

#### 竖屏模式

https://github.com/user-attachments/assets/c2c7b528-0ef8-4ba9-b8ac-f9f92f6d4e71

</td>
</tr>
</table>

> 这些视频与字幕对齐图片制作于 OpenCreator 仍使用 KrillinAI 名称的阶段。

#### 字幕编辑器

并排编辑原文与译文，配备同步视频预览、随播放联动的波形时间轴与自定义字幕样式。

![OpenCreator 字幕编辑器](../images/examples/video-translation-subtitle-editor-en.png)

### 视频下载

解析 10 个平台的公开视频链接，对比可用格式并将 MP4、MP3 或 SRT 字幕直接下载到项目中。可用性因视频和地区而异，部分来源可能需要平台 Cookie。

<table align="center">
  <tr>
    <td align="center" width="48"><img src="../images/platforms/youtube.png" alt="YouTube" width="24" height="24" /><br /><small><small>YouTube</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/bilibili.png" alt="Bilibili" width="24" height="24" /><br /><small><small>Bilibili</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/x.png" alt="X" width="24" height="24" /><br /><small><small>X</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/tiktok.png" alt="TikTok" width="24" height="24" /><br /><small><small>TikTok</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/instagram.png" alt="Instagram" width="24" height="24" /><br /><small><small>Instagram</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/douyin.png" alt="抖音" width="24" height="24" /><br /><small><small>抖音</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/facebook.png" alt="Facebook" width="24" height="24" /><br /><small><small>Facebook</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/xiaohongshu.png" alt="小红书" width="24" height="24" /><br /><small><small>小红书</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/pinterest.png" alt="Pinterest" width="24" height="24" /><br /><small><small>Pinterest</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/reddit.png" alt="Reddit" width="24" height="24" /><br /><small><small>Reddit</small></small></td>
  </tr>
</table>

![OpenCreator 视频下载格式选择](../images/examples/video-downloader-formats-and-subtitles-en.png)

### 视频生成

使用 Seedance 根据文本提示词或参考图片生成 AI 视频，设置画幅比例、分辨率与时长，并支持版本预览与下载。

![OpenCreator Seedance 视频生成](../images/examples/video-generation-seedance-en.png)

## 支持的 AI 模型

支持通过 **OpenCreator 官方服务**（免配 API Key）、**Codex CLI 目录 / OpenAI 兼容服务商**或 **设置 → AI 服务**（BYOK）接入。以下示例取决于凭据、账号权限与运行平台。

### 语言模型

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

### 图像

<table>
<tr>
<td align="center" width="25%"><img src="../images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>GPT Image</strong></td>
<td align="center" width="25%"><img src="../images/models/jimeng.png" alt="Jimeng" width="40" height="40" /><br /><strong>Seedream 4.0</strong><br />Jimeng</td>
<td align="center" width="25%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1</strong><br />Kling Image</td>
<td align="center" width="25%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Nano Banana</strong><br />Gemini 2.5 Flash Image</td>
</tr>
</table>

### 视频

<table>
<tr>
<td align="center" width="33%"><img src="../images/models/seedance.png" alt="Seedance" width="40" height="40" /><br /><strong>Seedance 2.5</strong></td>
<td align="center" width="33%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1 Master</strong></td>
<td align="center" width="33%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Veo 3.1</strong></td>
</tr>
</table>

### 语音与转写

<table>
<tr>
<td align="center" width="16%"><img src="../images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>Whisper</strong></td>
<td align="center" width="16%"><img src="../images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>OpenAI TTS</strong></td>
<td align="center" width="16%"><img src="https://github.com/MiniMax-AI.png?size=80" alt="MiniMax" width="40" height="40" /><br /><strong>MiniMax</strong></td>
<td align="center" width="16%"><img src="https://github.com/microsoft.png?size=80" alt="Microsoft" width="40" height="40" /><br /><strong>Edge TTS</strong></td>
<td align="center" width="16%"><img src="https://github.com/aliyun.png?size=80" alt="Alibaba Cloud" width="40" height="40" /><br /><strong>Aliyun Speech</strong></td>
<td align="center" width="16%"><img src="https://github.com/volcengine.png?size=80" alt="Volcengine" width="40" height="40" /><br /><strong>火山引擎语音</strong></td>
</tr>
</table>

本地语音转写还支持 faster-whisper、WhisperKit、whisper.cpp 与 FunASR，具体可用性取决于运行平台。

## Skills 与 MCP

仓库 [`skills/`](../../skills/) 目录提供了一组供 Agent 操作内嵌 KrillinAI CLI 的可复用工作流指引：

| Skill | 具体能力 |
| --- | --- |
| [KrillinAI CLI](../../skills/krillinai-cli/SKILL.md) | 选择命令、检查配置，并解析进度、产物清单、输出与错误 |
| [字幕生成](../../skills/krillinai-subtitle/SKILL.md) | 获取平台字幕或转写音视频，翻译并生成双语字幕、竖屏短字幕 |
| [字幕配音](../../skills/krillinai-tts/SKILL.md) | 根据字幕生成目标语言配音，并可进一步生成配音视频 |
| [横屏合成](../../skills/krillinai-render-horizontal/SKILL.md) | 合成双语字幕横屏视频，或带目标语言字幕的配音视频 |
| [竖屏合成](../../skills/krillinai-render-vertical/SKILL.md) | 生成包含标题、双语字幕或配音的竖屏视频 |
| [封面生成](../../skills/krillinai-cover/SKILL.md) | 根据完整文字提示词生成封面，并保存图片与最终提示词 |
| [流程规划](../../skills/krillinai-pipeline/SKILL.md) | 以 dry-run 校验多阶段产出计划；实际任务由各阶段 Skill 分别执行 |

- **自定义 `SKILL.md` Skills**：在插件中心浏览技能市场，并在输入框通过 `/` 或添加菜单调用本机已安装技能。
- **Codex 原生 MCP**：通过标准 Codex MCP 命令与配置接入外部工具，无需维护第二套引擎。
- **项目会话与计划任务**：按项目组织 Agent 对话，后台运行并支持排队/打断，在 Timeline 查看审批并支持专属会话定时任务。

## 系统架构与开发

```text
浏览器访问  /  桌面宿主（共用 Web 构建 + Electron）
                              │
                              ▼
             创作体验（apps/web · React · Vite）
                              │
            协作核心（共享工作流状态 · 版本历史）
                              │  Runtime API + SSE
        本地 Runtime（apps/daemon · Fastify · 计划任务）
            ┌─────────────────┼─────────────────┐
            ▼                 ▼                 ▼
        本地数据          Codex 引擎         媒体工具链
     SQLite · 文件     CLI · Skills · MCP  FFmpeg · yt-dlp · Whisper
```

```text
OpenCreator/
├── apps/       # web（React 前端）、daemon（Fastify Runtime）、desktop（Electron）、harness
├── packages/   # config、protocol、skill-market、writing-templates
├── runtime/    # krillinai（内嵌 Go 媒体与字幕引擎 / CLI）
├── skills/     # 可复用的 KrillinAI 视频工作流 Skills
├── template/   # 创作模板（image-generation、video-generation、cover-generator）
├── docs/       # 设计文档、API 参考、运行手册、多语言与验收报告
└── scripts/    # 构建、打包与校验脚本
```

| 命令 | 说明 |
| --- | --- |
| `pnpm web:dev` | 启动 Web 开发服务（`http://127.0.0.1:19861/`）并按需拉起本地 daemon |
| `pnpm desktop:dev` | 构建依赖并启动 Electron 桌面端开发模式 |
| `pnpm desktop:dist` | 为当前平台生成 Desktop 安装包 |
| `pnpm test` / `pnpm typecheck` / `pnpm build` | 运行测试、TypeScript 检查与工作区构建 |
| `pnpm e2e` | 运行 Web Playwright E2E 测试 |

评审与验证范围见[贡献指南](../../CONTRIBUTING.md#what-reviewers-check)；签名、公证与正式发布打包流程见 [Desktop 发布手册](../operations/opencreator-desktop-release-runbook.md)。

## 文档

- **使用 OpenCreator:** [快速开始](#快速开始) · [用户指南与故障排查](../opencreator-user-guide-and-troubleshooting.md)
- **开发与扩展:** [贡献指南](../../CONTRIBUTING.md) · [行为准则](../../CODE_OF_CONDUCT.md) · [贡献 Skill](../contributing/skills-contributing.md) · [贡献创作模板](../contributing/templates-contributing.md) · [Runtime API v1](../runtime-api-for-ui-v1.md) · [视觉组件规范](../visual-component-guidelines.md)
- **维护与发布:** [Codex-native Runtime 技术方案](../2026-07-03-codex-native-agent-runtime-design.md) · [Desktop 发布手册](../operations/opencreator-desktop-release-runbook.md) · [Windows Desktop 发布说明](../operations/opencreator-desktop-windows-release.md)

## 社区

<p>来自<strong>至少 110 个国家和地区</strong>的 GitHub 用户为 OpenCreator 点亮了 Star。</p>

<img src="../images/star-coverage-map.svg" alt="世界地图：标出有 GitHub 用户为 OpenCreator 点亮 Star 的国家和地区" width="760" />

### 贡献者

感谢每一位通过代码、文档、反馈、问题报告、Skills、插画设计与创意参与 OpenCreator 的贡献者。此列表独立于 GitHub 自动生成的 Contributors 图表维护。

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

### 参与贡献

| 类型 | 可以贡献什么 | 位置 | 交付规模 |
| --- | --- | --- | --- |
| 代码 | 修复问题、改进创作流程或通用能力 | `apps/web/`、`apps/daemon/` | 一个聚焦且附带测试的 PR |
| Skills | 可复用的 Agent 工作流 | [`skills/`](../../skills/) | 一个含 `SKILL.md` 与可选参考文件的目录 → [指南](../contributing/skills-contributing.md) |
| 创作模板 | 可复用的图像、视频或封面预设 | [`template/`](../../template/) | 一个含 `template.json` 与素材的目录 → [指南](../contributing/templates-contributing.md) |
| 插画与设计 | 原创插画、图标或界面设计 | 经确认的素材目录 | 附带预览、源文件与许可说明的 PR |
| 第三方服务接入 | AI 或媒体服务提供方支持 | 对应 Web 或 Daemon 模块 | 含错误处理、凭据安全与测试的 PR |
| 文档与翻译 | 文档改进或新增语种 | `README.md`、`docs/`、`docs/<locale>/` | 一个 PR |

本地搭建、评审标准与常见打回原因详见 [CONTRIBUTING.md](../../CONTRIBUTING.md)（提供英文及 10 种翻译版本）。**翻译约定：**根目录 `README.md` 为基准英文版，持续维护的翻译位于 `docs/<locale>/README.md`，仅在完成全文翻译并与英文结构同步后加入顶部语言切换栏。

## Star 趋势

OpenCreator 原名 KrillinAI。下图展示仓库在更名前后的完整 Star 历史。

[![OpenCreator Star 趋势](https://api.star-history.com/svg?repos=krillinai/OpenCreator&type=date)](https://www.star-history.com/?type=date&repos=krillinai%2FOpenCreator)

## 相关项目

| 项目 | 作用 |
| --- | --- |
| [OpenAI Codex](https://github.com/openai/codex) | 提供模型访问、推理、工具调用、会话、Skills 和 MCP 集成等 Agent 执行能力。 |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | 解析支持的公开媒体链接、查询可用格式，并为创作流程下载视频或音频。 |
| [FFmpeg](https://ffmpeg.org/) | 通过 FFmpeg 与 ffprobe 完成媒体转换、合成、抽帧和输出校验。 |
| [Whisper](https://github.com/openai/whisper)、[whisper.cpp](https://github.com/ggml-org/whisper.cpp)、[faster-whisper](https://github.com/SYSTRAN/faster-whisper) 与 [WhisperKit](https://github.com/argmaxinc/WhisperKit) | 根据 Runtime 的平台能力提供云端或本地语音转写选项。 |
| [React](https://react.dev/) | Web 与 Desktop 共用界面的基础。 |
| [Fastify](https://fastify.dev/) | 本地 Runtime 的 HTTP 与 API 基础。 |
| [Electron](https://www.electronjs.org/) | 承载 Desktop 原生系统能力、应用生命周期与打包。 |
| [SQLite](https://www.sqlite.org/) | 持久化项目、会话、Run、计划任务、记忆及其他本地工作区数据。 |
| [Model Context Protocol](https://modelcontextprotocol.io/) | 将外部工具与服务连接到 Agent 工作台的开放协议。 |

---

<div align="center">

**OpenCreator · Create locally, work continuously.**

</div>
