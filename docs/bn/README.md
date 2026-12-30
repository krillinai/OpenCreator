<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../images/OpenCreator_logo_vector_dark.svg" />
    <img src="../images/OpenCreator_logo_vector.svg" alt="OpenCreator" width="380" />
  </picture>
  <br />
  নির্মাতাদের জন্য ওপেন-সোর্স AI কর্মক্ষেত্র ও Skills
</h1>

<p>স্ক্রিপ্ট, ভিডিও, ছবি, কণ্ঠ, অনুবাদ ও সম্পাদনার জন্য ভিজ্যুয়াল সেটিংস, পুনর্ব্যবহারযোগ্য Skills এবং Agent এক কর্মক্ষেত্রে আনুন।</p>

<p><strong>OpenCreator আগে KrillinAI নামে পরিচিত ছিল।</strong></p>

<a href="https://trendshift.io/repositories/13360" target="_blank"><img src="https://trendshift.io/api/badge/repositories/13360" alt="OpenCreator, আগে KrillinAI: Trendshift-এ দিনের শীর্ষ রিপোজিটরি" width="250" height="55" /></a>

[English](../../README.md) | [简体中文](../zh/README.md) | [日本語](../ja/README.md) | [한국어](../ko/README.md) | [Bahasa Indonesia](../id/README.md) | [Español](../es/README.md) | [Français](../fr/README.md) | [Deutsch](../de/README.md) | [Português](../pt/README.md) | [Русский](../ru/README.md) | [العربية](../ar/README.md) | [ภาษาไทย](../th/README.md) | [Türkçe](../tr/README.md) | [हिन्दी](../hi/README.md) | **বাংলা** | [اردو](../ur/README.md) | [Tiếng Việt](../vi/README.md) | [Filipino](../fil/README.md)

[![GitHub Stars](https://badgen.net/github/stars/krillinai/OpenCreator?icon=github&label=Stars&color=EAB308)](https://github.com/krillinai/OpenCreator/stargazers)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Bilibili](https://img.shields.io/badge/dynamic/json?label=Bilibili&query=%24.data.follower&suffix=%E7%B2%89%E4%B8%9D&url=https%3A%2F%2Fapi.bilibili.com%2Fx%2Frelation%2Fstat%3Fvmid%3D242124650&logo=bilibili&color=00A1D6&labelColor=FE7398&logoColor=FFFFFF)](https://space.bilibili.com/242124650)
[![AtomGit G-Star](https://img.shields.io/badge/AtomGit-G--Star-DA203E?style=flat)](https://atomgit.com/krillinai/OpenCreator)
[![X](https://img.shields.io/badge/X-Follow-000000?logo=x&logoColor=white)](https://x.com/OpenCreatorHQ)
[![QQ Group](https://img.shields.io/badge/QQ-Join%20Group-12B7F5?logo=qq&logoColor=white)](https://qm.qq.com/q/kc2cNpQ42A)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white)](https://discord.gg/wnzKcJntQ)

<p>
  <a href="https://github.com/krillinai/OpenCreator/releases/latest"><img src="https://img.shields.io/badge/Download-Desktop%20App-111827?style=for-the-badge&logo=github&logoColor=white" height="32" alt="Desktop অ্যাপ ডাউনলোড করুন" /></a>
  &nbsp;
  <a href="https://www.open-creator.ai/"><img src="https://img.shields.io/badge/Without%20A%20Key%3F-Try%20Our%20Models-EA580C?style=for-the-badge" height="32" alt="API কী নেই? আমাদের মডেল ব্যবহার করে দেখুন" /></a>
</p>

[পরিচিতি](#overview) · [দ্রুত শুরু](#quick-start) · [AI নির্মাণ টুল](#ai-creator-tools) · [উদাহরণ](#examples) · [সমর্থিত মডেল](#supported-ai-models) · [Skills ও MCP](#skills-and-mcp) · [ডেভেলপমেন্ট](#architecture-and-development) · [নথিপত্র](#documentation) · [কমিউনিটি](#community) · [স্পনসর](#sponsors)

</div>

![ভিডিও অনুবাদ, ভিডিও তৈরি, ছবি তৈরি এবং ভিডিও ডাউনলোডের জন্য OpenCreator AI নির্মাতা কর্মক্ষেত্র ড্যাশবোর্ড](../images/opencreator-home-en.png)

<a id="sponsors"></a>

## স্পনসর

> স্পনসরড প্লেসমেন্ট। Metaso এবং Swiftproxy হলো OpenCreator-এর পেইড স্পনসর।

### ভিডিও জেনারেশন API | Metaso

<a href="https://metaso.cn/minimax-h3/?s=opcre" target="_blank">
  <img src="../images/sponsors/metaso-logo.png" alt="Metaso — Video Generation API" width="280" />
</a>

- **MiniMax H3**: মাত্র **¥0.01/সেকেন্ড** থেকে ভিডিও জেনারেশন, 8,000টি GPU দ্বারা চালিত — **768P মাত্র ¥0.01/সেকেন্ড থেকে**, **1080P মাত্র ¥0.016/সেকেন্ড থেকে**। OpenAI-সামঞ্জস্যপূর্ণ API এবং ComfyUI সমর্থনসহ সরাসরি 30 সেকেন্ড পর্যন্ত ভিডিও তৈরি করুন—লোকাল ডিপ্লয়মেন্টের চেয়েও সাশ্রয়ী।
- **HappyWan**: সীমিত সময়ের ছাড় — **42% ছাড়**!

[এক্সক্লুসিভ লিংক দিয়ে রেজিস্টার করুন](https://metaso.cn/minimax-h3/?s=opcre) এবং বোনাস ক্রেডিট ও এক্সক্লুসিভ ছাড় উপভোগ করুন।

---

### Swiftproxy

<a href="https://www.swiftproxy.net/?ref=opencreator" target="_blank">
  <img src="../images/sponsors/swiftproxy-banner.png" alt="Swiftproxy" width="640" />
</a>

**[Swiftproxy](https://www.swiftproxy.net/?ref=opencreator)** 220-এর বেশি লোকেশনে রোটেটিং ও স্ট্যাটিক রেসিডেনশিয়াল প্রক্সি সরবরাহ করে, যা ক্রিয়েটরদের গ্লোবাল কনটেন্ট অ্যাক্সেস, মিডিয়া ডাউনলোড ও অঞ্চল-নির্দিষ্ট অনলাইন ওয়ার্কফ্লো পরিচালনায় সহায়তা করে। নমনীয় জিও-টার্গেটিং, মেয়াদ না ফুরিয়ে যাওয়া ট্রাফিক এবং ফ্রি টেস্টিং উপভোগ করুন।

<a id="overview"></a>

## পরিচিতি

OpenCreator হলো **Codex CLI**-এর ওপর নির্মিত একটি লোকাল-ফার্স্ট ওপেন-সোর্স AI ক্রিয়েটর স্টুডিও। এটি **AI ভিডিও অনুবাদ**, **দ্বিভাষিক সাবটাইটেল**, **AI ডাবিং**, **ভিডিও ডাউনলোড**, **AI ভিডিও ও ছবি তৈরি**, **টেক্সট-টু-স্পিচ**, পুনর্ব্যবহারযোগ্য **Skills** এবং **Model Context Protocol (MCP)** সংযোগের জন্য ভিজ্যুয়াল টুল ও স্বায়ত্তশাসিত Agent কর্মপ্রবাহকে একটি অভিন্ন **React Web** ও **Electron Desktop** অ্যাপে একত্রিত করে।

- **Codex-ভিত্তিক Agent ও MCP**: Codex CLI-এর Agent লুপ, যুক্তি, টুল কল, স্থানীয় `SKILL.md` Skills এবং Codex-নেটিভ MCP পুনর্ব্যবহার করে।
- **প্রস্তুত Desktop অ্যাপ**: macOS ও Windows-এর জন্য অন্তর্ভুক্ত Codex CLI; **সাইন-ইন মোড** (100 ফ্রি ট্রায়াল ক্রেডিট, API কী লাগে না) অথবা **স্থানীয় মোড** (ChatGPT সাইন-ইন, Codex API কী বা OpenAI-সামঞ্জস্যপূর্ণ প্রদানকারী) দিয়ে শুরু করুন।
- **ভিজ্যুয়াল টুল + Agent কথোপকথন**: নির্ধারিত কর্মক্ষেত্র বা স্বাভাবিক ভাষায় একটি অভিন্ন কর্মপ্রবাহ অবস্থা ও অবিনাশী সংস্করণ ইতিহাসের ওপর কাজ করুন।
- **বহুমাধ্যমে সৃষ্টি ও টেমপ্লেট**: ভিডিও অনুবাদ, সাবটাইটেল সম্পাদনা, ভিডিও ডাউনলোড, AI ভিডিও/ছবি/কভার তৈরি, ভয়েসওভার, ক্লিপ কাটা, প্রতিলিপি তৈরি এবং বাছাই করা প্রম্পট টেমপ্লেট।
- **লোকাল-ফার্স্ট গোপনীয়তা**: প্রকল্প, মিডিয়া আউটপুট, শংসাপত্র ও সংবেদনশীল তথ্য বাদ দেওয়া লগ ডিফল্টভাবে স্থানীয় থাকে (ব্যাকআপ ও সংরক্ষণের বিবরণে [ব্যবহার নির্দেশিকা](../opencreator-user-guide-and-troubleshooting.md) দেখুন)।
- **43টি ইন্টারফেস ভাষা ও RTL সমর্থন**: স্বয়ংক্রিয় সিস্টেম ভাষা শনাক্তকরণ এবং আরবি, ফারসি, উর্দু ও হিব্রুর জন্য ডান থেকে বাম (RTL) বিন্যাস।

<a id="quick-start"></a>

## দ্রুত শুরু

### Desktop অ্যাপ ডাউনলোড করুন

[সর্বশেষ OpenCreator রিলিজ](https://github.com/krillinai/OpenCreator/releases/latest) থেকে macOS (Apple Silicon / Intel) বা Windows x64-এর ইনস্টলার ডাউনলোড করুন। Node.js বা pnpm লাগে না — Codex CLI অন্তর্ভুক্ত এবং স্থানীয় Runtime নিজেই চালু হয়।

- **সাইন-ইন মোড (API কী লাগবে না)**: `https://www.open-creator.ai/device` দিয়ে সাইন ইন করে **100 ফ্রি ট্রায়াল ক্রেডিট** নিন এবং সরাসরি অফিশিয়াল ক্লাউড মডেল ব্যবহার করুন।
- **স্থানীয় মোড (BYOK / স্থানীয় Codex)**: বিদ্যমান ChatGPT সাইন-ইন বা Codex API কী পুনর্ব্যবহার করুন, অথবা **Settings → AI Services** থেকে যেকোনো OpenAI-সামঞ্জস্যপূর্ণ প্রদানকারী যুক্ত করুন (কী-বিহীন নেটিভ Edge TTS অন্তর্ভুক্ত)।

![স্থানীয় Codex বা OpenAI-সামঞ্জস্যপূর্ণ AI মডেল প্রদানকারী যুক্ত করার OpenCreator Desktop সেটআপ স্ক্রিন](../images/product/opencreator-codex-setup.png)

সাহায্য লাগবে? [ব্যবহার নির্দেশিকা ও সমস্যা সমাধান](../opencreator-user-guide-and-troubleshooting.md) দেখুন।

### সোর্স কোড থেকে চালান

প্রয়োজন: **Node.js 22+**, **pnpm 9.15.0** এবং `PATH`-এ **Codex CLI**:

```bash
git clone https://github.com/krillinai/OpenCreator.git
cd OpenCreator
corepack enable
pnpm install
pnpm web:dev
```

`http://127.0.0.1:19861/` খুলুন। স্থানীয় ডেটা রেখে পরিচ্ছন্নভাবে পুনরায় চালু করতে `pnpm web:restart` এবং ডেভেলপমেন্ট মোডে Electron Desktop অ্যাপ চালু করতে `pnpm desktop:dev` চালান।

<a id="ai-creator-tools"></a>

## AI নির্মাণ টুল

উপলব্ধ মডেল আপনার OpenCreator অ্যাকাউন্টের অ্যাক্সেস, স্থানীয় Codex সেটআপ অথবা **Settings → AI Services** কনফিগারেশনের ওপর নির্ভর করে।

| বিভাগ | কর্মক্ষেত্র | সুবিধা |
| --- | --- | --- |
| ভিডিও | **ভিডিও অনুবাদ** | স্থানীয়/সর্বজনীন ভিডিও বা শুধু SRT অনুবাদ; Whisper / FunASR প্রতিলিপি; **123টি উৎস ভাষা এবং 124টি লক্ষ্য বিকল্পে (পিনইনসহ)** LLM সাবটাইটেল সারিবিন্যাস ও অনুবাদ; দ্বিভাষিক সাবটাইটেল, ওয়েভফর্ম সাবটাইটেল সম্পাদক, AI ডাবিং বা নিজস্ব কণ্ঠের নমুনা এবং অনুভূমিক / 9:16 উল্লম্ব রপ্তানি। |
| ভিডিও | **ভিডিও ডাউনলোডার** | `yt-dlp` দিয়ে 10টি প্ল্যাটফর্মের (YouTube, Bilibili, X / Twitter, TikTok, Instagram, Douyin, Facebook, Xiaohongshu, Pinterest, Reddit) পৃথক সর্বজনীন ভিডিও বিশ্লেষণ ও ডাউনলোড; MP4 ভিডিও, MP3 অডিও বা প্ল্যাটফর্ম SRT সাবটাইটেল রপ্তানি। কিছু উৎসে কুকি লাগতে পারে। |
| ভিডিও | **ভিডিও তৈরি** | প্রম্পট ও রেফারেন্স মিডিয়া থেকে Seedance, Kling বা Veo দিয়ে টেক্সট-টু-ভিডিও ও ইমেজ-টু-ভিডিও তৈরি; প্রতিটি সংস্করণ দেখুন, পুনরায় তৈরি করুন এবং ডাউনলোড করুন। |
| ভিডিও | **ভিডিও ক্লিপস** | দীর্ঘ ভিডিওকে শেয়ারযোগ্য ছোট ক্লিপে রূপান্তর করতে AI হাইলাইট শনাক্তকরণ ও স্বয়ংক্রিয় ক্লিপ তৈরি। |
| ভিডিও / অডিও | **প্রতিলিপি** | পরিচ্ছন্ন টেক্সট ও ডাউনলোডযোগ্য SRT সাবটাইটেল রপ্তানিসহ ভিডিও ও অডিওর বাক্-থেকে-টেক্সট প্রতিলিপি। |
| ছবি | **ছবি তৈরি** | GPT Image, Seedream, Kling Image বা Gemini দিয়ে টেক্সট-টু-ইমেজ ও ইমেজ-টু-ইমেজ/রেফারেন্স ছবি তৈরি; অনুপাত, রেজোলিউশন ও সংখ্যা নির্ধারণ করুন। |
| ছবি | **কভার জেনারেটর** | বহুভাষিক শিরোনাম নিয়ন্ত্রণসহ স্টাইল প্রিসেট বা নিজস্ব প্রম্পট থেকে ভিডিও থাম্বনেইল ও কভার তৈরি। |
| অডিও | **Text to Speech** | কণ্ঠ, গতি ও আবেগ নিয়ন্ত্রণসহ AI ভয়েসওভার, কী-বিহীন নেটিভ Edge TTS অন্তর্ভুক্ত। |
| লেখা | **ছোট ভিডিওর স্ক্রিপ্ট** | প্ল্যাটফর্ম, দর্শক, সময়কাল ও সুর অনুযায়ী শুটিং-উপযোগী ভাগ করা স্ক্রিপ্ট; সম্পাদনা, কপি বা ডাউনলোড করুন। |

- **123টি উৎস ভাষা ও 124টি লক্ষ্য বিকল্প (পিনইন আউটপুটসহ)**: স্থানীয়, ইংরেজি, চীনা নাম বা কোড দিয়ে খুঁজুন। প্রকৃত ASR ও ডাবিং সমর্থন নির্বাচিত মডেলের ওপর নির্ভর করে।
- **শুধু SRT অনুবাদ ও ওয়েভফর্ম সাবটাইটেল সম্পাদক**: মূল ভিডিও ছাড়াই SRT অনুবাদ করুন, অথবা প্লেব্যাক-যুক্ত টাইমলাইনে সময় বদলান, কিউ ভাগ/একত্র করুন, খুঁজে প্রতিস্থাপন করুন এবং লাইভ শৈলী দেখুন।
- **অন্তর্ভুক্ত বিকল্প ফন্ট ও RTL**: জটিল লিপি ও ডান থেকে বাম ভাষায় নির্ভরযোগ্য সাবটাইটেল রেন্ডারিং, পাওয়া গেলে সম্পন্ন/মোট সংখ্যার লাইভ হিসাবসহ।

## সৃজনশীল টেমপ্লেট

OpenCreator ও স্বাধীন নির্মাতাদের তৈরি ছবি, ভিডিও ও কভার ডিজাইনের পুনর্ব্যবহারযোগ্য AI প্রম্পট টেমপ্লেট (নির্মাতার কৃতিত্ব ও মূল উৎসের লিংকসহ) দেখুন। নমুনা ফলাফল, প্রম্পট ও সেটিংস দেখে **Use this template**-এ ক্লিক করে নিজের মতো সাজিয়ে নিন।

![নমুনা ফলাফল, সেটিংস ও প্রম্পটসহ ছবি তৈরির টেমপ্লেট বিবরণ](../images/product/creation-templates-detail-apex-summit-en.png)

<a id="examples"></a>

## উদাহরণ

### ভিডিও অনুবাদ

OpenCreator যখন KrillinAI নামে পরিচিত ছিল তখন তৈরি নিচের সারিবিন্যাস ফলাফলটি 46 মিনিটের একটি স্থানীয় ভিডিও থেকে হাতে কোনো সম্পাদনা ছাড়াই একবারে উৎপন্ন — পূর্ণ কভারেজ, কোনো ওভারল্যাপ নেই এবং স্বাভাবিক বিভাজন।

![OpenCreator সাবটাইটেল সারিবিন্যাসের উদাহরণ](../images/examples/krillinai-subtitle-alignment.png)

<table width="100%">
<tr>
<td width="33%">

#### সাবটাইটেল অনুবাদ

https://github.com/user-attachments/assets/bba1ac0a-fe6b-4947-b58d-ba99306d0339

</td>
<td width="33%">

#### ডাবিং

https://github.com/user-attachments/assets/0b32fad3-c3ad-4b6a-abf0-0865f0dd2385

</td>
<td width="33%">

#### পোর্ট্রেট মোড

https://github.com/user-attachments/assets/c2c7b528-0ef8-4ba9-b8ac-f9f92f6d4e71

</td>
</tr>
</table>

> এই ভিডিও উদাহরণগুলো ও সাবটাইটেল সারিবিন্যাসের ছবিটি OpenCreator যখন KrillinAI নাম ব্যবহার করত তখন তৈরি।

#### সাবটাইটেল সম্পাদক

একই সঙ্গে চালানো ভিডিও প্রিভিউ, ওয়েভফর্ম টাইমলাইন ও কাস্টমাইজযোগ্য সাবটাইটেল শৈলীসহ উৎস ও অনূদিত সাবটাইটেলের পাশাপাশি সম্পাদনা।

![OpenCreator সাবটাইটেল সম্পাদক](../images/examples/video-translation-subtitle-editor-en.png)

### ভিডিও ডাউনলোডার

10টি প্ল্যাটফর্মের সর্বজনীন ভিডিও লিংক বিশ্লেষণ করুন, ফরম্যাট তুলনা করুন এবং MP4, MP3 বা SRT সাবটাইটেল সরাসরি প্রকল্পে ডাউনলোড করুন। প্রাপ্যতা ভিডিও ও অঞ্চলভেদে ভিন্ন হতে পারে; কিছু উৎসে প্ল্যাটফর্ম কুকি লাগতে পারে।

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

![OpenCreator ভিডিও ডাউনলোডার ফরম্যাট নির্বাচন](../images/examples/video-downloader-formats-and-subtitles-en.png)

### ভিডিও তৈরি

Seedance দিয়ে প্রম্পট বা রেফারেন্স ছবি থেকে AI ভিডিও তৈরি করুন; সংস্করণভিত্তিক প্রিভিউ ও ডাউনলোডসহ অনুপাত, রেজোলিউশন ও সময়কাল নির্ধারণ করুন।

![Seedance দিয়ে OpenCreator ভিডিও তৈরি](../images/examples/video-generation-seedance-en.png)

<a id="supported-ai-models"></a>

## সমর্থিত AI মডেল

**OpenCreator অফিশিয়াল পরিষেবা** (API কী লাগে না), **Codex CLI ক্যাটালগ / OpenAI-সামঞ্জস্যপূর্ণ প্রদানকারী**, অথবা **Settings → AI Services** (BYOK) দিয়ে সংযুক্ত হন। নিচের উদাহরণ শংসাপত্র, অ্যাকাউন্টের অ্যাক্সেস ও প্ল্যাটফর্মের ওপর নির্ভরশীল।

### ভাষা মডেল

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

### ছবি

<table>
<tr>
<td align="center" width="25%"><img src="../images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>GPT Image</strong></td>
<td align="center" width="25%"><img src="../images/models/jimeng.png" alt="Jimeng" width="40" height="40" /><br /><strong>Seedream 4.0</strong><br />Jimeng</td>
<td align="center" width="25%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1</strong><br />Kling Image</td>
<td align="center" width="25%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Nano Banana</strong><br />Gemini 2.5 Flash Image</td>
</tr>
</table>

### ভিডিও

<table>
<tr>
<td align="center" width="33%"><img src="../images/models/seedance.png" alt="Seedance" width="40" height="40" /><br /><strong>Seedance 2.5</strong></td>
<td align="center" width="33%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1 Master</strong></td>
<td align="center" width="33%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Veo 3.1</strong></td>
</tr>
</table>

### কণ্ঠ ও প্রতিলিপি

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

স্থানীয় প্রতিলিপি উপলব্ধ থাকলে `faster-whisper`, `WhisperKit`, `whisper.cpp` ও `FunASR`-ও সমর্থন করে।

<a id="skills-and-mcp"></a>

## Skills ও MCP

[`skills/`](../../skills/) ডিরেক্টরিতে সংযুক্ত KrillinAI CLI চালানোর জন্য Agent-এর পুনর্ব্যবহারযোগ্য নির্দেশনা আছে:

| Skill | সুবিধা |
| --- | --- |
| [KrillinAI CLI](../../skills/krillinai-cli/SKILL.md) | কমান্ড নির্বাচন, কনফিগারেশন যাচাই এবং অগ্রগতি, ম্যানিফেস্ট, আউটপুট ও ত্রুটি বোঝা |
| [সাবটাইটেল](../../skills/krillinai-subtitle/SKILL.md) | ক্যাপশন ডাউনলোড বা প্রতিলিপি, অনুবাদ এবং দ্বিভাষিক বা উল্লম্ব ভিডিওর ছোট সাবটাইটেল |
| [TTS](../../skills/krillinai-tts/SKILL.md) | সাবটাইটেল থেকে লক্ষ্য ভাষায় ডাবিং এবং ঐচ্ছিক ডাব করা ভিডিও |
| [অনুভূমিক রেন্ডার](../../skills/krillinai-render-horizontal/SKILL.md) | দ্বিভাষিক সাবটাইটেল বা ডাব অডিও ও লক্ষ্য ভাষার সাবটাইটেলসহ অনুভূমিক ভিডিও |
| [উল্লম্ব রেন্ডার](../../skills/krillinai-render-vertical/SKILL.md) | শিরোনাম, দ্বিভাষিক সাবটাইটেল বা ডাবিংসহ উল্লম্ব ভিডিও |
| [কভার](../../skills/krillinai-cover/SKILL.md) | পূর্ণ টেক্সট প্রম্পট থেকে কভার তৈরি, ছবি ও চূড়ান্ত প্রম্পট সংরক্ষণ |
| [পাইপলাইন পরিকল্পনা](../../skills/krillinai-pipeline/SKILL.md) | বহু-ধাপ আউটপুট পরিকল্পনা dry-run-এ যাচাই; বাস্তব কাজ সংশ্লিষ্ট ধাপের Skills দিয়ে চালানো |

- **নিজস্ব `SKILL.md` Skills**: Skill মার্কেটপ্লেস দেখুন এবং কম্পোজারে `/` বা যোগ মেনু দিয়ে ইনস্টল করা যেকোনো স্থানীয় Skill চালান।
- **Codex-নেটিভ MCP**: আলাদা ইঞ্জিন না রেখে মানসম্মত Codex MCP কমান্ড ও কনফিগারেশনের মাধ্যমে বাইরের টুল যুক্ত করুন।
- **প্রকল্প ও নির্ধারিত কাজ**: প্রকল্প অনুযায়ী Agent কথোপকথন সাজান, পটভূমির Run সারিতে রাখুন বা থামান, টাইমলাইনে অনুমোদন দেখুন এবং পুনরাবৃত্তিমূলক কাজ নির্ধারিত থ্রেডে চালান।

<a id="architecture-and-development"></a>

## স্থাপত্য ও ডেভেলপমেন্ট

```text
ব্রাউজার অ্যাক্সেস  /  Desktop হোস্ট (অভিন্ন Web বিল্ড + Electron)
                              │
                              ▼
         নির্মাতা অভিজ্ঞতা (apps/web · React · Vite)
                              │
         সহযোগিতা কোর (অভিন্ন অবস্থা · সংস্করণ)
                              │  Runtime API + SSE
       স্থানীয় Runtime (apps/daemon · Fastify · সময়সূচি)
            ┌─────────────────┼─────────────────┐
            ▼                 ▼                 ▼
       স্থানীয় ডেটা       Codex ইঞ্জিন       মিডিয়া টুলচেইন
     SQLite · ফাইল     CLI · Skills · MCP  FFmpeg · yt-dlp · Whisper
```

```text
OpenCreator/
├── apps/       # web (React UI), daemon (Fastify Runtime), desktop (Electron), harness
├── packages/   # config, protocol, skill-market, writing-templates
├── runtime/    # krillinai (অন্তর্ভুক্ত Go মিডিয়া ও সাবটাইটেল CLI/ইঞ্জিন)
├── skills/     # পুনর্ব্যবহারযোগ্য KrillinAI ভিডিও কর্মপ্রবাহ Skills
├── template/   # সৃজনশীল টেমপ্লেট (image-generation, video-generation, cover-generator)
├── docs/       # ডিজাইন নথি, API রেফারেন্স, রানবুক, অনুবাদ ও পরীক্ষার রিপোর্ট
└── scripts/    # বিল্ড, প্যাকেজিং ও যাচাই স্ক্রিপ্ট
```

| কমান্ড | উদ্দেশ্য |
| --- | --- |
| `pnpm web:dev` | প্রয়োজনে স্থানীয় daemon-সহ Web ডেভ সার্ভার (`http://127.0.0.1:19861/`) চালু করুন |
| `pnpm desktop:dev` | নির্ভরতা বিল্ড করে ডেভ মোডে Electron Desktop চালু করুন |
| `pnpm desktop:dist` | বর্তমান প্ল্যাটফর্মের জন্য Desktop ইনস্টলার বিল্ড করুন |
| `pnpm test` / `pnpm typecheck` / `pnpm build` | পরীক্ষা, TypeScript যাচাই ও কর্মক্ষেত্র বিল্ড চালান |
| `pnpm e2e` | Web Playwright E2E পরীক্ষা চালান |

পর্যালোচনা ও যাচাই মানদণ্ডের জন্য [CONTRIBUTING.md](../../CONTRIBUTING.md#what-reviewers-check) এবং সাইনিং, নোটারাইজেশন ও রিলিজ প্যাকেজিংয়ের জন্য [Desktop রিলিজ রানবুক](../operations/opencreator-desktop-release-runbook.md) দেখুন।

<a id="documentation"></a>

## নথিপত্র

- **OpenCreator ব্যবহার:** [দ্রুত শুরু](#quick-start) · [ব্যবহার নির্দেশিকা ও সমস্যা সমাধান](../opencreator-user-guide-and-troubleshooting.md)
- **উন্নয়ন ও সম্প্রসারণ:** [অবদান নির্দেশিকা](../../CONTRIBUTING.md) · [আচরণবিধি](../../CODE_OF_CONDUCT.md) · [Skill অবদান](../contributing/skills-contributing.md) · [সৃজনশীল টেমপ্লেট অবদান](../contributing/templates-contributing.md) · [Runtime API v1](../runtime-api-for-ui-v1.md) · [ভিজ্যুয়াল উপাদান নির্দেশিকা](../visual-component-guidelines.md)
- **রক্ষণাবেক্ষণ ও রিলিজ:** [Codex-ভিত্তিক Runtime ডিজাইন](../2026-07-03-codex-native-agent-runtime-design.md) · [Desktop রিলিজ রানবুক](../operations/opencreator-desktop-release-runbook.md) · [Windows Desktop রিলিজ গাইড](../operations/opencreator-desktop-windows-release.md)

<a id="community"></a>

## কমিউনিটি

<p><strong>অন্তত 110 দেশ ও অঞ্চলের</strong> GitHub ব্যবহারকারী OpenCreator-কে স্টার দিয়েছেন।</p>

<img src="../images/star-coverage-map.svg" alt="OpenCreator-কে GitHub স্টার দেওয়া দেশ ও অঞ্চলের মানচিত্র" width="760" />

### অবদানকারী

কোড, নথি, মতামত, সমস্যা রিপোর্ট, Skills, চিত্র ও ধারণা দিয়ে অংশ নেওয়া সবাইকে ধন্যবাদ। এই README তালিকা GitHub-এর স্বয়ংক্রিয় Contributors গ্রাফ থেকে আলাদাভাবে রাখা হয়।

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

### অবদান

| ধরন | কী অবদান রাখবেন | কোথায় থাকে | আকার |
| --- | --- | --- | --- |
| কোড | ত্রুটি সংশোধন, নির্মাণ কর্মপ্রবাহ, অভিন্ন সুবিধা | `apps/web/`, `apps/daemon/` | পরীক্ষাসহ একটি নির্দিষ্ট PR |
| Skills | পুনর্ব্যবহারযোগ্য Agent কর্মপ্রবাহ | [`skills/`](../../skills/) | `SKILL.md` ও ঐচ্ছিক রেফারেন্সসহ একটি ফোল্ডার → [নির্দেশিকা](../contributing/skills-contributing.md) |
| সৃজনশীল টেমপ্লেট | পুনর্ব্যবহারযোগ্য ছবি, ভিডিও বা কভার প্রিসেট | [`template/`](../../template/) | `template.json` ও রিসোর্সসহ একটি ফোল্ডার → [নির্দেশিকা](../contributing/templates-contributing.md) |
| চিত্র ও ডিজাইন | মৌলিক চিত্র, আইকন বা UI ডিজাইন | সম্মত রিসোর্স অবস্থান | প্রিভিউ, সোর্স ফাইল ও লাইসেন্সসহ একটি PR |
| তৃতীয় পক্ষের সংযোগ | AI বা মিডিয়া প্রদানকারী সমর্থন | সংশ্লিষ্ট Web বা Daemon মডিউল | ত্রুটি ব্যবস্থাপনা, শংসাপত্র সুরক্ষা ও পরীক্ষাসহ একটি PR |
| নথি ও অনুবাদ | নথির উন্নতি বা নতুন ভাষা | `README.md`, `docs/`, `docs/<locale>/` | একটি PR |

স্থানীয় সেটআপ, পর্যালোচনার মানদণ্ড ও সাধারণ প্রত্যাখ্যানের কারণের জন্য [CONTRIBUTING.md](../../CONTRIBUTING.md) (ইংরেজি ও 10টি অনুবাদে উপলব্ধ) দেখুন। **অনুবাদের নিয়ম:** মূল `README.md` প্রামাণিক ইংরেজি নথি; অনুবাদগুলো `docs/<locale>/README.md`-এ থাকে এবং পুরোপুরি অনূদিত ও সমন্বিত হওয়ার পরেই ভাষার তালিকায় যুক্ত করা হয়।

## স্টারের ইতিহাস

OpenCreator-এর পুরনো নাম KrillinAI। এই চার্টে নাম বদলের আগে ও পরের পুরো রিপোজিটরি ইতিহাস রয়েছে।

[![OpenCreator স্টারের ইতিহাস](https://api.star-history.com/svg?repos=krillinai/OpenCreator&type=date)](https://www.star-history.com/?type=date&repos=krillinai%2FOpenCreator)

## সম্পর্কিত প্রকল্প

| প্রকল্প | ভূমিকা |
| --- | --- |
| [OpenAI Codex](https://github.com/openai/codex) | মডেল ব্যবহার, যুক্তি, টুল কল, সেশন, Skills ও MCP সংযোগের জন্য Agent নির্বাহ ইঞ্জিন। |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | সমর্থিত প্রকাশ্য মিডিয়া লিংক যাচাই, উপলব্ধ ফরম্যাট তালিকা এবং ভিডিও বা অডিও ডাউনলোড। |
| [FFmpeg](https://ffmpeg.org/) | FFmpeg ও ffprobe মিডিয়া রূপান্তর, সংযোজন, ফ্রেম নেওয়া ও আউটপুট যাচাই করে। |
| [Whisper](https://github.com/openai/whisper), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [faster-whisper](https://github.com/SYSTRAN/faster-whisper) ও [WhisperKit](https://github.com/argmaxinc/WhisperKit) | উপলব্ধ Runtime ক্ষমতা অনুযায়ী নির্বাচিত ক্লাউড ও প্ল্যাটফর্ম-নির্দিষ্ট স্থানীয় কণ্ঠ প্রতিলিপি বিকল্প। |
| [React](https://react.dev/) | Web ও Desktop অভিজ্ঞতার অভিন্ন UI ভিত্তি। |
| [Fastify](https://fastify.dev/) | স্থানীয় Runtime-এর HTTP ও API ভিত্তি। |
| [Electron](https://www.electronjs.org/) | নেটিভ সিস্টেম সুবিধা, অ্যাপ জীবনচক্র ও প্যাকেজিংয়ের Desktop হোস্ট। |
| [SQLite](https://www.sqlite.org/) | প্রকল্প, আলোচনা, Run, সময়সূচি, মেমরি ও অন্যান্য কর্মক্ষেত্র ডেটার স্থানীয় সংরক্ষণ। |
| [Model Context Protocol](https://modelcontextprotocol.io/) | বাইরের টুল ও পরিষেবা Agent কর্মক্ষেত্রে যুক্ত করার উন্মুক্ত প্রোটোকল। |

---

<div align="center">

**OpenCreator · স্থানীয়ভাবে তৈরি করুন, অবিরত কাজ করুন।**

</div>
