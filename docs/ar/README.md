<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../images/OpenCreator_logo_vector_dark.svg" />
    <img src="../images/OpenCreator_logo_vector.svg" alt="OpenCreator" width="380" />
  </picture>
  <br />
  مساحة عمل ذكاء اصطناعي مفتوحة المصدر وSkills للمبدعين
</h1>

<p>اجمع أدوات الإنشاء المرئية وSkills القابلة لإعادة الاستخدام وAgents لإنشاء النصوص والفيديو والصور والصوت والترجمة والتحرير، كل ذلك في مساحة عمل واحدة.</p>

<p><strong>كان OpenCreator يُعرف سابقًا باسم KrillinAI.</strong></p>

<a href="https://trendshift.io/repositories/13360" target="_blank"><img src="https://trendshift.io/api/badge/repositories/13360" alt="OpenCreator (المعروف سابقًا باسم KrillinAI): المستودع رقم 1 لهذا اليوم على Trendshift" width="250" height="55" /></a>

[English](../../README.md) | [简体中文](../zh/README.md) | [日本語](../ja/README.md) | [한국어](../ko/README.md) | [Bahasa Indonesia](../id/README.md) | [Español](../es/README.md) | [Français](../fr/README.md) | [Deutsch](../de/README.md) | [Português](../pt/README.md) | [Русский](../ru/README.md) | **العربية** | [ภาษาไทย](../th/README.md) | [Türkçe](../tr/README.md) | [हिन्दी](../hi/README.md) | [বাংলা](../bn/README.md) | [اردو](../ur/README.md) | [Tiếng Việt](../vi/README.md) | [Filipino](../fil/README.md)

[![GitHub Stars](https://badgen.net/github/stars/krillinai/OpenCreator?icon=github&label=Stars&color=EAB308)](https://github.com/krillinai/OpenCreator/stargazers)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Bilibili](https://img.shields.io/badge/dynamic/json?label=Bilibili&query=%24.data.follower&suffix=%E7%B2%89%E4%B8%9D&url=https%3A%2F%2Fapi.bilibili.com%2Fx%2Frelation%2Fstat%3Fvmid%3D242124650&logo=bilibili&color=00A1D6&labelColor=FE7398&logoColor=FFFFFF)](https://space.bilibili.com/242124650)
[![AtomGit G-Star](https://img.shields.io/badge/AtomGit-G--Star-DA203E?style=flat)](https://atomgit.com/krillinai/OpenCreator)
[![X](https://img.shields.io/badge/X-Follow-000000?logo=x&logoColor=white)](https://x.com/OpenCreatorHQ)
[![QQ Group](https://img.shields.io/badge/QQ-Join%20Group-12B7F5?logo=qq&logoColor=white)](https://qm.qq.com/q/kc2cNpQ42A)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white)](https://discord.gg/wnzKcJntQ)

<p>
  <a href="https://github.com/krillinai/OpenCreator/releases/latest"><img src="https://img.shields.io/badge/Download-Desktop%20App-111827?style=for-the-badge&logo=github&logoColor=white" height="32" alt="تنزيل تطبيق Desktop" /></a>
  &nbsp;
  <a href="https://www.open-creator.ai/"><img src="https://img.shields.io/badge/Without%20A%20Key%3F-Try%20Our%20Models-EA580C?style=for-the-badge" height="32" alt="بدون مفتاح API؟ جرّب نماذجنا" /></a>
</p>

[نظرة عامة](#overview) · [البدء السريع](#quick-start) · [أدوات الإنشاء](#ai-creator-tools) · [أمثلة](#examples) · [النماذج المدعومة](#supported-ai-models) · [Skills وMCP](#skills-and-mcp) · [التطوير](#architecture-and-development) · [الوثائق](#documentation) · [المجتمع](#community) · [الرعاة](#sponsors)

</div>

![لوحة مساحة عمل OpenCreator للمبدعين لترجمة الفيديو وتوليد الفيديو وتوليد الصور وتنزيل الفيديو](../images/opencreator-home-en.png)

<a id="sponsors"></a>

## الرعاة

> مواضع إعلانية مدفوعة. Metaso وSwiftproxy راعيان مدفوعان لـ OpenCreator.

### واجهة برمجة تطبيقات توليد الفيديو | Metaso

<a href="https://metaso.cn/minimax-h3/?s=opcre" target="_blank">
  <img src="../images/sponsors/metaso-logo.png" alt="Metaso — Video Generation API" width="280" />
</a>

- **MiniMax H3**: توليد الفيديو ابتداءً من **¥0.01/ثانية** بدعم من 8,000 وحدة GPU — **دقة 768P ابتداءً من ¥0.01/ثانية**، و**دقة 1080P ابتداءً من ¥0.016/ثانية**. تتيح إنتاج فيديوهات تصل مدتها إلى 30 ثانية مباشرةً، مع توافق مع بروتوكول OpenAI API ودعم ComfyUI، بتكلفة أقل من النشر المحلي.
- **HappyWan**: خصم لفترة محدودة — **خصم 42%**!

[سجّل عبر الرابط الخاص](https://metaso.cn/minimax-h3/?s=opcre) للاستفادة من رصيد مجاني وخصومات حصرية.

---

### Swiftproxy

<a href="https://www.swiftproxy.net/?ref=opencreator" target="_blank">
  <img src="../images/sponsors/swiftproxy-banner.png" alt="Swiftproxy" width="640" />
</a>

**[Swiftproxy](https://www.swiftproxy.net/?ref=opencreator)** توفّر وكلاء سكنيين متغيرين وثابتين في أكثر من 220 منطقة، مساعدةً المبدعين على الوصول إلى المحتوى العالمي وتنزيل الوسائط وإدارة سير العمل عبر الإنترنت حسب المنطقة. استمتع باستهداف جغرافي مرن وحركة مرور لا تنتهي صلاحيتها واختبار مجاني.

<a id="overview"></a>

## نظرة عامة

OpenCreator هو استوديو ذكاء اصطناعي مفتوح المصدر للمبدعين يعمل محليًا أولًا ومبني على **Codex CLI**. يجمع بين الأدوات المرئية وسير عمل Agent المستقل لـ **ترجمة الفيديو بالذكاء الاصطناعي**، و**الترجمات ثنائية اللغة**، و**الدبلجة بالذكاء الاصطناعي**، و**تنزيل الفيديو**، و**توليد الفيديو والصور بالذكاء الاصطناعي**، و**تحويل النص إلى كلام**، و**Skills** القابلة لإعادة الاستخدام، وتكاملات **Model Context Protocol (MCP)** — كل ذلك في تطبيق واحد مشترك يضم **React Web** و**Electron Desktop**.

- **Agent أصلي لـ Codex وMCP**: يعيد استخدام حلقة Agent والاستدلال واستدعاءات الأدوات في Codex CLI، وSkills المحلية بصيغة `SKILL.md`، وMCP الأصلي لـ Codex.
- **تطبيق Desktop جاهز للاستخدام**: يتضمن Codex CLI لنظامي macOS وWindows؛ ابدأ عبر **وضع تسجيل الدخول** (100 رصيد تجريبي مجاني، بدون الحاجة إلى مفتاح API) أو **الوضع المحلي** (تسجيل دخول ChatGPT، أو مفتاح Codex API، أو مزوّدون متوافقون مع OpenAI).
- **أدوات مرئية + محادثة Agent**: اعمل عبر مساحات عمل متخصصة أو باللغة الطبيعية فوق حالة سير عمل واحدة متزامنة مع سجل إصدارات غير تدميري.
- **إنشاء متعدد الوسائط وقوالب**: ترجمة الفيديو، وتحرير الترجمات، وتنزيل الفيديو، وتوليد الفيديو والصور والأغلفة، والتعليق الصوتي، والقص، والتفريغ الصوتي، وقوالب أوامر منتقاة.
- **خصوصية محلية أولًا**: تبقى المشاريع ومخرجات الوسائط وبيانات الاعتماد والسجلات المنقّحة محليًا افتراضيًا (راجع [دليل المستخدم](../opencreator-user-guide-and-troubleshooting.md) لتفاصيل النسخ الاحتياطي والتخزين).
- **43 لغة واجهة ودعم RTL**: اكتشاف تلقائي للغة النظام مع تخطيط من اليمين إلى اليسار للعربية والفارسية والأردية والعبرية.

<a id="quick-start"></a>

## البدء السريع

### تنزيل تطبيق Desktop

نزّل المثبّت لنظام macOS (Apple Silicon / Intel) أو Windows x64 من [أحدث إصدار من OpenCreator](https://github.com/krillinai/OpenCreator/releases/latest). لا حاجة إلى Node.js أو pnpm — يتضمن التطبيق Codex CLI ويبدأ Runtime المحلي تلقائيًا.

- **وضع تسجيل الدخول (بدون مفتاح API)**: سجّل الدخول عبر `https://www.open-creator.ai/device` للحصول على **100 رصيد تجريبي مجاني** واستخدام النماذج السحابية الرسمية فورًا.
- **الوضع المحلي (BYOK / Codex المحلي)**: يعيد استخدام تسجيل دخول ChatGPT المحلي أو مفتاح Codex API الموجود، أو يربط أي مزوّد متوافق مع OpenAI من **الإعدادات ← خدمات الذكاء الاصطناعي** (ويشمل Edge TTS الأصلي بدون مفتاح).

![شاشة إعداد OpenCreator Desktop لربط Codex المحلي أو مزوّدي نماذج الذكاء الاصطناعي المتوافقين مع OpenAI](../images/product/opencreator-codex-setup.png)

هل تحتاج إلى مساعدة؟ راجع [دليل المستخدم واستكشاف الأخطاء وإصلاحها](../opencreator-user-guide-and-troubleshooting.md).

### التشغيل من الشفرة المصدرية

يتطلب **Node.js 22+** و**pnpm 9.15.0** و**Codex CLI** ضمن `PATH`:

```bash
git clone https://github.com/krillinai/OpenCreator.git
cd OpenCreator
corepack enable
pnpm install
pnpm web:dev
```

افتح `http://127.0.0.1:19861/`. استخدم `pnpm web:restart` لإعادة التشغيل النظيفة مع الحفاظ على البيانات المحلية، أو `pnpm desktop:dev` لتشغيل تطبيق Electron Desktop في وضع التطوير.

<a id="ai-creator-tools"></a>

## أدوات الإنشاء بالذكاء الاصطناعي

تعتمد النماذج المتاحة على صلاحيات حساب OpenCreator، أو إعداد Codex المحلي، أو تهيئة **الإعدادات ← خدمات الذكاء الاصطناعي**.

| الفئة | مساحة العمل | الإمكانات |
| --- | --- | --- |
| فيديو | **ترجمة الفيديو** | ترجمة الفيديو المحلي أو العام أو ملفات SRT فقط؛ تفريغ عبر Whisper / FunASR؛ محاذاة وترجمة عبر LLM لـ **123 لغة مصدر و124 خيار إخراج (بما في ذلك البينيين)**؛ ترجمات ثنائية اللغة، محرر ترجمات غامر بموجة صوتية، دبلجة AI أو عينات صوت مخصصة، وتصدير أفقي / عمودي 9:16. |
| فيديو | **تنزيل الفيديو** | تحليل وتنزيل مقاطع الفيديو العامة الفردية من 10 منصات (YouTube وBilibili وX / Twitter وTikTok وInstagram وDouyin وFacebook وXiaohongshu وPinterest وReddit) عبر `yt-dlp`؛ تصدير فيديو MP4 أو صوت MP3 أو ترجمات SRT من المنصة. قد تتطلب بعض المصادر ملفات تعريف الارتباط. |
| فيديو | **توليد الفيديو** | تحويل النص إلى فيديو والصورة إلى فيديو عبر Seedance أو Kling أو Veo انطلاقًا من الأوامر والوسائط المرجعية؛ معاينة كل إصدار وإعادة توليده وتنزيله. |
| فيديو | **مقاطع الفيديو** | اكتشاف أبرز اللقطات بالذكاء الاصطناعي والقص التلقائي لتحويل الفيديوهات الطويلة إلى مقاطع قصيرة قابلة للمشاركة. |
| فيديو / صوت | **التفريغ الصوتي** | تحويل الكلام في الفيديو والصوت إلى نص نظيف مع إمكانية تصدير ترجمات SRT قابلة للتنزيل. |
| صورة | **توليد الصور** | توليد الصور من النص أو الصور المرجعية باستخدام GPT Image أو Seedream أو Kling Image أو Gemini؛ ضبط نسبة العرض إلى الارتفاع والدقة والعدد. |
| صورة | **مولّد الأغلفة** | إنشاء صور مصغرة وأغلفة للفيديو من قوالب أنماط أو أوامر مخصصة مع تحكم بالعناوين متعددة اللغات. |
| صوت | **تحويل النص إلى كلام** | تعليق صوتي بالذكاء الاصطناعي بأصوات متعددة وضبط الإيقاع والعاطفة، بما في ذلك Edge TTS الأصلي بدون مفتاح. |
| نص | **نص فيديو قصير** | نصوص مقسّمة جاهزة للتصوير مخصصة للمنصة والجمهور والمدة والنبرة؛ مع التحرير والنسخ والتنزيل. |

- **123 لغة مصدر و124 خيار إخراج (بما في ذلك البينيين)**: ابحث بالاسم الأصلي أو الإنجليزي أو الصيني أو الرمز. تعتمد التغطية الفعلية للتفريغ والدبلجة على النموذج المحدد.
- **ترجمة SRT فقط ومحرر ترجمات بموجة صوتية**: ترجم ملفات SRT دون فيديو مصدر، أو عدّل التوقيت وقسّم المقاطع وادمجها وابحث واستبدل وعاين الأنماط مباشرةً على خط زمني مرتبط بالتشغيل.
- **خطوط بديلة مضمّنة ودعم RTL**: عرض موثوق للترجمات في الكتابات المعقدة واللغات من اليمين إلى اليسار، مع عدّاد مباشر للعناصر المكتملة والإجمالية عند توفره.

## قوالب الإنشاء

تصفّح قوالب أوامر ذكاء اصطناعي قابلة لإعادة الاستخدام لتوليد الصور وتوليد الفيديو وتصميم الأغلفة، من إنشاء OpenCreator ومبدعين مستقلين (مع نسب العمل للمؤلف وروابط المصدر). عاين النتيجة النموذجية والأمر والإعدادات، ثم انقر على **استخدم هذا القالب** لتخصيصه.

![تفاصيل قالب إنشاء الصور مع مثال للنتيجة والإعدادات والوصف](../images/product/creation-templates-detail-apex-summit-en.png)

<a id="examples"></a>

## أمثلة

### ترجمة الفيديو

أُنتجت نتيجة المحاذاة أدناه عندما كان OpenCreator لا يزال باسم KrillinAI، من فيديو محلي مدته 46 دقيقة في عملية واحدة دون تعديل يدوي — تغطية كاملة دون تداخل أسطر وتقسيم طبيعي.

![مثال محاذاة الترجمات في OpenCreator](../images/examples/krillinai-subtitle-alignment.png)

<table width="100%">
<tr>
<td width="33%">

#### ترجمة النصوص

https://github.com/user-attachments/assets/bba1ac0a-fe6b-4947-b58d-ba99306d0339

</td>
<td width="33%">

#### الدبلجة

https://github.com/user-attachments/assets/0b32fad3-c3ad-4b6a-abf0-0865f0dd2385

</td>
<td width="33%">

#### الوضع العمودي

https://github.com/user-attachments/assets/c2c7b528-0ef8-4ba9-b8ac-f9f92f6d4e71

</td>
</tr>
</table>

> أُنتجت أمثلة الفيديو هذه وصورة محاذاة الترجمات عندما كان OpenCreator لا يزال يستخدم اسم KrillinAI.

#### محرر الترجمات

تحرير متجاور للنص الأصلي والمترجم مع معاينة فيديو متزامنة وخط زمني بموجة صوتية وأنماط ترجمة قابلة للتخصيص.

![محرر الترجمات في OpenCreator](../images/examples/video-translation-subtitle-editor-en.png)

### تنزيل الفيديو

حلّل روابط الفيديو العامة من 10 منصات، وقارن التنسيقات، ونزّل MP4 أو MP3 أو ترجمات SRT مباشرةً إلى مشروعك. يختلف التوفر حسب الفيديو والمنطقة؛ وقد تتطلب بعض المصادر ملفات تعريف ارتباط المنصة.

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

![اختيار تنسيق تنزيل الفيديو في OpenCreator](../images/examples/video-downloader-formats-and-subtitles-en.png)

### توليد الفيديو

أنشئ فيديوهات بالذكاء الاصطناعي من أوامر نصية أو صور مرجعية باستخدام Seedance، مع ضبط نسبة العرض إلى الارتفاع والدقة والمدة ومعاينات وتنزيلات متعددة الإصدارات.

![توليد الفيديو في OpenCreator باستخدام Seedance](../images/examples/video-generation-seedance-en.png)

<a id="supported-ai-models"></a>

## النماذج الذكية المدعومة

اتصل عبر **خدمات OpenCreator الرسمية** (بدون مفتاح API)، أو **دليل Codex CLI / المزوّدين المتوافقين مع OpenAI**، أو **الإعدادات ← خدمات الذكاء الاصطناعي** (BYOK). تعتمد الأمثلة أدناه على بيانات الاعتماد وصلاحيات الحساب والمنصة.

### نماذج اللغة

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

### الصور

<table>
<tr>
<td align="center" width="25%"><img src="../images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>GPT Image</strong></td>
<td align="center" width="25%"><img src="../images/models/jimeng.png" alt="Jimeng" width="40" height="40" /><br /><strong>Seedream 4.0</strong><br />Jimeng</td>
<td align="center" width="25%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1</strong><br />Kling Image</td>
<td align="center" width="25%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Nano Banana</strong><br />Gemini 2.5 Flash Image</td>
</tr>
</table>

### الفيديو

<table>
<tr>
<td align="center" width="33%"><img src="../images/models/seedance.png" alt="Seedance" width="40" height="40" /><br /><strong>Seedance 2.5</strong></td>
<td align="center" width="33%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1 Master</strong></td>
<td align="center" width="33%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Veo 3.1</strong></td>
</tr>
</table>

### الصوت والتفريغ الصوتي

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

يدعم التفريغ الصوتي المحلي أيضًا `faster-whisper` و`WhisperKit` و`whisper.cpp` و`FunASR` عند توفرها.

<a id="skills-and-mcp"></a>

## Skills وMCP

يحتوي دليل [`skills/`](../../skills/) على تعليمات قابلة لإعادة الاستخدام لـ Agents التي تشغّل KrillinAI CLI المضمّن:

| Skill | الإمكانات |
| --- | --- |
| [KrillinAI CLI](../../skills/krillinai-cli/SKILL.md) | اختيار الأوامر والتحقق من الإعدادات وتفسير التقدم وملفات بيان النتائج والمخرجات والأخطاء |
| [الترجمة النصية](../../skills/krillinai-subtitle/SKILL.md) | تنزيل ترجمات المنصات أو تفريغ الوسائط وترجمة النصوص وإنتاج ترجمات ثنائية اللغة أو قصيرة للفيديو العمودي |
| [TTS](../../skills/krillinai-tts/SKILL.md) | إنشاء دبلجة باللغة المستهدفة من الترجمة النصية، مع إمكانية إنتاج فيديو مدبلج |
| [إخراج أفقي](../../skills/krillinai-render-horizontal/SKILL.md) | إخراج فيديو أفقي بترجمة ثنائية اللغة أو بصوت مدبلج وترجمة باللغة المستهدفة |
| [إخراج عمودي](../../skills/krillinai-render-vertical/SKILL.md) | تركيب فيديو عمودي يتضمن عناوين أو ترجمة ثنائية اللغة أو دبلجة |
| [الغلاف](../../skills/krillinai-cover/SKILL.md) | إنشاء صورة غلاف من وصف نصي كامل وحفظ الصورة والوصف النهائي |
| [تخطيط المراحل](../../skills/krillinai-pipeline/SKILL.md) | التحقق من خطة مخرجات متعددة المراحل في وضع dry-run؛ تنفيذ العمل الفعلي باستخدام Skills الخاصة بكل مرحلة |

- **Skills مخصصة بصيغة `SKILL.md`**: تصفّح سوق Skills واستدعِ أي Skill محلية مثبّتة من مربع الإدخال باستخدام `/` أو قائمة الإضافة.
- **MCP الأصلي لـ Codex**: اربط الأدوات الخارجية عبر أوامر Codex MCP وإعداداتها القياسية بدلًا من تشغيل محرك منفصل.
- **المشاريع والجداول الزمنية**: نظّم محادثات Agent حسب المشروع، وضع مهام الخلفية في الانتظار أو قاطعها، وعاين الموافقات في الخط الزمني، وشغّل المهام المتكررة في سلاسل مخصصة.

<a id="architecture-and-development"></a>

## البنية والتطوير

```text
وصول المتصفح  /  مضيف Desktop (بناء Web مشترك + Electron)
                              │
                              ▼
         تجربة المبدع (apps/web · React · Vite)
                              │
         نواة التعاون (حالة مشتركة · إصدارات)
                              │  Runtime API + SSE
       Runtime المحلي (apps/daemon · Fastify · جداول زمنية)
            ┌─────────────────┼─────────────────┐
            ▼                 ▼                 ▼
       البيانات المحلية   محرك Codex        سلسلة أدوات الوسائط
     SQLite · ملفات    CLI · Skills · MCP  FFmpeg · yt-dlp · Whisper
```

```text
OpenCreator/
├── apps/       # web (واجهة React)، daemon (Fastify Runtime)، desktop (Electron)، harness
├── packages/   # config وprotocol وskill-market وwriting-templates
├── runtime/    # krillinai (محرك/CLI مدمج للوسائط والترجمات بلغة Go)
├── skills/     # Skills قابلة لإعادة الاستخدام لسير عمل فيديو KrillinAI
├── template/   # قوالب الإنشاء (image-generation وvideo-generation وcover-generator)
├── docs/       # وثائق التصميم ومراجع API وأدلة التشغيل والترجمة وتقارير الاختبار
└── scripts/    # سكربتات البناء والحزم والتحقق
```

| الأمر | الغرض |
| --- | --- |
| `pnpm web:dev` | تشغيل خادم تطوير Web (`http://127.0.0.1:19861/`) مع daemon المحلي عند الطلب |
| `pnpm desktop:dev` | بناء التبعيات وتشغيل Electron Desktop في وضع التطوير |
| `pnpm desktop:dist` | بناء مثبّت Desktop للمنصة الحالية |
| `pnpm test` / `pnpm typecheck` / `pnpm build` | تشغيل الاختبارات وفحوصات TypeScript وبناء مساحات العمل |
| `pnpm e2e` | تشغيل اختبارات Playwright E2E لـ Web |

راجع [CONTRIBUTING.md](../../CONTRIBUTING.md#what-reviewers-check) لمعايير المراجعة والتحقق، و[دليل تشغيل إصدارات Desktop](../operations/opencreator-desktop-release-runbook.md) للتوقيع والتوثيق وحزم الإصدار.

<a id="documentation"></a>

## الوثائق

- **استخدام OpenCreator:** [البدء السريع](#quick-start) · [دليل المستخدم واستكشاف الأخطاء وإصلاحها](../opencreator-user-guide-and-troubleshooting.md)
- **التطوير والتوسعة:** [دليل المساهمة](../../CONTRIBUTING.md) · [مدونة السلوك](../../CODE_OF_CONDUCT.md) · [المساهمة بمهارة Skill](../contributing/skills-contributing.md) · [المساهمة بقالب إنشاء](../contributing/templates-contributing.md) · [Runtime API v1](../runtime-api-for-ui-v1.md) · [إرشادات المكونات المرئية](../visual-component-guidelines.md)
- **الصيانة والإصدار:** [تصميم Runtime الأصلي لـ Codex](../2026-07-03-codex-native-agent-runtime-design.md) · [دليل تشغيل إصدارات Desktop](../operations/opencreator-desktop-release-runbook.md) · [دليل إصدار Desktop لنظام Windows](../operations/opencreator-desktop-windows-release.md)

<a id="community"></a>

## المجتمع

<p>منح مستخدمو GitHub من <strong>110 دولة ومنطقة على الأقل</strong> مشروع OpenCreator نجمة.</p>

<img src="../images/star-coverage-map.svg" alt="خريطة عالمية تُبرز بلدان ومناطق مستخدمي GitHub الذين منحوا OpenCreator نجمة" width="760" />

### المساهمون

شكرًا لكل من شارك عبر الشفرة والوثائق والملاحظات وتقارير المشكلات وSkills والتصميمات والأفكار. تُدار قائمة README هذه بشكل منفصل عن رسم المساهمين المُنشأ تلقائيًا في GitHub.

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

### المساهمة

| النوع | ماذا تقدم | أين توجد | الحجم المقترح |
| --- | --- | --- | --- |
| الشفرة | إصلاحات الأخطاء، وسير عمل الإنشاء، والميزات المشتركة | `apps/web/` و`apps/daemon/` | طلب PR مركّز واحد مع اختبارات |
| Skills | سير عمل Agent قابلة لإعادة الاستخدام | [`skills/`](../../skills/) | مجلد واحد مع `SKILL.md` ومراجع اختيارية ← [الدليل](../contributing/skills-contributing.md) |
| قوالب الإنشاء | قوالب صور أو فيديو أو أغلفة قابلة لإعادة الاستخدام | [`template/`](../../template/) | مجلد واحد مع `template.json` وأصول ← [الدليل](../contributing/templates-contributing.md) |
| الرسوم والتصميم | رسوم أو أيقونات أو تصاميم واجهة أصلية | موقع أصول متفق عليه | طلب PR واحد مع معاينات وملفات مصدر وترخيص |
| تكامل خدمات الجهات الخارجية | دعم مزوّدي الذكاء الاصطناعي أو الوسائط | وحدات Web أو Daemon ذات الصلة | طلب PR واحد مع معالجة أخطاء وأمان بيانات اعتماد واختبارات |
| الوثائق والترجمات | تحسين الوثائق أو إضافة لغات جديدة | `README.md` و`docs/` و`docs/<locale>/` | طلب PR واحد |

راجع [CONTRIBUTING.md](../../CONTRIBUTING.md) (متوفر بالإنجليزية و10 ترجمات) لإعداد البيئة المحلية ومعايير المراجعة وأنماط الرفض الشائعة. **قواعد الترجمة:** يمثل ملف `README.md` في الجذر المستند الإنجليزي الأساسي؛ وتوجد الترجمات المُصانة في `docs/<locale>/README.md` ولا تُضاف إلى أداة تبديل اللغة إلا بعد ترجمتها بالكامل ومزامنتها.

## سجل Stars

كان OpenCreator يُعرف سابقًا باسم KrillinAI. يغطي هذا المخطط سجل المستودع كاملًا قبل تغيير الاسم وبعده.

[![سجل Stars في OpenCreator](https://api.star-history.com/svg?repos=krillinai/OpenCreator&type=date)](https://www.star-history.com/?type=date&repos=krillinai%2FOpenCreator)

## المشاريع ذات الصلة

| المشروع | الدور |
| --- | --- |
| [OpenAI Codex](https://github.com/openai/codex) | محرك تنفيذ Agent الذي يوفر الوصول إلى النماذج والاستدلال واستدعاءات الأدوات والجلسات وSkills وتكامل MCP. |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | يفحص روابط الوسائط العامة المدعومة ويسرد التنسيقات المتاحة وينزّل الفيديو أو الصوت لمسارات الإنشاء. |
| [FFmpeg](https://ffmpeg.org/) | يتولى FFmpeg وffprobe تحويل الوسائط وتركيبها واستخراج الإطارات والتحقق من المخرجات. |
| [Whisper](https://github.com/openai/whisper) و[whisper.cpp](https://github.com/ggml-org/whisper.cpp) و[faster-whisper](https://github.com/SYSTRAN/faster-whisper) و[WhisperKit](https://github.com/argmaxinc/WhisperKit) | خيارات نسخ صوتي سحابية ومحلية خاصة بالمنصة، تُختار وفق إمكانات Runtime المتاحة. |
| [React](https://react.dev/) | أساس واجهة المستخدم المشتركة لتجربتي Web وDesktop. |
| [Fastify](https://fastify.dev/) | أساس HTTP وAPI لـ Runtime المحلي. |
| [Electron](https://www.electronjs.org/) | مضيف Desktop لإمكانات النظام الأصلية ودورة حياة التطبيق والحزم. |
| [SQLite](https://www.sqlite.org/) | التخزين المحلي للمشاريع والمحادثات وRuns والجداول والذاكرة وبيانات مساحة العمل الأخرى. |
| [Model Context Protocol](https://modelcontextprotocol.io/) | بروتوكول مفتوح لربط الأدوات والخدمات الخارجية بمساحة عمل Agent. |

---

<div align="center">

**OpenCreator · أنشئ محليًا، واعمل باستمرار.**

</div>
