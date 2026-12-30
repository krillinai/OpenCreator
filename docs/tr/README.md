<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../images/OpenCreator_logo_vector_dark.svg" />
    <img src="../images/OpenCreator_logo_vector.svg" alt="OpenCreator" width="380" />
  </picture>
  <br />
  İçerik üreticileri için açık kaynaklı yapay zekâ çalışma alanı ve Skills
</h1>

<p>Görsel ayarları, yeniden kullanılabilir Skills'leri ve Agent'ları senaryolar, videolar, görseller, ses, çeviri ve düzenleme için tek bir çalışma alanında birleştirin.</p>

<p><strong>OpenCreator daha önce KrillinAI adıyla biliniyordu.</strong></p>

<a href="https://trendshift.io/repositories/13360" target="_blank"><img src="https://trendshift.io/api/badge/repositories/13360" alt="OpenCreator, eski adıyla KrillinAI: Trendshift Günün 1 Numaralı Deposu" width="250" height="55" /></a>

[English](../../README.md) | [简体中文](../zh/README.md) | [日本語](../ja/README.md) | [한국어](../ko/README.md) | [Bahasa Indonesia](../id/README.md) | [Español](../es/README.md) | [Français](../fr/README.md) | [Deutsch](../de/README.md) | [Português](../pt/README.md) | [Русский](../ru/README.md) | [العربية](../ar/README.md) | [ภาษาไทย](../th/README.md) | **Türkçe** | [हिन्दी](../hi/README.md) | [বাংলা](../bn/README.md) | [اردو](../ur/README.md) | [Tiếng Việt](../vi/README.md) | [Filipino](../fil/README.md)

[![GitHub Stars](https://badgen.net/github/stars/krillinai/OpenCreator?icon=github&label=Stars&color=EAB308)](https://github.com/krillinai/OpenCreator/stargazers)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Bilibili](https://img.shields.io/badge/dynamic/json?label=Bilibili&query=%24.data.follower&suffix=%E7%B2%89%E4%B8%9D&url=https%3A%2F%2Fapi.bilibili.com%2Fx%2Frelation%2Fstat%3Fvmid%3D242124650&logo=bilibili&color=00A1D6&labelColor=FE7398&logoColor=FFFFFF)](https://space.bilibili.com/242124650)
[![AtomGit G-Star](https://img.shields.io/badge/AtomGit-G--Star-DA203E?style=flat)](https://atomgit.com/krillinai/OpenCreator)
[![X](https://img.shields.io/badge/X-Follow-000000?logo=x&logoColor=white)](https://x.com/OpenCreatorHQ)
[![QQ Group](https://img.shields.io/badge/QQ-Join%20Group-12B7F5?logo=qq&logoColor=white)](https://qm.qq.com/q/kc2cNpQ42A)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white)](https://discord.gg/wnzKcJntQ)

<p>
  <a href="https://github.com/krillinai/OpenCreator/releases/latest"><img src="https://img.shields.io/badge/Download-Desktop%20App-111827?style=for-the-badge&logo=github&logoColor=white" height="32" alt="Desktop Uygulamasını İndir" /></a>
  &nbsp;
  <a href="https://www.open-creator.ai/"><img src="https://img.shields.io/badge/Without%20A%20Key%3F-Try%20Our%20Models-EA580C?style=for-the-badge" height="32" alt="API Anahtarınız Yok mu? Modellerimizi Deneyin" /></a>
</p>

[Genel Bakış](#overview) · [Hızlı Başlangıç](#quick-start) · [Yapay Zekâ Araçları](#ai-creator-tools) · [Örnekler](#examples) · [Desteklenen Modeller](#supported-ai-models) · [Skills ve MCP](#skills-and-mcp) · [Geliştirme](#architecture-and-development) · [Belgeler](#documentation) · [Topluluk](#community) · [Sponsorlar](#sponsors)

</div>

![Video çevirisi, video üretimi, görsel üretimi ve video indirme için OpenCreator yapay zekâ çalışma alanı paneli](../images/opencreator-home-en.png)

<a id="sponsors"></a>

## Sponsorlar

> Sponsorlu yerleşimler. Metaso ve Swiftproxy, OpenCreator'ın ücretli sponsorlarıdır.

### Video Üretim API'si | Metaso

<a href="https://metaso.cn/minimax-h3/?s=opcre" target="_blank">
  <img src="../images/sponsors/metaso-logo.png" alt="Metaso — Video Generation API" width="280" />
</a>

- **MiniMax H3**: 8.000 GPU ile desteklenen, saniyede **¥0,01**'den başlayan video üretimi — **768P için ¥0,01/saniye**, **1080P için ¥0,016/saniye** fiyatlarla. OpenAI uyumlu API ve ComfyUI desteğiyle doğrudan 30 saniyeye kadar video üretebilir; yerel kurulumdan daha ekonomiktir.
- **HappyWan**: Sınırlı süreli indirim — **%42 indirim**!

[Özel bağlantı üzerinden kayıt olun](https://metaso.cn/minimax-h3/?s=opcre); hediye bakiye ve özel indirimlerden yararlanın.

---

### Swiftproxy

<a href="https://www.swiftproxy.net/?ref=opencreator" target="_blank">
  <img src="../images/sponsors/swiftproxy-banner.png" alt="Swiftproxy" width="640" />
</a>

**[Swiftproxy](https://www.swiftproxy.net/?ref=opencreator)**, 220'den fazla konumda döner ve statik konut vekilleri sunar; yaratıcıların küresel içeriğe erişmesine, medya indirmesine ve bölgeye özgü çevrimiçi iş akışlarını yönetmesine yardımcı olur. Esnek coğrafi hedefleme, süresi dolmayan trafik ve ücretsiz test avantajlarını sunar.

<a id="overview"></a>

## Genel Bakış

OpenCreator, **Codex CLI** üzerine kurulu, yerel öncelikli ve açık kaynaklı bir yapay zekâ içerik stüdyosudur. **Yapay zekâ video çevirisi**, **çift dilli altyazı**, **yapay zekâ dublaj**, **video indirme**, **yapay zekâ video ve görsel üretimi**, **metinden sese (TTS)**, yeniden kullanılabilir **Skills** ve **Model Context Protocol (MCP)** entegrasyonları için görsel araçları ve otonom Agent iş akışlarını tek bir ortak **React Web** ve **Electron Desktop** uygulamasında birleştirir.

- **Codex Yerel Agent ve MCP**: Codex CLI'ın Agent döngüsünü, akıl yürütmesini, araç çağrılarını, yerel `SKILL.md` Skills'lerini ve Codex yerel MCP yapısını doğrudan kullanır.
- **Kullanıma Hazır Desktop Uygulaması**: macOS ve Windows için gömülü Codex CLI içerir; **Oturum açma modu** (**100** ücretsiz deneme kredisi, API anahtarı gerekmez) veya **Yerel mod** (ChatGPT oturumu, Codex API anahtarı ya da OpenAI uyumlu sağlayıcılar) ile hemen başlayın.
- **Görsel Araçlar + Agent Görüşmesi**: Tahribatsız sürüm geçmişine sahip tek bir senkronize iş akışı durumu üzerinde özel içerik üretim alanlarını veya doğal dili kullanın.
- **Çoklu Ortam Üretimi ve Şablonlar**: Video çevirisi, altyazı düzenleme, video indirme, yapay zekâ video/görsel/kapak üretimi, seslendirme, klip kesme, transkripsiyon ve seçilmiş istem şablonları.
- **Yerel Öncelikli Gizlilik**: Projeler, medya çıktıları, kimlik bilgileri ve hassas verilerden arındırılmış günlükler varsayılan olarak yerelde kalır (yedekleme ve depolama ayrıntıları için [Kullanıcı Kılavuzu](../opencreator-user-guide-and-troubleshooting.md) belgesine bakın).
- **43 Arayüz Dili ve RTL Desteği**: Otomatik sistem dili algılama ile Arapça, Farsça, Urduca ve İbranice için sağdan sola (RTL) düzen desteği.

<a id="quick-start"></a>

## Hızlı Başlangıç

### Desktop Uygulamasını İndirin

[En yeni OpenCreator sürümünden](https://github.com/krillinai/OpenCreator/releases/latest) macOS (Apple Silicon / Intel) veya Windows x64 yükleyicisini indirin. Node.js veya pnpm gerekmez — Codex CLI pakete dahildir ve yerel Runtime otomatik başlar.

- **Oturum açma modu (API anahtarı gerekmez)**: **100 ücretsiz deneme kredisi** almak ve resmî bulut modellerini hemen kullanmak için `https://www.open-creator.ai/device` üzerinden oturum açın.
- **Yerel mod (BYOK / Yerel Codex)**: Mevcut yerel ChatGPT oturumunu veya Codex API anahtarını yeniden kullanır ya da **Ayarlar → AI Servisleri** bölümünden herhangi bir OpenAI uyumlu sağlayıcıya bağlanır (anahtarsız yerleşik Edge TTS dahildir).

![Yerel Codex veya OpenAI uyumlu yapay zekâ model sağlayıcılarını bağlamak için OpenCreator Desktop kurulum ekranı](../images/product/opencreator-codex-setup.png)

Yardıma mı ihtiyacınız var? [Kullanıcı kılavuzu ve sorun giderme](../opencreator-user-guide-and-troubleshooting.md) belgesine bakın.

### Kaynaktan Çalıştırma

**Node.js 22+**, **pnpm 9.15.0** ve `PATH` üzerinde **Codex CLI** gerektirir:

```bash
git clone https://github.com/krillinai/OpenCreator.git
cd OpenCreator
corepack enable
pnpm install
pnpm web:dev
```

`http://127.0.0.1:19861/` adresini açın. Yerel verileri koruyarak temiz şekilde yeniden başlatmak için `pnpm web:restart`, Electron Desktop uygulamasını geliştirme modunda başlatmak için `pnpm desktop:dev` komutunu kullanın.

<a id="ai-creator-tools"></a>

## Yapay Zekâ İçerik Araçları

Kullanılabilir modeller OpenCreator hesap erişiminize, yerel Codex kurulumunuza veya **Ayarlar → AI Servisleri** yapılandırmanıza bağlıdır.

| Kategori | Çalışma alanı | Yetenekler |
| --- | --- | --- |
| Video | **Video Çevirisi** | Yerel/herkese açık video veya yalnızca SRT çevirisi; Whisper / FunASR transkripsiyonu; **123 kaynak dil ve 124 hedef seçenek (Pinyin dahil)** genelinde LLM altyazı hizalama ve çeviri; çift dilli altyazı, dalga formlu tam ekran altyazı düzenleyici, yapay zekâ dublaj veya özel ses örnekleri ve yatay / 9:16 dikey dışa aktarma. |
| Video | **Video İndirici** | `yt-dlp` aracılığıyla 10 platformdaki (YouTube, Bilibili, X / Twitter, TikTok, Instagram, Douyin, Facebook, Xiaohongshu, Pinterest, Reddit) tekil herkese açık videoları analiz edip indirme; MP4 video, MP3 ses veya platform SRT altyazılarını dışa aktarma. Bazı kaynaklar çerez gerektirebilir. |
| Video | **Video Üretimi** | İstemlerden ve referans medyadan Seedance, Kling veya Veo ile metinden videoya ve görselden videoya üretim; her sürümü önizleme, yeniden üretme ve indirme. |
| Video | **Video Klipleri** | Uzun videoları paylaşılabilir kısa kliplere dönüştürmek için yapay zekâ öne çıkan an algılama ve otomatik kesme. |
| Video / Ses | **Transkripsiyon** | Temiz metin ve indirilebilir SRT altyazı dışa aktarımıyla video ve ses konuşma tanıma. |
| Görsel | **Görsel Üretimi** | GPT Image, Seedream, Kling Image veya Gemini ile metinden görsele ve referanslı görsel üretimi; en-boy oranı, çözünürlük ve adet ayarları. |
| Görsel | **Kapak Oluşturucu** | Stil ön ayarları veya özel istemlerden çok dilli başlık kontrolleriyle video küçük resmi ve kapak üretimi. |
| Ses | **Metinden Sese (TTS)** | Anahtarsız yerleşik Edge TTS dahil seçilebilir ses, tempo ve duygu kontrolleriyle yapay zekâ seslendirme. |
| Metin | **Kısa Video Senaryosu** | Platforma, hedef kitleye, süreye ve tona göre çekime hazır bölümlendirilmiş senaryolar; düzenleme, kopyalama veya indirme. |

- **123 kaynak dil ve 124 hedef seçenek (Pinyin çıktısı dahil)**: Yerel ad, İngilizce ad, Çince ad veya dil koduyla arayın. Gerçek ASR ve dublaj kapsamı seçilen modele bağlıdır.
- **Yalnızca SRT çevirisi ve dalga formlu altyazı düzenleyici**: SRT dosyalarını kaynak video olmadan çevirin veya oynatmaya bağlı zaman çizelgesinde zamanlamayı düzenleyin, satır bölün/birleştirin, bul/değiştir yapın ve stilleri canlı önizleyin.
- **Dahili yedek yazı tipleri ve RTL**: Karmaşık yazılar ve sağdan sola diller için güvenilir altyazı oluşturma ve mevcut olduğunda canlı tamamlanan/toplam öğe sayıları.

## Üretim Şablonları

OpenCreator ve bağımsız üreticiler tarafından oluşturulan, görsel üretimi, video üretimi ve kapak tasarımı için yeniden kullanılabilir yapay zekâ istem şablonlarına göz atın (üretici kredisi ve kaynak bağlantılarıyla). Örnek çıktıyı, istemi ve ayarları önizleyin, ardından özelleştirmek için **Use this template** seçeneğine tıklayın.

![Örnek sonuç, ayarlar ve istem içeren görsel üretim şablonu ayrıntıları](../images/product/creation-templates-detail-apex-summit-en.png)

<a id="examples"></a>

## Örnekler

### Video Çevirisi

OpenCreator hâlâ KrillinAI adını taşırken üretilen aşağıdaki hizalama sonucu, 46 dakikalık yerel bir videodan elle düzenleme yapılmadan tek çalıştırmada oluşturulmuştur: tam kapsam, üst üste binmeyen satırlar ve doğal bölümlendirme.

![OpenCreator altyazı hizalama örneği](../images/examples/krillinai-subtitle-alignment.png)

<table width="100%">
<tr>
<td width="33%">

#### Altyazı Çevirisi

https://github.com/user-attachments/assets/bba1ac0a-fe6b-4947-b58d-ba99306d0339

</td>
<td width="33%">

#### Dublaj

https://github.com/user-attachments/assets/0b32fad3-c3ad-4b6a-abf0-0865f0dd2385

</td>
<td width="33%">

#### Dikey Mod

https://github.com/user-attachments/assets/c2c7b528-0ef8-4ba9-b8ac-f9f92f6d4e71

</td>
</tr>
</table>

> Bu video örnekleri ve altyazı hizalama görseli, OpenCreator hâlâ KrillinAI adını kullanırken üretildi.

#### Altyazı Düzenleyici

Eşzamanlı video önizleme, dalga formu zaman çizelgesi ve özelleştirilebilir altyazı stilleriyle yan yana kaynak ve çevrilmiş altyazılar.

![OpenCreator altyazı düzenleyici](../images/examples/video-translation-subtitle-editor-en.png)

### Video İndirici

10 platformdaki herkese açık video bağlantılarını analiz edin, formatları karşılaştırın ve MP4, MP3 veya SRT altyazılarını doğrudan projenize indirin. Kullanılabilirlik videoya ve bölgeye göre değişir; bazı kaynaklar platform çerezleri gerektirebilir.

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

![OpenCreator Video İndirici format seçimi](../images/examples/video-downloader-formats-and-subtitles-en.png)

### Video Üretimi

Seedance ile metin istemlerinden veya referans görsellerden yapay zekâ videoları üretin; sürüm bazlı önizleme ve indirmelerle en-boy oranını, çözünürlüğü ve süreyi ayarlayın.

![Seedance ile OpenCreator Video Üretimi](../images/examples/video-generation-seedance-en.png)

<a id="supported-ai-models"></a>

## Desteklenen Yapay Zekâ Modelleri

**OpenCreator Resmî Servisleri** (API anahtarı gerekmez), **Codex CLI kataloğu / OpenAI uyumlu sağlayıcılar** veya **Ayarlar → AI Servisleri** (BYOK) üzerinden bağlanın. Aşağıdaki örnekler kimlik bilgilerine, hesap erişimine ve platforma bağlıdır.

### Dil Modelleri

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

### Görsel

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

### Ses ve Transkripsiyon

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

Yerel transkripsiyon ayrıca kullanılabilir olduğunda faster-whisper, WhisperKit, whisper.cpp ve FunASR'yi destekler.

<a id="skills-and-mcp"></a>

## Skills ve MCP

[`skills/`](../../skills/) dizini, gömülü KrillinAI CLI'ı çalıştıran Agent'lar için yeniden kullanılabilir talimatlar içerir:

| Skill | Yetenekler |
| --- | --- |
| [KrillinAI CLI](../../skills/krillinai-cli/SKILL.md) | Komut seçme, yapılandırmayı denetleme ve ilerleme, manifest, çıktı ile hataları yorumlama |
| [Altyazı](../../skills/krillinai-subtitle/SKILL.md) | Platform altyazılarını indirme veya medyayı yazıya dökme, altyazı çevirme ve çift dilli veya kısa dikey altyazı üretme |
| [TTS](../../skills/krillinai-tts/SKILL.md) | Altyazılardan hedef dil dublajı üretme ve isteğe bağlı dublajlı video oluşturma |
| [Yatay Oluşturma](../../skills/krillinai-render-horizontal/SKILL.md) | Çift dilli altyazılarla veya dublajlı ses ve hedef dil altyazılarıyla yatay video oluşturma |
| [Dikey Oluşturma](../../skills/krillinai-render-vertical/SKILL.md) | Başlık, çift dilli altyazı veya dublajla dikey video oluşturma |
| [Kapak](../../skills/krillinai-cover/SKILL.md) | Eksiksiz bir metin isteminden kapak görseli üretme ve görselle son istemi kaydetme |
| [İş Akışı Planı](../../skills/krillinai-pipeline/SKILL.md) | Çok aşamalı çıktı planını deneme (dry-run) modunda doğrulama; gerçek işi aşama Skills'leriyle yürütme |

- **Özel `SKILL.md` Skills**: Skill pazarını gezin ve yüklü herhangi bir yerel Skill'i giriş alanından `/` veya ekleme menüsüyle çağırın.
- **Codex Yerel MCP**: Harici araçları ayrı bir motor yerine standart Codex MCP komutları ve yapılandırmasıyla bağlayın.
- **Projeler ve Zamanlanmış Görevler**: Agent görüşmelerini projelere göre düzenleyin, arka plan Runs işlemlerini sıraya alın veya durdurun, onayları Timeline'da inceleyin ve yinelenen görevleri özel konularda çalıştırın.

<a id="architecture-and-development"></a>

## Mimari ve Geliştirme

```text
Tarayıcı Erişimi  /  Desktop Host (Ortak Web derlemesi + Electron)
                              │
                              ▼
      İçerik Üretim Deneyimi (apps/web · React · Vite)
                              │
      İş Birliği Çekirdeği (Ortak durum · Sürümler)
                              │  Runtime API + SSE
    Yerel Runtime (apps/daemon · Fastify · Zamanlamalar)
            ┌─────────────────┼─────────────────┐
            ▼                 ▼                 ▼
      Yerel Veriler      Codex Motoru    Medya Araç Zinciri
     SQLite · Dosyalar CLI · Skills · MCP FFmpeg · yt-dlp · Whisper
```

```text
OpenCreator/
├── apps/       # web (React UI), daemon (Fastify Runtime), desktop (Electron), harness
├── packages/   # config, protocol, skill-market, writing-templates
├── runtime/    # krillinai (gömülü Go medya ve altyazı CLI/motoru)
├── skills/     # Yeniden kullanılabilir KrillinAI video iş akışı Skills'leri
├── template/   # Üretim şablonları (image-generation, video-generation, cover-generator)
├── docs/       # Tasarım belgeleri, API referansları, kılavuzlar, yerelleştirme ve test raporları
└── scripts/    # Derleme, paketleme ve doğrulama betikleri
```

| Komut | Amaç |
| --- | --- |
| `pnpm web:dev` | İsteğe bağlı yerel daemon ile Web geliştirme sunucusunu (`http://127.0.0.1:19861/`) başlatır |
| `pnpm desktop:dev` | Bağımlılıkları derler ve Electron Desktop'ı geliştirme modunda başlatır |
| `pnpm desktop:dist` | Geçerli platform için bir Desktop yükleyicisi oluşturur |
| `pnpm test` / `pnpm typecheck` / `pnpm build` | Testleri, TypeScript kontrollerini ve workspace derlemelerini çalıştırır |
| `pnpm e2e` | Web Playwright E2E testlerini çalıştırır |

İnceleme ve doğrulama ölçütleri için [CONTRIBUTING.md](../../CONTRIBUTING.md#what-reviewers-check) dosyasına, imzalama, noter onayı ve sürüm paketleme için [Desktop yayın kılavuzuna](../operations/opencreator-desktop-release-runbook.md) bakın.

<a id="documentation"></a>

## Belgeler

- **OpenCreator'ı kullanın:** [Hızlı Başlangıç](#quick-start) · [Kullanıcı kılavuzu ve sorun giderme](../opencreator-user-guide-and-troubleshooting.md)
- **Geliştirin ve genişletin:** [Katkı rehberi](../../CONTRIBUTING.md) · [Davranış kuralları](../../CODE_OF_CONDUCT.md) · [Skill katkısı](../contributing/skills-contributing.md) · [Üretim şablonu katkısı](../contributing/templates-contributing.md) · [Runtime API v1](../runtime-api-for-ui-v1.md) · [Görsel bileşen yönergeleri](../visual-component-guidelines.md)
- **Bakım ve yayın:** [Codex-native Runtime tasarımı](../2026-07-03-codex-native-agent-runtime-design.md) · [Desktop yayın kılavuzu](../operations/opencreator-desktop-release-runbook.md) · [Windows Desktop yayın rehberi](../operations/opencreator-desktop-windows-release.md)

<a id="community"></a>

## Topluluk

<p>GitHub'da OpenCreator'a <strong>en az 110 ülke ve bölgeden</strong> kullanıcı yıldız vermiştir.</p>

<img src="../images/star-coverage-map.svg" alt="OpenCreator GitHub yıldızlarının geldiği ülke ve bölgeleri gösteren dünya haritası" width="760" />

### Katkıda Bulunanlar

Kod, belge, geri bildirim, hata bildirimi, Skills, illüstrasyonlar ve fikirleriyle katkı sağlayan herkese teşekkürler. Bu README listesi, GitHub'ın otomatik oluşturduğu Contributors grafiğinden bağımsız olarak yönetilir.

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

### Katkı Sağlama

| Tür | Ne katkı sağlanır | Konum | Gönderim boyutu |
| --- | --- | --- | --- |
| Kod | Hata düzeltmeleri, içerik iş akışları, ortak özellikler | `apps/web/`, `apps/daemon/` | Test içeren tek odaklı PR |
| Skills | Yeniden kullanılabilir Agent iş akışları | [`skills/`](../../skills/) | `SKILL.md` ve isteğe bağlı referanslar içeren tek klasör → [rehber](../contributing/skills-contributing.md) |
| Üretim şablonları | Yeniden kullanılabilir görsel, video veya kapak ön ayarları | [`template/`](../../template/) | `template.json` ve varlıkları içeren tek klasör → [rehber](../contributing/templates-contributing.md) |
| İllüstrasyon ve tasarım | Özgün illüstrasyonlar, simgeler veya UI tasarımları | Kararlaştırılan varlık konumu | Önizleme, kaynak dosya ve lisans içeren tek PR |
| Üçüncü taraf servis entegrasyonları | Yapay zekâ veya medya sağlayıcısı desteği | İlgili Web veya Daemon modülleri | Hata yönetimi, kimlik bilgisi güvenliği ve test içeren tek PR |
| Belgeler ve çeviriler | Belge iyileştirmeleri veya yeni yerel diller | `README.md`, `docs/`, `docs/<locale>/` | Tek PR |

Yerel kurulum, inceleme ölçütleri ve sık reddedilme nedenleri için [CONTRIBUTING.md](../../CONTRIBUTING.md) dosyasına bakın (İngilizce ve 10 çeviride mevcuttur). **Çeviri ilkesi:** Kök `README.md` kanonik İngilizce belgedir; bakımı yapılan çeviriler `docs/<locale>/README.md` altında tutulur ve dil seçiciye yalnızca tamamen çevrilip senkronize edildikten sonra eklenir.

## Star Geçmişi

OpenCreator daha önce KrillinAI olarak adlandırılıyordu. Bu grafik, yeniden adlandırma öncesi ve sonrasındaki depo geçmişinin tamamını kapsar.

[![OpenCreator Star Geçmişi](https://api.star-history.com/svg?repos=krillinai/OpenCreator&type=date)](https://www.star-history.com/?type=date&repos=krillinai%2FOpenCreator)

## İlgili Projeler

| Proje | Rol |
| --- | --- |
| [OpenAI Codex](https://github.com/openai/codex) | Model erişimi, akıl yürütme, araç çağrıları, oturumlar, Skills ve MCP entegrasyonunun arkasındaki Agent yürütme motoru. |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Desteklenen herkese açık medya bağlantılarını inceler, kullanılabilir formatları listeler ve içerik iş akışları için video veya ses indirir. |
| [FFmpeg](https://ffmpeg.org/) | FFmpeg ve ffprobe; medya dönüştürme, kompozisyon, kare çıkarma ve çıktı doğrulama işlemlerini yürütür. |
| [Whisper](https://github.com/openai/whisper), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [faster-whisper](https://github.com/SYSTRAN/faster-whisper) ve [WhisperKit](https://github.com/argmaxinc/WhisperKit) | Kullanılabilir Runtime yeteneklerine göre seçilen bulut ve platforma özgü yerel konuşma transkripsiyonu seçenekleri. |
| [React](https://react.dev/) | Web ve Desktop deneyimlerinin ortak kullanıcı arayüzü temeli. |
| [Fastify](https://fastify.dev/) | Yerel Runtime'ın HTTP ve API temeli. |
| [Electron](https://www.electronjs.org/) | Yerel sistem yetenekleri, uygulama yaşam döngüsü ve paketleme için Desktop host. |
| [SQLite](https://www.sqlite.org/) | Projeler, görüşmeler, Runs, zamanlamalar, bellek ve diğer çalışma alanı verileri için yerel kalıcılık. |
| [Model Context Protocol](https://modelcontextprotocol.io/) | Harici araçları ve servisleri Agent çalışma alanına bağlamak için kullanılan açık protokol. |

---

<div align="center">

**OpenCreator · Yerel üret, kesintisiz çalış.**

</div>
