<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../images/OpenCreator_logo_vector_dark.svg" />
    <img src="../images/OpenCreator_logo_vector.svg" alt="OpenCreator" width="380" />
  </picture>
  <br />
  रचनाकारों के लिए ओपन-सोर्स AI कार्यक्षेत्र और Skills
</h1>

<p>स्क्रिप्ट, वीडियो, चित्र, आवाज़, अनुवाद और संपादन के लिए दृश्य सेटिंग, दोबारा उपयोग योग्य Skills और Agent को एक ही कार्यक्षेत्र में लाएँ।</p>

<p><strong>OpenCreator का पुराना नाम KrillinAI था।</strong></p>

<a href="https://trendshift.io/repositories/13360" target="_blank"><img src="https://trendshift.io/api/badge/repositories/13360" alt="OpenCreator, पहले KrillinAI: Trendshift पर दिन की शीर्ष रिपॉज़िटरी" width="250" height="55" /></a>

[English](../../README.md) | [简体中文](../zh/README.md) | [日本語](../ja/README.md) | [한국어](../ko/README.md) | [Bahasa Indonesia](../id/README.md) | [Español](../es/README.md) | [Français](../fr/README.md) | [Deutsch](../de/README.md) | [Português](../pt/README.md) | [Русский](../ru/README.md) | [العربية](../ar/README.md) | [ภาษาไทย](../th/README.md) | [Türkçe](../tr/README.md) | **हिन्दी** | [বাংলা](../bn/README.md) | [اردو](../ur/README.md) | [Tiếng Việt](../vi/README.md) | [Filipino](../fil/README.md)

[![GitHub Stars](https://badgen.net/github/stars/krillinai/OpenCreator?icon=github&label=Stars&color=EAB308)](https://github.com/krillinai/OpenCreator/stargazers)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Bilibili](https://img.shields.io/badge/dynamic/json?label=Bilibili&query=%24.data.follower&suffix=%E7%B2%89%E4%B8%9D&url=https%3A%2F%2Fapi.bilibili.com%2Fx%2Frelation%2Fstat%3Fvmid%3D242124650&logo=bilibili&color=00A1D6&labelColor=FE7398&logoColor=FFFFFF)](https://space.bilibili.com/242124650)
[![AtomGit G-Star](https://img.shields.io/badge/AtomGit-G--Star-DA203E?style=flat)](https://atomgit.com/krillinai/OpenCreator)
[![X](https://img.shields.io/badge/X-Follow-000000?logo=x&logoColor=white)](https://x.com/OpenCreatorHQ)
[![QQ Group](https://img.shields.io/badge/QQ-Join%20Group-12B7F5?logo=qq&logoColor=white)](https://qm.qq.com/q/kc2cNpQ42A)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white)](https://discord.gg/wnzKcJntQ)

<p>
  <a href="https://github.com/krillinai/OpenCreator/releases/latest"><img src="https://img.shields.io/badge/Download-Desktop%20App-111827?style=for-the-badge&logo=github&logoColor=white" height="32" alt="Desktop ऐप डाउनलोड करें" /></a>
  &nbsp;
  <a href="https://www.open-creator.ai/"><img src="https://img.shields.io/badge/Without%20A%20Key%3F-Try%20Our%20Models-EA580C?style=for-the-badge" height="32" alt="बिना API कुंजी के? हमारे मॉडल आज़माएँ" /></a>
</p>

[परिचय](#overview) · [त्वरित शुरुआत](#quick-start) · [AI रचना उपकरण](#ai-creator-tools) · [उदाहरण](#examples) · [समर्थित मॉडल](#supported-ai-models) · [Skills और MCP](#skills-and-mcp) · [विकास](#architecture-and-development) · [दस्तावेज़](#documentation) · [समुदाय](#community) · [प्रायोजक](#sponsors)

</div>

![वीडियो अनुवाद, वीडियो निर्माण, चित्र निर्माण और वीडियो डाउनलोड के लिए OpenCreator AI रचनाकार कार्यक्षेत्र डैशबोर्ड](../images/opencreator-home-en.png)

<a id="sponsors"></a>

## प्रायोजक

> स्पॉन्सर्ड प्लेसमेंट। Metaso और Swiftproxy, OpenCreator के भुगतान किए गए प्रायोजक हैं।

### वीडियो जनरेशन API | Metaso

<a href="https://metaso.cn/minimax-h3/?s=opcre" target="_blank">
  <img src="../images/sponsors/metaso-logo.png" alt="Metaso — Video Generation API" width="280" />
</a>

- **MiniMax H3**: मात्र **¥0.01/सेकंड** से वीडियो जनरेशन, 8,000 GPU द्वारा संचालित — **768P मात्र ¥0.01/सेकंड से**, **1080P मात्र ¥0.016/सेकंड से**। OpenAI-कंपेटिबल API और ComfyUI समर्थन के साथ सीधे 30 सेकंड तक का वीडियो बनाएं—स्थानीय डिप्लॉयमेंट से भी कम खर्च।
- **HappyWan**: सीमित समय की छूट — **42% की छूट**!

[विशेष लिंक से रजिस्टर करें](https://metaso.cn/minimax-h3/?s=opcre) और बोनस क्रेडिट व विशेष छूट पाएं।

---

### Swiftproxy

<a href="https://www.swiftproxy.net/?ref=opencreator" target="_blank">
  <img src="../images/sponsors/swiftproxy-banner.png" alt="Swiftproxy" width="640" />
</a>

**[Swiftproxy](https://www.swiftproxy.net/?ref=opencreator)** 220 से अधिक स्थानों में रोटेटिंग और स्टैटिक रेसिडेंशियल प्रॉक्सी उपलब्ध कराता है, जिससे क्रिएटर्स वैश्विक सामग्री तक पहुँच, मीडिया डाउनलोड और क्षेत्र-विशिष्ट ऑनलाइन वर्कफ़्लो प्रबंधित कर सकते हैं। लचीला जियो-टार्गेटिंग, न समाप्त होने वाला ट्रैफ़िक और मुफ़्त टेस्टिंग का लाभ लें।

<a id="overview"></a>

## परिचय

OpenCreator, **Codex CLI** पर आधारित एक लोकल-फर्स्ट ओपन-सोर्स AI रचनाकार स्टूडियो है। यह **AI वीडियो अनुवाद**, **द्विभाषी उपशीर्षक**, **AI डबिंग**, **वीडियो डाउनलोड**, **AI वीडियो और चित्र निर्माण**, **टेक्स्ट-टू-स्पीच**, पुनः उपयोग योग्य **Skills**, और **Model Context Protocol (MCP)** एकीकरण के लिए दृश्य उपकरणों और स्वायत्त Agent कार्यप्रवाह को एक साझा **React Web** और **Electron Desktop** ऐप में जोड़ता है।

- **Codex आधारित Agent और MCP**: Codex CLI के Agent लूप, तर्क, टूल कॉल, स्थानीय `SKILL.md` Skills और Codex-नेटिव MCP का पुनः उपयोग करता है।
- **तैयार Desktop ऐप**: macOS और Windows के लिए अंतर्निहित Codex CLI; **साइन-इन मोड** (100 मुफ़्त ट्रायल क्रेडिट, बिना API कुंजी) या **स्थानीय मोड** (ChatGPT साइन-इन, Codex API कुंजी, या OpenAI-कंपेटिबल प्रदाता) से शुरुआत करें।
- **दृश्य उपकरण + Agent बातचीत**: समर्पित रचनाकार कार्यक्षेत्र या स्वाभाविक भाषा में एक ही समन्वित कार्यप्रवाह स्थिति और गैर-विनाशकारी संस्करण इतिहास के साथ काम करें।
- **बहु-माध्यम रचना और टेम्पलेट**: वीडियो अनुवाद, उपशीर्षक संपादन, वीडियो डाउनलोड, AI वीडियो/चित्र/कवर निर्माण, वॉइसओवर, क्लिपिंग, लिप्यंतरण और चुनिंदा प्रॉम्प्ट टेम्पलेट।
- **लोकल-फर्स्ट गोपनीयता**: परियोजनाएँ, मीडिया आउटपुट, क्रेडेंशियल और संवेदनशील जानकारी हटाए गए लॉग डिफ़ॉल्ट रूप से स्थानीय रहते हैं (बैकअप और संग्रहण विवरण के लिए [उपयोगकर्ता मार्गदर्शिका](../opencreator-user-guide-and-troubleshooting.md) देखें)।
- **43 इंटरफ़ेस भाषाएँ और RTL समर्थन**: सिस्टम भाषा की स्वतः पहचान तथा अरबी, फ़ारसी, उर्दू और हिब्रू के लिए RTL लेआउट।

<a id="quick-start"></a>

## त्वरित शुरुआत

### Desktop ऐप डाउनलोड करें

[नवीनतम OpenCreator रिलीज़](https://github.com/krillinai/OpenCreator/releases/latest) से macOS (Apple Silicon / Intel) या Windows x64 का इंस्टॉलर डाउनलोड करें। Node.js या pnpm की ज़रूरत नहीं — Codex CLI साथ आता है और स्थानीय Runtime अपने-आप शुरू होता है।

- **साइन-इन मोड (बिना API कुंजी)**: `https://www.open-creator.ai/device` से साइन इन करके **100 मुफ़्त ट्रायल क्रेडिट** प्राप्त करें और आधिकारिक क्लाउड मॉडल तुरंत उपयोग करें।
- **स्थानीय मोड (BYOK / स्थानीय Codex)**: मौजूदा ChatGPT साइन-इन या Codex API कुंजी दोबारा उपयोग करें, या **Settings → AI Services** में किसी भी OpenAI-कंपेटिबल प्रदाता को जोड़ें (बिना कुंजी वाला नेटिव Edge TTS शामिल है)।

![स्थानीय Codex या OpenAI-कंपेटिबल AI मॉडल प्रदाताओं को जोड़ने के लिए OpenCreator Desktop सेटअप स्क्रीन](../images/product/opencreator-codex-setup.png)

मदद चाहिए? [उपयोगकर्ता मार्गदर्शिका और समस्या समाधान](../opencreator-user-guide-and-troubleshooting.md) देखें।

### स्रोत कोड से चलाएँ

**Node.js 22+**, **pnpm 9.15.0**, और `PATH` में **Codex CLI** आवश्यक हैं:

```bash
git clone https://github.com/krillinai/OpenCreator.git
cd OpenCreator
corepack enable
pnpm install
pnpm web:dev
```

`http://127.0.0.1:19861/` खोलें। स्थानीय डेटा सुरक्षित रखते हुए साफ़ रीस्टार्ट के लिए `pnpm web:restart` और डेवलपमेंट मोड में Electron Desktop ऐप चलाने के लिए `pnpm desktop:dev` उपयोग करें।

<a id="ai-creator-tools"></a>

## AI रचना उपकरण

उपलब्ध मॉडल आपके OpenCreator खाता एक्सेस, स्थानीय Codex सेटअप या **Settings → AI Services** कॉन्फ़िगरेशन पर निर्भर हैं।

| श्रेणी | कार्यक्षेत्र | क्षमताएँ |
| --- | --- | --- |
| वीडियो | **वीडियो अनुवाद** | स्थानीय/सार्वजनिक वीडियो या केवल SRT अनुवाद; Whisper / FunASR लिप्यंतरण; **123 स्रोत भाषाओं और 124 लक्ष्य विकल्पों (पिनयिन सहित)** में LLM उपशीर्षक संरेखण और अनुवाद; द्विभाषी उपशीर्षक, वेवफ़ॉर्म उपशीर्षक संपादक, AI डबिंग या कस्टम आवाज़ नमूने, तथा क्षैतिज / 9:16 ऊर्ध्वाधर निर्यात। |
| वीडियो | **वीडियो डाउनलोडर** | `yt-dlp` के माध्यम से 10 प्लेटफ़ॉर्म (YouTube, Bilibili, X / Twitter, TikTok, Instagram, Douyin, Facebook, Xiaohongshu, Pinterest, Reddit) के अलग-अलग सार्वजनिक वीडियो जाँचें और डाउनलोड करें; MP4 वीडियो, MP3 ऑडियो या प्लेटफ़ॉर्म SRT उपशीर्षक निर्यात करें। कुछ स्रोतों को कुकी चाहिए हो सकती हैं। |
| वीडियो | **वीडियो निर्माण** | प्रॉम्प्ट और संदर्भ मीडिया से Seedance, Kling या Veo के साथ टेक्स्ट-टू-वीडियो और इमेज-टू-वीडियो निर्माण; हर संस्करण देखें, दोबारा बनाएँ और डाउनलोड करें। |
| वीडियो | **वीडियो क्लिप्स** | लंबे वीडियो को साझा करने योग्य छोटे क्लिप में बदलने के लिए AI हाइलाइट पहचान और ऑटो-क्लिपिंग। |
| वीडियो / ऑडियो | **लिप्यंतरण** | वीडियो और ऑडियो से साफ़ टेक्स्ट और डाउनलोड योग्य SRT उपशीर्षक निर्यात के साथ वाक्-से-पाठ लिप्यंतरण। |
| चित्र | **चित्र निर्माण** | GPT Image, Seedream, Kling Image या Gemini से टेक्स्ट-टू-इमेज और इमेज-टू-इमेज/संदर्भ चित्र निर्माण; अनुपात, रिज़ॉल्यूशन और संख्या तय करें। |
| चित्र | **कवर जनरेटर** | बहुभाषी शीर्षक नियंत्रण के साथ स्टाइल प्रीसेट या कस्टम प्रॉम्प्ट से वीडियो थंबनेल और कवर निर्माण। |
| ऑडियो | **Text to Speech** | चुनने योग्य आवाज़ों, गति और भाव नियंत्रण के साथ AI वॉइसओवर, जिसमें बिना कुंजी वाला नेटिव Edge TTS शामिल है। |
| पाठ | **छोटे वीडियो की स्क्रिप्ट** | प्लेटफ़ॉर्म, दर्शक, अवधि और लहजे के अनुसार शूटिंग के लिए तैयार खंडित स्क्रिप्ट; संपादित, कॉपी या डाउनलोड करें। |

- **123 स्रोत भाषाएँ और 124 लक्ष्य विकल्प (पिनयिन आउटपुट सहित)**: मूल, अंग्रेज़ी, चीनी नाम या कोड से खोजें। वास्तविक ASR और डबिंग कवरेज चुने गए मॉडल पर निर्भर है।
- **केवल SRT अनुवाद और वेवफ़ॉर्म उपशीर्षक संपादक**: बिना स्रोत वीडियो के SRT फ़ाइलों का अनुवाद करें, या प्लेबैक से जुड़ी टाइमलाइन पर समय बदलें, उपशीर्षक विभाजित/मर्ज करें, खोजें/बदलें और शैली का लाइव पूर्वावलोकन देखें।
- **अंतर्निहित वैकल्पिक फ़ॉन्ट और RTL**: जटिल लिपियों और दाएँ से बाएँ भाषाओं के लिए विश्वसनीय उपशीर्षक रेंडरिंग, उपलब्ध होने पर लाइव पूर्ण/कुल संख्या सहित।

## रचना टेम्पलेट

OpenCreator और स्वतंत्र रचनाकारों द्वारा बनाए गए पुनः उपयोग योग्य AI प्रॉम्प्ट टेम्पलेट (रचनाकार श्रेय और मूल स्रोत लिंक सहित) चित्र निर्माण, वीडियो निर्माण और कवर डिज़ाइन के लिए ब्राउज़ करें। उदाहरण परिणाम, प्रॉम्प्ट और सेटिंग देखें, फिर अनुकूलित करने के लिए **Use this template** पर क्लिक करें।

![उदाहरण परिणाम, सेटिंग और प्रॉम्प्ट सहित चित्र निर्माण टेम्पलेट विवरण](../images/product/creation-templates-detail-apex-summit-en.png)

<a id="examples"></a>

## उदाहरण

### वीडियो अनुवाद

नीचे दिया गया संरेखण परिणाम तब तैयार हुआ था जब OpenCreator का नाम KrillinAI था — 46 मिनट के स्थानीय वीडियो से एक ही बार में बिना किसी मैन्युअल संपादन के पूर्ण कवरेज, कोई ओवरलैप नहीं और स्वाभाविक विभाजन।

![OpenCreator उपशीर्षक संरेखण उदाहरण](../images/examples/krillinai-subtitle-alignment.png)

<table width="100%">
<tr>
<td width="33%">

#### उपशीर्षक अनुवाद

https://github.com/user-attachments/assets/bba1ac0a-fe6b-4947-b58d-ba99306d0339

</td>
<td width="33%">

#### डबिंग

https://github.com/user-attachments/assets/0b32fad3-c3ad-4b6a-abf0-0865f0dd2385

</td>
<td width="33%">

#### पोर्ट्रेट मोड

https://github.com/user-attachments/assets/c2c7b528-0ef8-4ba9-b8ac-f9f92f6d4e71

</td>
</tr>
</table>

> ये वीडियो उदाहरण और उपशीर्षक संरेखण चित्र तब तैयार किए गए थे जब OpenCreator, KrillinAI नाम उपयोग करता था।

#### उपशीर्षक संपादक

सिंक्रनाइज़्ड वीडियो पूर्वावलोकन, वेवफ़ॉर्म टाइमलाइन और अनुकूलन योग्य उपशीर्षक शैलियों के साथ स्रोत और अनूदित उपशीर्षकों का साथ-साथ संपादन।

![OpenCreator उपशीर्षक संपादक](../images/examples/video-translation-subtitle-editor-en.png)

### वीडियो डाउनलोडर

10 प्लेटफ़ॉर्म के सार्वजनिक वीडियो लिंक का विश्लेषण करें, प्रारूपों की तुलना करें और MP4, MP3 या SRT उपशीर्षक सीधे अपनी परियोजना में डाउनलोड करें। उपलब्धता वीडियो और क्षेत्र के अनुसार बदलती है; कुछ स्रोतों को प्लेटफ़ॉर्म कुकी चाहिए हो सकती हैं।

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

![OpenCreator वीडियो डाउनलोडर प्रारूप चयन](../images/examples/video-downloader-formats-and-subtitles-en.png)

### वीडियो निर्माण

Seedance के साथ टेक्स्ट प्रॉम्प्ट या संदर्भ चित्रों से AI वीडियो बनाएँ; संस्करणित पूर्वावलोकन और डाउनलोड के साथ अनुपात, रिज़ॉल्यूशन और अवधि कॉन्फ़िगर करें।

![Seedance के साथ OpenCreator वीडियो निर्माण](../images/examples/video-generation-seedance-en.png)

<a id="supported-ai-models"></a>

## समर्थित AI मॉडल

**OpenCreator आधिकारिक सेवाओं** (बिना API कुंजी), **Codex CLI कैटलॉग / OpenAI-कंपेटिबल प्रदाताओं**, या **Settings → AI Services** (BYOK) से जुड़ें। नीचे दिए उदाहरण क्रेडेंशियल, खाता एक्सेस और प्लेटफ़ॉर्म पर निर्भर हैं।

### भाषा मॉडल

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

### चित्र

<table>
<tr>
<td align="center" width="25%"><img src="../images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>GPT Image</strong></td>
<td align="center" width="25%"><img src="../images/models/jimeng.png" alt="Jimeng" width="40" height="40" /><br /><strong>Seedream 4.0</strong><br />Jimeng</td>
<td align="center" width="25%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1</strong><br />Kling Image</td>
<td align="center" width="25%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Nano Banana</strong><br />Gemini 2.5 Flash Image</td>
</tr>
</table>

### वीडियो

<table>
<tr>
<td align="center" width="33%"><img src="../images/models/seedance.png" alt="Seedance" width="40" height="40" /><br /><strong>Seedance 2.5</strong></td>
<td align="center" width="33%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1 Master</strong></td>
<td align="center" width="33%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Veo 3.1</strong></td>
</tr>
</table>

### आवाज़ और लिप्यंतरण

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

स्थानीय लिप्यंतरण उपलब्ध होने पर `faster-whisper`, `WhisperKit`, `whisper.cpp` और `FunASR` का भी समर्थन करता है।

<a id="skills-and-mcp"></a>

## Skills और MCP

[`skills/`](../../skills/) निर्देशिका में एम्बेडेड KrillinAI CLI चलाने वाले Agent के लिए पुनः उपयोग योग्य निर्देश शामिल हैं:

| Skill | क्षमताएँ |
| --- | --- |
| [KrillinAI CLI](../../skills/krillinai-cli/SKILL.md) | कमांड चुनें, कॉन्फ़िगरेशन जाँचें और प्रगति, मैनिफ़ेस्ट, आउटपुट व त्रुटियाँ समझें |
| [उपशीर्षक](../../skills/krillinai-subtitle/SKILL.md) | प्लेटफ़ॉर्म कैप्शन डाउनलोड या मीडिया लिप्यंतरण करें; अनुवाद और द्विभाषी या ऊर्ध्वाधर वीडियो के छोटे उपशीर्षक बनाएँ |
| [TTS](../../skills/krillinai-tts/SKILL.md) | उपशीर्षक से लक्ष्य भाषा की डबिंग और वैकल्पिक डब किया वीडियो बनाएँ |
| [क्षैतिज रेंडर](../../skills/krillinai-render-horizontal/SKILL.md) | द्विभाषी उपशीर्षक या डब ऑडियो और लक्ष्य भाषा उपशीर्षक वाले क्षैतिज वीडियो रेंडर करें |
| [ऊर्ध्वाधर रेंडर](../../skills/krillinai-render-vertical/SKILL.md) | शीर्षक, द्विभाषी उपशीर्षक या डबिंग वाले ऊर्ध्वाधर वीडियो बनाएँ |
| [कवर](../../skills/krillinai-cover/SKILL.md) | पूरे पाठ प्रॉम्प्ट से कवर बनाएँ और चित्र व अंतिम प्रॉम्प्ट सहेजें |
| [पाइपलाइन योजना](../../skills/krillinai-pipeline/SKILL.md) | बहु-चरण आउटपुट योजना का dry-run सत्यापन करें; वास्तविक काम अलग-अलग चरणों के Skills से करें |

- **कस्टम `SKILL.md` Skills**: Skill मार्केटप्लेस ब्राउज़ करें और कंपोज़र से `/` या ऐड मेनू द्वारा कोई भी स्थापित स्थानीय Skill चलाएँ।
- **Codex-नेटिव MCP**: किसी अलग इंजन के बजाय मानक Codex MCP कमांड और कॉन्फ़िगरेशन के ज़रिए बाहरी उपकरण जोड़ें।
- **परियोजनाएँ और समय-सारणी कार्य**: परियोजना के अनुसार Agent बातचीत व्यवस्थित करें, पृष्ठभूमि Run कतार में रखें या रोकें, टाइमलाइन में अनुमोदन देखें और आवर्ती कार्य समर्पित थ्रेड में चलाएँ।

<a id="architecture-and-development"></a>

## वास्तुकला और विकास

```text
ब्राउज़र एक्सेस  /  Desktop होस्ट (साझा Web बिल्ड + Electron)
                              │
                              ▼
         रचनाकार अनुभव (apps/web · React · Vite)
                              │
         सहयोग कोर (साझा स्थिति · संस्करण)
                              │  Runtime API + SSE
       स्थानीय Runtime (apps/daemon · Fastify · समय-सारणी)
            ┌─────────────────┼─────────────────┐
            ▼                 ▼                 ▼
       स्थानीय डेटा       Codex इंजन        मीडिया टूलचेन
     SQLite · फ़ाइलें  CLI · Skills · MCP  FFmpeg · yt-dlp · Whisper
```

```text
OpenCreator/
├── apps/       # web (React UI), daemon (Fastify Runtime), desktop (Electron), harness
├── packages/   # config, protocol, skill-market, writing-templates
├── runtime/    # krillinai (अंतर्निहित Go मीडिया और उपशीर्षक CLI/इंजन)
├── skills/     # पुनः उपयोग योग्य KrillinAI वीडियो कार्यप्रवाह Skills
├── template/   # रचना टेम्पलेट (image-generation, video-generation, cover-generator)
├── docs/       # डिज़ाइन दस्तावेज़, API संदर्भ, रनबुक, स्थानीयकरण और परीक्षण रिपोर्ट
└── scripts/    # बिल्ड, पैकेजिंग और सत्यापन स्क्रिप्ट
```

| कमांड | उद्देश्य |
| --- | --- |
| `pnpm web:dev` | ज़रूरत पर स्थानीय daemon के साथ Web डेव सर्वर (`http://127.0.0.1:19861/`) शुरू करें |
| `pnpm desktop:dev` | निर्भरताएँ बिल्ड करें और डेव मोड में Electron Desktop चलाएँ |
| `pnpm desktop:dist` | वर्तमान प्लेटफ़ॉर्म के लिए Desktop इंस्टॉलर बिल्ड करें |
| `pnpm test` / `pnpm typecheck` / `pnpm build` | परीक्षण, TypeScript जाँच और कार्यक्षेत्र बिल्ड चलाएँ |
| `pnpm e2e` | Web Playwright E2E परीक्षण चलाएँ |

समीक्षा और सत्यापन मानदंडों के लिए [CONTRIBUTING.md](../../CONTRIBUTING.md#what-reviewers-check) तथा साइनिंग, नोटराइज़ेशन और रिलीज़ पैकेजिंग के लिए [Desktop रिलीज़ रनबुक](../operations/opencreator-desktop-release-runbook.md) देखें।

<a id="documentation"></a>

## दस्तावेज़

- **OpenCreator उपयोग:** [त्वरित शुरुआत](#quick-start) · [उपयोगकर्ता मार्गदर्शिका और समस्या समाधान](../opencreator-user-guide-and-troubleshooting.md)
- **विकास और विस्तार:** [योगदान मार्गदर्शिका](../../CONTRIBUTING.md) · [आचार संहिता](../../CODE_OF_CONDUCT.md) · [Skill योगदान](../contributing/skills-contributing.md) · [रचना टेम्पलेट योगदान](../contributing/templates-contributing.md) · [Runtime API v1](../runtime-api-for-ui-v1.md) · [दृश्य घटक निर्देश](../visual-component-guidelines.md)
- **रखरखाव और रिलीज़:** [Codex आधारित Runtime डिज़ाइन](../2026-07-03-codex-native-agent-runtime-design.md) · [Desktop रिलीज़ रनबुक](../operations/opencreator-desktop-release-runbook.md) · [Windows Desktop रिलीज़ गाइड](../operations/opencreator-desktop-windows-release.md)

<a id="community"></a>

## समुदाय

<p><strong>कम-से-कम 110 देशों और क्षेत्रों</strong> के GitHub उपयोगकर्ताओं ने OpenCreator को स्टार दिया है।</p>

<img src="../images/star-coverage-map.svg" alt="OpenCreator को GitHub स्टार देने वाले देशों और क्षेत्रों का मानचित्र" width="760" />

### योगदानकर्ता

कोड, दस्तावेज़, प्रतिक्रिया, समस्या रिपोर्ट, Skills, चित्रण और विचारों के ज़रिए भाग लेने वाले सभी लोगों का धन्यवाद। README की यह सूची GitHub के स्वतः बने Contributors ग्राफ़ से अलग रखी जाती है।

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

### योगदान

| प्रकार | क्या योगदान करें | कहाँ रहता है | आकार |
| --- | --- | --- | --- |
| कोड | त्रुटि सुधार, रचना कार्यप्रवाह, साझा सुविधाएँ | `apps/web/`, `apps/daemon/` | परीक्षण सहित एक केंद्रित PR |
| Skills | पुनः उपयोग योग्य Agent कार्यप्रवाह | [`skills/`](../../skills/) | `SKILL.md` और वैकल्पिक संदर्भों वाला एक फ़ोल्डर → [मार्गदर्शिका](../contributing/skills-contributing.md) |
| रचना टेम्पलेट | पुनः उपयोग योग्य चित्र, वीडियो या कवर प्रीसेट | [`template/`](../../template/) | `template.json` और संसाधन वाला एक फ़ोल्डर → [मार्गदर्शिका](../contributing/templates-contributing.md) |
| चित्रण और डिज़ाइन | मूल चित्र, आइकन या UI डिज़ाइन | सहमति वाला संसाधन स्थान | पूर्वावलोकन, स्रोत फ़ाइल और लाइसेंस सहित एक PR |
| तृतीय-पक्ष एकीकरण | AI या मीडिया प्रदाता समर्थन | संबंधित Web या Daemon मॉड्यूल | त्रुटि प्रबंधन, क्रेडेंशियल सुरक्षा और परीक्षण वाला एक PR |
| दस्तावेज़ और अनुवाद | दस्तावेज़ सुधार या नई भाषाएँ | `README.md`, `docs/`, `docs/<locale>/` | एक PR |

स्थानीय सेटअप, समीक्षा मानदंडों और आम अस्वीकृति कारणों के लिए [CONTRIBUTING.md](../../CONTRIBUTING.md) (अंग्रेज़ी और 10 अनुवादों में उपलब्ध) देखें। **अनुवाद नियम:** मूल `README.md` प्रामाणिक अंग्रेज़ी दस्तावेज़ है; अनुवाद `docs/<locale>/README.md` में रखे जाते हैं और पूरी तरह अनूदित व समन्वित होने पर ही भाषा चयन में जोड़े जाते हैं।

## स्टार इतिहास

OpenCreator का पुराना नाम KrillinAI था। यह चार्ट नाम बदलने से पहले और बाद का पूरा रिपॉज़िटरी इतिहास दिखाता है।

[![OpenCreator स्टार इतिहास](https://api.star-history.com/svg?repos=krillinai/OpenCreator&type=date)](https://www.star-history.com/?type=date&repos=krillinai%2FOpenCreator)

## संबंधित परियोजनाएँ

| परियोजना | भूमिका |
| --- | --- |
| [OpenAI Codex](https://github.com/openai/codex) | मॉडल पहुँच, तर्क, टूल कॉल, सत्र, Skills और MCP एकीकरण के लिए Agent निष्पादन इंजन। |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | समर्थित सार्वजनिक मीडिया लिंक की जाँच, उपलब्ध प्रारूपों की सूची और वीडियो या ऑडियो डाउनलोड। |
| [FFmpeg](https://ffmpeg.org/) | FFmpeg और ffprobe मीडिया रूपांतरण, संयोजन, फ़्रेम निकालने और आउटपुट सत्यापन संभालते हैं। |
| [Whisper](https://github.com/openai/whisper), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [faster-whisper](https://github.com/SYSTRAN/faster-whisper) और [WhisperKit](https://github.com/argmaxinc/WhisperKit) | उपलब्ध Runtime क्षमताओं के अनुसार चुने गए क्लाउड और प्लेटफ़ॉर्म-विशिष्ट स्थानीय वाणी लिप्यंतरण विकल्प। |
| [React](https://react.dev/) | Web और Desktop अनुभवों का साझा UI आधार। |
| [Fastify](https://fastify.dev/) | स्थानीय Runtime का HTTP और API आधार। |
| [Electron](https://www.electronjs.org/) | मूल सिस्टम क्षमता, ऐप जीवनचक्र और पैकेजिंग का Desktop होस्ट। |
| [SQLite](https://www.sqlite.org/) | परियोजनाओं, बातचीत, Run, समय-सारणी, मेमोरी और अन्य कार्यक्षेत्र डेटा का स्थानीय भंडारण। |
| [Model Context Protocol](https://modelcontextprotocol.io/) | बाहरी उपकरणों और सेवाओं को Agent कार्यक्षेत्र से जोड़ने का खुला प्रोटोकॉल। |

---

<div align="center">

**OpenCreator · स्थानीय रचना, निरंतर काम।**

</div>
