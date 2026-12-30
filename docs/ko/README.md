<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../images/OpenCreator_logo_vector_dark.svg" />
    <img src="../images/OpenCreator_logo_vector.svg" alt="OpenCreator" width="380" />
  </picture>
  <br />
  크리에이터를 위한 오픈소스 AI 워크스페이스 & Skills
</h1>

<p>시각적 설정, 재사용 가능한 Skills, Agent를 하나의 워크스페이스에 모아 스크립트, 동영상, 이미지, 음성, 번역, 편집을 한곳에서 진행하세요.</p>

<p><strong>OpenCreator의 이전 이름은 KrillinAI였습니다.</strong></p>

<a href="https://trendshift.io/repositories/13360" target="_blank"><img src="https://trendshift.io/api/badge/repositories/13360" alt="OpenCreator(구 KrillinAI): Trendshift 오늘의 리포지토리 1위" width="250" height="55" /></a>

[English](../../README.md) | [简体中文](../zh/README.md) | [日本語](../ja/README.md) | **한국어** | [Bahasa Indonesia](../id/README.md) | [Español](../es/README.md) | [Français](../fr/README.md) | [Deutsch](../de/README.md) | [Português](../pt/README.md) | [Русский](../ru/README.md) | [العربية](../ar/README.md) | [ภาษาไทย](../th/README.md) | [Türkçe](../tr/README.md) | [हिन्दी](../hi/README.md) | [বাংলা](../bn/README.md) | [اردو](../ur/README.md) | [Tiếng Việt](../vi/README.md) | [Filipino](../fil/README.md)

[![GitHub Stars](https://badgen.net/github/stars/krillinai/OpenCreator?icon=github&label=Stars&color=EAB308)](https://github.com/krillinai/OpenCreator/stargazers)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Bilibili](https://img.shields.io/badge/dynamic/json?label=Bilibili&query=%24.data.follower&suffix=%E7%B2%89%E4%B8%9D&url=https%3A%2F%2Fapi.bilibili.com%2Fx%2Frelation%2Fstat%3Fvmid%3D242124650&logo=bilibili&color=00A1D6&labelColor=FE7398&logoColor=FFFFFF)](https://space.bilibili.com/242124650)
[![AtomGit G-Star](https://img.shields.io/badge/AtomGit-G--Star-DA203E?style=flat)](https://atomgit.com/krillinai/OpenCreator)
[![X](https://img.shields.io/badge/X-Follow-000000?logo=x&logoColor=white)](https://x.com/OpenCreatorHQ)
[![QQ Group](https://img.shields.io/badge/QQ-Join%20Group-12B7F5?logo=qq&logoColor=white)](https://qm.qq.com/q/kc2cNpQ42A)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white)](https://discord.gg/wnzKcJntQ)

<p>
  <a href="https://github.com/krillinai/OpenCreator/releases/latest"><img src="https://img.shields.io/badge/Download-Desktop%20App-111827?style=for-the-badge&logo=github&logoColor=white" height="32" alt="데스크톱 앱 다운로드" /></a>
  &nbsp;
  <a href="https://www.open-creator.ai/"><img src="https://img.shields.io/badge/Without%20A%20Key%3F-Try%20Our%20Models-EA580C?style=for-the-badge" height="32" alt="API 키 없이 모델 체험하기" /></a>
</p>

[개요](#overview) · [빠른 시작](#quick-start) · [AI 제작 도구](#ai-creator-tools) · [활용 사례](#examples) · [지원 모델](#supported-ai-models) · [Skills & MCP](#skills-and-mcp) · [개발](#architecture-and-development) · [문서](#documentation) · [커뮤니티](#community) · [스폰서](#sponsors)

</div>

![동영상 번역, 동영상 생성, 이미지 생성, 동영상 다운로드를 위한 OpenCreator AI 크리에이터 워크스페이스 대시보드](../images/opencreator-home-en.png)

<a id="sponsors"></a>

## 스폰서

> 유료 스폰서십 배치입니다. Metaso와 Swiftproxy는 OpenCreator의 유료 스폰서입니다.

### 동영상 생성 API | Metaso

<a href="https://metaso.cn/minimax-h3/?s=opcre" target="_blank">
  <img src="../images/sponsors/metaso-logo.png" alt="Metaso — Video Generation API" width="280" />
</a>

- **MiniMax H3**: 초당 **0.01위안**부터 시작하는 동영상 생성, 8,000장의 GPU로 구동 — **768P 초당 0.01위안부터**, **1080P 초당 0.016위안부터**. 최대 30초 동영상을 바로 생성할 수 있으며 OpenAI 호환 API와 ComfyUI를 지원해 로컬 배포보다 저렴합니다.
- **HappyWan**: 기간 한정 할인 — **42% 할인**!

[전용 링크로 가입](https://metaso.cn/minimax-h3/?s=opcre)하면 증정 크레딧과 전용 할인을 받을 수 있습니다.

---

### Swiftproxy

<a href="https://www.swiftproxy.net/?ref=opencreator" target="_blank">
  <img src="../images/sponsors/swiftproxy-banner.png" alt="Swiftproxy" width="640" />
</a>

**[Swiftproxy](https://www.swiftproxy.net/?ref=opencreator)**는 220개 이상의 지역에서 로테이션형 및 정적 주거용 프록시를 제공하여 크리에이터가 전 세계 콘텐츠에 액세스하고, 미디어를 다운로드하고, 지역별 온라인 워크플로를 관리할 수 있도록 돕습니다. 유연한 지역 타기팅, 만료되지 않는 트래픽, 비용 없는 테스트를 제공합니다.

<a id="overview"></a>

## 개요

OpenCreator는 **Codex CLI** 기반의 로컬 우선 오픈소스 AI 크리에이터 스튜디오입니다. **AI 동영상 번역**, **이중 언어 자막**, **AI 더빙**, **동영상 다운로드**, **AI 동영상·이미지 생성**, **음성 합성(Text to Speech)**, 재사용 가능한 **Skills**, **Model Context Protocol (MCP)** 연동을 시각적 도구와 자율 Agent 워크플로로 결합해 하나의 **React Web** 및 **Electron Desktop** 앱으로 제공합니다.

- **Codex 네이티브 Agent 및 MCP**: Codex CLI의 Agent 루프, 추론, 도구 호출, 로컬 `SKILL.md` Skills, Codex 네이티브 MCP를 그대로 재사용합니다.
- **바로 쓰는 데스크톱 앱**: macOS 및 Windows용 Codex CLI 번들 포함. **로그인 모드**(API 키 불필요, 100 무료 체험 크레딧) 또는 **로컬 모드**(ChatGPT 로그인, Codex API 키, OpenAI 호환 제공업체)로 시작할 수 있습니다.
- **시각적 도구 + Agent 대화**: 전용 제작 워크스페이스나 자연어로 작업할 수 있으며, 비파괴 버전 기록을 갖춘 단일 동기화 상태에서 결과를 이어갑니다.
- **멀티모달 제작과 템플릿**: 동영상 번역, 자막 편집, 동영상 다운로드, AI 동영상·이미지·커버 생성, 내레이션, 클립 추출, 음성 텍스트 변환, 엄선된 프롬프트 템플릿을 지원합니다.
- **로컬 우선 개인정보 보호**: 프로젝트, 미디어 결과물, 인증 정보, 민감 정보가 제거된 로그는 기본적으로 로컬에 보관됩니다(백업 및 저장소 안내는 [사용자 가이드](../opencreator-user-guide-and-troubleshooting.md)를 참고하세요).
- **43개 UI 언어 및 RTL 지원**: 시스템 언어 자동 감지와 아랍어, 페르시아어, 우르두어, 히브리어의 오른쪽에서 왼쪽(RTL) 레이아웃을 지원합니다.

<a id="quick-start"></a>

## 빠른 시작

### 데스크톱 앱 다운로드

[최신 OpenCreator 릴리스](https://github.com/krillinai/OpenCreator/releases/latest)에서 macOS(Apple Silicon / Intel) 또는 Windows x64 설치 파일을 다운로드하세요. Node.js나 pnpm 없이도 Codex CLI가 포함되어 있어 로컬 Runtime이 자동으로 시작됩니다.

- **로그인 모드(API 키 불필요)**: `https://www.open-creator.ai/device`에서 로그인하면 **100 무료 체험 크레딧**을 받아 공식 클라우드 모델을 바로 사용할 수 있습니다.
- **로컬 모드(BYOK / 로컬 Codex)**: 기존 ChatGPT 로그인이나 Codex API 키를 재사용하거나 **설정 → AI 서비스**에서 OpenAI 호환 제공업체를 연결할 수 있습니다(API 키가 필요 없는 네이티브 Edge TTS 포함).

![로컬 Codex 또는 OpenAI 호환 AI 모델 제공업체를 연결하는 OpenCreator Desktop 설정 화면](../images/product/opencreator-codex-setup.png)

도움이 필요하면 [사용자 가이드 및 문제 해결](../opencreator-user-guide-and-troubleshooting.md)을 확인하세요.

### 소스에서 실행

`PATH`에 **Node.js 22+**, **pnpm 9.15.0**, **Codex CLI**가 필요합니다:

```bash
git clone https://github.com/krillinai/OpenCreator.git
cd OpenCreator
corepack enable
pnpm install
pnpm web:dev
```

`http://127.0.0.1:19861/`을 여세요. 로컬 데이터를 유지한 채 깔끔하게 다시 시작하려면 `pnpm web:restart`, 개발 모드로 Electron 데스크톱 앱을 실행하려면 `pnpm desktop:dev`를 사용하세요.

<a id="ai-creator-tools"></a>

## AI 제작 도구

사용 가능한 모델은 OpenCreator 계정 권한, 로컬 Codex 설정 또는 **설정 → AI 서비스** 구성에 따라 달라집니다.

| 카테고리 | 워크스페이스 | 기능 |
| --- | --- | --- |
| 동영상 | **동영상 번역** | 로컬·공개 동영상 또는 SRT 전용 번역. Whisper / FunASR 음성 인식, LLM 자막 정렬 및 **원본 언어 123개와 대상 옵션 124개(병음 포함)** 번역, 이중 언어 자막, 파형 기반 자막 편집기, AI 더빙 또는 사용자 지정 음성 샘플, 가로 / 9:16 세로 내보내기. |
| 동영상 | **동영상 다운로드** | `yt-dlp`로 10개 플랫폼(YouTube, Bilibili, X / Twitter, TikTok, Instagram, Douyin, Facebook, Xiaohongshu, Pinterest, Reddit)의 개별 공개 동영상을 분석·다운로드해 MP4 동영상, MP3 오디오 또는 플랫폼 SRT 자막으로 내보내기. 일부 플랫폼에는 쿠키가 필요할 수 있습니다. |
| 동영상 | **동영상 생성** | 프롬프트와 참조 미디어를 이용해 Seedance, Kling, Veo로 텍스트→동영상 및 이미지→동영상 생성. 각 버전 미리 보기, 다시 생성, 다운로드 가능. |
| 동영상 | **동영상 클립** | AI 하이라이트 감지와 자동 클리핑으로 긴 동영상을 공유하기 좋은 짧은 클립으로 변환. |
| 동영상 / 오디오 | **음성 텍스트 변환** | 동영상·오디오 음성을 텍스트로 변환해 깔끔한 본문과 다운로드 가능한 SRT 자막으로 내보내기. |
| 이미지 | **이미지 생성** | GPT Image, Seedream, Kling Image, Gemini로 텍스트→이미지 및 이미지 참조 생성. 화면 비율, 해상도, 생성 수 설정 가능. |
| 이미지 | **커버 생성** | 스타일 프리셋이나 사용자 지정 프롬프트, 다국어 제목 제어로 동영상 썸네일 및 커버 이미지 생성. |
| 오디오 | **Text to Speech** | 목소리, 속도, 감정 제어가 가능한 AI 내레이션 생성(API 키가 필요 없는 네이티브 Edge TTS 포함). |
| 텍스트 | **쇼트 동영상 대본** | 플랫폼, 대상, 길이, 분위기에 맞춘 촬영용 장면별 대본 생성, 편집, 복사, 다운로드. |

- **원본 언어 123개 및 대상 옵션 124개(병음 출력 포함)**: 원어명, 영어명, 중국어명, 언어 코드로 검색할 수 있습니다. 실제 음성 인식과 더빙 범위는 선택한 모델에 따라 달라집니다.
- **SRT 전용 번역 및 파형 자막 편집기**: 원본 동영상 없이 SRT 파일을 번역하거나, 재생과 연동된 타임라인에서 시간 조절, 분할·병합, 찾기/바꾸기, 스타일 실시간 미리 보기를 수행할 수 있습니다.
- **내장 대체 글꼴 및 RTL**: 복잡한 문자와 오른쪽에서 왼쪽으로 읽는 언어의 자막을 안정적으로 렌더링하며, 가능한 경우 완료 수/전체 수를 실시간으로 표시합니다.

## 제작 템플릿

OpenCreator와 독립 크리에이터가 제작한 이미지 생성, 동영상 생성, 커버 디자인용 재사용 프롬프트 템플릿을 둘러볼 수 있습니다(제작자 표기 및 원본 링크 제공). 예시 결과, 프롬프트, 설정을 확인한 뒤 **이 템플릿 사용**을 클릭해 자유롭게 수정하세요.

![예시 결과, 설정, 프롬프트가 있는 이미지 제작 템플릿 상세 화면](../images/product/creation-templates-detail-apex-summit-en.png)

<a id="examples"></a>

## 활용 사례

### 동영상 번역

아래 정렬 결과는 OpenCreator가 아직 KrillinAI라는 이름을 사용하던 시기에 46분 분량의 로컬 동영상으로 수동 편집 없이 한 번에 생성한 결과입니다. 누락이나 중복 없이 자연스럽게 분할되었습니다.

![OpenCreator 자막 정렬 예시](../images/examples/krillinai-subtitle-alignment.png)

<table width="100%">
<tr>
<td width="33%">

#### 자막 번역

https://github.com/user-attachments/assets/bba1ac0a-fe6b-4947-b58d-ba99306d0339

</td>
<td width="33%">

#### 더빙

https://github.com/user-attachments/assets/0b32fad3-c3ad-4b6a-abf0-0865f0dd2385

</td>
<td width="33%">

#### 세로 모드

https://github.com/user-attachments/assets/c2c7b528-0ef8-4ba9-b8ac-f9f92f6d4e71

</td>
</tr>
</table>

> 이 동영상 예시와 자막 정렬 이미지는 OpenCreator가 KrillinAI 이름을 사용하던 시기에 제작되었습니다.

#### 자막 편집기

원본 및 번역 자막을 나란히 보며 동기화된 동영상 미리 보기, 파형 타임라인, 사용자 지정 자막 스타일로 편집할 수 있습니다.

![OpenCreator 자막 편집기](../images/examples/video-translation-subtitle-editor-en.png)

### 동영상 다운로드

10개 플랫폼의 공개 동영상 링크를 분석하고 형식을 비교해 MP4, MP3 또는 SRT 자막을 프로젝트로 바로 다운로드할 수 있습니다. 지원 여부는 동영상과 지역에 따라 다르며 일부 플랫폼에는 쿠키가 필요할 수 있습니다.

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

![OpenCreator 동영상 다운로드 형식 선택](../images/examples/video-downloader-formats-and-subtitles-en.png)

### 동영상 생성

Seedance로 텍스트 프롬프트나 참조 이미지에서 AI 동영상을 생성하고 화면 비율, 해상도, 길이를 설정해 버전별 미리 보기와 다운로드를 진행할 수 있습니다.

![Seedance를 사용한 OpenCreator 동영상 생성](../images/examples/video-generation-seedance-en.png)

<a id="supported-ai-models"></a>

## 지원 모델

**OpenCreator 공식 서비스**(API 키 불필요), **Codex CLI 카탈로그 / OpenAI 호환 제공업체** 또는 **설정 → AI 서비스**(BYOK)를 통해 연결할 수 있습니다. 아래 예시는 인증 정보, 계정 권한 및 플랫폼에 따라 달라집니다.

### 언어 모델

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

### 이미지

<table>
<tr>
<td align="center" width="25%"><img src="../images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>GPT Image</strong></td>
<td align="center" width="25%"><img src="../images/models/jimeng.png" alt="Jimeng" width="40" height="40" /><br /><strong>Seedream 4.0</strong><br />Jimeng</td>
<td align="center" width="25%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1</strong><br />Kling Image</td>
<td align="center" width="25%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Nano Banana</strong><br />Gemini 2.5 Flash Image</td>
</tr>
</table>

### 동영상

<table>
<tr>
<td align="center" width="33%"><img src="../images/models/seedance.png" alt="Seedance" width="40" height="40" /><br /><strong>Seedance 2.5</strong></td>
<td align="center" width="33%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1 Master</strong></td>
<td align="center" width="33%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Veo 3.1</strong></td>
</tr>
</table>

### 음성 및 텍스트 변환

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

로컬 음성 텍스트 변환은 사용 가능한 환경에서 faster-whisper, WhisperKit, whisper.cpp, FunASR도 지원합니다.

<a id="skills-and-mcp"></a>

## Skills 및 MCP

[`skills/`](../../skills/) 디렉터리에는 내장 KrillinAI CLI를 운영하는 Agent를 위한 재사용 지침이 포함되어 있습니다:

| Skill | 기능 |
| --- | --- |
| [KrillinAI CLI](../../skills/krillinai-cli/SKILL.md) | 명령 선택, 설정 확인, 진행 상황·매니페스트·출력·오류 해석 |
| [자막 생성](../../skills/krillinai-subtitle/SKILL.md) | 플랫폼 자막 다운로드 또는 미디어 전사, 자막 번역, 이중 언어 자막이나 세로 동영상용 짧은 자막 생성 |
| [TTS](../../skills/krillinai-tts/SKILL.md) | 자막을 바탕으로 대상 언어 더빙을 생성하고 필요에 따라 더빙 동영상 제작 |
| [가로 렌더링](../../skills/krillinai-render-horizontal/SKILL.md) | 이중 언어 자막이 있는 가로 동영상 또는 더빙 음성과 대상 언어 자막이 있는 동영상 렌더링 |
| [세로 렌더링](../../skills/krillinai-render-vertical/SKILL.md) | 제목, 이중 언어 자막 또는 더빙이 포함된 세로 동영상 합성 |
| [커버 생성](../../skills/krillinai-cover/SKILL.md) | 완성된 텍스트 프롬프트로 커버 이미지를 생성하고 이미지와 최종 프롬프트 저장 |
| [파이프라인 계획](../../skills/krillinai-pipeline/SKILL.md) | dry-run 모드로 다단계 출력 계획을 검증하고 실제 작업은 각 단계의 Skills로 개별 실행 |

- **사용자 지정 `SKILL.md` Skills**: Skill 마켓을 둘러보고, 설치된 로컬 Skill을 입력창에서 `/` 또는 추가 메뉴로 호출할 수 있습니다.
- **Codex 네이티브 MCP**: 별도 엔진 대신 표준 Codex MCP 명령과 설정으로 외부 도구를 연결합니다.
- **프로젝트 및 예약 작업**: 프로젝트별로 Agent 대화를 정리하고 백그라운드 Run을 대기열에 넣거나 중단하며, 타임라인에서 승인을 확인하고 전용 스레드에서 반복 작업을 실행할 수 있습니다.

<a id="architecture-and-development"></a>

## 아키텍처 및 개발

```text
브라우저 액세스 / Desktop 호스트 (공유 Web 빌드 + Electron)
                              │
                              ▼
         크리에이터 경험 (apps/web · React · Vite)
                              │
         협업 코어 (공유 상태 · 버전)
                              │  Runtime API + SSE
       로컬 Runtime (apps/daemon · Fastify · 일정)
            ┌─────────────────┼─────────────────┐
            ▼                 ▼                 ▼
       로컬 데이터       Codex 엔진        미디어 도구 체인
     SQLite · Files    CLI · Skills · MCP  FFmpeg · yt-dlp · Whisper
```

```text
OpenCreator/
├── apps/       # web (React UI), daemon (Fastify Runtime), desktop (Electron), harness
├── packages/   # config, protocol, skill-market, writing-templates
├── runtime/    # krillinai (내장 Go 미디어·자막 CLI/엔진)
├── skills/     # 재사용 가능한 KrillinAI 동영상 워크플로 Skills
├── template/   # 제작 템플릿 (image-generation, video-generation, cover-generator)
├── docs/       # 설계 문서, API 레퍼런스, 운영 런북, 현지화, 테스트 리포트
└── scripts/    # 빌드, 패키징, 검증 스크립트
```

| 명령 | 용도 |
| --- | --- |
| `pnpm web:dev` | 온디맨드 로컬 daemon과 함께 Web 개발 서버(`http://127.0.0.1:19861/`) 시작 |
| `pnpm desktop:dev` | 의존성 빌드 후 개발 모드로 Electron Desktop 실행 |
| `pnpm desktop:dist` | 현재 플랫폼용 Desktop 설치 파일 빌드 |
| `pnpm test` / `pnpm typecheck` / `pnpm build` | 테스트, TypeScript 검사, 워크스페이스 빌드 실행 |
| `pnpm e2e` | Web Playwright E2E 테스트 실행 |

리뷰 및 검증 기준은 [CONTRIBUTING.md](../../CONTRIBUTING.md#what-reviewers-check)를, 서명·공증·릴리스 패키징은 [Desktop 릴리스 런북](../operations/opencreator-desktop-release-runbook.md)을 참고하세요.

<a id="documentation"></a>

## 문서

- **OpenCreator 사용:** [빠른 시작](#quick-start) · [사용자 가이드 및 문제 해결](../opencreator-user-guide-and-troubleshooting.md)
- **개발 및 확장:** [기여 가이드](../../CONTRIBUTING.md) · [행동 강령](../../CODE_OF_CONDUCT.md) · [Skill 기여 가이드](../contributing/skills-contributing.md) · [제작 템플릿 기여 가이드](../contributing/templates-contributing.md) · [Runtime API v1](../runtime-api-for-ui-v1.md) · [시각 컴포넌트 가이드라인](../visual-component-guidelines.md)
- **유지 관리 및 릴리스:** [Codex 네이티브 Runtime 설계](../2026-07-03-codex-native-agent-runtime-design.md) · [Desktop 릴리스 런북](../operations/opencreator-desktop-release-runbook.md) · [Windows Desktop 릴리스 가이드](../operations/opencreator-desktop-windows-release.md)

<a id="community"></a>

## 커뮤니티

<p>OpenCreator는 <strong>최소 110개 국가 및 지역</strong>의 GitHub 사용자에게서 Star를 받았습니다.</p>

<img src="../images/star-coverage-map.svg" alt="OpenCreator에 Star를 준 GitHub 사용자의 국가와 지역을 표시한 세계 지도" width="760" />

### 기여자

코드, 문서, 피드백, 이슈 제보, Skills, 일러스트, 아이디어로 참여해 주신 모든 분께 감사드립니다. 이 README 목록은 GitHub에서 자동 생성되는 Contributors 그래프와 별도로 관리됩니다.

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

### 기여하기

| 유형 | 기여 내용 | 위치 | 권장 PR 단위 |
| --- | --- | --- | --- |
| 코드 | 버그 수정, 크리에이터 워크플로, 공용 기능 | `apps/web/`, `apps/daemon/` | 테스트가 포함된 집중된 PR 1개 |
| Skills | 재사용 가능한 Agent 워크플로 | [`skills/`](../../skills/) | `SKILL.md`와 선택적 참고 문서를 포함한 폴더 1개 → [가이드](../contributing/skills-contributing.md) |
| 제작 템플릿 | 재사용 가능한 이미지, 동영상, 커버 프리셋 | [`template/`](../../template/) | `template.json`과 에셋을 포함한 폴더 1개 → [가이드](../contributing/templates-contributing.md) |
| 일러스트 및 디자인 | 원본 일러스트, 아이콘, UI 디자인 | 합의된 에셋 위치 | 미리 보기, 원본 파일, 라이선스가 포함된 PR 1개 |
| 타사 서비스 연동 | AI 또는 미디어 제공업체 지원 | 관련 Web 또는 Daemon 모듈 | 오류 처리, 인증 정보 보안, 테스트가 포함된 PR 1개 |
| 문서 및 번역 | 문서 개선 또는 새 언어 추가 | `README.md`, `docs/`, `docs/<locale>/` | PR 1개 |

로컬 설정, 리뷰 기준, 자주 반려되는 패턴은 [CONTRIBUTING.md](../../CONTRIBUTING.md)(영어 및 10개 번역 제공)를 참고하세요. **번역 원칙:** 루트의 `README.md`가 기준 영문 문서이며, 유지 관리되는 번역은 `docs/<locale>/README.md`에 저장하고 전체 번역 및 동기화가 완료된 후에만 언어 선택기에 추가합니다.

## Star 기록

OpenCreator의 이전 이름은 KrillinAI입니다. 이 차트는 이름 변경 전후의 전체 리포지토리 기록을 보여 줍니다.

[![OpenCreator Star 기록](https://api.star-history.com/svg?repos=krillinai/OpenCreator&type=date)](https://www.star-history.com/?type=date&repos=krillinai%2FOpenCreator)

## 관련 프로젝트

| 프로젝트 | 역할 |
| --- | --- |
| [OpenAI Codex](https://github.com/openai/codex) | 모델 액세스, 추론, 도구 호출, 세션, Skills, MCP 연동을 담당하는 Agent 실행 엔진. |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | 지원되는 공개 미디어 링크를 분석하고 사용 가능한 형식을 나열하며 동영상 또는 오디오를 다운로드. |
| [FFmpeg](https://ffmpeg.org/) | FFmpeg와 ffprobe가 미디어 변환, 합성, 프레임 추출, 출력 검증을 처리. |
| [Whisper](https://github.com/openai/whisper), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [faster-whisper](https://github.com/SYSTRAN/faster-whisper), [WhisperKit](https://github.com/argmaxinc/WhisperKit) | 사용 가능한 Runtime 기능에 따라 선택되는 클라우드 및 플랫폼별 로컬 음성 텍스트 변환 옵션. |
| [React](https://react.dev/) | Web과 Desktop에서 공유하는 사용자 인터페이스 기반. |
| [Fastify](https://fastify.dev/) | 로컬 Runtime의 HTTP 및 API 기반. |
| [Electron](https://www.electronjs.org/) | 네이티브 시스템 기능, 앱 수명 주기, 패키징을 담당하는 Desktop 호스트. |
| [SQLite](https://www.sqlite.org/) | 프로젝트, 대화, Runs, 일정, 메모리 등 워크스페이스 데이터의 로컬 저장소. |
| [Model Context Protocol](https://modelcontextprotocol.io/) | 외부 도구와 서비스를 Agent 워크스페이스에 연결하기 위한 오픈 프로토콜. |

---

<div align="center">

**OpenCreator · 로컬에서 만들고, 꾸준히 이어가세요.**

</div>
