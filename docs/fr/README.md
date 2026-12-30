<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../images/OpenCreator_logo_vector_dark.svg" />
    <img src="../images/OpenCreator_logo_vector.svg" alt="OpenCreator" width="380" />
  </picture>
  <br />
  L'espace de travail IA open source & les Skills pour les créateurs
</h1>

<p>Réunissez outils de création visuels, Skills réutilisables et Agents pour les scripts, la vidéo, les images, la voix, la traduction et le montage, dans un seul espace de travail.</p>

<p><strong>OpenCreator s'appelait auparavant KrillinAI.</strong></p>

<a href="https://trendshift.io/repositories/13360" target="_blank"><img src="https://trendshift.io/api/badge/repositories/13360" alt="OpenCreator (anciennement KrillinAI) : dépôt n° 1 du jour sur Trendshift" width="250" height="55" /></a>

[English](../../README.md) | [简体中文](../zh/README.md) | [日本語](../ja/README.md) | [한국어](../ko/README.md) | [Bahasa Indonesia](../id/README.md) | [Español](../es/README.md) | **Français** | [Deutsch](../de/README.md) | [Português](../pt/README.md) | [Русский](../ru/README.md) | [العربية](../ar/README.md) | [ภาษาไทย](../th/README.md) | [Türkçe](../tr/README.md) | [हिन्दी](../hi/README.md) | [বাংলা](../bn/README.md) | [اردو](../ur/README.md) | [Tiếng Việt](../vi/README.md) | [Filipino](../fil/README.md)

[![GitHub Stars](https://badgen.net/github/stars/krillinai/OpenCreator?icon=github&label=Stars&color=EAB308)](https://github.com/krillinai/OpenCreator/stargazers)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Bilibili](https://img.shields.io/badge/dynamic/json?label=Bilibili&query=%24.data.follower&suffix=%E7%B2%89%E4%B8%9D&url=https%3A%2F%2Fapi.bilibili.com%2Fx%2Frelation%2Fstat%3Fvmid%3D242124650&logo=bilibili&color=00A1D6&labelColor=FE7398&logoColor=FFFFFF)](https://space.bilibili.com/242124650)
[![AtomGit G-Star](https://img.shields.io/badge/AtomGit-G--Star-DA203E?style=flat)](https://atomgit.com/krillinai/OpenCreator)
[![X](https://img.shields.io/badge/X-Follow-000000?logo=x&logoColor=white)](https://x.com/OpenCreatorHQ)
[![QQ Group](https://img.shields.io/badge/QQ-Join%20Group-12B7F5?logo=qq&logoColor=white)](https://qm.qq.com/q/kc2cNpQ42A)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white)](https://discord.gg/wnzKcJntQ)

<p>
  <a href="https://github.com/krillinai/OpenCreator/releases/latest"><img src="https://img.shields.io/badge/Download-Desktop%20App-111827?style=for-the-badge&logo=github&logoColor=white" height="32" alt="Télécharger l'application Desktop" /></a>
  &nbsp;
  <a href="https://www.open-creator.ai/"><img src="https://img.shields.io/badge/Without%20A%20Key%3F-Try%20Our%20Models-EA580C?style=for-the-badge" height="32" alt="Sans clé API ? Essayez nos modèles" /></a>
</p>

[Présentation](#overview) · [Démarrage rapide](#quick-start) · [Outils IA](#ai-creator-tools) · [Exemples](#examples) · [Modèles pris en charge](#supported-ai-models) · [Skills et MCP](#skills-and-mcp) · [Développement](#architecture-and-development) · [Docs](#documentation) · [Communauté](#community) · [Sponsors](#sponsors)

</div>

![Tableau de bord de l'espace de travail IA OpenCreator pour la traduction vidéo, la génération vidéo, la génération d'images et le téléchargement de vidéos](../images/opencreator-home-en.png)

<a id="sponsors"></a>

## Sponsors

> Emplacements sponsorisés. Metaso et Swiftproxy sont des sponsors payants d'OpenCreator.

### API de génération vidéo | Metaso

<a href="https://metaso.cn/minimax-h3/?s=opcre" target="_blank">
  <img src="../images/sponsors/metaso-logo.png" alt="Metaso — Video Generation API" width="280" />
</a>

- **MiniMax H3** : Génération vidéo dès **0,01 ¥/s**, soutenue par 8 000 GPU — **768P dès 0,01 ¥/s**, **1080P dès 0,016 ¥/s**. Générez directement des vidéos jusqu’à 30 secondes avec une API compatible OpenAI et la prise en charge de ComfyUI, à moindre coût qu’un déploiement local.
- **HappyWan** : Offre à durée limitée — **-42 %** !

[Inscrivez-vous via le lien exclusif](https://metaso.cn/minimax-h3/?s=opcre) pour bénéficier de crédits offerts et de réductions exclusives.

---

### Swiftproxy

<a href="https://www.swiftproxy.net/?ref=opencreator" target="_blank">
  <img src="../images/sponsors/swiftproxy-banner.png" alt="Swiftproxy" width="640" />
</a>

**[Swiftproxy](https://www.swiftproxy.net/?ref=opencreator)** propose des proxys résidentiels rotatifs et statiques dans plus de 220 emplacements, aidant les créateurs à accéder à des contenus mondiaux, télécharger des médias et gérer des flux de travail en ligne propres à chaque région. Profitez d’un ciblage géographique flexible, d’un trafic sans expiration et d’un essai gratuit.

<a id="overview"></a>

## Présentation

OpenCreator est un studio de création IA open source orienté local-first, construit sur **Codex CLI**. Il associe outils visuels et workflows Agent autonomes pour la **traduction vidéo IA**, les **sous-titres bilingues**, le **doublage IA**, le **téléchargement de vidéos**, la **génération vidéo et d'images IA**, la **synthèse vocale**, les **Skills** réutilisables et les intégrations **Model Context Protocol (MCP)**, réunis dans une même application partagée **React Web** et **Electron Desktop**.

- **Agent et MCP natifs Codex** : réutilise la boucle Agent, le raisonnement, les appels d'outils, les Skills locaux `SKILL.md` et MCP natif de Codex CLI.
- **Application Desktop prête à l'emploi** : Codex CLI intégré pour macOS et Windows ; démarrez en **mode connexion** (100 crédits d'essai gratuits, sans clé API) ou en **mode local** (connexion ChatGPT, clé API Codex ou fournisseurs compatibles OpenAI).
- **Outils visuels + conversation Agent** : travaillez dans des espaces de création dédiés ou en langage naturel sur un même état de workflow synchronisé avec un historique de versions non destructif.
- **Création multimodale et modèles** : traduction vidéo, édition de sous-titres, téléchargement de vidéos, génération vidéo/image/couverture, voix off, découpage, transcription et modèles de prompts sélectionnés.
- **Confidentialité local-first** : projets, médias générés, identifiants et journaux expurgés restent locaux par défaut (consultez le [guide utilisateur](../opencreator-user-guide-and-troubleshooting.md) pour la sauvegarde et le stockage).
- **43 langues d'interface et prise en charge RTL** : détection automatique de la langue du système et mise en page de droite à gauche pour l'arabe, le persan, l'ourdou et l'hébreu.

<a id="quick-start"></a>

## Démarrage rapide

### Télécharger l'application Desktop

Téléchargez l'installateur pour macOS (Apple Silicon / Intel) ou Windows x64 depuis la [dernière version d'OpenCreator](https://github.com/krillinai/OpenCreator/releases/latest). Aucun besoin de Node.js ni de pnpm : Codex CLI est intégré et le Runtime local démarre automatiquement.

- **Mode connexion (sans clé API)** : connectez-vous via `https://www.open-creator.ai/device` pour recevoir **100 crédits d'essai gratuits** et utiliser immédiatement les modèles cloud officiels.
- **Mode local (BYOK / Codex local)** : réutilise votre connexion ChatGPT ou clé API Codex locale, ou connecte tout fournisseur compatible OpenAI dans **Paramètres → Services d'IA** (Edge TTS natif sans clé inclus).

![Écran de configuration d'OpenCreator Desktop pour connecter Codex local ou des fournisseurs de modèles IA compatibles OpenAI](../images/product/opencreator-codex-setup.png)

Besoin d'aide ? Consultez le [guide utilisateur et dépannage](../opencreator-user-guide-and-troubleshooting.md).

### Exécuter depuis le code source

Nécessite **Node.js 22+**, **pnpm 9.15.0** et **Codex CLI** dans `PATH` :

```bash
git clone https://github.com/krillinai/OpenCreator.git
cd OpenCreator
corepack enable
pnpm install
pnpm web:dev
```

Ouvrez `http://127.0.0.1:19861/`. Utilisez `pnpm web:restart` pour redémarrer proprement en conservant les données locales, ou `pnpm desktop:dev` pour lancer l'application Electron Desktop en mode développement.

<a id="ai-creator-tools"></a>

## Outils de création IA

Les modèles disponibles dépendent de l'accès de votre compte OpenCreator, de votre configuration Codex locale ou de **Paramètres → Services d'IA**.

| Catégorie | Espace de travail | Fonctionnalités |
| --- | --- | --- |
| Vidéo | **Traduction vidéo** | Traduction de vidéos locales/publiques ou SRT seul ; transcription Whisper / FunASR ; alignement et traduction de sous-titres par LLM dans **123 langues sources et 124 options cibles (dont le Pinyin)** ; sous-titres bilingues, éditeur immersif avec forme d'onde, doublage IA ou échantillons vocaux personnalisés et export paysage / portrait 9:16. |
| Vidéo | **Téléchargement de vidéos** | Analyse et téléchargement de vidéos publiques individuelles depuis 10 plateformes (YouTube, Bilibili, X / Twitter, TikTok, Instagram, Douyin, Facebook, Xiaohongshu, Pinterest, Reddit) via `yt-dlp` ; export vidéo MP4, audio MP3 ou sous-titres SRT de la plateforme. Certaines sources peuvent nécessiter des cookies. |
| Vidéo | **Génération vidéo** | Génération texte-vers-vidéo et image-vers-vidéo avec Seedance, Kling ou Veo à partir de prompts et de médias de référence ; prévisualisez, régénérez et téléchargez chaque version. |
| Vidéo | **Clips vidéo** | Détection de moments forts et découpage automatique par IA pour transformer de longues vidéos en clips courts à partager. |
| Vidéo / Audio | **Transcription** | Transcription voix-vers-texte pour vidéo et audio avec texte propre et export de sous-titres SRT téléchargeable. |
| Image | **Génération d'images** | Génération texte-vers-image et image-vers-image/référence avec GPT Image, Seedream, Kling Image ou Gemini ; réglez le format, la résolution et la quantité. |
| Image | **Générateur de couvertures** | Génération de miniatures et de couvertures vidéo à partir de préréglages de style ou de prompts personnalisés avec titres multilingues. |
| Audio | **Text to Speech** | Voix off IA avec choix de la voix, du rythme et de l'émotion, dont Edge TTS natif sans clé. |
| Texte | **Script de vidéo courte** | Scripts découpés prêts au tournage adaptés à la plateforme, au public, à la durée et au ton ; modifiez, copiez ou téléchargez. |

- **123 langues sources et 124 options cibles (dont la sortie en Pinyin)** : recherchez par nom natif, anglais, chinois ou code. La couverture réelle d'ASR et de doublage dépend du modèle sélectionné.
- **Traduction SRT seule et éditeur de sous-titres avec forme d'onde** : traduisez des fichiers SRT sans vidéo source, ou ajustez les temps, divisez/fusionnez des segments, recherchez/remplacez et prévisualisez les styles en direct sur une timeline synchronisée avec la lecture.
- **Polices de secours intégrées et RTL** : rendu fiable des sous-titres pour les écritures complexes et les langues de droite à gauche, avec suivi en direct des éléments terminés/totaux lorsqu'il est disponible.

## Modèles de création

Parcourez des modèles de prompts IA réutilisables pour la génération d'images, la génération vidéo et le design de couvertures, créés par OpenCreator et des créateurs indépendants (avec crédit auteur et liens sources). Prévisualisez l'exemple de résultat, le prompt et les paramètres, puis cliquez sur **Utiliser ce modèle** pour le personnaliser.

![Détail d'un modèle de création d'image avec exemple de résultat, paramètres et prompt](../images/product/creation-templates-detail-apex-summit-en.png)

<a id="examples"></a>

## Exemples

### Traduction vidéo

Produit lorsqu'OpenCreator s'appelait encore KrillinAI, le résultat d'alignement ci-dessous a été généré à partir d'une vidéo locale de 46 minutes en une seule exécution sans retouche manuelle : couverture complète, aucun chevauchement et segmentation naturelle.

![Exemple d'alignement des sous-titres d'OpenCreator](../images/examples/krillinai-subtitle-alignment.png)

<table width="100%">
<tr>
<td width="33%">

#### Traduction des sous-titres

https://github.com/user-attachments/assets/bba1ac0a-fe6b-4947-b58d-ba99306d0339

</td>
<td width="33%">

#### Doublage

https://github.com/user-attachments/assets/0b32fad3-c3ad-4b6a-abf0-0865f0dd2385

</td>
<td width="33%">

#### Mode vertical

https://github.com/user-attachments/assets/c2c7b528-0ef8-4ba9-b8ac-f9f92f6d4e71

</td>
</tr>
</table>

> Ces exemples vidéo et l'image d'alignement des sous-titres ont été produits lorsqu'OpenCreator utilisait encore le nom KrillinAI.

#### Éditeur de sous-titres

Sous-titres originaux et traduits côte à côte avec aperçu vidéo synchronisé, timeline à forme d'onde et styles personnalisables.

![Éditeur de sous-titres OpenCreator](../images/examples/video-translation-subtitle-editor-en.png)

### Téléchargement de vidéos

Analysez des liens vidéo publics depuis 10 plateformes, comparez les formats et téléchargez directement des MP4, MP3 ou sous-titres SRT dans votre projet. La disponibilité varie selon la vidéo et la région ; certaines sources peuvent nécessiter des cookies de la plateforme.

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

![Sélection du format dans l'outil de téléchargement vidéo OpenCreator](../images/examples/video-downloader-formats-and-subtitles-en.png)

### Génération vidéo

Générez des vidéos IA à partir de prompts textuels ou d'images de référence avec Seedance, en réglant le format, la résolution et la durée avec aperçus et téléchargements versionnés.

![Génération vidéo dans OpenCreator avec Seedance](../images/examples/video-generation-seedance-en.png)

<a id="supported-ai-models"></a>

## Modèles IA pris en charge

Connectez-vous via les **Services officiels OpenCreator** (sans clé API), le **catalogue Codex CLI / fournisseurs compatibles OpenAI** ou **Paramètres → Services d'IA** (BYOK). Les exemples ci-dessous dépendent des identifiants, des droits du compte et de la plateforme.

### Modèles de langage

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

### Image

<table>
<tr>
<td align="center" width="25%"><img src="../images/models/openai.png" alt="OpenAI" width="40" height="40" /><br /><strong>GPT Image</strong></td>
<td align="center" width="25%"><img src="../images/models/jimeng.png" alt="Jimeng" width="40" height="40" /><br /><strong>Seedream 4.0</strong><br />Jimeng</td>
<td align="center" width="25%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1</strong><br />Kling Image</td>
<td align="center" width="25%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Nano Banana</strong><br />Gemini 2.5 Flash Image</td>
</tr>
</table>

### Vidéo

<table>
<tr>
<td align="center" width="33%"><img src="../images/models/seedance.png" alt="Seedance" width="40" height="40" /><br /><strong>Seedance 2.5</strong></td>
<td align="center" width="33%"><img src="../images/models/kling.png" alt="Kling" width="40" height="40" /><br /><strong>Kling v2.1 Master</strong></td>
<td align="center" width="33%"><img src="../images/models/gemini.png" alt="Gemini" width="40" height="40" /><br /><strong>Veo 3.1</strong></td>
</tr>
</table>

### Voix et transcription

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

La transcription locale prend également en charge faster-whisper, WhisperKit, whisper.cpp et FunASR lorsqu'ils sont disponibles.

<a id="skills-and-mcp"></a>

## Skills et MCP

Le répertoire [`skills/`](../../skills/) contient des instructions réutilisables pour les Agents qui opèrent la CLI KrillinAI intégrée :

| Skill | Fonctionnalités |
| --- | --- |
| [KrillinAI CLI](../../skills/krillinai-cli/SKILL.md) | Choisir les commandes, vérifier la configuration et interpréter la progression, les manifestes, les sorties et les erreurs |
| [Sous-titres](../../skills/krillinai-subtitle/SKILL.md) | Télécharger les sous-titres des plateformes ou transcrire les médias, traduire les sous-titres et produire des sous-titres bilingues ou courts pour les vidéos verticales |
| [TTS](../../skills/krillinai-tts/SKILL.md) | Générer un doublage dans la langue cible à partir de sous-titres et, si nécessaire, produire une vidéo doublée |
| [Rendu paysage](../../skills/krillinai-render-horizontal/SKILL.md) | Produire des vidéos au format paysage avec des sous-titres bilingues ou un audio doublé et des sous-titres dans la langue cible |
| [Rendu portrait](../../skills/krillinai-render-vertical/SKILL.md) | Composer des vidéos verticales avec des titres, des sous-titres bilingues ou un doublage |
| [Couverture](../../skills/krillinai-cover/SKILL.md) | Générer une image de couverture à partir d’un prompt textuel complet et enregistrer l’image et le prompt final |
| [Planification du pipeline](../../skills/krillinai-pipeline/SKILL.md) | Valider un plan de sorties en plusieurs étapes en mode dry-run ; exécuter le travail réel avec les Skills de chaque étape |

- **Skills personnalisés `SKILL.md`** : parcourez la marketplace de Skills et appelez tout Skill local installé depuis la zone de saisie avec `/` ou le menu d'ajout.
- **MCP natif Codex** : connectez des outils externes via les commandes et la configuration MCP standard de Codex plutôt que via un moteur distinct.
- **Projets et tâches planifiées** : organisez les conversations Agent par projet, mettez en file d'attente ou interrompez les Runs en arrière-plan, vérifiez les approbations dans la Timeline et exécutez des tâches récurrentes dans des fils dédiés.

<a id="architecture-and-development"></a>

## Architecture et développement

```text
Accès navigateur  /  Hôte Desktop (Web partagé + Electron)
                              │
                              ▼
         Expérience créative (apps/web · React · Vite)
                              │
         Cœur de collaboration (État partagé · Versions)
                              │  Runtime API + SSE
       Runtime local (apps/daemon · Fastify · Planifications)
            ┌─────────────────┼─────────────────┐
            ▼                 ▼                 ▼
       Données locales     Moteur Codex          Chaîne média
     SQLite · Fichiers   CLI · Skills · MCP  FFmpeg · yt-dlp · Whisper
```

```text
OpenCreator/
├── apps/       # web (UI React), daemon (Runtime Fastify), desktop (Electron), harness
├── packages/   # config, protocol, skill-market, writing-templates
├── runtime/    # krillinai (moteur/CLI Go intégré pour médias et sous-titres)
├── skills/     # Skills réutilisables de workflow vidéo KrillinAI
├── template/   # Modèles de création (image-generation, video-generation, cover-generator)
├── docs/       # Conception, références API, guides, localisation et rapports de tests
└── scripts/    # Scripts de build, d'empaquetage et de vérification
```

| Commande | Rôle |
| --- | --- |
| `pnpm web:dev` | Démarre le serveur de dev Web (`http://127.0.0.1:19861/`) avec daemon local à la demande |
| `pnpm desktop:dev` | Compile les dépendances et lance Electron Desktop en mode développement |
| `pnpm desktop:dist` | Construit un installateur Desktop pour la plateforme actuelle |
| `pnpm test` / `pnpm typecheck` / `pnpm build` | Exécute les tests, vérifications TypeScript et builds du workspace |
| `pnpm e2e` | Exécute les tests E2E Playwright pour Web |

Consultez [CONTRIBUTING.md](../../CONTRIBUTING.md#what-reviewers-check) pour les critères de revue et de vérification, ainsi que le [guide opérationnel des versions Desktop](../operations/opencreator-desktop-release-runbook.md) pour la signature, la notarisation et l'empaquetage.

<a id="documentation"></a>

## Documentation

- **Utiliser OpenCreator :** [Démarrage rapide](#quick-start) · [Guide utilisateur et dépannage](../opencreator-user-guide-and-troubleshooting.md)
- **Développer et étendre :** [Guide de contribution](../../CONTRIBUTING.md) · [Code de conduite](../../CODE_OF_CONDUCT.md) · [Contribuer à un Skill](../contributing/skills-contributing.md) · [Contribuer à un modèle de création](../contributing/templates-contributing.md) · [Runtime API v1](../runtime-api-for-ui-v1.md) · [Directives relatives aux composants visuels](../visual-component-guidelines.md)
- **Maintenir et publier :** [Conception du Runtime natif Codex](../2026-07-03-codex-native-agent-runtime-design.md) · [Guide opérationnel des versions Desktop](../operations/opencreator-desktop-release-runbook.md) · [Guide des versions Desktop pour Windows](../operations/opencreator-desktop-windows-release.md)

<a id="community"></a>

## Communauté

<p>OpenCreator a reçu des étoiles d’utilisateurs GitHub dans <strong>au moins 110 pays et régions</strong>.</p>

<img src="../images/star-coverage-map.svg" alt="Carte du monde indiquant les pays et régions des utilisateurs GitHub ayant attribué une étoile à OpenCreator" width="760" />

### Contributeurs

Merci à toutes les personnes qui ont contribué par le code, la documentation, les retours, les rapports de problèmes, les Skills, les illustrations et les idées. Cette liste du README est maintenue séparément du graphique Contributors généré automatiquement par GitHub.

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

### Contribuer

| Type | Contribution | Emplacement | Format d'envoi |
| --- | --- | --- | --- |
| Code | Corrections, parcours de création, fonctions partagées | `apps/web/`, `apps/daemon/` | Une PR ciblée avec tests |
| Skills | Workflows Agent réutilisables | [`skills/`](../../skills/) | Un dossier avec `SKILL.md` et références facultatives → [guide](../contributing/skills-contributing.md) |
| Modèles de création | Préréglages réutilisables d'image, de vidéo ou de couverture | [`template/`](../../template/) | Un dossier avec `template.json` et ressources → [guide](../contributing/templates-contributing.md) |
| Illustration et design | Illustrations, icônes ou interfaces originales | Emplacement de ressources convenu | Une PR avec aperçus, fichiers source et licence |
| Intégrations de services tiers | Support de fournisseurs IA ou média | Modules Web ou Daemon concernés | Une PR avec gestion des erreurs, sécurité des identifiants et tests |
| Documentation et traductions | Améliorations de docs ou nouvelles langues | `README.md`, `docs/`, `docs/<locale>/` | Une PR |

Consultez [CONTRIBUTING.md](../../CONTRIBUTING.md) (disponible en anglais et 10 traductions) pour la configuration locale, les critères de revue et les motifs fréquents de refus. **Convention de traduction :** le fichier `README.md` racine est le document anglais de référence ; les traductions maintenues se trouvent dans `docs/<locale>/README.md` et ne sont ajoutées au sélecteur qu'une fois intégralement traduites et synchronisées.

## Historique des Stars

OpenCreator s'appelait auparavant KrillinAI. Ce graphique couvre l'historique complet du dépôt avant et après le changement de nom.

[![Historique des Stars d'OpenCreator](https://api.star-history.com/svg?repos=krillinai/OpenCreator&type=date)](https://www.star-history.com/?type=date&repos=krillinai%2FOpenCreator)

## Projets associés

| Projet | Rôle |
| --- | --- |
| [OpenAI Codex](https://github.com/openai/codex) | Moteur d'exécution Agent qui fournit l'accès aux modèles, le raisonnement, les appels d'outils, les sessions, les Skills et l'intégration MCP. |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Analyse les liens de médias publics pris en charge, répertorie les formats disponibles et télécharge la vidéo ou l'audio pour les flux de création. |
| [FFmpeg](https://ffmpeg.org/) | FFmpeg et ffprobe assurent la conversion et la composition des médias, l'extraction d'images et la validation des résultats. |
| [Whisper](https://github.com/openai/whisper), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [faster-whisper](https://github.com/SYSTRAN/faster-whisper) et [WhisperKit](https://github.com/argmaxinc/WhisperKit) | Options de transcription vocale dans le cloud ou locales selon la plateforme, sélectionnées d'après les capacités Runtime disponibles. |
| [React](https://react.dev/) | Fondation de l'interface utilisateur partagée entre Web et Desktop. |
| [Fastify](https://fastify.dev/) | Fondation HTTP et API du Runtime local. |
| [Electron](https://www.electronjs.org/) | Hôte Desktop pour les capacités système natives, le cycle de vie de l'application et l'empaquetage. |
| [SQLite](https://www.sqlite.org/) | Persistance locale des projets, conversations, Runs, planifications, mémoire et autres données de l'espace de travail. |
| [Model Context Protocol](https://modelcontextprotocol.io/) | Protocole ouvert permettant de connecter des outils et services externes à l'espace de travail Agent. |

---

<div align="center">

**OpenCreator · Créez localement, travaillez sans interruption.**

</div>
