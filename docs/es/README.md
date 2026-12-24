<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../images/OpenCreator_logo_vector_dark.svg" />
    <img src="../images/OpenCreator_logo_vector.svg" alt="OpenCreator" width="380" />
  </picture>
  <br />
  El espacio de trabajo de IA de código abierto y Skills para creadores
</h1>

<p>Combina herramientas visuales de creación, Skills reutilizables y Agents para guiones, vídeo, imágenes, voz, traducción y edición, todo en un único espacio de trabajo.</p>

<p><strong>OpenCreator se llamaba anteriormente KrillinAI.</strong></p>

<a href="https://trendshift.io/repositories/13360" target="_blank"><img src="https://trendshift.io/api/badge/repositories/13360" alt="OpenCreator (antes KrillinAI): repositorio n.º 1 del día en Trendshift" width="250" height="55" /></a>

[English](../../README.md) | [简体中文](../zh/README.md) | [日本語](../ja/README.md) | [한국어](../ko/README.md) | [Bahasa Indonesia](../id/README.md) | **Español** | [Français](../fr/README.md) | [Deutsch](../de/README.md) | [Português](../pt/README.md) | [Русский](../ru/README.md) | [العربية](../ar/README.md) | [ภาษาไทย](../th/README.md) | [Türkçe](../tr/README.md) | [हिन्दी](../hi/README.md) | [বাংলা](../bn/README.md) | [اردو](../ur/README.md) | [Tiếng Việt](../vi/README.md) | [Filipino](../fil/README.md)

[![GitHub Stars](https://badgen.net/github/stars/krillinai/OpenCreator?icon=github&label=Stars&color=EAB308)](https://github.com/krillinai/OpenCreator/stargazers)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Bilibili](https://img.shields.io/badge/dynamic/json?label=Bilibili&query=%24.data.follower&suffix=%E7%B2%89%E4%B8%9D&url=https%3A%2F%2Fapi.bilibili.com%2Fx%2Frelation%2Fstat%3Fvmid%3D242124650&logo=bilibili&color=00A1D6&labelColor=FE7398&logoColor=FFFFFF)](https://space.bilibili.com/242124650)
[![AtomGit G-Star](https://img.shields.io/badge/AtomGit-G--Star-DA203E?style=flat)](https://atomgit.com/krillinai/OpenCreator)
[![X](https://img.shields.io/badge/X-Follow-000000?logo=x&logoColor=white)](https://x.com/OpenCreatorHQ)
[![QQ Group](https://img.shields.io/badge/QQ-Join%20Group-12B7F5?logo=qq&logoColor=white)](https://qm.qq.com/q/kc2cNpQ42A)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white)](https://discord.gg/wnzKcJntQ)

<p>
  <a href="https://github.com/krillinai/OpenCreator/releases/latest"><img src="https://img.shields.io/badge/Download-Desktop%20App-111827?style=for-the-badge&logo=github&logoColor=white" height="32" alt="Descargar aplicación de escritorio" /></a>
  &nbsp;
  <a href="https://www.open-creator.ai/"><img src="https://img.shields.io/badge/Without%20A%20Key%3F-Try%20Our%20Models-EA580C?style=for-the-badge" height="32" alt="¿Sin clave API? Prueba nuestros modelos" /></a>
</p>

[Resumen](#overview) · [Inicio rápido](#quick-start) · [Herramientas de IA](#ai-creator-tools) · [Ejemplos](#examples) · [Modelos compatibles](#supported-ai-models) · [Skills y MCP](#skills-and-mcp) · [Desarrollo](#architecture-and-development) · [Docs](#documentation) · [Comunidad](#community) · [Patrocinadores](#sponsors)

</div>

![Panel del espacio de trabajo creativo de IA de OpenCreator para traducción de vídeos, generación de vídeos, generación de imágenes y descarga de vídeos](../images/opencreator-home-en.png)

<a id="sponsors"></a>

## Patrocinadores

> Espacios patrocinados. Metaso y Swiftproxy son patrocinadores de pago de OpenCreator.

### API de generación de video | Metaso

<a href="https://metaso.cn/minimax-h3/?s=opcre" target="_blank">
  <img src="../images/sponsors/metaso-logo.png" alt="Metaso — Video Generation API" width="280" />
</a>

- **MiniMax H3**: Generación de video desde **¥0,01/s**, respaldada por 8.000 GPU — **768P desde ¥0,01/s**, **1080P desde ¥0,016/s**. Permite generar videos de hasta 30 segundos directamente, compatible con la API de OpenAI y ComfyUI, más económico que un despliegue local.
- **HappyWan**: Descuento por tiempo limitado — ¡**42 % de descuento**!

[Regístrate mediante el enlace exclusivo](https://metaso.cn/minimax-h3/?s=opcre) para disfrutar de créditos de regalo y descuentos exclusivos.

---

### Swiftproxy

<a href="https://www.swiftproxy.net/?ref=opencreator" target="_blank">
  <img src="../images/sponsors/swiftproxy-banner.png" alt="Swiftproxy" width="640" />
</a>

**[Swiftproxy](https://www.swiftproxy.net/?ref=opencreator)** ofrece proxies residenciales rotativos y estáticos en más de 220 ubicaciones, ayudando a los creadores a acceder a contenido global, descargar medios y gestionar flujos de trabajo en línea específicos por región. Disfruta de geolocalización flexible, tráfico sin caducidad y pruebas gratuitas.

<a id="overview"></a>

## Resumen

OpenCreator es un estudio creativo de IA de código abierto y enfoque local (local-first) basado en **Codex CLI**. Combina herramientas visuales y flujos autónomos de Agent para **traducción de vídeos con IA**, **subtítulos bilingües**, **doblaje con IA**, **descarga de vídeos**, **generación de vídeos e imágenes con IA**, **texto a voz**, **Skills** reutilizables e integraciones **Model Context Protocol (MCP)**, todo en una misma aplicación compartida de **React Web** y **Electron Desktop**.

- **Agent y MCP nativos de Codex**: reutiliza el bucle de Agent, el razonamiento, las llamadas a herramientas, los Skills locales `SKILL.md` y MCP nativo de Codex CLI.
- **Aplicación Desktop lista para usar**: incluye Codex CLI para macOS y Windows; empieza en **modo con inicio de sesión** (100 créditos de prueba gratis, sin API key) o en **modo local** (inicio de sesión de ChatGPT, API key de Codex o proveedores compatibles con OpenAI).
- **Herramientas visuales + conversación con el Agent**: trabaja desde espacios de creación dedicados o en lenguaje natural sobre un estado sincronizado con historial de versiones no destructivo.
- **Creación multimodal y plantillas**: traducción de vídeos, edición de subtítulos, descarga de vídeos, generación de vídeos/imágenes/portadas, voces en off, clips, transcripción y plantillas de prompts seleccionadas.
- **Privacidad local-first**: los proyectos, archivos generados, credenciales y registros con datos sensibles ocultos permanecen en local de forma predeterminada (consulta la [guía del usuario](../opencreator-user-guide-and-troubleshooting.md) para copias de seguridad y almacenamiento).
- **43 idiomas de interfaz y soporte RTL**: detección automática del idioma del sistema y diseño de derecha a izquierda para árabe, persa, urdu y hebreo.

<a id="quick-start"></a>

## Inicio rápido

### Descargar la aplicación de escritorio

Descarga el instalador para macOS (Apple Silicon / Intel) o Windows x64 desde la [última versión de OpenCreator](https://github.com/krillinai/OpenCreator/releases/latest). No necesitas Node.js ni pnpm: Codex CLI viene incluido y el Runtime local se inicia automáticamente.

- **Modo con inicio de sesión (sin API Key)**: inicia sesión en `https://www.open-creator.ai/device` para reclamar **100 créditos de prueba gratis** y usar de inmediato los modelos oficiales en la nube.
- **Modo local (BYOK / Codex local)**: reutiliza tu inicio de sesión local de ChatGPT o tu API key de Codex, o conecta cualquier proveedor compatible con OpenAI en **Configuración → Servicios de IA** (incluye Edge TTS nativo sin clave).

![Pantalla de configuración de OpenCreator Desktop para conectar Codex local o proveedores de modelos de IA compatibles con OpenAI](../images/product/opencreator-codex-setup.png)

¿Necesitas ayuda? Consulta la [guía del usuario y solución de problemas](../opencreator-user-guide-and-troubleshooting.md).

### Ejecutar desde el código fuente

Requiere **Node.js 22+**, **pnpm 9.15.0** y **Codex CLI** en `PATH`:

```bash
git clone https://github.com/krillinai/OpenCreator.git
cd OpenCreator
corepack enable
pnpm install
pnpm web:dev
```

Abre `http://127.0.0.1:19861/`. Usa `pnpm web:restart` para reiniciar limpiamente conservando los datos locales, o `pnpm desktop:dev` para iniciar la aplicación Electron Desktop en modo de desarrollo.

<a id="ai-creator-tools"></a>

## Herramientas de creación de IA

Los modelos disponibles dependen del acceso de tu cuenta de OpenCreator, de tu configuración local de Codex o de **Configuración → Servicios de IA**.

| Categoría | Espacio de trabajo | Capacidades |
| --- | --- | --- |
| Vídeo | **Traducción de vídeos** | Traducción de vídeos locales/públicos o solo SRT; transcripción con Whisper / FunASR; alineación y traducción de subtítulos con LLM en **123 idiomas de origen y 124 opciones de destino (incluido Pinyin)**; subtítulos bilingües, editor inmersivo con forma de onda, doblaje con IA o muestras de voz personalizadas y exportación horizontal / vertical 9:16. |
| Vídeo | **Descarga de vídeos** | Analiza y descarga vídeos públicos individuales de 10 plataformas (YouTube, Bilibili, X / Twitter, TikTok, Instagram, Douyin, Facebook, Xiaohongshu, Pinterest, Reddit) mediante `yt-dlp`; exporta vídeo MP4, audio MP3 o subtítulos SRT de la plataforma. Algunas fuentes pueden requerir cookies. |
| Vídeo | **Generación de vídeos** | Generación de texto a vídeo e imagen a vídeo con Seedance, Kling o Veo a partir de prompts y medios de referencia; previsualiza, vuelve a generar y descarga cada versión. |
| Vídeo | **Clips de vídeo** | Detección de momentos destacados y recorte automático con IA para convertir vídeos largos en clips cortos listos para compartir. |
| Vídeo / Audio | **Transcripción** | Transcripción de voz a texto para vídeo y audio con texto limpio y exportación descargable de subtítulos SRT. |
| Imagen | **Generación de imágenes** | Generación de texto a imagen e imagen a imagen/referencia con GPT Image, Seedream, Kling Image o Gemini; ajusta relación de aspecto, resolución y cantidad. |
| Imagen | **Generador de portadas** | Generación de miniaturas y portadas de vídeo desde estilos predefinidos o prompts personalizados con controles de título multilingüe. |
| Audio | **Text to Speech** | Voces en off con IA con selección de voz, ritmo y emoción, incluido Edge TTS nativo sin clave. |
| Texto | **Guion para vídeo corto** | Guiones segmentados listos para grabar adaptados a plataforma, audiencia, duración y tono; edita, copia o descarga. |

- **123 idiomas de origen y 124 opciones de destino (incluida la salida en Pinyin)**: busca por nombre nativo, inglés, chino o código. La cobertura real de ASR y doblaje depende del modelo elegido.
- **Traducción solo de SRT y editor de subtítulos con forma de onda**: traduce archivos SRT sin vídeo de origen o ajusta tiempos, divide/une subtítulos, busca y reemplaza y previsualiza estilos en directo sobre una línea de tiempo vinculada a la reproducción.
- **Fuentes de respaldo incluidas y RTL**: renderizado fiable de subtítulos para escrituras complejas e idiomas de derecha a izquierda, con recuento en vivo de elementos completados/totales cuando esté disponible.

## Plantillas de creación

Explora plantillas reutilizables de prompts de IA para generación de imágenes, generación de vídeos y diseño de portadas creadas por OpenCreator y creadores independientes (con atribución y enlace a la fuente). Previsualiza el resultado de ejemplo, el prompt y los ajustes y pulsa **Usar esta plantilla** para personalizarla.

![Detalle de una plantilla de creación de imagen con resultado de ejemplo, ajustes y prompt](../images/product/creation-templates-detail-apex-summit-en.png)

<a id="examples"></a>

## Ejemplos

### Traducción de vídeos

Producido cuando OpenCreator aún se llamaba KrillinAI, el resultado de alineación inferior se generó a partir de un vídeo local de 46 minutos en una sola ejecución y sin ediciones manuales: cobertura completa, sin líneas superpuestas y con segmentación natural.

![Ejemplo de alineación de subtítulos de OpenCreator](../images/examples/krillinai-subtitle-alignment.png)

<table width="100%">
<tr>
<td width="33%">

#### Traducción de subtítulos

https://github.com/user-attachments/assets/bba1ac0a-fe6b-4947-b58d-ba99306d0339

</td>
<td width="33%">

#### Doblaje

https://github.com/user-attachments/assets/0b32fad3-c3ad-4b6a-abf0-0865f0dd2385

</td>
<td width="33%">

#### Modo vertical

https://github.com/user-attachments/assets/c2c7b528-0ef8-4ba9-b8ac-f9f92f6d4e71

</td>
</tr>
</table>

> Estos ejemplos de vídeo y la imagen de alineación de subtítulos se produjeron cuando OpenCreator todavía utilizaba el nombre KrillinAI.

#### Editor de subtítulos

Subtítulos originales y traducidos en paralelo con vista previa de vídeo sincronizada, línea de tiempo con forma de onda y estilos personalizables.

![Editor de subtítulos de OpenCreator](../images/examples/video-translation-subtitle-editor-en.png)

### Descarga de vídeos

Analiza enlaces de vídeo públicos de 10 plataformas, compara formatos y descarga MP4, MP3 o subtítulos SRT directamente en tu proyecto. La disponibilidad varía según el vídeo y la región; algunas fuentes pueden requerir cookies de la plataforma.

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

![Selección de formatos del descargador de vídeos de OpenCreator](../images/examples/video-downloader-formats-and-subtitles-en.png)

### Generación de vídeos

Genera vídeos con IA a partir de prompts de texto o imágenes de referencia con Seedance, configurando relación de aspecto, resolución y duración con vistas previas y descargas versionadas.

![Generación de vídeos en OpenCreator con Seedance](../images/examples/video-generation-seedance-en.png)

<a id="supported-ai-models"></a>

## Modelos de IA compatibles

Conéctate mediante los **Servicios oficiales de OpenCreator** (sin API key), el **catálogo de Codex CLI / proveedores compatibles con OpenAI** o **Configuración → Servicios de IA** (BYOK). Los ejemplos siguientes dependen de las credenciales, el acceso de tu cuenta y la plataforma.

### Modelos de lenguaje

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

### Imagen

<table>
<tr>
<td align="center" width="25%"><img src="../images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>GPT Image</strong></td>
<td align="center" width="25%"><img src="../images/models/jimeng.png" alt="Jimeng" width="40" height="40" /><br /><strong>Seedream 4.0</strong><br />Jimeng</td>
<td align="center" width="25%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1</strong><br />Kling Image</td>
<td align="center" width="25%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Nano Banana</strong><br />Gemini 2.5 Flash Image</td>
</tr>
</table>

### Vídeo

<table>
<tr>
<td align="center" width="33%"><img src="../images/models/seedance.png" alt="Seedance" width="40" height="40" /><br /><strong>Seedance 2.5</strong></td>
<td align="center" width="33%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1 Master</strong></td>
<td align="center" width="33%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Veo 3.1</strong></td>
</tr>
</table>

### Voz y transcripción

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

La transcripción local también admite faster-whisper, WhisperKit, whisper.cpp y FunASR cuando estén disponibles.

<a id="skills-and-mcp"></a>

## Skills y MCP

El directorio [`skills/`](../../skills/) incluye instrucciones reutilizables para Agents que operan la CLI integrada de KrillinAI:

| Skill | Capacidades |
| --- | --- |
| [KrillinAI CLI](../../skills/krillinai-cli/SKILL.md) | Elegir comandos, comprobar la configuración e interpretar el progreso, los manifiestos, las salidas y los errores |
| [Subtítulos](../../skills/krillinai-subtitle/SKILL.md) | Descargar subtítulos de plataformas o transcribir medios, traducir subtítulos y generar subtítulos bilingües o breves para vídeo vertical |
| [TTS](../../skills/krillinai-tts/SKILL.md) | Generar doblaje en el idioma de destino a partir de subtítulos y, opcionalmente, producir un vídeo doblado |
| [Renderizado horizontal](../../skills/krillinai-render-horizontal/SKILL.md) | Renderizar vídeos horizontales con subtítulos bilingües o audio doblado y subtítulos en el idioma de destino |
| [Renderizado vertical](../../skills/krillinai-render-vertical/SKILL.md) | Componer vídeos verticales con títulos, subtítulos bilingües o doblaje |
| [Portada](../../skills/krillinai-cover/SKILL.md) | Generar una imagen de portada a partir de un prompt de texto completo y guardar la imagen y el prompt final |
| [Planificación del flujo](../../skills/krillinai-pipeline/SKILL.md) | Validar un plan de salidas de varias etapas en modo dry-run; ejecutar el trabajo real mediante los Skills de cada etapa |

- **Skills personalizados con `SKILL.md`**: explora el marketplace de Skills e invoca cualquier Skill local instalado desde el cuadro de entrada con `/` o el menú de añadir.
- **MCP nativo de Codex**: conecta herramientas externas mediante los comandos y la configuración estándar de MCP en Codex, sin mantener un motor separado.
- **Proyectos y tareas programadas**: organiza las conversaciones del Agent por proyecto, pon en cola o interrumpe Runs en segundo plano, inspecciona aprobaciones en la Timeline y ejecuta tareas recurrentes en hilos dedicados.

<a id="architecture-and-development"></a>

## Arquitectura y desarrollo

```text
Acceso navegador  /  Host Desktop (Web compartida + Electron)
                              │
                              ▼
         Experiencia creativa (apps/web · React · Vite)
                              │
         Núcleo de colaboración (Estado compartido · Versiones)
                              │  Runtime API + SSE
       Runtime local (apps/daemon · Fastify · Programaciones)
            ┌─────────────────┼─────────────────┐
            ▼                 ▼                 ▼
       Datos locales       Motor Codex      Herramientas multimedia
     SQLite · Archivos  CLI · Skills · MCP  FFmpeg · yt-dlp · Whisper
```

```text
OpenCreator/
├── apps/       # web (UI React), daemon (Runtime Fastify), desktop (Electron), harness
├── packages/   # config, protocol, skill-market, writing-templates
├── runtime/    # krillinai (motor/CLI integrado en Go para medios y subtítulos)
├── skills/     # Skills reutilizables de flujo de vídeo de KrillinAI
├── template/   # Plantillas de creación (image-generation, video-generation, cover-generator)
├── docs/       # Diseño, referencias de API, guías operativas, localización e informes
└── scripts/    # Scripts de compilación, empaquetado y verificación
```

| Comando | Finalidad |
| --- | --- |
| `pnpm web:dev` | Inicia el servidor de desarrollo Web (`http://127.0.0.1:19861/`) con daemon local bajo demanda |
| `pnpm desktop:dev` | Compila dependencias y abre Electron Desktop en modo desarrollo |
| `pnpm desktop:dist` | Genera un instalador Desktop para la plataforma actual |
| `pnpm test` / `pnpm typecheck` / `pnpm build` | Ejecuta pruebas, comprobaciones de TypeScript y compilaciones del workspace |
| `pnpm e2e` | Ejecuta las pruebas E2E de Playwright para Web |

Consulta [CONTRIBUTING.md](../../CONTRIBUTING.md#what-reviewers-check) para los criterios de revisión y verificación, y la [guía operativa de versiones de Desktop](../operations/opencreator-desktop-release-runbook.md) para firma, notarización y empaquetado.

<a id="documentation"></a>

## Documentación

- **Usar OpenCreator:** [Inicio rápido](#quick-start) · [Guía del usuario y solución de problemas](../opencreator-user-guide-and-troubleshooting.md)
- **Desarrollar y ampliar:** [Guía de contribución](../../CONTRIBUTING.md) · [Código de conducta](../../CODE_OF_CONDUCT.md) · [Contribuir un Skill](../contributing/skills-contributing.md) · [Contribuir una plantilla de creación](../contributing/templates-contributing.md) · [Runtime API v1](../runtime-api-for-ui-v1.md) · [Directrices de componentes visuales](../visual-component-guidelines.md)
- **Mantener y publicar:** [Diseño del Runtime nativo de Codex](../2026-07-03-codex-native-agent-runtime-design.md) · [Guía operativa de versiones de Desktop](../operations/opencreator-desktop-release-runbook.md) · [Guía de versiones de Desktop para Windows](../operations/opencreator-desktop-windows-release.md)

<a id="community"></a>

## Comunidad

<p>Usuarios de GitHub de <strong>al menos 110 países y regiones</strong> han dado una estrella a OpenCreator.</p>

<img src="../images/star-coverage-map.svg" alt="Mapa mundial con los países y regiones de usuarios de GitHub que dieron una estrella a OpenCreator" width="760" />

### Colaboradores

Gracias a todas las personas que han participado mediante código, documentación, comentarios, informes de problemas, Skills, ilustraciones e ideas. Esta lista del README se mantiene por separado del gráfico de Contributors generado automáticamente por GitHub.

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

### Contribuir

| Tipo | Qué aportar | Dónde está | Tamaño de entrega |
| --- | --- | --- | --- |
| Código | Correcciones, flujos de creación, funciones compartidas | `apps/web/`, `apps/daemon/` | Un PR acotado con pruebas |
| Skills | Flujos de trabajo reutilizables para Agents | [`skills/`](../../skills/) | Una carpeta con `SKILL.md` y referencias opcionales → [guía](../contributing/skills-contributing.md) |
| Plantillas de creación | Presets reutilizables de imagen, vídeo o portada | [`template/`](../../template/) | Una carpeta con `template.json` y recursos → [guía](../contributing/templates-contributing.md) |
| Ilustración y diseño | Ilustraciones, iconos o interfaces originales | Ubicación de recursos acordada | Un PR con vistas previas, archivos fuente y licencia |
| Integraciones de servicios externos | Soporte de proveedores de IA o medios | Módulos Web o Daemon correspondientes | Un PR con manejo de errores, seguridad de credenciales y pruebas |
| Documentación y traducciones | Mejoras de documentación o nuevos idiomas | `README.md`, `docs/`, `docs/<locale>/` | Un PR |

Consulta [CONTRIBUTING.md](../../CONTRIBUTING.md) (disponible en inglés y 10 traducciones) para la configuración local, los criterios de revisión y los patrones de rechazo habituales. **Convención de traducción:** el `README.md` raíz es el documento canónico en inglés; las traducciones mantenidas residen en `docs/<locale>/README.md` y se añaden al selector de idioma solo cuando están completamente traducidas y sincronizadas.

## Historial de Stars

OpenCreator se llamaba anteriormente KrillinAI. Este gráfico abarca todo el historial del repositorio antes y después del cambio de nombre.

[![Historial de Stars de OpenCreator](https://api.star-history.com/svg?repos=krillinai/OpenCreator&type=date)](https://www.star-history.com/?type=date&repos=krillinai%2FOpenCreator)

## Proyectos relacionados

| Proyecto | Función |
| --- | --- |
| [OpenAI Codex](https://github.com/openai/codex) | Motor de ejecución del Agent que proporciona acceso a modelos, razonamiento, llamadas a herramientas, sesiones, Skills e integración con MCP. |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Inspecciona enlaces multimedia públicos compatibles, enumera los formatos disponibles y descarga vídeo o audio para los flujos de creación. |
| [FFmpeg](https://ffmpeg.org/) | FFmpeg y ffprobe se encargan de convertir y componer contenido multimedia, extraer fotogramas y validar resultados. |
| [Whisper](https://github.com/openai/whisper), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [faster-whisper](https://github.com/SYSTRAN/faster-whisper) y [WhisperKit](https://github.com/argmaxinc/WhisperKit) | Opciones de transcripción en la nube y locales específicas de cada plataforma, seleccionadas según las capacidades disponibles del Runtime. |
| [React](https://react.dev/) | Base de la interfaz de usuario compartida entre Web y Desktop. |
| [Fastify](https://fastify.dev/) | Base HTTP y API del Runtime local. |
| [Electron](https://www.electronjs.org/) | Host Desktop para las capacidades nativas del sistema, el ciclo de vida de la aplicación y el empaquetado. |
| [SQLite](https://www.sqlite.org/) | Persistencia local de proyectos, conversaciones, Runs, programaciones, memoria y otros datos del espacio de trabajo. |
| [Model Context Protocol](https://modelcontextprotocol.io/) | Protocolo abierto para conectar herramientas y servicios externos al espacio de trabajo del Agent. |

---

<div align="center">

**OpenCreator · Crea en local, trabaja sin interrupciones.**

</div>
