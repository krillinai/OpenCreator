<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../images/OpenCreator_logo_vector_dark.svg" />
    <img src="../images/OpenCreator_logo_vector.svg" alt="OpenCreator" width="380" />
  </picture>
  <br />
  O espaço de trabalho de IA open source e Skills para criadores
</h1>

<p>Reúna ferramentas visuais de criação, Skills reutilizáveis e Agents para roteiros, vídeos, imagens, voz, tradução e edição — tudo em um único espaço de trabalho.</p>

<p><strong>O OpenCreator se chamava anteriormente KrillinAI.</strong></p>

<a href="https://trendshift.io/repositories/13360" target="_blank"><img src="https://trendshift.io/api/badge/repositories/13360" alt="OpenCreator (anteriormente KrillinAI): repositório n.º 1 do dia no Trendshift" width="250" height="55" /></a>

[English](../../README.md) | [简体中文](../zh/README.md) | [日本語](../ja/README.md) | [한국어](../ko/README.md) | [Bahasa Indonesia](../id/README.md) | [Español](../es/README.md) | [Français](../fr/README.md) | [Deutsch](../de/README.md) | **Português** | [Русский](../ru/README.md) | [العربية](../ar/README.md) | [ภาษาไทย](../th/README.md) | [Türkçe](../tr/README.md) | [हिन्दी](../hi/README.md) | [বাংলা](../bn/README.md) | [اردو](../ur/README.md) | [Tiếng Việt](../vi/README.md) | [Filipino](../fil/README.md)

[![GitHub Stars](https://badgen.net/github/stars/krillinai/OpenCreator?icon=github&label=Stars&color=EAB308)](https://github.com/krillinai/OpenCreator/stargazers)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)
[![Bilibili](https://img.shields.io/badge/dynamic/json?label=Bilibili&query=%24.data.follower&suffix=%E7%B2%89%E4%B8%9D&url=https%3A%2F%2Fapi.bilibili.com%2Fx%2Frelation%2Fstat%3Fvmid%3D242124650&logo=bilibili&color=00A1D6&labelColor=FE7398&logoColor=FFFFFF)](https://space.bilibili.com/242124650)
[![AtomGit G-Star](https://img.shields.io/badge/AtomGit-G--Star-DA203E?style=flat)](https://atomgit.com/krillinai/OpenCreator)
[![X](https://img.shields.io/badge/X-Follow-000000?logo=x&logoColor=white)](https://x.com/OpenCreatorHQ)
[![QQ Group](https://img.shields.io/badge/QQ-Join%20Group-12B7F5?logo=qq&logoColor=white)](https://qm.qq.com/q/kc2cNpQ42A)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white)](https://discord.gg/wnzKcJntQ)

<p>
  <a href="https://github.com/krillinai/OpenCreator/releases/latest"><img src="https://img.shields.io/badge/Download-Desktop%20App-111827?style=for-the-badge&logo=github&logoColor=white" height="32" alt="Baixar aplicativo Desktop" /></a>
  &nbsp;
  <a href="https://www.open-creator.ai/"><img src="https://img.shields.io/badge/Without%20A%20Key%3F-Try%20Our%20Models-EA580C?style=for-the-badge" height="32" alt="Sem chave API? Experimente nossos modelos" /></a>
</p>

[Visão geral](#overview) · [Início rápido](#quick-start) · [Ferramentas de IA](#ai-creator-tools) · [Exemplos](#examples) · [Modelos compatíveis](#supported-ai-models) · [Skills e MCP](#skills-and-mcp) · [Desenvolvimento](#architecture-and-development) · [Docs](#documentation) · [Comunidade](#community) · [Patrocinadores](#sponsors)

</div>

![Painel do espaço de trabalho de criação com IA do OpenCreator para tradução de vídeos, geração de vídeos, geração de imagens e download de vídeos](../images/opencreator-home-en.png)

<a id="sponsors"></a>

## Patrocinadores

> Espaços patrocinados. Metaso e Swiftproxy são patrocinadores pagos do OpenCreator.

### API de geração de vídeo | Metaso

<a href="https://metaso.cn/minimax-h3/?s=opcre" target="_blank">
  <img src="../images/sponsors/metaso-logo.png" alt="Metaso — Video Generation API" width="280" />
</a>

- **MiniMax H3**: Geração de vídeo a partir de **¥0,01/s**, com suporte de 8.000 GPUs — **768P a partir de ¥0,01/s**, **1080P a partir de ¥0,016/s**. Gere vídeos de até 30 segundos diretamente, com API compatível com OpenAI e suporte ao ComfyUI, a um custo inferior ao de implantação local.
- **HappyWan**: Desconto por tempo limitado — **42% de desconto**!

[Registre-se pelo link exclusivo](https://metaso.cn/minimax-h3/?s=opcre) para receber créditos de bônus e descontos exclusivos.

---

### Swiftproxy

<a href="https://www.swiftproxy.net/?ref=opencreator" target="_blank">
  <img src="../images/sponsors/swiftproxy-banner.png" alt="Swiftproxy" width="640" />
</a>

**[Swiftproxy](https://www.swiftproxy.net/?ref=opencreator)** oferece proxies residenciais rotativos e estáticos em mais de 220 localidades, ajudando criadores a acessar conteúdo global, baixar mídia e gerenciar fluxos de trabalho online específicos por região. Aproveite segmentação geográfica flexível, tráfego que não expira e testes gratuitos.

<a id="overview"></a>

## Visão geral

O OpenCreator é um estúdio criativo de IA open source e local-first baseado no **Codex CLI**. Ele combina ferramentas visuais e fluxos autônomos de Agent para **tradução de vídeos com IA**, **legendas bilíngues**, **dublagem com IA**, **download de vídeos**, **geração de vídeos e imagens com IA**, **conversão de texto em fala**, **Skills** reutilizáveis e integrações **Model Context Protocol (MCP)** — tudo entregue em um único aplicativo compartilhado **React Web** e **Electron Desktop**.

- **Agent e MCP nativos do Codex**: reutiliza o loop de Agent, o raciocínio, as chamadas de ferramentas, os Skills locais `SKILL.md` e o MCP nativo do Codex CLI.
- **Aplicativo Desktop pronto para uso**: Codex CLI integrado para macOS e Windows; comece no **modo de login** (100 créditos grátis para teste, sem precisar de chave API) ou no **modo local** (login do ChatGPT, chave API do Codex ou provedores compatíveis com OpenAI).
- **Ferramentas visuais + conversa com Agent**: trabalhe em espaços de criação dedicados ou em linguagem natural sobre um estado sincronizado com histórico de versões não destrutivo.
- **Criação multimodal e modelos**: tradução de vídeos, edição de legendas, download de vídeos, geração de vídeos/imagens/capas, locuções, cortes, transcrição e modelos selecionados de prompts.
- **Privacidade local-first**: projetos, saídas de mídia, credenciais e logs com dados sensíveis ocultados permanecem locais por padrão (veja o [guia do usuário](../opencreator-user-guide-and-troubleshooting.md) para backup e armazenamento).
- **43 idiomas de interface e suporte RTL**: detecção automática do idioma do sistema e layout da direita para a esquerda para árabe, persa, urdu e hebraico.

<a id="quick-start"></a>

## Início rápido

### Baixar o aplicativo Desktop

Baixe o instalador para macOS (Apple Silicon / Intel) ou Windows x64 na [versão mais recente do OpenCreator](https://github.com/krillinai/OpenCreator/releases/latest). Não precisa de Node.js nem pnpm: o Codex CLI já vem incluído e o Runtime local inicia automaticamente.

- **Modo de login (sem chave API)**: faça login via `https://www.open-creator.ai/device` para resgatar **100 créditos grátis de teste** e usar imediatamente os modelos oficiais na nuvem.
- **Modo local (BYOK / Codex local)**: reutiliza seu login local do ChatGPT ou sua chave API do Codex, ou conecta qualquer provedor compatível com OpenAI em **Configurações → Serviços de IA** (Edge TTS nativo sem chave incluído).

![Tela de configuração do OpenCreator Desktop para conectar o Codex local ou provedores de modelos de IA compatíveis com OpenAI](../images/product/opencreator-codex-setup.png)

Precisa de ajuda? Consulte o [guia do usuário e solução de problemas](../opencreator-user-guide-and-troubleshooting.md).

### Executar a partir do código-fonte

Requer **Node.js 22+**, **pnpm 9.15.0** e **Codex CLI** no `PATH`:

```bash
git clone https://github.com/krillinai/OpenCreator.git
cd OpenCreator
corepack enable
pnpm install
pnpm web:dev
```

Abra `http://127.0.0.1:19861/`. Use `pnpm web:restart` para reiniciar de forma limpa mantendo os dados locais, ou `pnpm desktop:dev` para abrir o aplicativo Electron Desktop em modo de desenvolvimento.

<a id="ai-creator-tools"></a>

## Ferramentas de criação com IA

Os modelos disponíveis dependem do acesso da sua conta OpenCreator, da configuração local do Codex ou de **Configurações → Serviços de IA**.

| Categoria | Espaço de trabalho | Recursos |
| --- | --- | --- |
| Vídeo | **Tradução de vídeos** | Tradução de vídeos locais/públicos ou apenas SRT; transcrição com Whisper / FunASR; alinhamento e tradução de legendas por LLM em **123 idiomas de origem e 124 opções de destino (incluindo Pinyin)**; legendas bilíngues, editor imersivo com forma de onda, dublagem com IA ou amostras de voz personalizadas e exportação horizontal / vertical 9:16. |
| Vídeo | **Download de vídeos** | Analisa e baixa vídeos públicos individuais de 10 plataformas (YouTube, Bilibili, X / Twitter, TikTok, Instagram, Douyin, Facebook, Xiaohongshu, Pinterest, Reddit) via `yt-dlp`; exporta vídeo MP4, áudio MP3 ou legendas SRT da plataforma. Algumas fontes podem exigir cookies. |
| Vídeo | **Geração de vídeos** | Geração de texto para vídeo e imagem para vídeo com Seedance, Kling ou Veo a partir de prompts e mídias de referência; visualize, gere novamente e baixe cada versão. |
| Vídeo | **Clipes de vídeo** | Detecção de destaques e corte automático por IA para transformar vídeos longos em clipes curtos prontos para compartilhar. |
| Vídeo / Áudio | **Transcrição** | Transcrição de fala para texto de vídeos e áudios com texto limpo e exportação SRT para download. |
| Imagem | **Geração de imagens** | Geração de texto para imagem e imagem para imagem/referência com GPT Image, Seedream, Kling Image ou Gemini; configure proporção, resolução e quantidade. |
| Imagem | **Gerador de capas** | Geração de miniaturas e capas de vídeo a partir de estilos predefinidos ou prompts personalizados com controles de título multilíngue. |
| Áudio | **Text to Speech** | Locuções com IA com escolha de voz, ritmo e emoção, incluindo Edge TTS nativo sem chave. |
| Texto | **Roteiro para vídeo curto** | Roteiros segmentados prontos para gravar adaptados a plataforma, público, duração e tom; edite, copie ou baixe. |

- **123 idiomas de origem e 124 opções de destino (incluindo saída em Pinyin)**: pesquise por nome nativo, inglês, chinês ou código. A cobertura real de ASR e dublagem depende do modelo selecionado.
- **Tradução apenas de SRT e editor de legendas com forma de onda**: traduza arquivos SRT sem vídeo de origem ou ajuste tempos, divida/una legendas, localize/substitua e visualize estilos ao vivo em uma linha do tempo sincronizada com a reprodução.
- **Fontes alternativas integradas e RTL**: renderização confiável de legendas para escritas complexas e idiomas da direita para a esquerda, com contagem em tempo real de itens concluídos/totais quando disponível.

## Modelos de criação

Explore modelos reutilizáveis de prompts de IA para geração de imagens, geração de vídeos e design de capas criados pelo OpenCreator e por criadores independentes (com crédito ao autor e links de origem). Visualize o resultado de exemplo, o prompt e as configurações e clique em **Usar este modelo** para personalizar.

![Detalhes de um modelo de criação de imagem com resultado de exemplo, configurações e prompt](../images/product/creation-templates-detail-apex-summit-en.png)

<a id="examples"></a>

## Exemplos

### Tradução de vídeos

Produzido quando o OpenCreator ainda se chamava KrillinAI, o resultado de alinhamento abaixo foi gerado a partir de um vídeo local de 46 minutos em uma única execução sem edições manuais: cobertura completa, nenhuma linha sobreposta e segmentação natural.

![Exemplo de alinhamento de legendas do OpenCreator](../images/examples/krillinai-subtitle-alignment.png)

<table width="100%">
<tr>
<td width="33%">

#### Tradução de legendas

https://github.com/user-attachments/assets/bba1ac0a-fe6b-4947-b58d-ba99306d0339

</td>
<td width="33%">

#### Dublagem

https://github.com/user-attachments/assets/0b32fad3-c3ad-4b6a-abf0-0865f0dd2385

</td>
<td width="33%">

#### Modo vertical

https://github.com/user-attachments/assets/c2c7b528-0ef8-4ba9-b8ac-f9f92f6d4e71

</td>
</tr>
</table>

> Estes exemplos de vídeo e a imagem de alinhamento de legendas foram produzidos quando o OpenCreator ainda usava o nome KrillinAI.

#### Editor de legendas

Legendas originais e traduzidas lado a lado com prévia de vídeo sincronizada, linha do tempo com forma de onda e estilos personalizáveis.

![Editor de legendas do OpenCreator](../images/examples/video-translation-subtitle-editor-en.png)

### Download de vídeos

Analise links públicos de vídeo de 10 plataformas, compare formatos e baixe MP4, MP3 ou legendas SRT diretamente para o seu projeto. A disponibilidade varia conforme o vídeo e a região; algumas fontes podem exigir cookies da plataforma.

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

![Seleção de formatos do downloader de vídeos do OpenCreator](../images/examples/video-downloader-formats-and-subtitles-en.png)

### Geração de vídeos

Gere vídeos com IA a partir de prompts de texto ou imagens de referência com o Seedance, configurando proporção, resolução e duração com prévias e downloads versionados.

![Geração de vídeos no OpenCreator com Seedance](../images/examples/video-generation-seedance-en.png)

<a id="supported-ai-models"></a>

## Modelos de IA compatíveis

Conecte-se via **Serviços oficiais do OpenCreator** (sem chave API), o **catálogo do Codex CLI / provedores compatíveis com OpenAI** ou **Configurações → Serviços de IA** (BYOK). Os exemplos abaixo dependem de credenciais, acesso da conta e plataforma.

### Modelos de linguagem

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

### Imagem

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

### Voz e transcrição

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

A transcrição local também suporta faster-whisper, WhisperKit, whisper.cpp e FunASR quando disponíveis.

<a id="skills-and-mcp"></a>

## Skills e MCP

O diretório [`skills/`](../../skills/) inclui instruções reutilizáveis para Agents que operam a CLI integrada do KrillinAI:

| Skill | Recursos |
| --- | --- |
| [KrillinAI CLI](../../skills/krillinai-cli/SKILL.md) | Escolher comandos, verificar a configuração e interpretar progresso, manifestos, saídas e erros |
| [Legendas](../../skills/krillinai-subtitle/SKILL.md) | Baixar legendas das plataformas ou transcrever mídia, traduzir legendas e produzir legendas bilíngues ou curtas para vídeos verticais |
| [TTS](../../skills/krillinai-tts/SKILL.md) | Gerar dublagem no idioma de destino a partir de legendas e, opcionalmente, produzir um vídeo dublado |
| [Renderização horizontal](../../skills/krillinai-render-horizontal/SKILL.md) | Renderizar vídeos horizontais com legendas bilíngues ou áudio dublado e legendas no idioma de destino |
| [Renderização vertical](../../skills/krillinai-render-vertical/SKILL.md) | Compor vídeos verticais com títulos, legendas bilíngues ou dublagem |
| [Capa](../../skills/krillinai-cover/SKILL.md) | Gerar uma imagem de capa a partir de um prompt de texto completo e salvar a imagem e o prompt final |
| [Planejamento do pipeline](../../skills/krillinai-pipeline/SKILL.md) | Validar um plano de saídas de várias etapas no modo dry-run; executar o trabalho real pelos Skills de cada etapa |

- **Skills personalizados `SKILL.md`**: explore o marketplace de Skills e chame qualquer Skill local instalado pelo campo de entrada com `/` ou pelo menu de adição.
- **MCP nativo do Codex**: conecte ferramentas externas usando comandos e configurações padrão de MCP do Codex, sem manter um mecanismo separado.
- **Projetos e tarefas agendadas**: organize conversas do Agent por projeto, coloque Runs em segundo plano na fila ou interrompa-os, revise aprovações na Timeline e execute tarefas recorrentes em threads dedicadas.

<a id="architecture-and-development"></a>

## Arquitetura e desenvolvimento

```text
Acesso navegador  /  Host Desktop (Web compartilhado + Electron)
                              │
                              ▼
         Experiência criativa (apps/web · React · Vite)
                              │
         Núcleo de colaboração (Estado compartilhado · Versões)
                              │  Runtime API + SSE
       Runtime local (apps/daemon · Fastify · Agendamentos)
            ┌─────────────────┼─────────────────┐
            ▼                 ▼                 ▼
       Dados locais     Mecanismo Codex      Ferramentas de mídia
     SQLite · Arquivos  CLI · Skills · MCP  FFmpeg · yt-dlp · Whisper
```

```text
OpenCreator/
├── apps/       # web (UI React), daemon (Runtime Fastify), desktop (Electron), harness
├── packages/   # config, protocol, skill-market, writing-templates
├── runtime/    # krillinai (CLI/motor Go integrado para mídia e legendas)
├── skills/     # Skills reutilizáveis de fluxo de vídeo do KrillinAI
├── template/   # Modelos de criação (image-generation, video-generation, cover-generator)
├── docs/       # Design, referências de API, runbooks, localização e relatórios
└── scripts/    # Scripts de compilação, empacotamento e verificação
```

| Comando | Finalidade |
| --- | --- |
| `pnpm web:dev` | Inicia o servidor de desenvolvimento Web (`http://127.0.0.1:19861/`) com daemon local sob demanda |
| `pnpm desktop:dev` | Compila dependências e abre o Electron Desktop em modo de desenvolvimento |
| `pnpm desktop:dist` | Gera um instalador Desktop para a plataforma atual |
| `pnpm test` / `pnpm typecheck` / `pnpm build` | Executa testes, verificações TypeScript e builds dos workspaces |
| `pnpm e2e` | Executa testes E2E Playwright para Web |

Consulte [CONTRIBUTING.md](../../CONTRIBUTING.md#what-reviewers-check) para critérios de revisão e verificação, e o [runbook de lançamento do Desktop](../operations/opencreator-desktop-release-runbook.md) para assinatura, notarização e empacotamento.

<a id="documentation"></a>

## Documentação

- **Usar o OpenCreator:** [Início rápido](#quick-start) · [Guia do usuário e solução de problemas](../opencreator-user-guide-and-troubleshooting.md)
- **Desenvolver e ampliar:** [Guia de contribuição](../../CONTRIBUTING.md) · [Código de conduta](../../CODE_OF_CONDUCT.md) · [Contribuir com Skill](../contributing/skills-contributing.md) · [Contribuir com modelo de criação](../contributing/templates-contributing.md) · [Runtime API v1](../runtime-api-for-ui-v1.md) · [Diretrizes de componentes visuais](../visual-component-guidelines.md)
- **Manter e lançar:** [Design do Runtime nativo do Codex](../2026-07-03-codex-native-agent-runtime-design.md) · [Runbook de lançamento do Desktop](../operations/opencreator-desktop-release-runbook.md) · [Guia de lançamento do Desktop para Windows](../operations/opencreator-desktop-windows-release.md)

<a id="community"></a>

## Comunidade

<p>Usuários do GitHub de <strong>pelo menos 110 países e regiões</strong> deram uma estrela ao OpenCreator.</p>

<img src="../images/star-coverage-map.svg" alt="Mapa-múndi com países e regiões de usuários do GitHub que deram uma estrela ao OpenCreator" width="760" />

### Colaboradores

Agradecemos a todas as pessoas que participaram com código, documentação, feedback, relatos de problemas, Skills, ilustrações e ideias. Esta lista no README é mantida separadamente do gráfico de Contributors gerado automaticamente pelo GitHub.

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

### Como contribuir

| Tipo | O que contribuir | Onde fica | Tamanho do envio |
| --- | --- | --- | --- |
| Código | Correções, fluxos de criação, recursos compartilhados | `apps/web/`, `apps/daemon/` | Um PR focado com testes |
| Skills | Fluxos reutilizáveis para Agents | [`skills/`](../../skills/) | Uma pasta com `SKILL.md` e referências opcionais → [guia](../contributing/skills-contributing.md) |
| Modelos de criação | Predefinições reutilizáveis de imagem, vídeo ou capa | [`template/`](../../template/) | Uma pasta com `template.json` e recursos → [guia](../contributing/templates-contributing.md) |
| Ilustração e design | Ilustrações, ícones ou interfaces originais | Local de recursos acordado | Um PR com prévias, arquivos-fonte e licença |
| Integrações de serviços de terceiros | Suporte a provedores de IA ou mídia | Módulos Web ou Daemon relevantes | Um PR com tratamento de erros, segurança de credenciais e testes |
| Documentação e traduções | Melhorias na documentação ou novos idiomas | `README.md`, `docs/`, `docs/<locale>/` | Um PR |

Consulte [CONTRIBUTING.md](../../CONTRIBUTING.md) (disponível em inglês e 10 traduções) para configuração local, critérios de revisão e padrões comuns de rejeição. **Convenção de tradução:** o `README.md` raiz é o documento canônico em inglês; as traduções mantidas ficam em `docs/<locale>/README.md` e são adicionadas ao seletor de idiomas apenas depois de totalmente traduzidas e sincronizadas.

## Histórico de Stars

O OpenCreator se chamava anteriormente KrillinAI. Este gráfico abrange todo o histórico do repositório antes e depois da mudança de nome.

[![Histórico de Stars do OpenCreator](https://api.star-history.com/svg?repos=krillinai/OpenCreator&type=date)](https://www.star-history.com/?type=date&repos=krillinai%2FOpenCreator)

## Projetos relacionados

| Projeto | Função |
| --- | --- |
| [OpenAI Codex](https://github.com/openai/codex) | Mecanismo de execução do Agent responsável por acesso a modelos, raciocínio, chamadas de ferramentas, sessões, Skills e integração com MCP. |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Inspeciona links públicos de mídia compatíveis, lista os formatos disponíveis e baixa vídeo ou áudio para fluxos de criação. |
| [FFmpeg](https://ffmpeg.org/) | FFmpeg e ffprobe cuidam da conversão e composição de mídia, extração de quadros e validação de resultados. |
| [Whisper](https://github.com/openai/whisper), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [faster-whisper](https://github.com/SYSTRAN/faster-whisper) e [WhisperKit](https://github.com/argmaxinc/WhisperKit) | Opções de transcrição de voz na nuvem e locais específicas de plataforma, selecionadas conforme os recursos disponíveis do Runtime. |
| [React](https://react.dev/) | Base da interface compartilhada entre Web e Desktop. |
| [Fastify](https://fastify.dev/) | Base HTTP e API do Runtime local. |
| [Electron](https://www.electronjs.org/) | Host Desktop para recursos nativos do sistema, ciclo de vida do aplicativo e empacotamento. |
| [SQLite](https://www.sqlite.org/) | Persistência local de projetos, conversas, Runs, agendamentos, memória e outros dados do espaço de trabalho. |
| [Model Context Protocol](https://modelcontextprotocol.io/) | Protocolo aberto para conectar ferramentas e serviços externos ao espaço de trabalho Agent. |

---

<div align="center">

**OpenCreator · Crie localmente, trabalhe sem interrupções.**

</div>
