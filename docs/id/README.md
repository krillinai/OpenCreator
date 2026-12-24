<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../images/OpenCreator_logo_vector_dark.svg" />
    <img src="../images/OpenCreator_logo_vector.svg" alt="OpenCreator" width="380" />
  </picture>
  <br />
  Ruang kerja AI sumber terbuka & Skills untuk kreator
</h1>

<p>Gabungkan pengaturan visual, Skills yang dapat digunakan kembali, dan Agent untuk naskah, video, gambar, suara, penerjemahan, dan penyuntingan—semuanya dalam satu ruang kerja.</p>

<p><strong>OpenCreator sebelumnya bernama KrillinAI.</strong></p>

<a href="https://trendshift.io/repositories/13360" target="_blank"><img src="https://trendshift.io/api/badge/repositories/13360" alt="OpenCreator (sebelumnya KrillinAI): Repositori Terbaik Hari Ini peringkat 1 di Trendshift" width="250" height="55" /></a>

[English](../../README.md) | [简体中文](../zh/README.md) | [日本語](../ja/README.md) | [한국어](../ko/README.md) | **Bahasa Indonesia** | [Español](../es/README.md) | [Français](../fr/README.md) | [Deutsch](../de/README.md) | [Português](../pt/README.md) | [Русский](../ru/README.md) | [العربية](../ar/README.md) | [ภาษาไทย](../th/README.md) | [Türkçe](../tr/README.md) | [हिन्दी](../hi/README.md) | [বাংলা](../bn/README.md) | [اردو](../ur/README.md) | [Tiếng Việt](../vi/README.md) | [Filipino](../fil/README.md)

[![GitHub Stars](https://badgen.net/github/stars/krillinai/OpenCreator?icon=github&label=Stars&color=EAB308)](https://github.com/krillinai/OpenCreator/stargazers)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Bilibili](https://img.shields.io/badge/dynamic/json?label=Bilibili&query=%24.data.follower&suffix=%E7%B2%89%E4%B8%9D&url=https%3A%2F%2Fapi.bilibili.com%2Fx%2Frelation%2Fstat%3Fvmid%3D242124650&logo=bilibili&color=00A1D6&labelColor=FE7398&logoColor=FFFFFF)](https://space.bilibili.com/242124650)
[![AtomGit G-Star](https://img.shields.io/badge/AtomGit-G--Star-DA203E?style=flat)](https://atomgit.com/krillinai/OpenCreator)
[![X](https://img.shields.io/badge/X-Follow-000000?logo=x&logoColor=white)](https://x.com/OpenCreatorHQ)
[![QQ Group](https://img.shields.io/badge/QQ-Join%20Group-12B7F5?logo=qq&logoColor=white)](https://qm.qq.com/q/kc2cNpQ42A)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white)](https://discord.gg/wnzKcJntQ)

<p>
  <a href="https://github.com/krillinai/OpenCreator/releases/latest"><img src="https://img.shields.io/badge/Download-Desktop%20App-111827?style=for-the-badge&logo=github&logoColor=white" height="32" alt="Unduh Aplikasi Desktop" /></a>
  &nbsp;
  <a href="https://www.open-creator.ai/"><img src="https://img.shields.io/badge/Without%20A%20Key%3F-Try%20Our%20Models-EA580C?style=for-the-badge" height="32" alt="Tanpa API Key? Coba Model Kami" /></a>
</p>

[Ringkasan](#overview) · [Mulai Cepat](#quick-start) · [Alat Kreator AI](#ai-creator-tools) · [Contoh](#examples) · [Model yang Didukung](#supported-ai-models) · [Skills & MCP](#skills-and-mcp) · [Pengembangan](#architecture-and-development) · [Dokumen](#documentation) · [Komunitas](#community) · [Sponsor](#sponsors)

</div>

![Dasbor ruang kerja kreator AI OpenCreator untuk penerjemahan video, pembuatan video, pembuatan gambar, dan pengunduhan video](../images/opencreator-home-en.png)

<a id="sponsors"></a>

## Sponsor

> Penempatan berbayar. Metaso dan Swiftproxy adalah sponsor berbayar OpenCreator.

### API Generasi Video | Metaso

<a href="https://metaso.cn/minimax-h3/?s=opcre" target="_blank">
  <img src="../images/sponsors/metaso-logo.png" alt="Metaso — Video Generation API" width="280" />
</a>

- **MiniMax H3**: Generasi video mulai dari **¥0,01/detik**, didukung oleh 8.000 GPU — **768P mulai dari ¥0,01/detik**, **1080P mulai dari ¥0,016/detik**. Menghasilkan video hingga 30 detik secara langsung, kompatibel dengan protokol API OpenAI dan ComfyUI, serta lebih murah daripada deployment lokal.
- **HappyWan**: Diskon waktu terbatas — **diskon 42%**!

[Daftar melalui tautan khusus](https://metaso.cn/minimax-h3/?s=opcre) untuk menikmati bonus kredit dan diskon eksklusif.

---

### Swiftproxy

<a href="https://www.swiftproxy.net/?ref=opencreator" target="_blank">
  <img src="../images/sponsors/swiftproxy-banner.png" alt="Swiftproxy" width="640" />
</a>

**[Swiftproxy](https://www.swiftproxy.net/?ref=opencreator)** menyediakan proxy residensial rotatif dan statis di lebih dari 220 lokasi, membantu kreator mengakses konten global, mengunduh media, dan mengelola alur kerja online khusus wilayah. Nikmati penargetan geografis yang fleksibel, trafik tanpa kedaluwarsa, dan pengujian gratis.

<a id="overview"></a>

## Ringkasan

OpenCreator adalah studio kreator AI sumber terbuka berbasis lokal yang dibangun di atas **Codex CLI**. Studio ini menggabungkan alat visual dan alur kerja Agent otonom untuk **penerjemahan video AI**, **subtitle dwibahasa**, **sulih suara AI**, **pengunduhan video**, **pembuatan video dan gambar AI**, **Text to Speech**, **Skills** yang dapat digunakan kembali, dan integrasi **Model Context Protocol (MCP)**—semuanya dalam satu aplikasi **React Web** dan **Electron Desktop** bersama.

- **Agent Native Codex & MCP**: Gunakan kembali loop Agent Codex CLI, penalaran, pemanggilan alat, `SKILL.md` lokal, dan MCP native Codex.
- **Aplikasi Desktop Siap Pakai**: Codex CLI sudah disertakan untuk macOS dan Windows; mulai dengan **Mode Masuk** (100 kredit uji coba gratis tanpa API key) atau **Mode Lokal** (login ChatGPT, Codex API key, atau penyedia yang kompatibel dengan OpenAI).
- **Alat Visual + Percakapan Agent**: Bekerja di ruang kerja kreator khusus atau dengan bahasa alami pada satu status alur kerja tersinkronisasi dengan riwayat versi non-destruktif.
- **Kreasi Multimodal & Templat**: Penerjemahan video, penyuntingan subtitle, pengunduhan video, pembuatan video/gambar/sampul AI, sulih suara, pemotongan klip, transkripsi, dan templat prompt pilihan.
- **Privasi Lokal Utama**: Proyek, hasil media, kredensial, dan log yang telah disamarkan tetap tersimpan secara lokal secara default (lihat [Panduan Pengguna](../opencreator-user-guide-and-troubleshooting.md) untuk detail cadangan dan penyimpanan).
- **43 Bahasa Antarmuka & Dukungan RTL**: Deteksi otomatis bahasa sistem serta tata letak kanan ke kiri (RTL) untuk bahasa Arab, Persia, Urdu, dan Ibrani.

<a id="quick-start"></a>

## Mulai Cepat

### Unduh Aplikasi Desktop

Unduh pemasang untuk macOS (Apple Silicon / Intel) atau Windows x64 dari [rilis OpenCreator terbaru](https://github.com/krillinai/OpenCreator/releases/latest). Node.js atau pnpm tidak diperlukan—Codex CLI sudah dibundel dan Runtime lokal berjalan otomatis.

- **Mode Masuk (tanpa API key)**: Masuk melalui `https://www.open-creator.ai/device` untuk mengklaim **100 kredit uji coba gratis** dan langsung memakai model cloud resmi.
- **Mode Lokal (BYOK / Codex Lokal)**: Gunakan kembali login ChatGPT atau Codex API key lokal yang ada, atau hubungkan penyedia yang kompatibel dengan OpenAI di **Pengaturan → Layanan AI** (termasuk Edge TTS native tanpa kunci).

![Layar penyiapan OpenCreator Desktop untuk menghubungkan Codex lokal atau penyedia model AI yang kompatibel dengan OpenAI](../images/product/opencreator-codex-setup.png)

Butuh bantuan? Lihat [panduan pengguna dan pemecahan masalah](../opencreator-user-guide-and-troubleshooting.md).

### Jalankan dari Kode Sumber

Memerlukan **Node.js 22+**, **pnpm 9.15.0**, dan **Codex CLI** di `PATH`:

```bash
git clone https://github.com/krillinai/OpenCreator.git
cd OpenCreator
corepack enable
pnpm install
pnpm web:dev
```

Buka `http://127.0.0.1:19861/`. Gunakan `pnpm web:restart` untuk memulai ulang dengan bersih sambil mempertahankan data lokal, atau `pnpm desktop:dev` untuk menjalankan aplikasi Electron Desktop dalam mode pengembangan.

<a id="ai-creator-tools"></a>

## Alat Kreator AI

Model yang tersedia bergantung pada akses akun OpenCreator Anda, penyiapan Codex lokal, atau konfigurasi **Pengaturan → Layanan AI**.

| Kategori | Ruang Kerja | Kemampuan |
| --- | --- | --- |
| Video | **Penerjemahan Video** | Penerjemahan video lokal/publik atau SRT saja; transkripsi Whisper / FunASR; penyelarasan dan penerjemahan subtitle LLM ke **123 bahasa sumber dan 124 opsi target (termasuk Pinyin)**; subtitle dwibahasa, editor subtitle gelombang suara imersif, sulih suara AI atau sampel suara khusus, serta ekspor lanskap / potret 9:16. |
| Video | **Pengunduh Video** | Analisis dan unduh video publik individual dari 10 platform (YouTube, Bilibili, X / Twitter, TikTok, Instagram, Douyin, Facebook, Xiaohongshu, Pinterest, Reddit) melalui `yt-dlp`; ekspor video MP4, audio MP3, atau subtitle SRT platform. Beberapa sumber mungkin memerlukan cookie. |
| Video | **Pembuatan Video** | Pembuatan teks ke video dan gambar ke video dengan Seedance, Kling, atau Veo dari prompt dan media referensi; pratinjau, buat ulang, dan unduh setiap versi. |
| Video | **Klip Video** | Deteksi sorotan AI dan pemotongan otomatis untuk mengubah video berdurasi panjang menjadi klip pendek yang siap dibagikan. |
| Video / Audio | **Transkripsi** | Transkripsi ucapan ke teks untuk video dan audio dengan teks rapi dan ekspor subtitle SRT yang dapat diunduh. |
| Gambar | **Pembuatan Gambar** | Pembuatan teks ke gambar dan gambar ke gambar/referensi dengan GPT Image, Seedream, Kling Image, atau Gemini; atur rasio aspek, resolusi, dan jumlah hasil. |
| Gambar | **Pembuat Sampul** | Pembuatan thumbnail dan sampul video dari preset gaya atau prompt khusus dengan kontrol judul multibahasa. |
| Audio | **Text to Speech** | Sulih suara AI dengan pilihan suara, tempo, dan kontrol emosi, termasuk Edge TTS native tanpa kunci. |
| Teks | **Naskah Video Pendek** | Naskah per segmen siap produksi sesuai platform, audiens, durasi, dan gaya; sunting, salin, atau unduh. |

- **123 bahasa sumber & 124 opsi target (termasuk keluaran Pinyin)**: Cari berdasarkan nama asli, nama Inggris, nama Mandarin, atau kode bahasa. Cakupan ASR dan sulih suara aktual bergantung pada model yang dipilih.
- **Terjemahan SRT saja & editor subtitle gelombang suara**: Terjemahkan file SRT tanpa video sumber, atau atur waktu, pisahkan/gabungkan baris, cari/ganti, dan pratinjau gaya secara langsung pada lini masa yang tersinkron dengan pemutaran.
- **Font cadangan bawaan & RTL**: Rendering subtitle yang andal untuk aksara kompleks dan bahasa kanan ke kiri, dilengkapi jumlah selesai/total secara langsung bila tersedia.

## Templat Kreasi

Jelajahi templat prompt AI yang dapat digunakan kembali untuk pembuatan gambar, pembuatan video, dan desain sampul dari OpenCreator dan kreator independen (dengan kredit pembuat dan tautan sumber). Pratinjau contoh hasil, prompt, dan pengaturan, lalu klik **Gunakan templat ini** untuk menyesuaikannya.

![Detail templat kreasi gambar dengan contoh hasil, pengaturan, dan prompt](../images/product/creation-templates-detail-apex-summit-en.png)

<a id="examples"></a>

## Contoh

### Penerjemahan Video

Dibuat saat OpenCreator masih bernama KrillinAI, hasil penyelarasan di bawah ini dihasilkan dari video lokal berdurasi 46 menit dalam satu kali jalan tanpa penyuntingan manual—cakupan lengkap, tanpa baris bertumpuk, dan segmentasi yang alami.

![Contoh penyelarasan subtitle OpenCreator](../images/examples/krillinai-subtitle-alignment.png)

<table width="100%">
<tr>
<td width="33%">

#### Terjemahan Subtitle

https://github.com/user-attachments/assets/bba1ac0a-fe6b-4947-b58d-ba99306d0339

</td>
<td width="33%">

#### Sulih Suara

https://github.com/user-attachments/assets/0b32fad3-c3ad-4b6a-abf0-0865f0dd2385

</td>
<td width="33%">

#### Mode Potret

https://github.com/user-attachments/assets/c2c7b528-0ef8-4ba9-b8ac-f9f92f6d4e71

</td>
</tr>
</table>

> Contoh video dan gambar penyelarasan subtitle ini dibuat ketika OpenCreator masih menggunakan nama KrillinAI.

#### Editor Subtitle

Subtitle sumber dan terjemahan berdampingan dengan pratinjau video tersinkronisasi, lini masa gelombang suara, dan gaya subtitle yang dapat disesuaikan.

![Editor subtitle OpenCreator](../images/examples/video-translation-subtitle-editor-en.png)

### Pengunduh Video

Analisis tautan video publik dari 10 platform, bandingkan format, dan unduh MP4, MP3, atau subtitle SRT langsung ke proyek Anda. Ketersediaan berbeda menurut video dan wilayah; beberapa sumber mungkin memerlukan cookie platform.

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

![Pemilihan format Pengunduh Video OpenCreator](../images/examples/video-downloader-formats-and-subtitles-en.png)

### Pembuatan Video

Buat video AI dari prompt teks atau gambar referensi dengan Seedance, atur rasio aspek, resolusi, dan durasi, dilengkapi pratinjau dan unduhan tiap versi.

![Pembuatan Video OpenCreator dengan Seedance](../images/examples/video-generation-seedance-en.png)

<a id="supported-ai-models"></a>

## Model AI yang Didukung

Terhubung melalui **Layanan Resmi OpenCreator** (tanpa API key), **katalog Codex CLI / penyedia kompatibel OpenAI**, atau **Pengaturan → Layanan AI** (BYOK). Contoh di bawah ini bergantung pada kredensial, akses akun, dan platform.

### Model Bahasa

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

### Gambar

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

### Suara dan Transkripsi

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

Transkripsi lokal juga mendukung faster-whisper, WhisperKit, whisper.cpp, dan FunASR pada platform yang sesuai.

<a id="skills-and-mcp"></a>

## Skills dan MCP

Direktori [`skills/`](../../skills/) berisi instruksi yang dapat digunakan kembali oleh Agent untuk menjalankan KrillinAI CLI yang terintegrasi:

| Skill | Kemampuan |
| --- | --- |
| [KrillinAI CLI](../../skills/krillinai-cli/SKILL.md) | Memilih perintah, memeriksa konfigurasi, serta memahami progres, manifes, keluaran, dan kesalahan |
| [Subtitle](../../skills/krillinai-subtitle/SKILL.md) | Mengunduh subtitle platform atau mentranskripsikan media, menerjemahkan subtitle, dan menghasilkan subtitle dwibahasa atau subtitle pendek untuk video vertikal |
| [TTS](../../skills/krillinai-tts/SKILL.md) | Menghasilkan sulih suara bahasa target dari subtitle dan secara opsional membuat video dengan sulih suara |
| [Render horizontal](../../skills/krillinai-render-horizontal/SKILL.md) | Merender video horizontal dengan subtitle dwibahasa atau audio sulih suara dan subtitle bahasa target |
| [Render vertikal](../../skills/krillinai-render-vertical/SKILL.md) | Menyusun video vertikal dengan judul, subtitle dwibahasa, atau sulih suara |
| [Sampul](../../skills/krillinai-cover/SKILL.md) | Menghasilkan gambar sampul dari prompt teks lengkap serta menyimpan gambar dan prompt akhir |
| [Perencanaan pipeline](../../skills/krillinai-pipeline/SKILL.md) | Memvalidasi rencana keluaran beberapa tahap dalam mode dry-run; menjalankan pekerjaan nyata melalui Skills masing-masing tahap |

- **Skills `SKILL.md` Khusus**: Jelajahi pasar Skill dan panggil Skill lokal yang terpasang dari kolom tulis dengan `/` atau menu tambah.
- **MCP Native Codex**: Hubungkan alat eksternal melalui perintah dan konfigurasi MCP Codex standar tanpa mesin terpisah.
- **Proyek & Tugas Terjadwal**: Atur percakapan Agent per proyek, antrekan atau hentikan Run latar belakang, tinjau persetujuan di Lini Masa, dan jalankan tugas berulang di thread khusus.

<a id="architecture-and-development"></a>

## Arsitektur dan Pengembangan

```text
Akses Browser  /  Host Desktop (Build Web bersama + Electron)
                              │
                              ▼
         Pengalaman Kreator (apps/web · React · Vite)
                              │
         Inti Kolaborasi (Status bersama · Versi)
                              │  Runtime API + SSE
       Runtime Lokal (apps/daemon · Fastify · Jadwal)
            ┌─────────────────┼─────────────────┐
            ▼                 ▼                 ▼
       Data Lokal        Mesin Codex       Rantai Alat Media
     SQLite · Files    CLI · Skills · MCP  FFmpeg · yt-dlp · Whisper
```

```text
OpenCreator/
├── apps/       # web (UI React), daemon (Runtime Fastify), desktop (Electron), harness
├── packages/   # config, protocol, skill-market, writing-templates
├── runtime/    # krillinai (CLI/mesin media & subtitle Go tersemat)
├── skills/     # Skills alur kerja video KrillinAI yang dapat digunakan kembali
├── template/   # Templat kreasi (image-generation, video-generation, cover-generator)
├── docs/       # Dokumen desain, referensi API, runbook, lokalisasi, dan laporan uji
└── scripts/    # Skrip build, pengemasan, dan verifikasi
```

| Perintah | Tujuan |
| --- | --- |
| `pnpm web:dev` | Jalankan server dev Web (`http://127.0.0.1:19861/`) dengan daemon lokal sesuai kebutuhan |
| `pnpm desktop:dev` | Bangun dependensi dan jalankan Electron Desktop dalam mode dev |
| `pnpm desktop:dist` | Bangun pemasang Desktop untuk platform saat ini |
| `pnpm test` / `pnpm typecheck` / `pnpm build` | Jalankan pengujian, pemeriksaan TypeScript, dan build ruang kerja |
| `pnpm e2e` | Jalankan pengujian E2E Playwright untuk Web |

Lihat [CONTRIBUTING.md](../../CONTRIBUTING.md#what-reviewers-check) untuk kriteria peninjauan dan verifikasi, serta [runbook rilis Desktop](../operations/opencreator-desktop-release-runbook.md) untuk penandatanganan, notarisasi, dan pengemasan rilis.

<a id="documentation"></a>

## Dokumentasi

- **Menggunakan OpenCreator:** [Mulai Cepat](#quick-start) · [Panduan pengguna dan pemecahan masalah](../opencreator-user-guide-and-troubleshooting.md)
- **Mengembangkan dan memperluas:** [Panduan kontribusi](../../CONTRIBUTING.md) · [Kode Etik](../../CODE_OF_CONDUCT.md) · [Kontribusi Skill](../contributing/skills-contributing.md) · [Kontribusi templat kreasi](../contributing/templates-contributing.md) · [Runtime API v1](../runtime-api-for-ui-v1.md) · [Pedoman komponen visual](../visual-component-guidelines.md)
- **Memelihara dan merilis:** [Desain Runtime native Codex](../2026-07-03-codex-native-agent-runtime-design.md) · [Runbook rilis Desktop](../operations/opencreator-desktop-release-runbook.md) · [Panduan rilis Windows Desktop](../operations/opencreator-desktop-windows-release.md)

<a id="community"></a>

## Komunitas

<p>Pengguna GitHub dari <strong>setidaknya 110 negara dan wilayah</strong> telah memberi Star kepada OpenCreator.</p>

<img src="../images/star-coverage-map.svg" alt="Peta dunia yang menandai negara dan wilayah pengguna GitHub yang memberi Star pada OpenCreator" width="760" />

### Kontributor

Terima kasih kepada semua yang telah berpartisipasi melalui kode, dokumentasi, masukan, laporan masalah, Skills, ilustrasi, dan ide. Daftar README ini dikelola terpisah dari grafik Contributors otomatis GitHub.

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

### Berkontribusi

| Jenis | Yang dapat dikontribusikan | Lokasi | Ukuran PR |
| --- | --- | --- | --- |
| Kode | Perbaikan bug, alur kerja kreator, fitur bersama | `apps/web/`, `apps/daemon/` | Satu PR terfokus dengan pengujian |
| Skills | Alur kerja Agent yang dapat digunakan kembali | [`skills/`](../../skills/) | Satu folder berisi `SKILL.md` dan referensi opsional → [panduan](../contributing/skills-contributing.md) |
| Templat kreasi | Preset gambar, video, atau sampul yang dapat digunakan kembali | [`template/`](../../template/) | Satu folder berisi `template.json` dan aset → [panduan](../contributing/templates-contributing.md) |
| Ilustrasi dan desain | Ilustrasi, ikon, atau desain UI orisinal | Lokasi aset yang disepakati | Satu PR dengan pratinjau, file sumber, dan lisensi |
| Integrasi layanan pihak ketiga | Dukungan penyedia AI atau media | Modul Web atau Daemon terkait | Satu PR dengan penanganan kesalahan, keamanan kredensial, dan pengujian |
| Dokumentasi dan terjemahan | Perbaikan dokumentasi atau bahasa baru | `README.md`, `docs/`, `docs/<locale>/` | Satu PR |

Lihat [CONTRIBUTING.md](../../CONTRIBUTING.md) (tersedia dalam bahasa Inggris dan 10 terjemahan) untuk penyiapan lokal, kriteria peninjauan, dan pola penolakan umum. **Konvensi terjemahan:** `README.md` di root adalah dokumen bahasa Inggris kanonis; terjemahan yang dipelihara berada di `docs/<locale>/README.md` dan hanya ditambahkan ke pemilih bahasa setelah diterjemahkan dan disinkronkan sepenuhnya.

## Riwayat Star

OpenCreator sebelumnya bernama KrillinAI. Grafik ini mencakup seluruh riwayat repositori sebelum dan sesudah perubahan nama.

[![Riwayat Star OpenCreator](https://api.star-history.com/svg?repos=krillinai/OpenCreator&type=date)](https://www.star-history.com/?type=date&repos=krillinai%2FOpenCreator)

## Proyek Terkait

| Proyek | Peran |
| --- | --- |
| [OpenAI Codex](https://github.com/openai/codex) | Mesin eksekusi Agent di balik akses model, penalaran, pemanggilan alat, sesi, Skills, dan integrasi MCP. |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Memeriksa tautan media publik yang didukung, menampilkan format yang tersedia, dan mengunduh video atau audio untuk alur kerja kreator. |
| [FFmpeg](https://ffmpeg.org/) | FFmpeg dan ffprobe menangani konversi media, komposisi, ekstraksi frame, dan validasi keluaran. |
| [Whisper](https://github.com/openai/whisper), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [faster-whisper](https://github.com/SYSTRAN/faster-whisper), dan [WhisperKit](https://github.com/argmaxinc/WhisperKit) | Pilihan transkripsi suara cloud dan lokal khusus platform yang dipilih sesuai kemampuan Runtime yang tersedia. |
| [React](https://react.dev/) | Fondasi antarmuka pengguna bersama untuk Web dan Desktop. |
| [Fastify](https://fastify.dev/) | Fondasi HTTP dan API untuk Runtime lokal. |
| [Electron](https://www.electronjs.org/) | Host Desktop untuk kemampuan sistem native, siklus hidup aplikasi, dan pengemasan. |
| [SQLite](https://www.sqlite.org/) | Penyimpanan lokal untuk proyek, percakapan, Runs, jadwal, memori, dan data ruang kerja lainnya. |
| [Model Context Protocol](https://modelcontextprotocol.io/) | Protokol terbuka untuk menghubungkan alat dan layanan eksternal ke ruang kerja Agent. |

---

<div align="center">

**OpenCreator · Berkreasi secara lokal, bekerja tanpa henti.**

</div>
