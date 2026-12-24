<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../images/OpenCreator_logo_vector_dark.svg" />
    <img src="../images/OpenCreator_logo_vector.svg" alt="OpenCreator" width="380" />
  </picture>
  <br />
  Рабочее пространство ИИ с открытым исходным кодом и Skills для авторов
</h1>

<p>Объедините визуальные инструменты, повторно используемые Skills и Agents для сценариев, видео, изображений, озвучки, перевода и монтажа — всё в одном рабочем пространстве.</p>

<p><strong>Ранее OpenCreator назывался KrillinAI.</strong></p>

<a href="https://trendshift.io/repositories/13360" target="_blank"><img src="https://trendshift.io/api/badge/repositories/13360" alt="OpenCreator (ранее KrillinAI): репозиторий дня № 1 на Trendshift" width="250" height="55" /></a>

[English](../../README.md) | [简体中文](../zh/README.md) | [日本語](../ja/README.md) | [한국어](../ko/README.md) | [Bahasa Indonesia](../id/README.md) | [Español](../es/README.md) | [Français](../fr/README.md) | [Deutsch](../de/README.md) | [Português](../pt/README.md) | **Русский** | [العربية](../ar/README.md) | [ภาษาไทย](../th/README.md) | [Türkçe](../tr/README.md) | [हिन्दी](../hi/README.md) | [বাংলা](../bn/README.md) | [اردو](../ur/README.md) | [Tiếng Việt](../vi/README.md) | [Filipino](../fil/README.md)

[![GitHub Stars](https://badgen.net/github/stars/krillinai/OpenCreator?icon=github&label=Stars&color=EAB308)](https://github.com/krillinai/OpenCreator/stargazers)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Bilibili](https://img.shields.io/badge/dynamic/json?label=Bilibili&query=%24.data.follower&suffix=%E7%B2%89%E4%B8%9D&url=https%3A%2F%2Fapi.bilibili.com%2Fx%2Frelation%2Fstat%3Fvmid%3D242124650&logo=bilibili&color=00A1D6&labelColor=FE7398&logoColor=FFFFFF)](https://space.bilibili.com/242124650)
[![AtomGit G-Star](https://img.shields.io/badge/AtomGit-G--Star-DA203E?style=flat)](https://atomgit.com/krillinai/OpenCreator)
[![X](https://img.shields.io/badge/X-Follow-000000?logo=x&logoColor=white)](https://x.com/OpenCreatorHQ)
[![QQ Group](https://img.shields.io/badge/QQ-Join%20Group-12B7F5?logo=qq&logoColor=white)](https://qm.qq.com/q/kc2cNpQ42A)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white)](https://discord.gg/wnzKcJntQ)

<p>
  <a href="https://github.com/krillinai/OpenCreator/releases/latest"><img src="https://img.shields.io/badge/Download-Desktop%20App-111827?style=for-the-badge&logo=github&logoColor=white" height="32" alt="Скачать приложение Desktop" /></a>
  &nbsp;
  <a href="https://www.open-creator.ai/"><img src="https://img.shields.io/badge/Without%20A%20Key%3F-Try%20Our%20Models-EA580C?style=for-the-badge" height="32" alt="Нет API-ключа? Попробуйте наши модели" /></a>
</p>

[Обзор](#overview) · [Быстрый старт](#quick-start) · [Инструменты ИИ](#ai-creator-tools) · [Примеры](#examples) · [Модели](#supported-ai-models) · [Skills и MCP](#skills-and-mcp) · [Разработка](#architecture-and-development) · [Документы](#documentation) · [Сообщество](#community) · [Спонсоры](#sponsors)

</div>

![Панель рабочего пространства ИИ OpenCreator для перевода видео, генерации видео и изображений и скачивания видео](../images/opencreator-home-en.png)

<a id="sponsors"></a>

## Спонсоры

> Рекламные размещения. Metaso и Swiftproxy являются платными спонсорами OpenCreator.

### API генерации видео | Metaso

<a href="https://metaso.cn/minimax-h3/?s=opcre" target="_blank">
  <img src="../images/sponsors/metaso-logo.png" alt="Metaso — Video Generation API" width="280" />
</a>

- **MiniMax H3**: Генерация видео от **¥0,01/с** на базе 8 000 GPU — **768P от ¥0,01/с**, **1080P от ¥0,016/с**. Создавайте видео длительностью до 30 секунд напрямую: поддерживаются API, совместимый с OpenAI, и ComfyUI — это дешевле локального развёртывания.
- **HappyWan**: Ограниченная по времени акция — **скидка 42%**!

[Зарегистрируйтесь по специальной ссылке](https://metaso.cn/minimax-h3/?s=opcre), чтобы получить бонусный кредит и эксклюзивные скидки.

---

### Swiftproxy

<a href="https://www.swiftproxy.net/?ref=opencreator" target="_blank">
  <img src="../images/sponsors/swiftproxy-banner.png" alt="Swiftproxy" width="640" />
</a>

**[Swiftproxy](https://www.swiftproxy.net/?ref=opencreator)** предлагает ротируемые и статические резидентные прокси более чем в 220 регионах, помогая авторам получать доступ к мировому контенту, скачивать медиафайлы и управлять региональными рабочими процессами. Гибкий геотаргетинг, не сгорающий трафик и бесплатное тестирование.

<a id="overview"></a>

## Обзор

OpenCreator — локально ориентированная студия ИИ с открытым исходным кодом для авторов контента, построенная на **Codex CLI**. Она объединяет визуальные инструменты и автономные рабочие процессы Agent для **ИИ-перевода видео**, **двуязычных субтитров**, **ИИ-дубляжа**, **скачивания видео**, **генерации видео и изображений**, **синтеза речи**, повторно используемых **Skills** и интеграций **Model Context Protocol (MCP)** в одном общем приложении **React Web** и **Electron Desktop**.

- **Нативный Agent и MCP на базе Codex**: переиспользует цикл Agent, рассуждения, вызовы инструментов, локальные Skills `SKILL.md` и нативный MCP из Codex CLI.
- **Готовое приложение Desktop**: встроенный Codex CLI для macOS и Windows; начните с **режима входа** (**100** бесплатных пробных кредитов, API-ключ не требуется) или **локального режима** (вход ChatGPT, API-ключ Codex или OpenAI-совместимые провайдеры).
- **Визуальные инструменты + диалог с Agent**: работайте в специализированных рабочих пространствах или на естественном языке над единым синхронизированным состоянием процесса с неразрушающей историей версий.
- **Мультимодальное творчество и шаблоны**: перевод видео, редактирование субтитров, скачивание видео, генерация видео, изображений и обложек, озвучивание, нарезка клипов, транскрибирование и подобранные шаблоны промптов.
- **Приоритет локальной конфиденциальности**: проекты, медиафайлы, учетные данные и очищенные журналы по умолчанию остаются локально (подробности о резервном копировании и хранении см. в [руководстве пользователя](../opencreator-user-guide-and-troubleshooting.md)).
- **43 языка интерфейса и поддержка RTL**: автоматическое определение языка системы и интерфейсы справа налево для арабского, персидского, урду и иврита.

<a id="quick-start"></a>

## Быстрый старт

### Скачать приложение Desktop

Загрузите установщик для macOS (Apple Silicon / Intel) или Windows x64 из [последнего выпуска OpenCreator](https://github.com/krillinai/OpenCreator/releases/latest). Node.js и pnpm не требуются — Codex CLI уже встроен, а локальный Runtime запускается автоматически.

- **Режим входа (без API-ключа)**: войдите через `https://www.open-creator.ai/device`, чтобы получить **100 бесплатных пробных кредитов** и сразу использовать официальные облачные модели.
- **Локальный режим (BYOK / локальный Codex)**: использует существующий локальный вход ChatGPT или API-ключ Codex либо подключает любого OpenAI-совместимого провайдера в разделе **Настройки → Сервисы ИИ** (включая нативный Edge TTS без ключа).

![Экран настройки OpenCreator Desktop для подключения локального Codex или OpenAI-совместимых провайдеров моделей ИИ](../images/product/opencreator-codex-setup.png)

Нужна помощь? См. [руководство пользователя и устранение неполадок](../opencreator-user-guide-and-troubleshooting.md).

### Запуск из исходного кода

Требуются **Node.js 22+**, **pnpm 9.15.0** и **Codex CLI** в `PATH`:

```bash
git clone https://github.com/krillinai/OpenCreator.git
cd OpenCreator
corepack enable
pnpm install
pnpm web:dev
```

Откройте `http://127.0.0.1:19861/`. Используйте `pnpm web:restart` для чистого перезапуска с сохранением локальных данных или `pnpm desktop:dev` для запуска Electron Desktop в режиме разработки.

<a id="ai-creator-tools"></a>

## Инструменты ИИ для авторов

Доступные модели зависят от прав доступа вашей учетной записи OpenCreator, локальной настройки Codex или конфигурации **Настройки → Сервисы ИИ**.

| Категория | Рабочее пространство | Возможности |
| --- | --- | --- |
| Видео | **Перевод видео** | Перевод локальных и общедоступных видео или только SRT; транскрибирование Whisper / FunASR; выравнивание и перевод субтитров LLM на **123 исходных языках и 124 вариантах вывода (включая пиньинь)**; двуязычные субтитры, иммерсивный редактор субтитров со звуковой волной, ИИ-дубляж или собственные образцы голоса, экспорт в горизонтальном / вертикальном 9:16 формате. |
| Видео | **Загрузчик видео** | Анализ и скачивание отдельных общедоступных видео с 10 платформ (YouTube, Bilibili, X / Twitter, TikTok, Instagram, Douyin, Facebook, Xiaohongshu, Pinterest, Reddit) через `yt-dlp`; экспорт видео MP4, аудио MP3 или субтитров SRT. Некоторые источники могут требовать cookie. |
| Видео | **Генерация видео** | Создание видео из текста и изображений с помощью Seedance, Kling или Veo по промптам и референсным медиафайлам; предпросмотр, повторная генерация и скачивание каждой версии. |
| Видео | **Видеоклипы** | ИИ-поиск ярких моментов и автоматическая нарезка длинных видео в короткие клипы для публикации. |
| Видео / Аудио | **Транскрибирование** | Преобразование речи из видео и аудио в текст с чистой расшифровкой и скачиванием субтитров SRT. |
| Изображения | **Генерация изображений** | Генерация изображений из текста и по референсам с GPT Image, Seedream, Kling Image или Gemini; настройка соотношения сторон, разрешения и количества. |
| Изображения | **Генератор обложек** | Создание превью и обложек для видео по стилевым пресетам или пользовательским промптам с управлением многоязычными заголовками. |
| Аудио | **Синтез речи (TTS)** | ИИ-озвучивание с выбором голоса, темпа и интонации, включая нативный Edge TTS без API-ключа. |
| Текст | **Сценарий короткого видео** | Готовые к съёмке сценарии по сценам под платформу, аудиторию, длительность и тон; редактирование, копирование и скачивание. |

- **123 исходных языка и 124 варианта вывода (включая пиньинь)**: поиск по родному, английскому, китайскому названию или коду языка. Фактическая поддержка ASR и дубляжа зависит от выбранной модели.
- **Перевод только SRT и редактор со звуковой волной**: переводите файлы SRT без исходного видео либо редактируйте тайминги, делите/объединяйте реплики, ищите и заменяйте текст и сразу проверяйте стили на синхронизированной временной шкале.
- **Встроенные резервные шрифты и RTL**: надежный рендеринг субтитров для сложных письменностей и языков справа налево с отображением числа готовых и общих элементов.

## Шаблоны для творчества

Просматривайте повторно используемые шаблоны ИИ-промптов для генерации изображений, видео и обложек от OpenCreator и независимых авторов (с указанием авторства и ссылками на источник). Просмотрите пример результата, промпт и настройки, затем нажмите **Использовать шаблон**, чтобы настроить его под себя.

![Страница шаблона генерации изображений с примером результата, настройками и промптом](../images/product/creation-templates-detail-apex-summit-en.png)

<a id="examples"></a>

## Примеры

### Перевод видео

Приведенный ниже результат выравнивания был создан, когда OpenCreator еще назывался KrillinAI: 46-минутное локальное видео обработано за один запуск без ручных правок — полное покрытие, отсутствие перекрывающихся строк и естественная сегментация.

![Пример выравнивания субтитров OpenCreator](../images/examples/krillinai-subtitle-alignment.png)

<table width="100%">
<tr>
<td width="33%">

#### Перевод субтитров

https://github.com/user-attachments/assets/bba1ac0a-fe6b-4947-b58d-ba99306d0339

</td>
<td width="33%">

#### Озвучивание

https://github.com/user-attachments/assets/0b32fad3-c3ad-4b6a-abf0-0865f0dd2385

</td>
<td width="33%">

#### Вертикальный режим

https://github.com/user-attachments/assets/c2c7b528-0ef8-4ba9-b8ac-f9f92f6d4e71

</td>
</tr>
</table>

> Эти видеопримеры и изображение выравнивания субтитров были созданы, когда OpenCreator еще использовал название KrillinAI.

#### Редактор субтитров

Исходные и переведенные субтитры рядом с синхронизированным предпросмотром видео, временной шкалой звуковой волны и настраиваемыми стилями субтитров.

![Редактор субтитров OpenCreator](../images/examples/video-translation-subtitle-editor-en.png)

### Загрузчик видео

Анализируйте общедоступные ссылки на видео с 10 платформ, сравнивайте форматы и скачивайте MP4, MP3 или субтитры SRT прямо в проект. Доступность зависит от видео и региона; для некоторых источников могут потребоваться cookie платформы.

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

![Выбор форматов в загрузчике видео OpenCreator](../images/examples/video-downloader-formats-and-subtitles-en.png)

### Генерация видео

Создавайте видео с ИИ по текстовым промптам или референсным изображениям с Seedance, настраивая соотношение сторон, разрешение и длительность с версионным предпросмотром и скачиванием.

![Генерация видео в OpenCreator с Seedance](../images/examples/video-generation-seedance-en.png)

<a id="supported-ai-models"></a>

## Поддерживаемые модели ИИ

Подключайтесь через **официальные сервисы OpenCreator** (API-ключ не нужен), **каталог Codex CLI / OpenAI-совместимые провайдеры** или **Настройки → Сервисы ИИ** (BYOK). Примеры ниже зависят от учетных данных, доступа к аккаунту и платформы.

### Языковые модели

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

### Изображения

<table>
<tr>
<td align="center" width="25%"><img src="../images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>GPT Image</strong></td>
<td align="center" width="25%"><img src="../images/models/jimeng.png" alt="Jimeng" width="40" height="40" /><br /><strong>Seedream 4.0</strong><br />Jimeng</td>
<td align="center" width="25%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1</strong><br />Kling Image</td>
<td align="center" width="25%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Nano Banana</strong><br />Gemini 2.5 Flash Image</td>
</tr>
</table>

### Видео

<table>
<tr>
<td align="center" width="33%"><img src="../images/models/seedance.png" alt="Seedance" width="40" height="40" /><br /><strong>Seedance 2.5</strong></td>
<td align="center" width="33%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1 Master</strong></td>
<td align="center" width="33%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Veo 3.1</strong></td>
</tr>
</table>

### Голос и транскрибирование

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

Локальное транскрибирование также поддерживает faster-whisper, WhisperKit, whisper.cpp и FunASR при их наличии.

<a id="skills-and-mcp"></a>

## Skills и MCP

Каталог [`skills/`](../../skills/) содержит повторно используемые инструкции для Agents, работающих со встроенным KrillinAI CLI:

| Skill | Возможности |
| --- | --- |
| [KrillinAI CLI](../../skills/krillinai-cli/SKILL.md) | Выбор команд, проверка конфигурации и интерпретация прогресса, манифестов, результатов и ошибок |
| [Субтитры](../../skills/krillinai-subtitle/SKILL.md) | Загрузка субтитров с платформ или транскрибирование медиа, перевод и создание двуязычных либо коротких вертикальных субтитров |
| [TTS](../../skills/krillinai-tts/SKILL.md) | Создание дубляжа на целевом языке из субтитров и, при необходимости, видео с дубляжом |
| [Горизонтальный рендеринг](../../skills/krillinai-render-horizontal/SKILL.md) | Рендеринг горизонтального видео с двуязычными субтитрами либо с дубляжом и субтитрами на целевом языке |
| [Вертикальный рендеринг](../../skills/krillinai-render-vertical/SKILL.md) | Сборка вертикального видео с заголовками, двуязычными субтитрами или дубляжом |
| [Обложка](../../skills/krillinai-cover/SKILL.md) | Генерация обложки по полному текстовому промпту и сохранение изображения и окончательного промпта |
| [План конвейера](../../skills/krillinai-pipeline/SKILL.md) | Проверка многоэтапного плана результатов в режиме dry-run; выполнение реальной работы через Skills отдельных этапов |

- **Пользовательские Skills `SKILL.md`**: просматривайте маркетплейс Skills и вызывайте любой установленный локальный Skill из поля ввода через `/` или меню добавления.
- **Нативный MCP в Codex**: подключайте внешние инструменты с помощью стандартных команд и конфигурации Codex MCP без отдельного движка.
- **Проекты и задачи по расписанию**: организуйте диалоги Agent по проектам, ставьте фоновые Runs в очередь или прерывайте их, проверяйте подтверждения на Timeline и запускайте регулярные задачи в выделенных потоках.

<a id="architecture-and-development"></a>

## Архитектура и разработка

```text
Доступ из браузера  /  Хост Desktop (общая сборка Web + Electron)
                              │
                              ▼
     Рабочее пространство автора (apps/web · React · Vite)
                              │
     Ядро совместной работы (общее состояние · версии)
                              │  Runtime API + SSE
    Локальный Runtime (apps/daemon · Fastify · расписания)
            ┌─────────────────┼─────────────────┐
            ▼                 ▼                 ▼
     Локальные данные    Движок Codex     Медиа-инструменты
     SQLite · Файлы   CLI · Skills · MCP  FFmpeg · yt-dlp · Whisper
```

```text
OpenCreator/
├── apps/       # web (React UI), daemon (Fastify Runtime), desktop (Electron), harness
├── packages/   # config, protocol, skill-market, writing-templates
├── runtime/    # krillinai (встроенный Go CLI/движок для медиа и субтитров)
├── skills/     # Повторно используемые Skills видеопроизводства KrillinAI
├── template/   # Шаблоны творчества (image-generation, video-generation, cover-generator)
├── docs/       # Проектирование, справочники API, инструкции, локализация и отчёты
└── scripts/    # Скрипты сборки, упаковки и проверки
```

| Команда | Назначение |
| --- | --- |
| `pnpm web:dev` | Запустить dev-сервер Web (`http://127.0.0.1:19861/`) с локальным daemon по запросу |
| `pnpm desktop:dev` | Собрать зависимости и запустить Electron Desktop в режиме разработки |
| `pnpm desktop:dist` | Собрать установщик Desktop для текущей платформы |
| `pnpm test` / `pnpm typecheck` / `pnpm build` | Запустить тесты, проверки TypeScript и сборку рабочих пространств |
| `pnpm e2e` | Запустить E2E-тесты Playwright для Web |

Критерии проверки и верификации см. в [CONTRIBUTING.md](../../CONTRIBUTING.md#what-reviewers-check), а инструкции по подписи, нотаризации и упаковке релизов — в [руководстве по выпуску Desktop](../operations/opencreator-desktop-release-runbook.md).

<a id="documentation"></a>

## Документация

- **Использование OpenCreator:** [Быстрый старт](#quick-start) · [Руководство пользователя и устранение неполадок](../opencreator-user-guide-and-troubleshooting.md)
- **Разработка и расширение:** [Руководство для участников](../../CONTRIBUTING.md) · [Кодекс поведения](../../CODE_OF_CONDUCT.md) · [Добавление Skill](../contributing/skills-contributing.md) · [Добавление шаблона](../contributing/templates-contributing.md) · [Runtime API v1](../runtime-api-for-ui-v1.md) · [Рекомендации по визуальным компонентам](../visual-component-guidelines.md)
- **Поддержка и выпуск:** [Проектирование нативного для Codex Runtime](../2026-07-03-codex-native-agent-runtime-design.md) · [Руководство по выпуску Desktop](../operations/opencreator-desktop-release-runbook.md) · [Руководство по выпуску Desktop для Windows](../operations/opencreator-desktop-windows-release.md)

<a id="community"></a>

## Сообщество

<p>Пользователи GitHub как минимум из <strong>110 стран и регионов</strong> поставили OpenCreator звезду.</p>

<img src="../images/star-coverage-map.svg" alt="Карта мира с отмеченными странами и регионами пользователей GitHub, поставивших звезду OpenCreator" width="760" />

### Участники

Спасибо всем, кто участвовал в проекте кодом, документацией, отзывами, сообщениями о проблемах, Skills, иллюстрациями и идеями. Этот список в README ведется отдельно от автоматически создаваемого графика Contributors на GitHub.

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

### Участие в разработке

| Тип | Что предложить | Расположение | Формат отправки |
| --- | --- | --- | --- |
| Код | Исправления ошибок, сценарии авторов, общие функции | `apps/web/`, `apps/daemon/` | Один целевой PR с тестами |
| Skills | Повторно используемые процессы Agent | [`skills/`](../../skills/) | Одна папка с `SKILL.md` и справочниками → [руководство](../contributing/skills-contributing.md) |
| Шаблоны для творчества | Шаблоны изображений, видео или обложек | [`template/`](../../template/) | Одна папка с `template.json` и ресурсами → [руководство](../contributing/templates-contributing.md) |
| Иллюстрации и дизайн | Оригинальные иллюстрации, значки или UI-дизайны | Согласованный каталог ресурсов | Один PR с предпросмотром, исходниками и лицензией |
| Интеграции сторонних сервисов | Поддержка ИИ- или медиасервисов | Соответствующие модули Web или Daemon | Один PR с обработкой ошибок, безопасной работой с ключами и тестами |
| Документация и переводы | Улучшение документации или новые локали | `README.md`, `docs/`, `docs/<locale>/` | Один PR |

Локальную настройку, критерии ревью и частые причины отклонения PR см. в [CONTRIBUTING.md](../../CONTRIBUTING.md) (доступен на английском и еще 10 языках). **Правило перевода:** корневой `README.md` — канонический документ на английском языке; поддерживаемые переводы размещаются в `docs/<locale>/README.md` и добавляются в переключатель языков только после полного перевода и синхронизации.

## История Stars

Ранее OpenCreator назывался KrillinAI. Этот график охватывает всю историю репозитория до и после переименования.

[![История Stars OpenCreator](https://api.star-history.com/svg?repos=krillinai/OpenCreator&type=date)](https://www.star-history.com/?type=date&repos=krillinai%2FOpenCreator)

## Связанные проекты

| Проект | Назначение |
| --- | --- |
| [OpenAI Codex](https://github.com/openai/codex) | Движок выполнения Agent, обеспечивающий доступ к моделям, рассуждения, вызовы инструментов, сессии, Skills и интеграцию MCP. |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Проверяет поддерживаемые общедоступные медиассылки, показывает доступные форматы и скачивает видео или аудио для творческих процессов. |
| [FFmpeg](https://ffmpeg.org/) | FFmpeg и ffprobe выполняют преобразование и компоновку медиа, извлечение кадров и проверку результатов. |
| [Whisper](https://github.com/openai/whisper), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [faster-whisper](https://github.com/SYSTRAN/faster-whisper) и [WhisperKit](https://github.com/argmaxinc/WhisperKit) | Облачные и платформенные локальные варианты распознавания речи, выбираемые по доступным возможностям Runtime. |
| [React](https://react.dev/) | Основа общего пользовательского интерфейса Web и Desktop. |
| [Fastify](https://fastify.dev/) | Основа HTTP и API локального Runtime. |
| [Electron](https://www.electronjs.org/) | Хост Desktop для нативных системных возможностей, жизненного цикла приложения и упаковки. |
| [SQLite](https://www.sqlite.org/) | Локальное хранение проектов, диалогов, Runs, расписаний, памяти и других данных рабочего пространства. |
| [Model Context Protocol](https://modelcontextprotocol.io/) | Открытый протокол для подключения внешних инструментов и сервисов к рабочему пространству Agent. |

---

<div align="center">

**OpenCreator · Создавайте локально, работайте непрерывно.**

</div>
