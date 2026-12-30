<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../images/OpenCreator_logo_vector_dark.svg" />
    <img src="../images/OpenCreator_logo_vector.svg" alt="OpenCreator" width="380" />
  </picture>
  <br />
  Der Open-Source-KI-Arbeitsbereich & Skills für Kreative
</h1>

<p>Verbinde visuelle Kreativwerkzeuge, wiederverwendbare Skills und Agents für Skripte, Videos, Bilder, Stimmen, Übersetzungen und Bearbeitung – alles in einem Arbeitsbereich.</p>

<p><strong>OpenCreator hieß früher KrillinAI.</strong></p>

<a href="https://trendshift.io/repositories/13360" target="_blank"><img src="https://trendshift.io/api/badge/repositories/13360" alt="OpenCreator (ehemals KrillinAI): Platz 1 der Repositories des Tages auf Trendshift" width="250" height="55" /></a>

[English](../../README.md) | [简体中文](../zh/README.md) | [日本語](../ja/README.md) | [한국어](../ko/README.md) | [Bahasa Indonesia](../id/README.md) | [Español](../es/README.md) | [Français](../fr/README.md) | **Deutsch** | [Português](../pt/README.md) | [Русский](../ru/README.md) | [العربية](../ar/README.md) | [ภาษาไทย](../th/README.md) | [Türkçe](../tr/README.md) | [हिन्दी](../hi/README.md) | [বাংলা](../bn/README.md) | [اردو](../ur/README.md) | [Tiếng Việt](../vi/README.md) | [Filipino](../fil/README.md)

[![GitHub Stars](https://badgen.net/github/stars/krillinai/OpenCreator?icon=github&label=Stars&color=EAB308)](https://github.com/krillinai/OpenCreator/stargazers)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Bilibili](https://img.shields.io/badge/dynamic/json?label=Bilibili&query=%24.data.follower&suffix=%E7%B2%89%E4%B8%9D&url=https%3A%2F%2Fapi.bilibili.com%2Fx%2Frelation%2Fstat%3Fvmid%3D242124650&logo=bilibili&color=00A1D6&labelColor=FE7398&logoColor=FFFFFF)](https://space.bilibili.com/242124650)
[![AtomGit G-Star](https://img.shields.io/badge/AtomGit-G--Star-DA203E?style=flat)](https://atomgit.com/krillinai/OpenCreator)
[![X](https://img.shields.io/badge/X-Follow-000000?logo=x&logoColor=white)](https://x.com/OpenCreatorHQ)
[![QQ Group](https://img.shields.io/badge/QQ-Join%20Group-12B7F5?logo=qq&logoColor=white)](https://qm.qq.com/q/kc2cNpQ42A)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white)](https://discord.gg/wnzKcJntQ)

<p>
  <a href="https://github.com/krillinai/OpenCreator/releases/latest"><img src="https://img.shields.io/badge/Download-Desktop%20App-111827?style=for-the-badge&logo=github&logoColor=white" height="32" alt="Desktop-App herunterladen" /></a>
  &nbsp;
  <a href="https://www.open-creator.ai/"><img src="https://img.shields.io/badge/Without%20A%20Key%3F-Try%20Our%20Models-EA580C?style=for-the-badge" height="32" alt="Kein API-Schlüssel? Unsere Modelle testen" /></a>
</p>

[Überblick](#overview) · [Schnellstart](#quick-start) · [KI-Werkzeuge](#ai-creator-tools) · [Beispiele](#examples) · [Unterstützte Modelle](#supported-ai-models) · [Skills & MCP](#skills-and-mcp) · [Entwicklung](#architecture-and-development) · [Doku](#documentation) · [Community](#community) · [Sponsoren](#sponsors)

</div>

![OpenCreator KI-Kreativarbeitsbereich für Videoübersetzung, Videogenerierung, Bildgenerierung und Video-Download](../images/opencreator-home-en.png)

<a id="sponsors"></a>

## Sponsoren

> Gesponserte Plätze. Metaso und Swiftproxy sind bezahlte Sponsoren von OpenCreator.

### Video-Generierungs-API | Metaso

<a href="https://metaso.cn/minimax-h3/?s=opcre" target="_blank">
  <img src="../images/sponsors/metaso-logo.png" alt="Metaso — Video Generation API" width="280" />
</a>

- **MiniMax H3**: Videogenerierung ab **¥0,01/s**, unterstützt von 8.000 GPUs — **768P ab ¥0,01/s**, **1080P ab ¥0,016/s**. Erzeugen Sie direkt Videos mit bis zu 30 Sekunden, kompatibel mit der OpenAI-API und ComfyUI – günstiger als eine lokale Bereitstellung.
- **HappyWan**: Zeitlich begrenzter Rabatt — **42 % Rabatt**!

[Registrieren Sie sich über den exklusiven Link](https://metaso.cn/minimax-h3/?s=opcre) für Gratiskontingent und exklusive Rabatte.

---

### Swiftproxy

<a href="https://www.swiftproxy.net/?ref=opencreator" target="_blank">
  <img src="../images/sponsors/swiftproxy-banner.png" alt="Swiftproxy" width="640" />
</a>

**[Swiftproxy](https://www.swiftproxy.net/?ref=opencreator)** bietet rotierende und statische Residential-Proxys in über 220 Regionen und hilft Kreativen dabei, auf globale Inhalte zuzugreifen, Medien herunterzuladen und regionsspezifische Online-Workflows zu verwalten. Profitieren Sie von flexiblem Geo-Targeting, nicht ablaufendem Datenverkehr und kostenlosen Tests.

<a id="overview"></a>

## Überblick

OpenCreator ist ein lokales Open-Source-KI-Kreativstudio auf Basis von **Codex CLI**. Es verbindet visuelle Werkzeuge und autonome Agent-Workflows für **KI-Videoübersetzung**, **zweisprachige Untertitel**, **KI-Synchronisation**, **Video-Download**, **KI-Video- und Bildgenerierung**, **Text-to-Speech**, wiederverwendbare **Skills** und **Model Context Protocol (MCP)**-Integrationen – bereitgestellt in einer gemeinsamen **React Web**- und **Electron Desktop**-App.

- **Codex-nativer Agent und MCP**: Nutzt Agent-Schleife, Schlussfolgerungen, Werkzeugaufrufe, lokale `SKILL.md`-Skills und Codex-natives MCP direkt aus Codex CLI.
- **Sofort einsatzbereite Desktop-App**: Integrierte Codex CLI für macOS und Windows; starte im **Anmeldemodus** (100 kostenlose Test-Credits, kein API-Schlüssel nötig) oder im **lokalen Modus** (ChatGPT-Anmeldung, Codex-API-Schlüssel oder OpenAI-kompatible Anbieter).
- **Visuelle Werkzeuge + Agent-Dialog**: Arbeite in spezialisierten Kreativbereichen oder in natürlicher Sprache auf einem synchronisierten Workflow-Status mit nicht-destruktivem Versionsverlauf.
- **Multimodale Erstellung und Vorlagen**: Videoübersetzung, Untertitelbearbeitung, Video-Download, KI-Video-/Bild-/Cover-Generierung, Voiceover, Clip-Erstellung, Transkription und kuratierte Prompt-Vorlagen.
- **Local-First-Datenschutz**: Projekte, Medienausgaben, Zugangsdaten und bereinigte Protokolle bleiben standardmäßig lokal (Details zu Backup und Speicher im [Benutzerhandbuch](../opencreator-user-guide-and-troubleshooting.md)).
- **43 Oberflächensprachen und RTL-Unterstützung**: Automatische Erkennung der Systemsprache sowie Rechts-nach-links-Layouts für Arabisch, Persisch, Urdu und Hebräisch.

<a id="quick-start"></a>

## Schnellstart

### Desktop-App herunterladen

Lade den Installer für macOS (Apple Silicon / Intel) oder Windows x64 aus dem [neuesten OpenCreator-Release](https://github.com/krillinai/OpenCreator/releases/latest) herunter. Node.js oder pnpm sind nicht erforderlich – Codex CLI ist integriert und die lokale Runtime startet automatisch.

- **Anmeldemodus (ohne API-Schlüssel)**: Melde dich über `https://www.open-creator.ai/device` an, sichere dir **100 kostenlose Test-Credits** und nutze sofort die offiziellen Cloud-Modelle.
- **Lokaler Modus (BYOK / lokales Codex)**: Übernimmt eine vorhandene lokale ChatGPT-Anmeldung oder einen Codex-API-Schlüssel oder bindet unter **Einstellungen → KI-Dienste** jeden OpenAI-kompatiblen Anbieter ein (inkl. nativem Edge TTS ohne Schlüssel).

![OpenCreator Desktop-Einrichtungsbildschirm zur Verbindung von lokalem Codex oder OpenAI-kompatiblen KI-Modellanbietern](../images/product/opencreator-codex-setup.png)

Hilfe gesucht? Sieh im [Benutzerhandbuch und Leitfaden zur Fehlerbehebung](../opencreator-user-guide-and-troubleshooting.md) nach.

### Aus dem Quellcode ausführen

Erfordert **Node.js 22+**, **pnpm 9.15.0** und **Codex CLI** im `PATH`:

```bash
git clone https://github.com/krillinai/OpenCreator.git
cd OpenCreator
corepack enable
pnpm install
pnpm web:dev
```

Öffne `http://127.0.0.1:19861/`. Mit `pnpm web:restart` startest du sauber neu und behältst lokale Daten, oder starte mit `pnpm desktop:dev` die Electron Desktop-App im Entwicklungsmodus.

<a id="ai-creator-tools"></a>

## KI-Kreativwerkzeuge

Verfügbare Modelle hängen vom Zugang deines OpenCreator-Kontos, deinem lokalen Codex-Setup oder den Einstellungen unter **Einstellungen → KI-Dienste** ab.

| Kategorie | Arbeitsbereich | Funktionen |
| --- | --- | --- |
| Video | **Videoübersetzung** | Lokale/öffentliche Videos oder nur SRT übersetzen; Transkription via Whisper / FunASR; LLM-Untertitelausrichtung und -übersetzung in **123 Ausgangssprachen und 124 Zieloptionen (inkl. Pinyin)**; zweisprachige Untertitel, immersiver Wellenform-Editor, KI-Synchronisation oder eigene Sprachsamples sowie Querformat- / 9:16-Hochformat-Export. |
| Video | **Video-Downloader** | Analysiert und lädt einzelne öffentliche Videos von 10 Plattformen (YouTube, Bilibili, X / Twitter, TikTok, Instagram, Douyin, Facebook, Xiaohongshu, Pinterest, Reddit) via `yt-dlp` herunter; exportiert MP4-Video, MP3-Audio oder Plattform-SRT-Untertitel. Manche Quellen benötigen Cookies. |
| Video | **Videogenerierung** | Text-to-Video und Image-to-Video mit Seedance, Kling oder Veo aus Prompts und Referenzmedien; jede Version ansehen, neu generieren und herunterladen. |
| Video | **Video-Clips** | KI-Highlight-Erkennung und automatischer Schnitt, um lange Videos in teilbare Kurzclips zu verwandeln. |
| Video / Audio | **Transkription** | Speech-to-Text-Transkription für Video und Audio mit sauberem Text und herunterladbarem SRT-Export. |
| Bild | **Bildgenerierung** | Text-to-Image und Image-to-Image/Referenz-Generierung mit GPT Image, Seedream, Kling Image oder Gemini; Seitenverhältnis, Auflösung und Anzahl konfigurieren. |
| Bild | **Cover-Generator** | Video-Thumbnails und Cover aus Stilvorlagen oder eigenen Prompts mit mehrsprachiger Titelsteuerung. |
| Audio | **Text to Speech** | KI-Voiceover mit wählbarer Stimme, Tempo und Emotion, einschließlich nativem Edge TTS ohne Schlüssel. |
| Text | **Kurzvideo-Drehbuch** | Drehfertige Szenenskripte passend zu Plattform, Zielgruppe, Dauer und Ton; bearbeiten, kopieren oder herunterladen. |

- **123 Ausgangssprachen und 124 Zieloptionen (inkl. Pinyin-Ausgabe)**: Suche nach muttersprachlichem, englischem oder chinesischem Namen oder Sprachcode. Die tatsächliche ASR- und Synchronisationsabdeckung richtet sich nach dem gewählten Modell.
- **Nur-SRT-Übersetzung und Wellenform-Untertitel-Editor**: Übersetze SRT-Dateien ohne Quellvideo oder bearbeite Timings, teile/verbinde Cues, nutze Suchen/Ersetzen und prüfe Stile live in einer wiedergabesynchronen Zeitleiste.
- **Integrierte Ersatzschriften und RTL**: Zuverlässiges Untertitel-Rendering für komplexe Schriftsysteme und Rechts-nach-links-Sprachen, soweit verfügbar mit Live-Zählung erledigter/gesamter Elemente.

## Kreativvorlagen

Entdecke wiederverwendbare KI-Prompt-Vorlagen für Bildgenerierung, Videogenerierung und Cover-Design von OpenCreator und unabhängigen Kreativen (mit Urheberhinweis und Quelllinks). Prüfe Beispielausgabe, Prompt und Einstellungen und klicke dann auf **Diese Vorlage verwenden**, um sie anzupassen.

![Details einer Bildvorlage mit Beispielergebnis, Einstellungen und Prompt](../images/product/creation-templates-detail-apex-summit-en.png)

<a id="examples"></a>

## Beispiele

### Videoübersetzung

Entstanden, als OpenCreator noch KrillinAI hieß: Das folgende Ausrichtungsergebnis wurde in einem einzigen Durchlauf ohne manuelle Bearbeitung aus einem 46-minütigen lokalen Video erstellt – vollständige Abdeckung, keine überlappenden Zeilen und natürliche Segmentierung.

![Beispiel für OpenCreator Untertitelausrichtung](../images/examples/krillinai-subtitle-alignment.png)

<table width="100%">
<tr>
<td width="33%">

#### Untertitelübersetzung

https://github.com/user-attachments/assets/bba1ac0a-fe6b-4947-b58d-ba99306d0339

</td>
<td width="33%">

#### Synchronisation

https://github.com/user-attachments/assets/0b32fad3-c3ad-4b6a-abf0-0865f0dd2385

</td>
<td width="33%">

#### Hochformat

https://github.com/user-attachments/assets/c2c7b528-0ef8-4ba9-b8ac-f9f92f6d4e71

</td>
</tr>
</table>

> Diese Videobeispiele und das Bild zur Untertitelausrichtung entstanden, als OpenCreator noch den Namen KrillinAI verwendete.

#### Untertitel-Editor

Original- und übersetzte Untertitel nebeneinander mit synchronisierter Videovorschau, Wellenform-Zeitleiste und anpassbaren Untertitelstilen.

![OpenCreator Untertitel-Editor](../images/examples/video-translation-subtitle-editor-en.png)

### Video-Downloader

Analysiere öffentliche Videolinks von 10 Plattformen, vergleiche Formate und lade MP4, MP3 oder SRT-Untertitel direkt in dein Projekt herunter. Die Verfügbarkeit hängt von Video und Region ab; manche Quellen erfordern Plattform-Cookies.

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

![Formatauswahl im OpenCreator Video-Downloader](../images/examples/video-downloader-formats-and-subtitles-en.png)

### Videogenerierung

Erstelle mit Seedance KI-Videos aus Text-Prompts oder Referenzbildern – mit einstellbarem Seitenverhältnis, Auflösung und Dauer sowie versionierter Vorschau und Downloads.

![OpenCreator Videogenerierung mit Seedance](../images/examples/video-generation-seedance-en.png)

<a id="supported-ai-models"></a>

## Unterstützte KI-Modelle

Verbinde dich über die **offiziellen OpenCreator-Dienste** (ohne API-Schlüssel), den **Codex-CLI-Katalog / OpenAI-kompatible Anbieter** oder **Einstellungen → KI-Dienste** (BYOK). Die folgenden Beispiele hängen von Zugangsdaten, Kontozugang und Plattform ab.

### Sprachmodelle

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

### Bild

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

### Sprache und Transkription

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

Für lokale Transkription stehen je nach Verfügbarkeit auch faster-whisper, WhisperKit, whisper.cpp und FunASR bereit.

<a id="skills-and-mcp"></a>

## Skills und MCP

Das Verzeichnis [`skills/`](../../skills/) enthält wiederverwendbare Anweisungen für Agents, die die eingebettete KrillinAI CLI bedienen:

| Skill | Funktionen |
| --- | --- |
| [KrillinAI CLI](../../skills/krillinai-cli/SKILL.md) | Befehle auswählen, Konfiguration prüfen und Fortschritt, Manifeste, Ausgaben und Fehler interpretieren |
| [Untertitel](../../skills/krillinai-subtitle/SKILL.md) | Plattformuntertitel herunterladen oder Medien transkribieren, Untertitel übersetzen und zweisprachige oder kurze Hochformat-Untertitel erstellen |
| [TTS](../../skills/krillinai-tts/SKILL.md) | Synchronisation in der Zielsprache aus Untertiteln erzeugen und optional ein synchronisiertes Video erstellen |
| [Querformat-Rendering](../../skills/krillinai-render-horizontal/SKILL.md) | Querformatvideos mit zweisprachigen Untertiteln oder synchronisiertem Ton und Untertiteln in der Zielsprache rendern |
| [Hochformat-Rendering](../../skills/krillinai-render-vertical/SKILL.md) | Hochformatvideos mit Titeln, zweisprachigen Untertiteln oder Synchronisation zusammensetzen |
| [Cover](../../skills/krillinai-cover/SKILL.md) | Ein Coverbild aus einem vollständigen Textprompt erzeugen und Bild sowie finalen Prompt speichern |
| [Pipeline-Planung](../../skills/krillinai-pipeline/SKILL.md) | Einen mehrstufigen Ausgabeplan im Dry-Run-Modus prüfen; die eigentliche Arbeit über die Skills der einzelnen Stufen ausführen |

- **Eigene `SKILL.md`-Skills**: Durchsuche den Skill-Marktplatz und rufe jeden lokal installierten Skill direkt im Eingabefeld über `/` oder das Hinzufügen-Menü auf.
- **Codex-natives MCP**: Verbinde externe Tools über die standardmäßigen Codex-MCP-Befehle und -Konfigurationen statt über eine separate Engine.
- **Projekte und Zeitpläne**: Organisiere Agent-Unterhaltungen nach Projekt, reihe Hintergrund-Runs ein oder unterbrich sie, prüfe Genehmigungen in der Timeline und führe wiederkehrende Aufgaben in dedizierten Threads aus.

<a id="architecture-and-development"></a>

## Architektur und Entwicklung

```text
Browser-Zugriff  /  Desktop-Host (Gemeinsamer Web-Build + Electron)
                              │
                              ▼
         Kreativerlebnis (apps/web · React · Vite)
                              │
         Kollaborationskern (Gemeinsamer Status · Versionen)
                              │  Runtime API + SSE
       Lokale Runtime (apps/daemon · Fastify · Zeitpläne)
            ┌─────────────────┼─────────────────┐
            ▼                 ▼                 ▼
       Lokale Daten       Codex-Engine       Medien-Toolchain
     SQLite · Dateien   CLI · Skills · MCP  FFmpeg · yt-dlp · Whisper
```

```text
OpenCreator/
├── apps/       # web (React-UI), daemon (Fastify-Runtime), desktop (Electron), harness
├── packages/   # config, protocol, skill-market, writing-templates
├── runtime/    # krillinai (eingebettete Go-CLI/Engine für Medien und Untertitel)
├── skills/     # Wiederverwendbare KrillinAI-Video-Workflow-Skills
├── template/   # Kreativvorlagen (image-generation, video-generation, cover-generator)
├── docs/       # Designdokumente, API-Referenzen, Runbooks, Lokalisierung, Testberichte
└── scripts/    # Build-, Paketierungs- und Prüfskripte
```

| Befehl | Zweck |
| --- | --- |
| `pnpm web:dev` | Startet den Web-Dev-Server (`http://127.0.0.1:19861/`) mit lokalem Daemon bei Bedarf |
| `pnpm desktop:dev` | Baut Abhängigkeiten und startet Electron Desktop im Entwicklungsmodus |
| `pnpm desktop:dist` | Erstellt einen Desktop-Installer für die aktuelle Plattform |
| `pnpm test` / `pnpm typecheck` / `pnpm build` | Führt Tests, TypeScript-Prüfungen und Workspace-Builds aus |
| `pnpm e2e` | Führt Web-Playwright-E2E-Tests aus |

Kriterien für Reviews und Prüfungen findest du in [CONTRIBUTING.md](../../CONTRIBUTING.md#what-reviewers-check); Details zu Signierung, Notarisierung und Release-Paketierung stehen im [Desktop-Release-Runbook](../operations/opencreator-desktop-release-runbook.md).

<a id="documentation"></a>

## Dokumentation

- **OpenCreator nutzen:** [Schnellstart](#quick-start) · [Benutzerhandbuch und Fehlerbehebung](../opencreator-user-guide-and-troubleshooting.md)
- **Entwickeln und erweitern:** [Beitragsleitfaden](../../CONTRIBUTING.md) · [Verhaltenskodex](../../CODE_OF_CONDUCT.md) · [Skill beitragen](../contributing/skills-contributing.md) · [Kreativvorlage beitragen](../contributing/templates-contributing.md) · [Runtime API v1](../runtime-api-for-ui-v1.md) · [Richtlinien für visuelle Komponenten](../visual-component-guidelines.md)
- **Warten und veröffentlichen:** [Design der Codex-nativen Runtime](../2026-07-03-codex-native-agent-runtime-design.md) · [Desktop-Release-Runbook](../operations/opencreator-desktop-release-runbook.md) · [Leitfaden für Windows-Desktop-Releases](../operations/opencreator-desktop-windows-release.md)

<a id="community"></a>

## Community

<p>GitHub-Nutzer aus <strong>mindestens 110 Ländern und Regionen</strong> haben OpenCreator mit einem Star ausgezeichnet.</p>

<img src="../images/star-coverage-map.svg" alt="Weltkarte mit Ländern und Regionen, aus denen GitHub-Nutzer OpenCreator einen Star gegeben haben" width="760" />

### Mitwirkende

Vielen Dank an alle, die mit Code, Dokumentation, Feedback, Fehlerberichten, Skills, Illustrationen und Ideen beigetragen haben. Diese README-Liste wird getrennt von GitHubs automatisch generierter Contributors-Grafik gepflegt.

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

### Mitwirken

| Art | Beitrag | Speicherort | Umfang |
| --- | --- | --- | --- |
| Code | Fehlerbehebungen, Kreativabläufe, gemeinsame Funktionen | `apps/web/`, `apps/daemon/` | Ein fokussierter PR mit Tests |
| Skills | Wiederverwendbare Agent-Workflows | [`skills/`](../../skills/) | Ein Ordner mit `SKILL.md` und optionalen Referenzen → [Leitfaden](../contributing/skills-contributing.md) |
| Kreativvorlagen | Wiederverwendbare Bild-, Video- oder Covervorlagen | [`template/`](../../template/) | Ein Ordner mit `template.json` und Assets → [Leitfaden](../contributing/templates-contributing.md) |
| Illustration und Design | Eigene Illustrationen, Icons oder UI-Designs | Vereinbarter Asset-Ort | Ein PR mit Vorschauen, Quelldateien und Lizenz |
| Drittanbieter-Integrationen | Unterstützung für KI- oder Mediendienste | Relevante Web- oder Daemon-Module | Ein PR mit Fehlerbehandlung, Zugangsdatenschutz und Tests |
| Dokumentation und Übersetzungen | Verbesserte Doku oder neue Sprachen | `README.md`, `docs/`, `docs/<locale>/` | Ein PR |

Lokale Einrichtung, Prüfkriterien und typische Ablehnungsgründe stehen in [CONTRIBUTING.md](../../CONTRIBUTING.md) (verfügbar auf Englisch und in 10 Übersetzungen). **Übersetzungskonvention:** Die `README.md` im Stammverzeichnis ist das maßgebliche englische Dokument; gepflegte Übersetzungen liegen unter `docs/<locale>/README.md` und werden erst nach vollständiger Übersetzung und Synchronisierung in die Sprachauswahl aufgenommen.

## Star-Verlauf

OpenCreator hieß früher KrillinAI. Dieses Diagramm zeigt den vollständigen Verlauf des Repositorys vor und nach der Umbenennung.

[![OpenCreator Star-Verlauf](https://api.star-history.com/svg?repos=krillinai/OpenCreator&type=date)](https://www.star-history.com/?type=date&repos=krillinai%2FOpenCreator)

## Verwandte Projekte

| Projekt | Aufgabe |
| --- | --- |
| [OpenAI Codex](https://github.com/openai/codex) | Agent-Ausführungs-Engine für Modellzugriff, Schlussfolgerungen, Werkzeugaufrufe, Sitzungen, Skills und MCP-Integration. |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Prüft unterstützte öffentliche Medienlinks, listet verfügbare Formate auf und lädt Video oder Audio für Kreativabläufe herunter. |
| [FFmpeg](https://ffmpeg.org/) | FFmpeg und ffprobe übernehmen Medienkonvertierung, Komposition, Frame-Extraktion und Ausgabeprüfung. |
| [Whisper](https://github.com/openai/whisper), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [faster-whisper](https://github.com/SYSTRAN/faster-whisper) und [WhisperKit](https://github.com/argmaxinc/WhisperKit) | Cloud- und plattformspezifische lokale Sprachtranskriptionsoptionen, ausgewählt nach den verfügbaren Runtime-Funktionen. |
| [React](https://react.dev/) | Grundlage der gemeinsamen Benutzeroberfläche für Web und Desktop. |
| [Fastify](https://fastify.dev/) | HTTP- und API-Grundlage der lokalen Runtime. |
| [Electron](https://www.electronjs.org/) | Desktop-Host für native Systemfunktionen, Anwendungslebenszyklus und Paketierung. |
| [SQLite](https://www.sqlite.org/) | Lokale Speicherung für Projekte, Unterhaltungen, Runs, Zeitpläne, Speicher und weitere Arbeitsbereichsdaten. |
| [Model Context Protocol](https://modelcontextprotocol.io/) | Offenes Protokoll zum Verbinden externer Werkzeuge und Dienste mit dem Agent-Arbeitsbereich. |

---

<div align="center">

**OpenCreator · Lokal erstellen, kontinuierlich arbeiten.**

</div>
