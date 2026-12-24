<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../images/OpenCreator_logo_vector_dark.svg" />
    <img src="../images/OpenCreator_logo_vector.svg" alt="OpenCreator" width="380" />
  </picture>
  <br />
  クリエイターのためのオープンソース AI ワークスペース & Skills
</h1>

<p>ビジュアル設定、再利用可能な Skills、Agent をひとつのワークスペースに集約し、脚本、動画、画像、音声、翻訳、編集をシームレスに進められます。</p>

<p><strong>OpenCreator の旧称は KrillinAI です。</strong></p>

<a href="https://trendshift.io/repositories/13360" target="_blank"><img src="https://trendshift.io/api/badge/repositories/13360" alt="OpenCreator（旧称 KrillinAI）：Trendshift Repository of the Day 第1位" width="250" height="55" /></a>

[English](../../README.md) | [简体中文](../zh/README.md) | **日本語** | [한국어](../ko/README.md) | [Bahasa Indonesia](../id/README.md) | [Español](../es/README.md) | [Français](../fr/README.md) | [Deutsch](../de/README.md) | [Português](../pt/README.md) | [Русский](../ru/README.md) | [العربية](../ar/README.md) | [ภาษาไทย](../th/README.md) | [Türkçe](../tr/README.md) | [हिन्दी](../hi/README.md) | [বাংলা](../bn/README.md) | [اردو](../ur/README.md) | [Tiếng Việt](../vi/README.md) | [Filipino](../fil/README.md)

[![GitHub Stars](https://badgen.net/github/stars/krillinai/OpenCreator?icon=github&label=Stars&color=EAB308)](https://github.com/krillinai/OpenCreator/stargazers)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Bilibili](https://img.shields.io/badge/dynamic/json?label=Bilibili&query=%24.data.follower&suffix=%E7%B2%89%E4%B8%9D&url=https%3A%2F%2Fapi.bilibili.com%2Fx%2Frelation%2Fstat%3Fvmid%3D242124650&logo=bilibili&color=00A1D6&labelColor=FE7398&logoColor=FFFFFF)](https://space.bilibili.com/242124650)
[![AtomGit G-Star](https://img.shields.io/badge/AtomGit-G--Star-DA203E?style=flat)](https://atomgit.com/krillinai/OpenCreator)
[![X](https://img.shields.io/badge/X-Follow-000000?logo=x&logoColor=white)](https://x.com/OpenCreatorHQ)
[![QQ Group](https://img.shields.io/badge/QQ-Join%20Group-12B7F5?logo=qq&logoColor=white)](https://qm.qq.com/q/kc2cNpQ42A)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white)](https://discord.gg/wnzKcJntQ)

<p>
  <a href="https://github.com/krillinai/OpenCreator/releases/latest"><img src="https://img.shields.io/badge/Download-Desktop%20App-111827?style=for-the-badge&logo=github&logoColor=white" height="32" alt="デスクトップアプリをダウンロード" /></a>
  &nbsp;
  <a href="https://www.open-creator.ai/"><img src="https://img.shields.io/badge/Without%20A%20Key%3F-Try%20Our%20Models-EA580C?style=for-the-badge" height="32" alt="API キー不要でモデルを試す" /></a>
</p>

[概要](#overview) · [クイックスタート](#quick-start) · [AI 制作ツール](#ai-creator-tools) · [活用例](#examples) · [対応モデル](#supported-ai-models) · [Skills & MCP](#skills-and-mcp) · [開発](#architecture-and-development) · [ドキュメント](#documentation) · [コミュニティ](#community) · [スポンサー](#sponsors)

</div>

![動画翻訳、動画生成、画像生成、動画ダウンロードに対応する OpenCreator AI クリエイターワークスペースのダッシュボード](../images/opencreator-home-en.png)

<a id="sponsors"></a>

## スポンサー

> スポンサード枠です。Metaso と Swiftproxy は OpenCreator の有償スポンサーです。

### 動画生成 API｜Metaso

<a href="https://metaso.cn/minimax-h3/?s=opcre" target="_blank">
  <img src="../images/sponsors/metaso-logo.png" alt="Metaso — Video Generation API" width="280" />
</a>

- **【MiniMax H3】** 動画生成が **0.01 元/秒**から、8,000 台の GPU で支えるサービス：**768P は 0.01 元/秒〜**、**1080P は 0.016 元/秒〜**。最長 30 秒の動画を直接生成でき、OpenAI 互換 API と ComfyUI に対応しており、ローカル構築よりも低コストです。
- **【HappyWan】** 期間限定セール：**42% OFF**！

[専用リンクから登録](https://metaso.cn/minimax-h3/?s=opcre)すると、ボーナス枠および限定割引をご利用いただけます。

---

### Swiftproxy

<a href="https://www.swiftproxy.net/?ref=opencreator" target="_blank">
  <img src="../images/sponsors/swiftproxy-banner.png" alt="Swiftproxy" width="640" />
</a>

**[Swiftproxy](https://www.swiftproxy.net/?ref=opencreator)** は、220 以上の地域でローテーション型および静的な住宅用プロキシを提供し、クリエイターがグローバルなコンテンツへのアクセス、メディアのダウンロード、地域別のオンラインワークフロー管理を支援します。柔軟な地域ターゲティング、期限切れにならないトラフィック、無料テストを利用できます。

<a id="overview"></a>

## 概要

OpenCreator は **Codex CLI** を基盤としたローカルファーストのオープンソース AI クリエイタースタジオです。**AI 動画翻訳**、**二言語字幕**、**AI 吹き替え**、**動画ダウンロード**、**AI 動画・画像生成**、**音声合成（Text to Speech）**、再利用可能な **Skills**、**Model Context Protocol (MCP)** 連携を、ビジュアルツールと自律的な Agent ワークフローで統合し、共通の **React Web** および **Electron Desktop** アプリとして提供します。

- **Codex ネイティブ Agent・MCP**：Codex CLI の Agent ループ、推論、ツール呼び出し、ローカルの `SKILL.md` Skills、Codex ネイティブ MCP をそのまま再利用します。
- **すぐに使えるデスクトップアプリ**：macOS / Windows 向けに Codex CLI を同梱。**サインインモード**（API キー不要、100 無料トライアルクレジット付き）または **ローカルモード**（ChatGPT ログイン、Codex API キー、OpenAI 互換プロバイダー）で始められます。
- **ビジュアルツール + Agent 対話**：専用の制作ワークスペースでも自然言語でも操作でき、非破壊のバージョン履歴を備えた単一の同期ステート上で作業できます。
- **マルチモーダル制作とテンプレート**：動画翻訳、字幕編集、動画ダウンロード、AI 動画・画像・カバー生成、ナレーション、ハイライト切り出し、文字起こし、厳選されたプロンプトテンプレートを利用できます。
- **ローカルファーストのプライバシー**：プロジェクト、生成メディア、認証情報、秘匿化ログはデフォルトでローカルに保存されます（バックアップや保存先の詳細は[ユーザーガイド](../opencreator-user-guide-and-troubleshooting.md)を参照してください）。
- **43 の UI 言語と RTL 対応**：システム言語の自動検出に加え、アラビア語、ペルシア語、ウルドゥー語、ヘブライ語の右から左（RTL）レイアウトに対応します。

<a id="quick-start"></a>

## クイックスタート

### デスクトップアプリをダウンロード

[OpenCreator の最新リリース](https://github.com/krillinai/OpenCreator/releases/latest)から macOS（Apple Silicon / Intel）または Windows x64 用のインストーラーをダウンロードしてください。Node.js や pnpm は不要です。Codex CLI が同梱されており、ローカル Runtime は自動で起動します。

- **サインインモード（API キー不要）**：`https://www.open-creator.ai/device` からサインインすると **100 無料トライアルクレジット**を受け取れ、公式クラウドモデルをすぐに利用できます。
- **ローカルモード（BYOK / ローカル Codex）**：既存の ChatGPT ログインや Codex API キーを引き継ぐか、**設定 → AI サービス**から OpenAI 互換プロバイダーを接続できます（キー不要のネイティブ Edge TTS を含む）。

![ローカル Codex または OpenAI 互換 AI モデルプロバイダーを接続する OpenCreator Desktop のセットアップ画面](../images/product/opencreator-codex-setup.png)

お困りの場合は[ユーザーガイドとトラブルシューティング](../opencreator-user-guide-and-troubleshooting.md)を参照してください。

### ソースから実行

`PATH` 上に **Node.js 22+**、**pnpm 9.15.0**、**Codex CLI** が必要です：

```bash
git clone https://github.com/krillinai/OpenCreator.git
cd OpenCreator
corepack enable
pnpm install
pnpm web:dev
```

`http://127.0.0.1:19861/` を開いてください。ローカルデータを保持したままクリーンに再起動するには `pnpm web:restart`、Electron デスクトップアプリを開発モードで起動するには `pnpm desktop:dev` を使用します。

<a id="ai-creator-tools"></a>

## AI 制作ツール

利用可能なモデルは OpenCreator アカウントの権限、ローカルの Codex 設定、または **設定 → AI サービス** の構成によって異なります。

| カテゴリ | ワークスペース | 機能 |
| --- | --- | --- |
| 動画 | **動画翻訳** | ローカル・公開動画または SRT のみの翻訳。Whisper / FunASR 文字起こし。LLM 字幕位置合わせと **123 の入力言語・124 の出力オプション（ピンインを含む）** への翻訳。二言語字幕、波形付き字幕エディター、AI 吹き替えまたはカスタム音声サンプル、横向き / 9:16 縦向き書き出し。 |
| 動画 | **動画ダウンロード** | `yt-dlp` を用いて 10 のプラットフォーム（YouTube、Bilibili、X / Twitter、TikTok、Instagram、抖音、Facebook、小紅書、Pinterest、Reddit）の公開動画を個別に解析・ダウンロードし、MP4 動画、MP3 音声、またはプラットフォームの SRT 字幕を書き出し。一部のサイトでは Cookie が必要です。 |
| 動画 | **動画生成** | プロンプトや参照メディアから Seedance、Kling、Veo でテキストからの動画生成および画像からの動画生成を実行。各バージョンのプレビュー、再生成、ダウンロードが可能。 |
| 動画 | **動画クリップ** | AI ハイライト検出と自動クリッピングにより、長尺動画を共有しやすいショートクリップに変換。 |
| 動画 / 音声 | **文字起こし** | 動画・音声のテキスト起こしを行い、プレーンテキストおよびダウンロード可能な SRT 字幕として書き出し。 |
| 画像 | **画像生成** | GPT Image、Seedream、Kling Image、Gemini でテキストからの画像生成および画像参照生成を実行。アスペクト比、解像度、生成枚数を設定可能。 |
| 画像 | **カバー生成** | スタイルプリセットまたはカスタムプロンプトと多言語タイトル制御で、動画サムネイルやカバー画像を生成。 |
| 音声 | **Text to Speech** | 声色、テンポ、感情表現を選べる AI ナレーション生成。API キー不要のネイティブ Edge TTS を含む。 |
| テキスト | **ショート動画台本** | プラットフォーム、対象読者、尺、トーンに合わせた撮影用の分割台本を生成し、編集・コピー・ダウンロード可能。 |

- **123 の入力言語と 124 の出力オプション（ピンイン出力を含む）**：原語名、英語名、中国語名、言語コードで検索できます。実際の音声認識と吹き替えの対応範囲は選択したモデルによって異なります。
- **SRT のみの翻訳と波形字幕エディター**：元動画なしで SRT ファイルを翻訳したり、再生に連動するタイムライン上で時間調整、分割・結合、検索・置換、スタイルのライブプレビューを行えます。
- **内蔵フォールバックフォントと RTL**：複雑な文字や右から左の言語の字幕を安定して描画し、取得可能な場合は完了数 / 総数をリアルタイム表示します。

## 制作テンプレート

OpenCreator および独立系クリエイターが作成した、画像生成・動画生成・カバーデザイン向けの再利用可能な AI プロンプトテンプレートを閲覧できます（作者表記と元ソースへのリンク付き）。制作例、プロンプト、設定を確認したうえで、**このテンプレートを使用** をクリックしてカスタマイズできます。

![制作例・設定・プロンプトを含む画像制作テンプレートの詳細](../images/product/creation-templates-detail-apex-summit-en.png)

<a id="examples"></a>

## 活用例

### 動画翻訳

以下の位置合わせ結果は、OpenCreator がまだ KrillinAI という名称だった時期に、46 分のローカル動画から手作業なしで 1 回の実行で生成されたものです。欠落や重複がなく、自然な文分割を実現しています。

![OpenCreator 字幕位置合わせの例](../images/examples/krillinai-subtitle-alignment.png)

<table width="100%">
<tr>
<td width="33%">

#### 字幕翻訳

https://github.com/user-attachments/assets/bba1ac0a-fe6b-4947-b58d-ba99306d0339

</td>
<td width="33%">

#### 吹き替え

https://github.com/user-attachments/assets/0b32fad3-c3ad-4b6a-abf0-0865f0dd2385

</td>
<td width="33%">

#### 縦向きモード

https://github.com/user-attachments/assets/c2c7b528-0ef8-4ba9-b8ac-f9f92f6d4e71

</td>
</tr>
</table>

> これらの動画例および字幕位置合わせ画像は、OpenCreator がまだ KrillinAI という名称を使用していた時期に制作されたものです。

#### 字幕エディター

原文と訳文の字幕を並べて表示し、同期動画プレビュー、波形タイムライン、カスタマイズ可能な字幕スタイルで編集できます。

![OpenCreator 字幕エディター](../images/examples/video-translation-subtitle-editor-en.png)

### 動画ダウンロード

10 のプラットフォームの公開動画リンクを解析し、形式を比較して、MP4・MP3・SRT 字幕をプロジェクトへ直接ダウンロードできます。利用できるかどうかは動画や地域によって異なり、一部のサイトでは Cookie が必要です。

<table align="center">
  <tr>
    <td align="center" width="48"><img src="../images/platforms/youtube.png" alt="YouTube" width="24" height="24" /><br /><small><small>YouTube</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/bilibili.png" alt="Bilibili" width="24" height="24" /><br /><small><small>Bilibili</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/x.png" alt="X" width="24" height="24" /><br /><small><small>X</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/tiktok.png" alt="TikTok" width="24" height="24" /><br /><small><small>TikTok</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/instagram.png" alt="Instagram" width="24" height="24" /><br /><small><small>Instagram</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/douyin.png" alt="抖音" width="24" height="24" /><br /><small><small>抖音</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/facebook.png" alt="Facebook" width="24" height="24" /><br /><small><small>Facebook</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/xiaohongshu.png" alt="小紅書" width="24" height="24" /><br /><small><small>小紅書</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/pinterest.png" alt="Pinterest" width="24" height="24" /><br /><small><small>Pinterest</small></small></td>
    <td align="center" width="48"><img src="../images/platforms/reddit.png" alt="Reddit" width="24" height="24" /><br /><small><small>Reddit</small></small></td>
  </tr>
</table>

![OpenCreator 動画ダウンロードの形式選択](../images/examples/video-downloader-formats-and-subtitles-en.png)

### 動画生成

Seedance を使用して、テキストプロンプトまたは参照画像から AI 動画を生成します。アスペクト比、解像度、長さを設定し、各バージョンをプレビュー・ダウンロードできます。

![OpenCreator の Seedance 動画生成](../images/examples/video-generation-seedance-en.png)

<a id="supported-ai-models"></a>

## 対応モデル

**OpenCreator 公式サービス**（API キー不要）、**Codex CLI カタログ / OpenAI 互換プロバイダー**、または **設定 → AI サービス**（BYOK）から接続できます。以下の例は認証情報、アカウント権限、プラットフォームによって異なります。

### 言語モデル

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

### 画像

<table>
<tr>
<td align="center" width="25%"><img src="../images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>GPT Image</strong></td>
<td align="center" width="25%"><img src="../images/models/jimeng.png" alt="Jimeng" width="40" height="40" /><br /><strong>Seedream 4.0</strong><br />Jimeng</td>
<td align="center" width="25%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1</strong><br />Kling Image</td>
<td align="center" width="25%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Nano Banana</strong><br />Gemini 2.5 Flash Image</td>
</tr>
</table>

### 動画

<table>
<tr>
<td align="center" width="33%"><img src="../images/models/seedance.png" alt="Seedance" width="40" height="40" /><br /><strong>Seedance 2.5</strong></td>
<td align="center" width="33%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1 Master</strong></td>
<td align="center" width="33%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Veo 3.1</strong></td>
</tr>
</table>

### 音声と文字起こし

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

ローカル文字起こしには、対応環境で faster-whisper、WhisperKit、whisper.cpp、FunASR も使用できます。

<a id="skills-and-mcp"></a>

## Skills と MCP

[`skills/`](../../skills/) ディレクトリには、内蔵の KrillinAI CLI を操作する Agent 向けの再利用可能な指針が含まれています：

| Skill | 機能 |
| --- | --- |
| [KrillinAI CLI](../../skills/krillinai-cli/SKILL.md) | コマンドの選択、設定の確認、進捗・マニフェスト・出力・エラーの解釈 |
| [字幕生成](../../skills/krillinai-subtitle/SKILL.md) | プラットフォームの字幕取得またはメディアの文字起こし、字幕翻訳、二言語字幕や縦型動画向け短文字幕の生成 |
| [TTS](../../skills/krillinai-tts/SKILL.md) | 字幕から対象言語の吹き替えを生成し、必要に応じて吹き替え動画を作成 |
| [横型レンダリング](../../skills/krillinai-render-horizontal/SKILL.md) | 二言語字幕付き横型動画、または吹き替え音声と対象言語字幕付き動画を生成 |
| [縦型レンダリング](../../skills/krillinai-render-vertical/SKILL.md) | タイトル、二言語字幕、吹き替えを含む縦型動画を合成 |
| [カバー生成](../../skills/krillinai-cover/SKILL.md) | 完成したテキストプロンプトからカバー画像を生成し、画像と最終プロンプトを保存 |
| [パイプライン計画](../../skills/krillinai-pipeline/SKILL.md) | dry-run モードで複数段階の出力計画を検証し、実際の処理は各段階の Skills で個別に実行 |

- **カスタム `SKILL.md` Skills**：Skill マーケットを閲覧し、インストール済みのローカル Skill を入力欄の `/` または追加メニューから呼び出せます。
- **Codex ネイティブ MCP**：別エンジンではなく、標準の Codex MCP コマンドと設定で外部ツールを接続します。
- **プロジェクトと定期実行タスク**：Agent の会話をプロジェクト別に整理し、バックグラウンドの Run をキュー投入・中断したり、タイムラインで承認を確認したり、専用スレッドで定期タスクを実行できます。

<a id="architecture-and-development"></a>

## アーキテクチャと開発

```text
ブラウザーアクセス / Desktop ホスト（共通 Web ビルド + Electron）
                              │
                              ▼
         クリエイター体験（apps/web · React · Vite）
                              │
         コラボレーションコア（共有ステート · バージョン）
                              │  Runtime API + SSE
       ローカル Runtime（apps/daemon · Fastify · スケジュール）
            ┌─────────────────┼─────────────────┐
            ▼                 ▼                 ▼
       ローカルデータ      Codex エンジン     メディアツールチェーン
     SQLite · Files    CLI · Skills · MCP  FFmpeg · yt-dlp · Whisper
```

```text
OpenCreator/
├── apps/       # web (React UI), daemon (Fastify Runtime), desktop (Electron), harness
├── packages/   # config, protocol, skill-market, writing-templates
├── runtime/    # krillinai（内蔵 Go メディア・字幕 CLI/エンジン）
├── skills/     # 再利用可能な KrillinAI 動画ワークフロー Skills
├── template/   # 制作テンプレート（image-generation, video-generation, cover-generator）
├── docs/       # 設計書、API リファレンス、運用手順、多言語化、テストレポート
└── scripts/    # ビルド、パッケージング、検証スクリプト
```

| コマンド | 用途 |
| --- | --- |
| `pnpm web:dev` | オンデマンドのローカル daemon 付きで Web 開発サーバー（`http://127.0.0.1:19861/`）を起動 |
| `pnpm desktop:dev` | 依存関係をビルドし、Electron Desktop を開発モードで起動 |
| `pnpm desktop:dist` | 現在のプラットフォーム向けに Desktop インストーラーをビルド |
| `pnpm test` / `pnpm typecheck` / `pnpm build` | テスト、TypeScript 型チェック、ワークスペースビルドを実行 |
| `pnpm e2e` | Web Playwright E2E テストを実行 |

レビューと検証の基準は [CONTRIBUTING.md](../../CONTRIBUTING.md#what-reviewers-check) を、署名・公証・リリース向けパッケージングは [Desktop リリース手順書](../operations/opencreator-desktop-release-runbook.md) を参照してください。

<a id="documentation"></a>

## ドキュメント

- **OpenCreator を使う：** [クイックスタート](#quick-start) · [ユーザーガイドとトラブルシューティング](../opencreator-user-guide-and-troubleshooting.md)
- **開発と拡張：** [コントリビューションガイド](../../CONTRIBUTING.md) · [行動規範](../../CODE_OF_CONDUCT.md) · [Skill の貢献ガイド](../contributing/skills-contributing.md) · [制作テンプレートの貢献ガイド](../contributing/templates-contributing.md) · [Runtime API v1](../runtime-api-for-ui-v1.md) · [ビジュアルコンポーネントガイドライン](../visual-component-guidelines.md)
- **保守とリリース：** [Codex ネイティブ Runtime 設計](../2026-07-03-codex-native-agent-runtime-design.md) · [Desktop リリース手順書](../operations/opencreator-desktop-release-runbook.md) · [Windows Desktop リリースガイド](../operations/opencreator-desktop-windows-release.md)

<a id="community"></a>

## コミュニティ

<p>OpenCreator は<strong>少なくとも110の国と地域</strong>の GitHub ユーザーから Star を獲得しています。</p>

<img src="../images/star-coverage-map.svg" alt="OpenCreator に Star を付けた GitHub ユーザーの国と地域を示す世界地図" width="760" />

### コントリビューター

コード、ドキュメント、フィードバック、Issue 報告、Skills、イラスト、アイデアを通じて参加してくださったすべての方に感謝します。この README の一覧は、GitHub が自動生成する Contributors グラフとは別に管理されています。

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

### コントリビューション

| 種類 | 貢献内容 | 配置先 | PR の目安 |
| --- | --- | --- | --- |
| コード | 不具合修正、制作ワークフロー、共通機能 | `apps/web/`、`apps/daemon/` | テスト付きの独立した PR 1 件 |
| Skills | 再利用可能な Agent ワークフロー | [`skills/`](../../skills/) | `SKILL.md` と任意の参照資料を含むフォルダー 1 つ → [ガイド](../contributing/skills-contributing.md) |
| 制作テンプレート | 再利用可能な画像・動画・カバープリセット | [`template/`](../../template/) | `template.json` とアセットを含むフォルダー 1 つ → [ガイド](../contributing/templates-contributing.md) |
| イラスト・デザイン | オリジナルのイラスト、アイコン、UI デザイン | 合意したアセット配置先 | プレビュー、ソースファイル、ライセンスを含む PR 1 件 |
| サードパーティ連携 | AI / メディアプロバイダー対応 | 関連する Web または Daemon モジュール | エラー処理、認証情報の安全性、テストを含む PR 1 件 |
| ドキュメント・翻訳 | ドキュメント改善や新言語の追加 | `README.md`、`docs/`、`docs/<locale>/` | PR 1 件 |

ローカル環境構築、レビュー基準、よくある却下理由は [CONTRIBUTING.md](../../CONTRIBUTING.md)（英語および 10 言語の翻訳あり）を参照してください。**翻訳方針：** ルートの `README.md` を正本となる英語ドキュメントとし、保守対象の翻訳は `docs/<locale>/README.md` に配置したうえで、完全に翻訳・同期された後にのみ言語切り替えへ追加します。

## Star 履歴

OpenCreator の旧称は KrillinAI です。このグラフにはリネーム前後を通じたリポジトリの全履歴が含まれています。

[![OpenCreator Star 履歴](https://api.star-history.com/svg?repos=krillinai/OpenCreator&type=date)](https://www.star-history.com/?type=date&repos=krillinai%2FOpenCreator)

## 関連プロジェクト

| プロジェクト | 役割 |
| --- | --- |
| [OpenAI Codex](https://github.com/openai/codex) | モデル利用、推論、ツール呼び出し、セッション、Skills、MCP 連携を支える Agent 実行エンジン。 |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | 対応する公開メディアリンクを解析し、利用可能な形式を一覧表示して動画・音声をダウンロード。 |
| [FFmpeg](https://ffmpeg.org/) | FFmpeg と ffprobe がメディア変換、合成、フレーム抽出、出力検証を処理。 |
| [Whisper](https://github.com/openai/whisper)、[whisper.cpp](https://github.com/ggml-org/whisper.cpp)、[faster-whisper](https://github.com/SYSTRAN/faster-whisper)、[WhisperKit](https://github.com/argmaxinc/WhisperKit) | Runtime で利用可能な機能に応じて選択する、クラウドおよび各プラットフォーム向けのローカル音声文字起こし手段。 |
| [React](https://react.dev/) | Web と Desktop で共有するユーザーインターフェースの基盤。 |
| [Fastify](https://fastify.dev/) | ローカル Runtime の HTTP・API 基盤。 |
| [Electron](https://www.electronjs.org/) | ネイティブなシステム機能、アプリのライフサイクル、パッケージングを担う Desktop ホスト。 |
| [SQLite](https://www.sqlite.org/) | プロジェクト、会話、Runs、スケジュール、メモリなどのワークスペースデータをローカルに保存。 |
| [Model Context Protocol](https://modelcontextprotocol.io/) | 外部ツールやサービスを Agent ワークスペースへ接続するためのオープンプロトコル。 |

---

<div align="center">

**OpenCreator · ローカルで制作し、継続的に取り組む。**

</div>
