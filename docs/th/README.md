<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../images/OpenCreator_logo_vector_dark.svg" />
    <img src="../images/OpenCreator_logo_vector.svg" alt="OpenCreator" width="380" />
  </picture>
  <br />
  พื้นที่ทำงาน AI แบบโอเพนซอร์สและ Skills สำหรับครีเอเตอร์
</h1>

<p>รวมการตั้งค่าแบบภาพ Skills ที่ใช้ซ้ำได้ และ Agents สำหรับงานเขียนสคริปต์ วิดีโอ รูปภาพ เสียง การแปล และการตัดต่อไว้ในพื้นที่ทำงานเดียว</p>

<p><strong>OpenCreator เดิมใช้ชื่อ KrillinAI</strong></p>

<a href="https://trendshift.io/repositories/13360" target="_blank"><img src="https://trendshift.io/api/badge/repositories/13360" alt="OpenCreator (เดิมชื่อ KrillinAI): อันดับหนึ่ง Repository of the Day บน Trendshift" width="250" height="55" /></a>

[English](../../README.md) | [简体中文](../zh/README.md) | [日本語](../ja/README.md) | [한국어](../ko/README.md) | [Bahasa Indonesia](../id/README.md) | [Español](../es/README.md) | [Français](../fr/README.md) | [Deutsch](../de/README.md) | [Português](../pt/README.md) | [Русский](../ru/README.md) | [العربية](../ar/README.md) | **ภาษาไทย** | [Türkçe](../tr/README.md) | [हिन्दी](../hi/README.md) | [বাংলা](../bn/README.md) | [اردو](../ur/README.md) | [Tiếng Việt](../vi/README.md) | [Filipino](../fil/README.md)

[![GitHub Stars](https://badgen.net/github/stars/krillinai/OpenCreator?icon=github&label=Stars&color=EAB308)](https://github.com/krillinai/OpenCreator/stargazers)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Bilibili](https://img.shields.io/badge/dynamic/json?label=Bilibili&query=%24.data.follower&suffix=%E7%B2%89%E4%B8%9D&url=https%3A%2F%2Fapi.bilibili.com%2Fx%2Frelation%2Fstat%3Fvmid%3D242124650&logo=bilibili&color=00A1D6&labelColor=FE7398&logoColor=FFFFFF)](https://space.bilibili.com/242124650)
[![AtomGit G-Star](https://img.shields.io/badge/AtomGit-G--Star-DA203E?style=flat)](https://atomgit.com/krillinai/OpenCreator)
[![X](https://img.shields.io/badge/X-Follow-000000?logo=x&logoColor=white)](https://x.com/OpenCreatorHQ)
[![QQ Group](https://img.shields.io/badge/QQ-Join%20Group-12B7F5?logo=qq&logoColor=white)](https://qm.qq.com/q/kc2cNpQ42A)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white)](https://discord.gg/wnzKcJntQ)

<p>
  <a href="https://github.com/krillinai/OpenCreator/releases/latest"><img src="https://img.shields.io/badge/Download-Desktop%20App-111827?style=for-the-badge&logo=github&logoColor=white" height="32" alt="ดาวน์โหลดแอป Desktop" /></a>
  &nbsp;
  <a href="https://www.open-creator.ai/"><img src="https://img.shields.io/badge/Without%20A%20Key%3F-Try%20Our%20Models-EA580C?style=for-the-badge" height="32" alt="ไม่มี API Key? ลองใช้โมเดลของเรา" /></a>
</p>

[ภาพรวม](#overview) · [เริ่มต้นใช้งาน](#quick-start) · [เครื่องมือ AI](#ai-creator-tools) · [ตัวอย่าง](#examples) · [โมเดลที่รองรับ](#supported-ai-models) · [Skills และ MCP](#skills-and-mcp) · [การพัฒนา](#architecture-and-development) · [เอกสาร](#documentation) · [ชุมชน](#community) · [ผู้สนับสนุน](#sponsors)

</div>

![แดชบอร์ดพื้นที่ทำงาน AI ของ OpenCreator สำหรับแปลวิดีโอ สร้างวิดีโอ สร้างรูปภาพ และดาวน์โหลดวิดีโอ](../images/opencreator-home-en.png)

<a id="sponsors"></a>

## ผู้สนับสนุน

> พื้นที่สปอนเซอร์ Metaso และ Swiftproxy เป็นผู้สนับสนุนแบบเสียค่าใช้จ่ายของ OpenCreator

### API สร้างวิดีโอ | Metaso

<a href="https://metaso.cn/minimax-h3/?s=opcre" target="_blank">
  <img src="../images/sponsors/metaso-logo.png" alt="Metaso — Video Generation API" width="280" />
</a>

- **MiniMax H3**: สร้างวิดีโอเริ่มต้นเพียง **¥0.01/วินาที** รองรับด้วย GPU 8,000 ตัว — **768P เริ่มต้น ¥0.01/วินาที**, **1080P เริ่มต้น ¥0.016/วินาที** สามารถสร้างวิดีโอได้สูงสุด 30 วินาทีโดยตรง รองรับ OpenAI API และ ComfyUI ซึ่งถูกกว่าการติดตั้งแบบโลคอล
- **HappyWan**: ส่วนลดเวลาจำกัด — **ลด 42%**!

[ลงทะเบียนผ่านลิงก์พิเศษ](https://metaso.cn/minimax-h3/?s=opcre) เพื่อรับเครดิตฟรีและส่วนลดพิเศษ

---

### Swiftproxy

<a href="https://www.swiftproxy.net/?ref=opencreator" target="_blank">
  <img src="../images/sponsors/swiftproxy-banner.png" alt="Swiftproxy" width="640" />
</a>

**[Swiftproxy](https://www.swiftproxy.net/?ref=opencreator)** ให้บริการพร็อกซีแบบเรซิเดนเชียลแบบหมุนเวียนและคงที่ในพื้นที่มากกว่า 220 แห่ง ช่วยให้ครีเอเตอร์เข้าถึงเนื้อหาระดับโลก ดาวน์โหลดสื่อ และจัดการเวิร์กโฟลว์ออนไลน์ตามภูมิภาค รองรับการกำหนดเป้าหมายทางภูมิศาสตร์ที่ยืดหยุ่น ปริมาณข้อมูลที่ไม่หมดอายุ และการทดสอบฟรี

<a id="overview"></a>

## ภาพรวม

OpenCreator เป็นสตูดิโอ AI แบบโอเพนซอร์สสำหรับครีเอเตอร์ที่เน้นการทำงานภายในเครื่อง โดยสร้างบน **Codex CLI** ผสานเครื่องมือแบบภาพเข้ากับเวิร์กโฟลว์ Agent อัตโนมัติสำหรับ **การแปลวิดีโอด้วย AI** **คำบรรยายสองภาษา** **การพากย์เสียง AI** **การดาวน์โหลดวิดีโอ** **การสร้างวิดีโอและรูปภาพด้วย AI** **การแปลงข้อความเป็นเสียง (TTS)** **Skills** ที่ใช้ซ้ำได้ และการผสานรวม **Model Context Protocol (MCP)** ผ่านแอป **React Web** และ **Electron Desktop** ชุดเดียวกัน

- **Agent และ MCP บนฐาน Codex โดยตรง**: ใช้ Agent loop การให้เหตุผล การเรียกใช้เครื่องมือ Skills `SKILL.md` ในเครื่อง และ MCP แบบเนทีฟของ Codex CLI
- **แอป Desktop พร้อมใช้**: รวม Codex CLI สำหรับ macOS และ Windows เริ่มต้นด้วย **โหมดเข้าสู่ระบบ** (เครดิตทดลองใช้ฟรี **100** เครดิต ไม่ต้องใช้ API key) หรือ **โหมดภายในเครื่อง** (เข้าสู่ระบบ ChatGPT, Codex API key หรือผู้ให้บริการที่รองรับ OpenAI)
- **เครื่องมือแบบภาพ + การสนทนากับ Agent**: ทำงานผ่านพื้นที่ทำงานเฉพาะทางหรือภาษาธรรมชาติบนสถานะเวิร์กโฟลว์ที่ซิงก์กัน พร้อมประวัติเวอร์ชันที่ไม่ทับของเดิม
- **การสร้างสรรค์หลายสื่อและเทมเพลต**: แปลวิดีโอ แก้ไขคำบรรยาย ดาวน์โหลดวิดีโอ สร้างวิดีโอ/รูปภาพ/ภาพปก พากย์เสียง ตัดคลิป ถอดเสียง และเทมเพลตพรอมป์คัดสรร
- **ความเป็นส่วนตัวภายในเครื่อง**: โครงการ ไฟล์สื่อ ข้อมูลรับรอง และบันทึกที่ปกปิดข้อมูลสำคัญจะเก็บไว้ในเครื่องเป็นค่าเริ่มต้น (ดูรายละเอียดการสำรองและจัดเก็บใน [คู่มือผู้ใช้](../opencreator-user-guide-and-troubleshooting.md))
- **อินเทอร์เฟซ 43 ภาษาและรองรับ RTL**: ตรวจจับภาษาระบบอัตโนมัติพร้อมรูปแบบขวาไปซ้ายสำหรับภาษาอาหรับ เปอร์เซีย อูรดู และฮีบรู

<a id="quick-start"></a>

## เริ่มต้นใช้งาน

### ดาวน์โหลดแอป Desktop

ดาวน์โหลดตัวติดตั้งสำหรับ macOS (Apple Silicon / Intel) หรือ Windows x64 จาก [OpenCreator รุ่นล่าสุด](https://github.com/krillinai/OpenCreator/releases/latest) ไม่ต้องใช้ Node.js หรือ pnpm เพราะรวม Codex CLI ไว้แล้วและ Runtime ภายในเครื่องจะเริ่มทำงานอัตโนมัติ

- **โหมดเข้าสู่ระบบ (ไม่ต้องใช้ API Key)**: เข้าสู่ระบบผ่าน `https://www.open-creator.ai/device` เพื่อรับ **เครดิตทดลองใช้ฟรี 100 เครดิต** และใช้โมเดลคลาวด์อย่างเป็นทางการได้ทันที
- **โหมดภายในเครื่อง (BYOK / Codex ในเครื่อง)**: ใช้การเข้าสู่ระบบ ChatGPT หรือ Codex API key ที่มีอยู่ หรือเชื่อมต่อผู้ให้บริการที่รองรับ OpenAI ใน **Settings → AI Services** (รวมถึง Edge TTS ในตัวที่ไม่ต้องใช้คีย์)

![หน้าจอตั้งค่า OpenCreator Desktop สำหรับเชื่อมต่อ Codex ในเครื่องหรือผู้ให้บริการโมเดล AI ที่รองรับ OpenAI](../images/product/opencreator-codex-setup.png)

ต้องการความช่วยเหลือ? ดู [คู่มือผู้ใช้และการแก้ปัญหา](../opencreator-user-guide-and-troubleshooting.md)

### รันจากซอร์สโค้ด

ต้องมี **Node.js 22+**, **pnpm 9.15.0** และ **Codex CLI** ใน `PATH`:

```bash
git clone https://github.com/krillinai/OpenCreator.git
cd OpenCreator
corepack enable
pnpm install
pnpm web:dev
```

เปิด `http://127.0.0.1:19861/` ใช้ `pnpm web:restart` เพื่อรีสตาร์ทอย่างสะอาดโดยเก็บข้อมูลในเครื่องไว้ หรือใช้ `pnpm desktop:dev` เพื่อเปิดแอป Electron Desktop ในโหมดพัฒนา

<a id="ai-creator-tools"></a>

## เครื่องมือ AI สำหรับครีเอเตอร์

โมเดลที่ใช้ได้ขึ้นอยู่กับสิทธิ์บัญชี OpenCreator การตั้งค่า Codex ในเครื่อง หรือการกำหนดค่า **Settings → AI Services**

| หมวดหมู่ | พื้นที่ทำงาน | ความสามารถ |
| --- | --- | --- |
| วิดีโอ | **แปลวิดีโอ** | แปลวิดีโอจากเครื่อง/แหล่งสาธารณะหรือเฉพาะ SRT; ถอดเสียงด้วย Whisper / FunASR; จัดแนวและแปลคำบรรยายด้วย LLM รองรับ **123 ภาษาต้นทางและ 124 ตัวเลือกปลายทาง (รวมพินอิน)**; คำบรรยายสองภาษา ตัวแก้ไขคำบรรยายพร้อมคลื่นเสียง พากย์เสียง AI หรือเสียงตัวอย่าง และการส่งออกแนวนอน / แนวตั้ง 9:16 |
| วิดีโอ | **ดาวน์โหลดวิดีโอ** | วิเคราะห์และดาวน์โหลดวิดีโอสาธารณะจาก 10 แพลตฟอร์ม (YouTube, Bilibili, X / Twitter, TikTok, Instagram, Douyin, Facebook, Xiaohongshu, Pinterest, Reddit) ผ่าน `yt-dlp`; ส่งออกวิดีโอ MP4 เสียง MP3 หรือคำบรรยาย SRT บางแหล่งอาจต้องใช้คุกกี้ |
| วิดีโอ | **สร้างวิดีโอ** | สร้างวิดีโอจากข้อความและรูปภาพด้วย Seedance, Kling หรือ Veo จากพรอมป์และสื่ออ้างอิง; ดูตัวอย่าง สร้างใหม่ และดาวน์โหลดแต่ละเวอร์ชัน |
| วิดีโอ | **คลิปวิดีโอ** | ตรวจจับไฮไลต์ด้วย AI และตัดต่ออัตโนมัติเพื่อเปลี่ยนวิดีโอยาวเป็นคลิปสั้นที่พร้อมแชร์ |
| วิดีโอ / เสียง | **ถอดเสียง** | แปลงเสียงพูดจากวิดีโอและไฟล์เสียงเป็นข้อความที่สะอาดพร้อมส่งออกคำบรรยาย SRT ที่ดาวน์โหลดได้ |
| รูปภาพ | **สร้างรูปภาพ** | สร้างรูปภาพจากข้อความและภาพอ้างอิงด้วย GPT Image, Seedream, Kling Image หรือ Gemini; ตั้งค่าอัตราส่วนภาพ ความละเอียด และจำนวน |
| รูปภาพ | **สร้างภาพปก** | สร้างภาพขนาดย่อและภาพปกวิดีโอจากพรีเซ็ตสไตล์หรือพรอมป์กำหนดเอง พร้อมตัวควบคุมชื่อเรื่องหลายภาษา |
| เสียง | **Text to Speech** | พากย์เสียง AI พร้อมเลือกเสียง ความเร็ว และอารมณ์ รวมถึง Edge TTS ในตัวที่ไม่ต้องใช้คีย์ |
| ข้อความ | **สคริปต์วิดีโอสั้น** | สคริปต์แบ่งฉากพร้อมถ่ายทำ ปรับตามแพลตฟอร์ม ผู้ชม ความยาว และโทน; แก้ไข คัดลอก หรือดาวน์โหลดได้ |

- **123 ภาษาต้นทางและ 124 ตัวเลือกปลายทาง (รวมเอาต์พุตพินอิน)**: ค้นหาด้วยชื่อภาษาท้องถิ่น อังกฤษ จีน หรือรหัสภาษา การรองรับ ASR และพากย์เสียงจริงขึ้นอยู่กับโมเดลที่เลือก
- **แปลเฉพาะ SRT และตัวแก้ไขคำบรรยายพร้อมคลื่นเสียง**: แปลไฟล์ SRT โดยไม่ต้องใช้วิดีโอต้นฉบับ หรือปรับเวลา แยก/รวมบรรทัด ค้นหาแทนที่ และดูตัวอย่างสไตล์สดบนไทม์ไลน์ที่เชื่อมกับการเล่น
- **ฟอนต์สำรองในตัวและ RTL**: แสดงคำบรรยายได้เสถียรสำหรับอักษรซับซ้อนและภาษาขวาไปซ้าย พร้อมแสดงจำนวนที่เสร็จและทั้งหมดเมื่อมีข้อมูล

## เทมเพลตสร้างสรรค์

เรียกดูเทมเพลตพรอมป์ AI ที่ใช้ซ้ำได้สำหรับสร้างรูปภาพ สร้างวิดีโอ และออกแบบภาพปกจาก OpenCreator และครีเอเตอร์อิสระ (พร้อมเครดิตผู้สร้างและลิงก์ต้นฉบับ) ดูตัวอย่างผลลัพธ์ พรอมป์ และการตั้งค่า จากนั้นคลิก **ใช้เทมเพลตนี้** เพื่อปรับแต่งต่อ

![รายละเอียดเทมเพลตสร้างภาพพร้อมผลลัพธ์ตัวอย่าง การตั้งค่า และพรอมป์](../images/product/creation-templates-detail-apex-summit-en.png)

<a id="examples"></a>

## ตัวอย่าง

### แปลวิดีโอ

ผลลัพธ์การจัดแนวด้านล่างสร้างขึ้นเมื่อ OpenCreator ยังใช้ชื่อ KrillinAI จากวิดีโอในเครื่องความยาว 46 นาทีด้วยการรันครั้งเดียวโดยไม่ต้องแก้ไขเอง ครอบคลุมครบถ้วน ไม่มีบรรทัดซ้อนกัน และแบ่งช่วงอย่างเป็นธรรมชาติ

![ตัวอย่างการจัดแนวคำบรรยาย OpenCreator](../images/examples/krillinai-subtitle-alignment.png)

<table width="100%">
<tr>
<td width="33%">

#### แปลคำบรรยาย

https://github.com/user-attachments/assets/bba1ac0a-fe6b-4947-b58d-ba99306d0339

</td>
<td width="33%">

#### พากย์เสียง

https://github.com/user-attachments/assets/0b32fad3-c3ad-4b6a-abf0-0865f0dd2385

</td>
<td width="33%">

#### วิดีโอแนวตั้ง

https://github.com/user-attachments/assets/c2c7b528-0ef8-4ba9-b8ac-f9f92f6d4e71

</td>
</tr>
</table>

> ตัวอย่างวิดีโอและภาพการจัดแนวคำบรรยายเหล่านี้สร้างขึ้นเมื่อ OpenCreator ยังใช้ชื่อ KrillinAI

#### ตัวแก้ไขคำบรรยาย

คำบรรยายต้นฉบับและคำแปลแบบเคียงข้างกัน พร้อมตัวอย่างวิดีโอที่ซิงก์กัน ไทม์ไลน์คลื่นเสียง และสไตล์คำบรรยายที่ปรับแต่งได้

![ตัวแก้ไขคำบรรยาย OpenCreator](../images/examples/video-translation-subtitle-editor-en.png)

### ดาวน์โหลดวิดีโอ

วิเคราะห์ลิงก์วิดีโอสาธารณะจาก 10 แพลตฟอร์ม เปรียบเทียบรูปแบบ และดาวน์โหลด MP4, MP3 หรือคำบรรยาย SRT เข้าสู่โครงการโดยตรง การใช้งานขึ้นอยู่กับวิดีโอและภูมิภาค บางแหล่งอาจต้องใช้คุกกี้ของแพลตฟอร์ม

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

![การเลือกรูปแบบดาวน์โหลดวิดีโอ OpenCreator](../images/examples/video-downloader-formats-and-subtitles-en.png)

### สร้างวิดีโอ

สร้างวิดีโอ AI จากพรอมป์ข้อความหรือภาพอ้างอิงด้วย Seedance พร้อมปรับอัตราส่วนภาพ ความละเอียด และระยะเวลา รวมถึงดูตัวอย่างและดาวน์โหลดแยกตามเวอร์ชัน

![การสร้างวิดีโอ OpenCreator ด้วย Seedance](../images/examples/video-generation-seedance-en.png)

<a id="supported-ai-models"></a>

## โมเดล AI ที่รองรับ

เชื่อมต่อผ่าน **บริการอย่างเป็นทางการของ OpenCreator** (ไม่ต้องใช้ API key), **แคตตาล็อก Codex CLI / ผู้ให้บริการที่รองรับ OpenAI** หรือ **Settings → AI Services** (BYOK) ตัวอย่างด้านล่างขึ้นอยู่กับข้อมูลรับรอง สิทธิ์บัญชี และแพลตฟอร์ม

### โมเดลภาษา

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

### รูปภาพ

<table>
<tr>
<td align="center" width="25%"><img src="../images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>GPT Image</strong></td>
<td align="center" width="25%"><img src="../images/models/jimeng.png" alt="Jimeng" width="40" height="40" /><br /><strong>Seedream 4.0</strong><br />Jimeng</td>
<td align="center" width="25%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1</strong><br />Kling Image</td>
<td align="center" width="25%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Nano Banana</strong><br />Gemini 2.5 Flash Image</td>
</tr>
</table>

### วิดีโอ

<table>
<tr>
<td align="center" width="33%"><img src="../images/models/seedance.png" alt="Seedance" width="40" height="40" /><br /><strong>Seedance 2.5</strong></td>
<td align="center" width="33%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1 Master</strong></td>
<td align="center" width="33%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Veo 3.1</strong></td>
</tr>
</table>

### เสียงและการถอดเสียง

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

การถอดเสียงภายในเครื่องยังรองรับ faster-whisper, WhisperKit, whisper.cpp และ FunASR เมื่อพร้อมใช้งาน

<a id="skills-and-mcp"></a>

## Skills และ MCP

ไดเรกทอรี [`skills/`](../../skills/) มีคำสั่งที่ใช้ซ้ำได้สำหรับ Agents ที่ทำงานกับ KrillinAI CLI ในตัว:

| Skill | ความสามารถ |
| --- | --- |
| [KrillinAI CLI](../../skills/krillinai-cli/SKILL.md) | เลือกคำสั่ง ตรวจการตั้งค่า และอ่านความคืบหน้า manifests ผลลัพธ์ และข้อผิดพลาด |
| [คำบรรยาย](../../skills/krillinai-subtitle/SKILL.md) | ดาวน์โหลดคำบรรยายจากแพลตฟอร์มหรือถอดเสียง แปลคำบรรยาย และสร้างคำบรรยายสองภาษาหรือแบบสั้นแนวตั้ง |
| [TTS](../../skills/krillinai-tts/SKILL.md) | สร้างเสียงพากย์ภาษาเป้าหมายจากคำบรรยาย และสร้างวิดีโอพากย์ได้ตามต้องการ |
| [เรนเดอร์แนวนอน](../../skills/krillinai-render-horizontal/SKILL.md) | เรนเดอร์วิดีโอแนวนอนพร้อมคำบรรยายสองภาษา หรือเสียงพากย์และคำบรรยายภาษาเป้าหมาย |
| [เรนเดอร์แนวตั้ง](../../skills/krillinai-render-vertical/SKILL.md) | จัดองค์ประกอบวิดีโอแนวตั้งพร้อมชื่อเรื่อง คำบรรยายสองภาษา หรือเสียงพากย์ |
| [ภาพปก](../../skills/krillinai-cover/SKILL.md) | สร้างภาพปกจากพรอมป์ข้อความที่สมบูรณ์ และบันทึกภาพกับพรอมป์สุดท้าย |
| [แผนไปป์ไลน์](../../skills/krillinai-pipeline/SKILL.md) | ตรวจแผนผลลัพธ์หลายขั้นด้วยโหมด dry-run แล้วทำงานจริงผ่าน Skills ของแต่ละขั้น |

- **Skills `SKILL.md` ที่กำหนดเอง**: เรียกดูตลาด Skill และเรียกใช้ Skill ที่ติดตั้งในเครื่องจากช่องสนทนาด้วย `/` หรือเมนูเพิ่ม
- **MCP บนฐาน Codex โดยตรง**: เชื่อมต่อเครื่องมือภายนอกผ่านคำสั่งและการตั้งค่ามาตรฐานของ Codex MCP แทนการแยกกลไกประมวลผล
- **โครงการและงานตามกำหนดการ**: จัดระเบียบบทสนทนา Agent ตามโครงการ เข้าคิวหรือขัดจังหวะ Runs เบื้องหลัง ตรวจการอนุมัติใน Timeline และรันงานที่ทำซ้ำในเธรดเฉพาะ

<a id="architecture-and-development"></a>

## สถาปัตยกรรมและการพัฒนา

```text
การเข้าถึงผ่านเบราว์เซอร์  /  โฮสต์ Desktop (Web build ร่วม + Electron)
                              │
                              ▼
       ประสบการณ์ครีเอเตอร์ (apps/web · React · Vite)
                              │
         แกนการทำงานร่วม (สถานะร่วม · เวอร์ชัน)
                              │  Runtime API + SSE
    Runtime ภายในเครื่อง (apps/daemon · Fastify · กำหนดการ)
            ┌─────────────────┼─────────────────┐
            ▼                 ▼                 ▼
     ข้อมูลในเครื่อง      กลไก Codex      ชุดเครื่องมือสื่อ
     SQLite · ไฟล์   CLI · Skills · MCP  FFmpeg · yt-dlp · Whisper
```

```text
OpenCreator/
├── apps/       # web (React UI), daemon (Fastify Runtime), desktop (Electron), harness
├── packages/   # config, protocol, skill-market, writing-templates
├── runtime/    # krillinai (CLI/เอนจินสื่อและคำบรรยายภาษา Go ในตัว)
├── skills/     # Skills เวิร์กโฟลว์วิดีโอ KrillinAI ที่ใช้ซ้ำได้
├── template/   # เทมเพลตสร้างสรรค์ (image-generation, video-generation, cover-generator)
├── docs/       # เอกสารออกแบบ อ้างอิง API คู่มือ การแปล และรายงานการทดสอบ
└── scripts/    # สคริปต์สร้าง แพ็กเกจ และตรวจสอบ
```

| คำสั่ง | วัตถุประสงค์ |
| --- | --- |
| `pnpm web:dev` | เริ่มเซิร์ฟเวอร์พัฒนา Web (`http://127.0.0.1:19861/`) พร้อม daemon ภายในเครื่องเมื่อจำเป็น |
| `pnpm desktop:dev` | สร้าง dependencies และเปิด Electron Desktop ในโหมดพัฒนา |
| `pnpm desktop:dist` | สร้างตัวติดตั้ง Desktop สำหรับแพลตฟอร์มปัจจุบัน |
| `pnpm test` / `pnpm typecheck` / `pnpm build` | รันการทดสอบ ตรวจ TypeScript และสร้างทุก workspace |
| `pnpm e2e` | รันการทดสอบ Web Playwright E2E |

ดูเกณฑ์การตรวจทานและการยืนยันใน [CONTRIBUTING.md](../../CONTRIBUTING.md#what-reviewers-check) และดูการเซ็นชื่อ การ notarize และการแพ็กเกจเวอร์ชันเผยแพร่ใน [คู่มือการเผยแพร่ Desktop](../operations/opencreator-desktop-release-runbook.md)

<a id="documentation"></a>

## เอกสาร

- **ใช้ OpenCreator:** [เริ่มต้นใช้งาน](#quick-start) · [คู่มือผู้ใช้และการแก้ปัญหา](../opencreator-user-guide-and-troubleshooting.md)
- **พัฒนาและขยายความสามารถ:** [คู่มือการมีส่วนร่วม](../../CONTRIBUTING.md) · [จรรยาบรรณ](../../CODE_OF_CONDUCT.md) · [ร่วมพัฒนา Skill](../contributing/skills-contributing.md) · [ร่วมพัฒนาเทมเพลต](../contributing/templates-contributing.md) · [Runtime API v1](../runtime-api-for-ui-v1.md) · [แนวทางคอมโพเนนต์ภาพ](../visual-component-guidelines.md)
- **ดูแลและเผยแพร่:** [การออกแบบ Runtime ที่ใช้ Codex](../2026-07-03-codex-native-agent-runtime-design.md) · [คู่มือการเผยแพร่ Desktop](../operations/opencreator-desktop-release-runbook.md) · [คู่มือเผยแพร่ Windows Desktop](../operations/opencreator-desktop-windows-release.md)

<a id="community"></a>

## ชุมชน

<p>ผู้ใช้ GitHub จาก<strong>อย่างน้อย 110 ประเทศและภูมิภาค</strong>ได้ให้ Star กับ OpenCreator</p>

<img src="../images/star-coverage-map.svg" alt="แผนที่โลกแสดงประเทศและภูมิภาคที่มีผู้ให้ GitHub Star แก่ OpenCreator" width="760" />

### ผู้มีส่วนร่วม

ขอบคุณทุกคนที่มีส่วนร่วมผ่านโค้ด เอกสาร ข้อเสนอแนะ รายงานปัญหา Skills ภาพประกอบ และไอเดีย รายชื่อใน README นี้ดูแลแยกจากกราฟ Contributors อัตโนมัติของ GitHub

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

### การมีส่วนร่วม

| ประเภท | สิ่งที่ร่วมพัฒนา | ตำแหน่ง | ขนาดงาน |
| --- | --- | --- | --- |
| โค้ด | แก้บั๊ก เวิร์กโฟลว์สร้างสรรค์ ฟีเจอร์ที่ใช้ร่วมกัน | `apps/web/`, `apps/daemon/` | PR ที่มีขอบเขตชัดเจนหนึ่งรายการพร้อมการทดสอบ |
| Skills | เวิร์กโฟลว์ Agent ที่ใช้ซ้ำได้ | [`skills/`](../../skills/) | หนึ่งโฟลเดอร์ที่มี `SKILL.md` และเอกสารอ้างอิงเสริม → [คู่มือ](../contributing/skills-contributing.md) |
| เทมเพลตสร้างสรรค์ | พรีเซ็ตภาพ วิดีโอ หรือภาพปกที่ใช้ซ้ำได้ | [`template/`](../../template/) | หนึ่งโฟลเดอร์ที่มี `template.json` และทรัพยากร → [คู่มือ](../contributing/templates-contributing.md) |
| ภาพประกอบและออกแบบ | ภาพประกอบ ไอคอน หรือ UI ต้นฉบับ | ตำแหน่งทรัพยากรที่ตกลงกัน | หนึ่ง PR พร้อมตัวอย่าง ไฟล์ต้นฉบับ และใบอนุญาต |
| เชื่อมบริการภายนอก | รองรับผู้ให้บริการ AI หรือสื่อ | โมดูล Web หรือ Daemon ที่เกี่ยวข้อง | หนึ่ง PR พร้อมการจัดการข้อผิดพลาด ความปลอดภัยของข้อมูลรับรอง และการทดสอบ |
| เอกสารและการแปล | ปรับปรุงเอกสารหรือเพิ่มภาษา | `README.md`, `docs/`, `docs/<locale>/` | หนึ่ง PR |

ดูการตั้งค่าในเครื่อง เกณฑ์ตรวจทาน และสาเหตุที่มักถูกปฏิเสธใน [CONTRIBUTING.md](../../CONTRIBUTING.md) (มีภาษาอังกฤษและอีก 10 ภาษา) **แนวทางการแปล:** `README.md` ที่รากเป็นเอกสารภาษาอังกฤษต้นฉบับ ฉบับแปลที่ดูแลอยู่ใน `docs/<locale>/README.md` และจะเพิ่มลงในตัวสลับภาษาเมื่อแปลครบและปรับโครงสร้างให้ตรงกันแล้วเท่านั้น

## ประวัติ Star

OpenCreator เดิมชื่อ KrillinAI กราฟนี้แสดงประวัติทั้งหมดของ repository ตลอดช่วงที่เปลี่ยนชื่อ

[![ประวัติ Star ของ OpenCreator](https://api.star-history.com/svg?repos=krillinai/OpenCreator&type=date)](https://www.star-history.com/?type=date&repos=krillinai%2FOpenCreator)

## โครงการที่เกี่ยวข้อง

| โครงการ | บทบาท |
| --- | --- |
| [OpenAI Codex](https://github.com/openai/codex) | กลไกการทำงานของ Agent เบื้องหลังการเข้าถึงโมเดล การให้เหตุผล การเรียกเครื่องมือ เซสชัน Skills และการผสานรวม MCP |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | ตรวจลิงก์สื่อสาธารณะที่รองรับ แสดงรูปแบบที่มี และดาวน์โหลดวิดีโอหรือเสียงสำหรับเวิร์กโฟลว์ครีเอเตอร์ |
| [FFmpeg](https://ffmpeg.org/) | FFmpeg และ ffprobe จัดการการแปลงสื่อ การจัดองค์ประกอบ การดึงเฟรม และการตรวจผลลัพธ์ |
| [Whisper](https://github.com/openai/whisper), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [faster-whisper](https://github.com/SYSTRAN/faster-whisper) และ [WhisperKit](https://github.com/argmaxinc/WhisperKit) | ตัวเลือกถอดเสียงพูดบนคลาวด์และในเครื่องตามความสามารถของ Runtime ที่มี |
| [React](https://react.dev/) | พื้นฐานส่วนติดต่อผู้ใช้ที่ใช้ร่วมกันระหว่าง Web และ Desktop |
| [Fastify](https://fastify.dev/) | พื้นฐาน HTTP และ API ของ Runtime ภายในเครื่อง |
| [Electron](https://www.electronjs.org/) | โฮสต์ Desktop สำหรับความสามารถระดับระบบ วงจรชีวิตแอป และการแพ็กเกจ |
| [SQLite](https://www.sqlite.org/) | การจัดเก็บโครงการ บทสนทนา Runs งานตามกำหนดการ ความจำ และข้อมูลพื้นที่ทำงานในเครื่อง |
| [Model Context Protocol](https://modelcontextprotocol.io/) | โปรโตคอลเปิดสำหรับเชื่อมเครื่องมือและบริการภายนอกเข้ากับพื้นที่ทำงาน Agent |

---

<div align="center">

**OpenCreator · สร้างสรรค์ในเครื่อง ทำงานได้ต่อเนื่อง**

</div>
