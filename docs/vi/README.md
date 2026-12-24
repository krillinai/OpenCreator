<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../images/OpenCreator_logo_vector_dark.svg" />
    <img src="../images/OpenCreator_logo_vector.svg" alt="OpenCreator" width="380" />
  </picture>
  <br />
  Không gian làm việc AI mã nguồn mở & Skills dành cho nhà sáng tạo
</h1>

<p>Kết hợp thiết lập trực quan, Skills tái sử dụng và Agent cho kịch bản, video, hình ảnh, giọng nói, dịch thuật và biên tập—tất cả trong cùng một không gian làm việc.</p>

<p><strong>OpenCreator trước đây có tên là KrillinAI.</strong></p>

<a href="https://trendshift.io/repositories/13360" target="_blank"><img src="https://trendshift.io/api/badge/repositories/13360" alt="OpenCreator, trước đây là KrillinAI: kho mã đứng đầu ngày trên Trendshift" width="250" height="55" /></a>

[English](../../README.md) | [简体中文](../zh/README.md) | [日本語](../ja/README.md) | [한국어](../ko/README.md) | [Bahasa Indonesia](../id/README.md) | [Español](../es/README.md) | [Français](../fr/README.md) | [Deutsch](../de/README.md) | [Português](../pt/README.md) | [Русский](../ru/README.md) | [العربية](../ar/README.md) | [ภาษาไทย](../th/README.md) | [Türkçe](../tr/README.md) | [हिन्दी](../hi/README.md) | [বাংলা](../bn/README.md) | [اردو](../ur/README.md) | **Tiếng Việt** | [Filipino](../fil/README.md)

[![GitHub Stars](https://badgen.net/github/stars/krillinai/OpenCreator?icon=github&label=Stars&color=EAB308)](https://github.com/krillinai/OpenCreator/stargazers)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Bilibili](https://img.shields.io/badge/dynamic/json?label=Bilibili&query=%24.data.follower&suffix=%E7%B2%89%E4%B8%9D&url=https%3A%2F%2Fapi.bilibili.com%2Fx%2Frelation%2Fstat%3Fvmid%3D242124650&logo=bilibili&color=00A1D6&labelColor=FE7398&logoColor=FFFFFF)](https://space.bilibili.com/242124650)
[![AtomGit G-Star](https://img.shields.io/badge/AtomGit-G--Star-DA203E?style=flat)](https://atomgit.com/krillinai/OpenCreator)
[![X](https://img.shields.io/badge/X-Follow-000000?logo=x&logoColor=white)](https://x.com/OpenCreatorHQ)
[![QQ Group](https://img.shields.io/badge/QQ-Join%20Group-12B7F5?logo=qq&logoColor=white)](https://qm.qq.com/q/kc2cNpQ42A)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white)](https://discord.gg/wnzKcJntQ)

<p>
  <a href="https://github.com/krillinai/OpenCreator/releases/latest"><img src="https://img.shields.io/badge/Download-Desktop%20App-111827?style=for-the-badge&logo=github&logoColor=white" height="32" alt="Tải ứng dụng Desktop" /></a>
  &nbsp;
  <a href="https://www.open-creator.ai/"><img src="https://img.shields.io/badge/Without%20A%20Key%3F-Try%20Our%20Models-EA580C?style=for-the-badge" height="32" alt="Không có API key? Dùng thử mô hình của chúng tôi" /></a>
</p>

[Tổng quan](#overview) · [Bắt đầu nhanh](#quick-start) · [Công cụ AI](#ai-creator-tools) · [Ví dụ](#examples) · [Mô hình hỗ trợ](#supported-ai-models) · [Skills & MCP](#skills-and-mcp) · [Phát triển](#architecture-and-development) · [Tài liệu](#documentation) · [Cộng đồng](#community) · [Nhà tài trợ](#sponsors)

</div>

![Bảng điều khiển không gian làm việc sáng tạo AI OpenCreator cho dịch video, tạo video, tạo ảnh và tải video](../images/opencreator-home-en.png)

<a id="sponsors"></a>

## Nhà tài trợ

> Vị trí tài trợ. Metaso và Swiftproxy là nhà tài trợ có trả phí của OpenCreator.

### API tạo video | Metaso

<a href="https://metaso.cn/minimax-h3/?s=opcre" target="_blank">
  <img src="../images/sponsors/metaso-logo.png" alt="Metaso — Video Generation API" width="280" />
</a>

- **MiniMax H3**: Tạo video chỉ từ **¥0,01/giây**, được hỗ trợ bởi 8.000 GPU — **768P từ ¥0,01/giây**, **1080P từ ¥0,016/giây**. Tạo trực tiếp video dài tối đa 30 giây, tương thích với API OpenAI và hỗ trợ ComfyUI—tiết kiệm hơn cả triển khai cục bộ.
- **HappyWan**: Ưu đãi có thời hạn — **giảm 42%**!

[Đăng ký qua liên kết độc quyền](https://metaso.cn/minimax-h3/?s=opcre) để nhận ưu đãi tín dụng và giảm giá độc quyền.

---

### Swiftproxy

<a href="https://www.swiftproxy.net/?ref=opencreator" target="_blank">
  <img src="../images/sponsors/swiftproxy-banner.png" alt="Swiftproxy" width="640" />
</a>

**[Swiftproxy](https://www.swiftproxy.net/?ref=opencreator)** cung cấp proxy dân cư xoay vòng và tĩnh tại hơn 220 khu vực, giúp nhà sáng tạo truy cập nội dung toàn cầu, tải xuống phương tiện và quản lý quy trình trực tuyến theo khu vực. Tận hưởng định vị địa lý linh hoạt, lưu lượng không hết hạn và thử nghiệm miễn phí.

<a id="overview"></a>

## Tổng quan

OpenCreator là studio sáng tạo AI mã nguồn mở ưu tiên chạy cục bộ, xây dựng trên **Codex CLI**. Dự án kết hợp công cụ trực quan và quy trình Agent tự chủ cho **dịch video AI**, **phụ đề song ngữ**, **lồng tiếng AI**, **tải video**, **tạo video và hình ảnh AI**, **Text to Speech**, **Skills** tái sử dụng và tích hợp **Model Context Protocol (MCP)**—trong một ứng dụng **React Web** và **Electron Desktop** dùng chung.

- **Agent gốc Codex & MCP**: Tái sử dụng vòng lặp Agent của Codex CLI, suy luận, lệnh gọi công cụ, `SKILL.md` cục bộ và MCP gốc Codex.
- **Ứng dụng Desktop dùng ngay**: Tích hợp sẵn Codex CLI cho macOS và Windows; bắt đầu với **Chế độ đăng nhập** (100 tín dụng dùng thử miễn phí, không cần API key) hoặc **Chế độ cục bộ** (đăng nhập ChatGPT, Codex API key hoặc nhà cung cấp tương thích OpenAI).
- **Công cụ trực quan + Hội thoại Agent**: Làm việc trong không gian sáng tạo chuyên dụng hoặc bằng ngôn ngữ tự nhiên trên một trạng thái quy trình đồng bộ kèm lịch sử phiên bản không phá hủy.
- **Sáng tạo đa phương thức & Mẫu**: Dịch video, chỉnh sửa phụ đề, tải video, tạo video/ảnh/ảnh bìa AI, lồng tiếng, cắt clip, chép lời và thư viện mẫu prompt chọn lọc.
- **Quyền riêng tư ưu tiên cục bộ**: Dự án, tệp media xuất ra, thông tin xác thực và nhật ký đã che dữ liệu nhạy cảm mặc định nằm trên máy (xem [Hướng dẫn người dùng](../opencreator-user-guide-and-troubleshooting.md) để biết chi tiết sao lưu và lưu trữ).
- **43 ngôn ngữ giao diện & hỗ trợ RTL**: Tự động nhận diện ngôn ngữ hệ thống và bố cục từ phải sang trái (RTL) cho tiếng Ả Rập, Ba Tư, Urdu và Do Thái.

<a id="quick-start"></a>

## Bắt đầu nhanh

### Tải ứng dụng Desktop

Tải bộ cài cho macOS (Apple Silicon / Intel) hoặc Windows x64 từ [bản phát hành OpenCreator mới nhất](https://github.com/krillinai/OpenCreator/releases/latest). Không cần Node.js hay pnpm—Codex CLI đã được đi kèm và Runtime cục bộ tự động khởi động.

- **Chế độ đăng nhập (không cần API key)**: Đăng nhập qua `https://www.open-creator.ai/device` để nhận **100 tín dụng dùng thử miễn phí** và dùng ngay các mô hình đám mây chính thức.
- **Chế độ cục bộ (BYOK / Codex cục bộ)**: Tái sử dụng đăng nhập ChatGPT hoặc Codex API key sẵn có, hoặc kết nối bất kỳ nhà cung cấp tương thích OpenAI nào trong **Cài đặt → Dịch vụ AI** (bao gồm Edge TTS gốc không cần key).

![Màn hình thiết lập OpenCreator Desktop để kết nối Codex cục bộ hoặc nhà cung cấp mô hình AI tương thích OpenAI](../images/product/opencreator-codex-setup.png)

Cần trợ giúp? Xem [hướng dẫn người dùng và khắc phục sự cố](../opencreator-user-guide-and-troubleshooting.md).

### Chạy từ mã nguồn

Yêu cầu **Node.js 22+**, **pnpm 9.15.0** và **Codex CLI** trong `PATH`:

```bash
git clone https://github.com/krillinai/OpenCreator.git
cd OpenCreator
corepack enable
pnpm install
pnpm web:dev
```

Mở `http://127.0.0.1:19861/`. Dùng `pnpm web:restart` để khởi động lại gọn gàng mà vẫn giữ dữ liệu cục bộ, hoặc `pnpm desktop:dev` để mở ứng dụng Electron Desktop ở chế độ phát triển.

<a id="ai-creator-tools"></a>

## Công cụ AI cho nhà sáng tạo

Các mô hình khả dụng phụ thuộc vào quyền tài khoản OpenCreator, thiết lập Codex cục bộ hoặc cấu hình **Cài đặt → Dịch vụ AI**.

| Danh mục | Không gian làm việc | Khả năng |
| --- | --- | --- |
| Video | **Dịch video** | Dịch video cục bộ/công khai hoặc chỉ dịch SRT; chép lời Whisper / FunASR; căn chỉnh và dịch phụ đề bằng LLM với **123 ngôn ngữ nguồn và 124 tùy chọn đích (bao gồm bính âm)**; phụ đề song ngữ, trình chỉnh sửa phụ đề dạng sóng, lồng tiếng AI hoặc mẫu giọng riêng và xuất ngang / dọc 9:16. |
| Video | **Tải video** | Phân tích và tải từng video công khai từ 10 nền tảng (YouTube, Bilibili, X / Twitter, TikTok, Instagram, Douyin, Facebook, Xiaohongshu, Pinterest, Reddit) qua `yt-dlp`; xuất video MP4, âm thanh MP3 hoặc phụ đề SRT của nền tảng. Một số nguồn có thể cần cookie. |
| Video | **Tạo video** | Tạo video từ văn bản và từ ảnh bằng Seedance, Kling hoặc Veo với prompt và tư liệu tham chiếu; xem trước, tạo lại và tải từng phiên bản. |
| Video | **Cắt clip video** | Tự động phát hiện đoạn nổi bật bằng AI và cắt video dài thành các clip ngắn dễ chia sẻ. |
| Video / Âm thanh | **Chép lời** | Chuyển giọng nói từ video và âm thanh thành văn bản sạch và phụ đề SRT có thể tải xuống. |
| Hình ảnh | **Tạo ảnh** | Tạo ảnh từ văn bản và ảnh tham chiếu bằng GPT Image, Seedream, Kling Image hoặc Gemini; tùy chỉnh tỷ lệ khung hình, độ phân giải và số lượng. |
| Hình ảnh | **Tạo ảnh bìa** | Tạo ảnh thu nhỏ và ảnh bìa video từ mẫu phong cách hoặc prompt tùy chỉnh kèm điều khiển tiêu đề đa ngôn ngữ. |
| Âm thanh | **Text to Speech** | Tạo lời thuyết minh AI với lựa chọn giọng đọc, tốc độ và cảm xúc, gồm cả Edge TTS gốc không cần key. |
| Văn bản | **Kịch bản video ngắn** | Tạo kịch bản chia cảnh sẵn sàng ghi hình theo nền tảng, đối tượng, thời lượng và giọng điệu; chỉnh sửa, sao chép hoặc tải xuống. |

- **123 ngôn ngữ nguồn & 124 tùy chọn đích (bao gồm đầu ra bính âm)**: Tìm theo tên bản địa, tiếng Anh, tiếng Trung hoặc mã ngôn ngữ. Phạm vi ASR và lồng tiếng thực tế tùy vào mô hình đã chọn.
- **Chỉ dịch SRT & trình chỉnh sửa phụ đề dạng sóng**: Dịch tệp SRT không cần video gốc, hoặc chỉnh thời gian, tách/gộp dòng, tìm/thay thế và xem trước kiểu chữ trực tiếp trên dòng thời gian đồng bộ phát lại.
- **Phông dự phòng tích hợp & RTL**: Hiển thị ổn định phụ đề cho chữ viết phức tạp và ngôn ngữ từ phải sang trái, kèm bộ đếm hoàn thành/tổng số trực tiếp khi có.

## Mẫu sáng tạo

Khám phá mẫu prompt AI tái sử dụng cho tạo ảnh, tạo video và thiết kế ảnh bìa từ OpenCreator và các nhà sáng tạo độc lập (có ghi công tác giả và liên kết nguồn). Xem trước kết quả ví dụ, prompt và thiết lập, sau đó nhấn **Use this template** để tùy chỉnh.

![Chi tiết mẫu tạo ảnh với kết quả ví dụ, thiết lập và prompt](../images/product/creation-templates-detail-apex-summit-en.png)

<a id="examples"></a>

## Ví dụ

### Dịch video

Được tạo khi OpenCreator còn mang tên KrillinAI, kết quả căn chỉnh dưới đây sinh ra từ video cục bộ dài 46 phút trong một lần chạy mà không chỉnh tay—bao phủ đầy đủ, không chồng lấp và phân đoạn tự nhiên.

![Ví dụ căn chỉnh phụ đề của OpenCreator](../images/examples/krillinai-subtitle-alignment.png)

<table width="100%">
<tr>
<td width="33%">

#### Dịch phụ đề

https://github.com/user-attachments/assets/bba1ac0a-fe6b-4947-b58d-ba99306d0339

</td>
<td width="33%">

#### Lồng tiếng

https://github.com/user-attachments/assets/0b32fad3-c3ad-4b6a-abf0-0865f0dd2385

</td>
<td width="33%">

#### Chế độ dọc

https://github.com/user-attachments/assets/c2c7b528-0ef8-4ba9-b8ac-f9f92f6d4e71

</td>
</tr>
</table>

> Các video ví dụ và ảnh căn chỉnh phụ đề này được tạo khi OpenCreator vẫn dùng tên KrillinAI.

#### Trình chỉnh sửa phụ đề

Phụ đề nguồn và bản dịch song song cùng xem trước video đồng bộ, dòng thời gian dạng sóng và kiểu phụ đề tùy chỉnh.

![Trình chỉnh sửa phụ đề OpenCreator](../images/examples/video-translation-subtitle-editor-en.png)

### Tải video

Phân tích liên kết video công khai từ 10 nền tảng, so sánh định dạng và tải MP4, MP3 hoặc phụ đề SRT trực tiếp vào dự án. Khả dụng tùy theo video và khu vực; một số nguồn có thể cần cookie nền tảng.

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

![Chọn định dạng trong trình tải video OpenCreator](../images/examples/video-downloader-formats-and-subtitles-en.png)

### Tạo video

Tạo video AI từ prompt văn bản hoặc ảnh tham chiếu bằng Seedance, tùy chỉnh tỷ lệ khung hình, độ phân giải và thời lượng kèm xem trước và tải xuống từng phiên bản.

![Tạo video OpenCreator bằng Seedance](../images/examples/video-generation-seedance-en.png)

<a id="supported-ai-models"></a>

## Mô hình AI được hỗ trợ

Kết nối qua **Dịch vụ chính thức OpenCreator** (không cần API key), **danh mục Codex CLI / nhà cung cấp tương thích OpenAI** hoặc **Cài đặt → Dịch vụ AI** (BYOK). Các ví dụ dưới đây phụ thuộc vào thông tin xác thực, quyền tài khoản và nền tảng.

### Mô hình ngôn ngữ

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

### Hình ảnh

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

### Giọng nói và chép lời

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

Chép lời cục bộ cũng hỗ trợ faster-whisper, WhisperKit, whisper.cpp và FunASR khi có sẵn.

<a id="skills-and-mcp"></a>

## Skills và MCP

Thư mục [`skills/`](../../skills/) chứa hướng dẫn tái sử dụng cho Agent vận hành KrillinAI CLI được nhúng:

| Skill | Khả năng |
| --- | --- |
| [KrillinAI CLI](../../skills/krillinai-cli/SKILL.md) | Chọn lệnh, kiểm tra cấu hình và đọc tiến độ, manifest, đầu ra cũng như lỗi |
| [Phụ đề](../../skills/krillinai-subtitle/SKILL.md) | Tải phụ đề nền tảng hoặc chép lời media, dịch phụ đề và tạo phụ đề song ngữ hoặc phụ đề ngắn cho video dọc |
| [TTS](../../skills/krillinai-tts/SKILL.md) | Tạo bản lồng tiếng ngôn ngữ đích từ phụ đề và tùy chọn dựng video có lồng tiếng |
| [Kết xuất ngang](../../skills/krillinai-render-horizontal/SKILL.md) | Kết xuất video ngang kèm phụ đề song ngữ hoặc âm thanh lồng tiếng và phụ đề ngôn ngữ đích |
| [Kết xuất dọc](../../skills/krillinai-render-vertical/SKILL.md) | Ghép video dọc kèm tiêu đề, phụ đề song ngữ hoặc lồng tiếng |
| [Ảnh bìa](../../skills/krillinai-cover/SKILL.md) | Tạo ảnh bìa từ prompt văn bản hoàn chỉnh, lưu ảnh và prompt cuối cùng |
| [Lập kế hoạch pipeline](../../skills/krillinai-pipeline/SKILL.md) | Kiểm chứng kế hoạch đầu ra nhiều bước ở chế độ dry-run; thực thi thực tế qua từng Skill của mỗi giai đoạn |

- **Skills `SKILL.md` tùy chỉnh**: Duyệt chợ Skill và gọi bất kỳ Skill cục bộ đã cài nào từ ô nhập bằng `/` hoặc menu thêm.
- **MCP gốc Codex**: Kết nối công cụ bên ngoài qua lệnh và cấu hình Codex MCP chuẩn thay vì dùng bộ máy riêng.
- **Dự án & Tác vụ định kỳ**: Sắp xếp hội thoại Agent theo dự án, xếp hàng hoặc ngắt các Run chạy nền, duyệt phê duyệt trên dòng thời gian và chạy tác vụ lặp lại trong luồng riêng.

<a id="architecture-and-development"></a>

## Kiến trúc và phát triển

```text
Truy cập trình duyệt / Desktop host (Bản dựng Web chung + Electron)
                              │
                              ▼
         Trải nghiệm sáng tạo (apps/web · React · Vite)
                              │
         Lõi cộng tác (Trạng thái chung · Phiên bản)
                              │  Runtime API + SSE
       Runtime cục bộ (apps/daemon · Fastify · Lịch chạy)
            ┌─────────────────┼─────────────────┐
            ▼                 ▼                 ▼
       Dữ liệu cục bộ     Bộ máy Codex      Chuỗi công cụ media
     SQLite · Files    CLI · Skills · MCP  FFmpeg · yt-dlp · Whisper
```

```text
OpenCreator/
├── apps/       # web (UI React), daemon (Fastify Runtime), desktop (Electron), harness
├── packages/   # config, protocol, skill-market, writing-templates
├── runtime/    # krillinai (CLI/engine media & phụ đề Go tích hợp)
├── skills/     # Skills quy trình video KrillinAI tái sử dụng
├── template/   # Mẫu sáng tạo (image-generation, video-generation, cover-generator)
├── docs/       # Tài liệu thiết kế, API, runbook, bản địa hóa và báo cáo kiểm thử
└── scripts/    # Script dựng, đóng gói và kiểm chứng
```

| Lệnh | Mục đích |
| --- | --- |
| `pnpm web:dev` | Chạy máy chủ dev Web (`http://127.0.0.1:19861/`) kèm daemon cục bộ theo nhu cầu |
| `pnpm desktop:dev` | Dựng phụ thuộc và mở Electron Desktop ở chế độ phát triển |
| `pnpm desktop:dist` | Đóng gói bộ cài Desktop cho nền tảng hiện tại |
| `pnpm test` / `pnpm typecheck` / `pnpm build` | Chạy kiểm thử, kiểm tra TypeScript và dựng toàn bộ workspace |
| `pnpm e2e` | Chạy kiểm thử E2E Playwright cho Web |

Xem [CONTRIBUTING.md](../../CONTRIBUTING.md#what-reviewers-check) về tiêu chí rà soát và kiểm chứng, cùng [sổ tay phát hành Desktop](../operations/opencreator-desktop-release-runbook.md) về ký số, notarization và đóng gói bản phát hành.

<a id="documentation"></a>

## Tài liệu

- **Sử dụng OpenCreator:** [Bắt đầu nhanh](#quick-start) · [Hướng dẫn người dùng và khắc phục sự cố](../opencreator-user-guide-and-troubleshooting.md)
- **Phát triển và mở rộng:** [Hướng dẫn đóng góp](../../CONTRIBUTING.md) · [Quy tắc ứng xử](../../CODE_OF_CONDUCT.md) · [Đóng góp Skill](../contributing/skills-contributing.md) · [Đóng góp mẫu sáng tạo](../contributing/templates-contributing.md) · [Runtime API v1](../runtime-api-for-ui-v1.md) · [Hướng dẫn thành phần trực quan](../visual-component-guidelines.md)
- **Bảo trì và phát hành:** [Thiết kế Runtime gốc Codex](../2026-07-03-codex-native-agent-runtime-design.md) · [Sổ tay phát hành Desktop](../operations/opencreator-desktop-release-runbook.md) · [Hướng dẫn phát hành Windows Desktop](../operations/opencreator-desktop-windows-release.md)

<a id="community"></a>

## Cộng đồng

<p>Người dùng GitHub từ <strong>ít nhất 110 quốc gia và vùng lãnh thổ</strong> đã gắn sao OpenCreator.</p>

<img src="../images/star-coverage-map.svg" alt="Bản đồ quốc gia và vùng lãnh thổ có người gắn sao OpenCreator trên GitHub" width="760" />

### Người đóng góp

Cảm ơn tất cả mọi người đã tham gia qua mã nguồn, tài liệu, phản hồi, báo lỗi, Skills, minh họa và ý tưởng. Danh sách README này được duy trì riêng với biểu đồ Contributors tự động của GitHub.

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

### Đóng góp

| Loại | Nội dung đóng góp | Vị trí | Quy mô PR |
| --- | --- | --- | --- |
| Mã nguồn | Sửa lỗi, quy trình sáng tạo, tính năng chung | `apps/web/`, `apps/daemon/` | Một PR tập trung kèm kiểm thử |
| Skills | Quy trình Agent tái sử dụng | [`skills/`](../../skills/) | Một thư mục có `SKILL.md` và tài liệu tham khảo tùy chọn → [hướng dẫn](../contributing/skills-contributing.md) |
| Mẫu sáng tạo | Mẫu ảnh, video hoặc ảnh bìa tái sử dụng | [`template/`](../../template/) | Một thư mục có `template.json` và tài nguyên → [hướng dẫn](../contributing/templates-contributing.md) |
| Minh họa và thiết kế | Minh họa, biểu tượng hoặc thiết kế UI gốc | Vị trí tài nguyên đã thống nhất | Một PR có bản xem trước, tệp nguồn và giấy phép |
| Tích hợp bên thứ ba | Hỗ trợ nhà cung cấp AI hoặc media | Mô-đun Web hoặc Daemon liên quan | Một PR có xử lý lỗi, bảo vệ thông tin xác thực và kiểm thử |
| Tài liệu và bản dịch | Cải thiện tài liệu hoặc thêm ngôn ngữ | `README.md`, `docs/`, `docs/<locale>/` | Một PR |

Xem [CONTRIBUTING.md](../../CONTRIBUTING.md) (có bản tiếng Anh và 10 bản dịch) về thiết lập cục bộ, tiêu chí duyệt và các lý do từ chối thường gặp. **Quy ước dịch thuật:** `README.md` ở thư mục gốc là tài liệu tiếng Anh chuẩn; các bản dịch được duy trì nằm tại `docs/<locale>/README.md` và chỉ được thêm vào bộ chuyển đổi ngôn ngữ sau khi đã dịch và đồng bộ đầy đủ.

## Lịch sử sao

OpenCreator trước đây có tên KrillinAI. Biểu đồ này bao gồm toàn bộ lịch sử kho mã qua lần đổi tên.

[![Lịch sử sao OpenCreator](https://api.star-history.com/svg?repos=krillinai/OpenCreator&type=date)](https://www.star-history.com/?type=date&repos=krillinai%2FOpenCreator)

## Dự án liên quan

| Dự án | Vai trò |
| --- | --- |
| [OpenAI Codex](https://github.com/openai/codex) | Bộ máy thực thi Agent đằng sau truy cập mô hình, suy luận, lệnh gọi công cụ, phiên, Skills và tích hợp MCP. |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Kiểm tra liên kết media công khai được hỗ trợ, liệt kê định dạng khả dụng và tải video hoặc âm thanh cho quy trình sáng tạo. |
| [FFmpeg](https://ffmpeg.org/) | FFmpeg và ffprobe xử lý chuyển đổi media, dựng, trích khung hình và xác minh đầu ra. |
| [Whisper](https://github.com/openai/whisper), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [faster-whisper](https://github.com/SYSTRAN/faster-whisper) và [WhisperKit](https://github.com/argmaxinc/WhisperKit) | Tùy chọn chép lời đám mây và cục bộ theo nền tảng, lựa chọn theo khả năng Runtime khả dụng. |
| [React](https://react.dev/) | Nền tảng giao diện người dùng chung cho trải nghiệm Web và Desktop. |
| [Fastify](https://fastify.dev/) | Nền tảng HTTP và API của Runtime cục bộ. |
| [Electron](https://www.electronjs.org/) | Desktop host cho khả năng hệ thống gốc, vòng đời ứng dụng và đóng gói. |
| [SQLite](https://www.sqlite.org/) | Lưu trữ cục bộ dự án, hội thoại, Runs, lịch chạy, bộ nhớ và dữ liệu không gian làm việc khác. |
| [Model Context Protocol](https://modelcontextprotocol.io/) | Giao thức mở kết nối công cụ và dịch vụ bên ngoài với không gian làm việc Agent. |

---

<div align="center">

**OpenCreator · Sáng tạo trên máy, làm việc liên tục.**

</div>
