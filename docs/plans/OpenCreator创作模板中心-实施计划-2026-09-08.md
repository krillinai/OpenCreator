# OpenCreator 创作模板中心实施计划

> 状态：已完成独立审核修订，待用户明确授权执行
> 生成日期：2026-09-08
> 代码基线：`feat-wulien-template` / `d7dcf6084b3413b9a1ef13e94484b2fd3916c6a8`
> 来源方案：`docs/specs/OpenCreator创作模板中心方案-2026-09-08.md`
> 方案审核：Reviewer 原始结论 `REVISE`；R-01 至 R-05 已关闭；方案流程结论 `PASS`
> 用户批准证据：2026-09-08，用户在方案修订后回复 `没问题,继续`；该回复授权生成实施 Plan，不构成编码授权
> 执行授权：2026-09-08，用户明确回复 `开始执行`，并补充要求 `中间不要停,把全部task都执行完`
> 体量判断：标准。Protocol、模板编译、Daemon、Creator Job、六个工作台、字幕渲染与 Desktop 打包共享同一 Preset 身份、catalog hash 和验收边界，不能独立发布；保持一份按可验证行为切片的 Plan。

## 1. 契约快照

### 1.1 目标与非目标

目标是建立官方 `CreatorPreset` 内容模板体系：开发者在根目录 `template/` 增加经过严格校验的模块模板，构建器生成唯一 catalog 和哈希封面，首页从 Daemon 加载并按模块展示；用户点击模板后幂等创建真实 Creator Job，工作台直接使用服务端合并后的设置，但不自动执行。视频翻译同时升级为结构化字幕样式，并把字体、字号、双语颜色、描边和阴影确定性地传入 KrillinAI/ASS 成片。

本次不提供用户模板上传或编辑、模板市场、远程更新、模板脚本、模板自定义 Stage/Action/Artifact/Agent Panel、封面作为生成参考图，或点击模板后自动调用付费服务。`CreatorTemplateDefinition` 继续是 Runtime 执行规则的唯一权威，所有 Creator 模块继续共用 `CreatorCollaborationPanel`。

### 1.2 需求与业务规则

| ID | 不可降低的执行约束 |
| --- | --- |
| FR-1 | 根目录提供 `template/<module>/<id>/<version>/template.json`，每个官方模板使用独立目录。 |
| FR-2 | Preset 必须经过公共 Manifest、模块严格 Schema、资源、安全、Runtime 绑定和哈希校验，并生成唯一 catalog。 |
| FR-3 | 首页从 Daemon 目录按模块展示 published Preset，支持推荐、搜索和每个公开模块的空白创作入口。 |
| FR-4 | 点击 Preset 幂等创建真实 Creator Job，记录来源快照，以 resolved state 初始化工作台。 |
| FR-5 | 首期六个模块分别维护公开可预设字段，禁止无约束任意 JSON。 |
| FR-6 | 视频翻译支持语言、字幕策略、输出、字体、字重、字号、双语颜色、描边和阴影，并进入最终渲染。 |
| BR-1 | Preset 只能设置公开输入；Runtime 模板独占 Stage、Action、Artifact、执行器和内部状态定义。 |
| BR-2 | 首期只加载随 OpenCreator 发布的官方模板，不提供用户导入、市场或运行时代码扩展。 |
| BR-3 | Preset 精确绑定 Runtime `id@version`；更新只影响新 Job，已有 Job 使用创建时 state 和来源快照。 |
| BR-4 | Preset 请求只传身份、locale 和 creationKey；Daemon 负责合并，前端不得同时传 state/templateId。 |
| BR-5 | 点击只创建 draft Job；缺少 Provider 配置不阻止查看编辑，执行时进入 `needs_input`。 |
| BR-6 | Preset 禁止进度、结果、Artifact、步骤、错误、凭证、本机绝对路径和 UI-only 字段。 |
| NFR-1 | Web/Desktop 使用同一 React、Daemon API、catalog、Job state 和相同 Runtime 请求。 |
| NFR-2 | CI/Desktop 打包验证 catalog、manifest、封面和统一 hash；任一缺失或陈旧必须失败。 |
| NFR-3 | 字幕样式只引用固定字体预设；正式包携带字体，Web 预览和 libass 使用同源 family alias。 |

### 1.3 关键决策

| ID | 实施决定 |
| --- | --- |
| DEC-1 | 保留模块级 `CreatorTemplateDefinition`；新增内容对象 `CreatorPreset`，精确绑定 Runtime `id@version`。 |
| DEC-2 | Preset 身份固定为 `(module,id,version)`；`module` 使用公开 Workspace ID，源码只允许 JSON 和白名单图片。 |
| DEC-3 | 构建器只生成 `.runtime/generated/creator-presets/`；Daemon 读 catalog，Web 复制同批次哈希封面。 |
| DEC-4 | `POST /creator/jobs` 为 blank/preset 互斥联合；同 creationKey 仅在完整创建指纹一致时重放。 |
| DEC-5 | `creator_jobs` 增加 `preset_origin_json`、`creation_fingerprint`；旧 Job 来源为 null，并回填 blank 指纹。 |
| DEC-6 | 六个模块使用各自严格 `CreatorPresetDefaultsSchema`；通用层再次拒绝敏感、Runtime 和 UI-only 字段。 |
| DEC-7 | 视频翻译 Runtime v2 只新写结构化 `subtitleStyle`；v1 旧字段仅用于历史 Job 读取兼容。 |
| DEC-8 | 首页卡片创建 Job 后进入工作台但不运行 Stage；Provider 要求在执行边界复用 `needs_input`。 |
| DEC-9 | Desktop 清理后只编译一次 Preset，再构建 Protocol/Config/Daemon/Web；清单和 verifier 校验同一 catalog hash。 |

### 1.4 公共 Protocol 契约

`packages/protocol/src/creator.ts` 新增并从 `packages/protocol/src/index.ts` 导出：

```ts
export const creatorRuntimeWorkspaces = [
  'video-translation',
  'video-download',
  'image-generation',
  'video-generation',
  'cover-generator',
  'smart-dubbing'
] as const;

export type CreatorRuntimeWorkspace =
  typeof creatorRuntimeWorkspaces[number];

export type CreatorPresetRef = {
  module: CreatorRuntimeWorkspace;
  id: string;
  version: number;
};

export type CreatorPresetRequirements = {
  service: 'tts' | 'image' | 'video';
  provider: string;
  model?: string;
};

export type CreatorPresetSummary = CreatorPresetRef & {
  title: string;
  description: string;
  coverUrl: string;
  tags: string[];
  featured: boolean;
  sortOrder: number;
  requirements: CreatorPresetRequirements | null;
};

export type CreatorPresetListResponse = {
  locale: 'zh-CN' | 'en-US';
  catalogHash: string;
  presets: CreatorPresetSummary[];
};

export type CreatorPresetOrigin = CreatorPresetRef & {
  locale: 'zh-CN' | 'en-US';
  title: string;
  contentHash: string;
};

export type CreateCreatorJobRequest =
  | {
      projectId: string;
      preset: CreatorPresetRef;
      locale: 'zh-CN' | 'en-US';
      creationKey: string;
    }
  | {
      projectId: string;
      templateId: string;
      templateVersion?: number;
      state?: Record<string, CreatorJson>;
      creationKey: string;
    };

export function isCreateCreatorJobRequest(
  value: unknown
): value is CreateCreatorJobRequest;
```

`CreatorJob` 增加 `presetOrigin: CreatorPresetOrigin | null`。Preset 分支出现 `state`、`templateId` 或 `templateVersion`，blank 分支出现 `preset` 或 `locale`，均由 `isCreateCreatorJobRequest` 和 route 字段读取返回 `VALIDATION_FAILED`，不靠字段忽略实现互斥。

`GET /creator/presets?locale=<value>` 对 `zh-CN`、`en-US` 返回对应文案，未知 locale 规范化为 `zh-CN`。只返回每个 `(module,id)` 最高 published 版本；hidden 可按精确身份创建但不展示，draft 只参与开发校验。

### 1.5 Preset 内容和编译契约

源码路径固定为 `template/<module>/<id>/<version>/template.json`，目录三段必须与 Manifest 的 `module/id/version` 一致，版本为正整数。首期 Runtime 绑定不可改变：

| module | Runtime 模板 |
| --- | --- |
| `video-translation` | `video-translation@2` |
| `video-download` | `video-download@2` |
| `image-generation` | `image-generation@2` |
| `video-generation` | `video-generation@1` |
| `cover-generator` | `cover@2` |
| `smart-dubbing` | `smart-dubbing@1` |

公共 Manifest 字段为 `schemaVersion=1`、`id`、`version`、`module`、`runtimeTemplate`、`status`、`featured`、`sortOrder`、双语 `title/description`、相对 `cover`、`tags`、可选 `requirements`、`defaults` 和 `defaultsByLocale`。对象使用 strict Schema；资源仅允许 `.png/.jpg/.jpeg/.webp`，禁止符号链接、目录穿越、绝对路径和非普通文件。封面必须为 16:9、至少 640x360、最多 2 MiB。

唯一编译输出：

```text
.runtime/generated/creator-presets/
  manifest.json
  catalog.json
  assets/<sha256>.<ext>
```

`catalog.json` 保存完整已校验 Preset、Runtime 绑定、defaults、requirements、封面哈希和 `contentHash`；`manifest.json` 保存 `schemaVersion`、`catalogHash`、`assetSetHash`、稳定排序文件清单和逐文件 SHA-256。编译先写同级临时目录，全部成功后原子替换目标；失败保留上一次完整目录但命令退出非零。`templates:validate` 不写输出，`templates:compile` 调用同一校验核心。

首期提交六个 published Preset：

| 目录 | 用户可观察默认值 |
| --- | --- |
| `video-translation/bilibili-bilingual/1` | 英文到简中、双语、原文在上、默认完整字幕样式、横屏成片。 |
| `video-download/audio-download/1` | `mediaType=audio`。 |
| `image-generation/ecommerce-product/1` | 本地化商品主图 prompt、横向、medium、2 张。 |
| `video-generation/product-ad/1` | 本地化商品广告 prompt、1280x720、5 秒。 |
| `cover-generator/personal-growth/1` | prompt 来源、个人成长风格、auto 文字语言、16:9、2 张。 |
| `smart-dubbing/calm-narration/1` | 本地化文案、calm、1 倍速、mp3。 |

每个目录提交独立 1280x720 `cover.webp`，不再从 `apps/web/public/dashboard/templates/` 读取首页内容。

### 1.6 六个模块严格 defaults

| module | 允许字段、范围和缺省 | locale 可覆盖 |
| --- | --- | --- |
| `video-translation` | `sourceLanguage/targetLanguage: 2..32` 且不同；`preferPlatformCaptions=true`；`bilingual=true`；`subtitlePosition=top|bottom`；完整 `subtitleStyle`；`dubbing=false`；`voiceCode/voiceName: 0..256`；`composeVideo=false`；`videoFormat=horizontal|vertical|all`；`verticalTitle:0..80`；`verticalSubtitle:0..140`。 | `sourceLanguage`、`targetLanguage`、`verticalTitle`、`verticalSubtitle` |
| `video-download` | `mediaType=video|audio`，缺省 video。 | 无 |
| `image-generation` | `prompt:0..4000`；`size=1024x1024|1536x1024|1024x1536`；`quality=low|medium|high`；`candidateCount=1..4`。 | `prompt` |
| `video-generation` | `prompt:0..4000`；`size=1280x720|720x1280|1024x1024`；`duration=4|5|6|8|10`。 | `prompt` |
| `cover-generator` | `prompt:0..4000`；五种 `coverStyle`；六种 `coverTextLanguage`；`customStylePrompt:0..1000`；`coverHeadline:0..80`；`coverSubheadline:0..140`；三种 ratio；`candidateCount=1..4`；三种 quality。 | `prompt`、`coverTextLanguage`、`customStylePrompt`、`coverHeadline`、`coverSubheadline` |
| `smart-dubbing` | `text:0..5000`；`voiceCode/voiceName:0..256`；六种 style；`speed=0.75..1.25`；`format=mp3|wav`。 | `text` |

通用禁止字段集合至少包含凭证名、`sourceUrl/sourceArtifactId/referenceImageArtifactId`、字幕正文、`selectedOptionId/formatId`、远程任务 ID、progress/error/result/Artifact、`currentStep/furthestStep/currentStage/workspacePhase/resultTab/resultVersion/draftBaseVersion` 和绝对路径。`cover-generator` 固定补 `sourceType=prompt`。

Provider/model 只允许出现在 `requirements`。TTS 支持 `openai|aliyun|minimax`，图片支持 `openai|jimeng|kling|gemini` 且不接受 model，视频支持 `seedance|kling|veo` 且 model 必须存在于 `videoGenerationModelIds[provider]`。无 requirement 时读取当前 Creator Services 默认 provider/model/voice；有 requirement 时写入对应 Runtime state，但不读取或复制 API Key。合并顺序固定为：

```text
模块 Runtime 缺省
  -> strict defaults
  -> 当前 locale defaultsByLocale（对象递归、数组整体、标量覆盖）
  -> requirement 或 Creator Services 默认配置
  -> 模块固定字段
  -> Runtime inputSchema
  -> 通用禁止字段复核
```

### 1.7 创建、幂等和持久化

`CreatorService.createJob` 改为异步：

```ts
createJob(request: CreateCreatorJobRequest): Promise<CreatorJob>;
```

`createCreatorService` 注入 `presets: CreatorPresetRegistry` 和 `creatorServicesConfig: CreatorServicesConfigStore`。blank 分支保持原 state 解析；preset 分支按 1.6 解析后再调用绑定 Runtime Schema。首次创建在同一 SQLite 事务写入 `creation_key`、`creation_fingerprint`、`preset_origin_json` 和 resolved state。

SQLite 增加：

```sql
ALTER TABLE creator_jobs ADD COLUMN preset_origin_json TEXT
  CHECK (preset_origin_json IS NULL OR json_valid(preset_origin_json));
ALTER TABLE creator_jobs ADD COLUMN creation_fingerprint TEXT;
```

创建指纹为排序键 canonical JSON 的 SHA-256，不包含 creationKey：

```ts
type BlankCreationFingerprint = {
  mode: 'blank';
  projectId: string;
  templateId: string;
  templateVersion: number;
  resolvedStateHash: string;
};

type PresetCreationFingerprint = {
  mode: 'preset';
  projectId: string;
  preset: CreatorPresetRef & { contentHash: string };
  locale: 'zh-CN' | 'en-US';
  templateId: string;
  templateVersion: number;
  resolvedStateHash: string;
};
```

命中 creationKey 时先完整解析当前请求，再比较持久 fingerprint；相同返回原 Job，不同返回 `creator_idempotency_key_reused`。启动迁移为既有 creationKey blank Job 使用持久 project/template/version/state 回填 fingerprint，不修改 state；无 key 行允许 fingerprint 为 null。`preset_origin_json` JSON 或 strict Schema 损坏时返回 `creator_data_corrupt`，不得当作 blank Job。

### 1.8 字幕样式和字体

视频翻译 v2 唯一新写入结构：

```ts
type CreatorSubtitleStyle = {
  fontPreset: 'system' | 'sans' | 'serif' | 'rounded';
  fontWeight: 'regular' | 'medium' | 'bold';
  fontSize: 'small' | 'medium' | 'large';
  primaryColor: string;
  secondaryColor: string;
  outlineColor: string;
  outlineWidth: number;
  shadow: {
    enabled: boolean;
    color: string;
    opacity: number;
    offsetX: number;
    offsetY: number;
    blur: number;
  };
};
```

颜色只接受 `#RRGGBB`；outline `0..8`，opacity `0..1`，offset `-20..20`，blur `0..10`。译文使用 primary，原文使用 secondary。Preset/Agent 禁止 `font_name/raw_ass_style/override_tags`。

确定资源根为 `assets/creator-subtitle-fonts/`：

```text
assets/creator-subtitle-fonts/
  manifest.json
  desktop/
    OpenCreatorSans-Regular.otf
    OpenCreatorSans-Medium.otf
    OpenCreatorSans-Bold.otf
    OpenCreatorSerif-Regular.otf
    OpenCreatorSerif-Medium.otf
    OpenCreatorSerif-Bold.otf
    OpenCreatorRounded-Regular.ttf
    OpenCreatorRounded-Medium.ttf
    OpenCreatorRounded-Bold.ttf
  web/
    OpenCreatorSans-Regular.woff2
    OpenCreatorSans-Medium.woff2
    OpenCreatorSans-Bold.woff2
    OpenCreatorSerif-Regular.woff2
    OpenCreatorSerif-Medium.woff2
    OpenCreatorSerif-Bold.woff2
    OpenCreatorRounded-Regular.woff2
    OpenCreatorRounded-Medium.woff2
    OpenCreatorRounded-Bold.woff2
  licenses/
    NotoSansCJK-OFL.txt
    NotoSerifCJK-OFL.txt
    MPLUSRounded-OFL.txt
```

字体来自 Noto Sans CJK、Noto Serif CJK、M PLUS Rounded 的 OFL 发布物；提交前核对许可证允许重命名，二进制 family metadata 必须分别为 `OpenCreator Sans <Weight>`、`OpenCreator Serif <Weight>`、`OpenCreator Rounded <Weight>`。`manifest.json` 记录 preset、weight、desktop/web 路径、family、upstream 项目/版本、license 路径和 SHA-256。`system` 映射到 sans。rounded 缺失 CJK 字形时由同一 `fontsdir` 中 OpenCreator Sans 回退。

ASS 字号固定为 small `12/9,10/6`、medium `14/10,12/7`、large `18/12,15/9`，每组依次为横屏 Major/Minor、竖屏 Major/Minor。regular/medium 使用 `bold=false`，bold 使用 `bold=true`。阴影 back color 的 ASS alpha 为 `round(255*(1-opacity))`；禁用时 shadow=0 且无 tags，启用时 shadow 为 offset 绝对值最大值，并生成受控 `\xshadN\yshadN\blurN`。

Creator Runtime 打包到 `creator-runtime/krillinai/fonts/` 和 `licenses/fonts/`；Web 复制 WOFF2 到 `dist/fonts/opencreator/`。KrillinAI 在 `KRILLINAI_RESOURCE_ROOT` 存在时给 FFmpeg `ass` filter 显式增加 escaped `fontsdir`；缺字体、manifest/hash/family 不匹配或样式无法表达时返回 `creator_subtitle_style_unsupported`，禁止静默丢字段。

### 1.9 稳定错误语义

| 错误码 | 条件 |
| --- | --- |
| `creator_preset_not_found` | 精确 `(module,id,version)` 不存在。 |
| `creator_preset_incompatible` | module 或绑定 Runtime 模板不存在。 |
| `creator_preset_invalid` | catalog/defaults 复核失败。 |
| `creator_preset_requirement_missing` | 执行时缺少所需 Provider/model/credential。 |
| `creator_idempotency_key_reused` | 同 key 的完整 fingerprint 不同。 |
| `creator_subtitle_style_unsupported` | 字体或样式无法确定性渲染。 |
| `creator_data_corrupt` | 持久 Preset origin/fingerprint 无法严格水合。 |

## 2. 基线与文件地图

### 2.1 当前基线

- 当前分支 `feat-wulien-template` 与 `origin/master` 同为 `d7dcf6084b3413b9a1ef13e94484b2fd3916c6a8`；`origin/develop` 比该基线多一个与本功能无关的遥测提交。
- 未跟踪 `.understand-anything/` 和 `docs/operations/OpenCreator-打包信息清单-2026-09-07.md` 与本任务无关，实施不得删除、移动或提交。
- 来源方案当前未跟踪；执行时只提交本功能方案、Plan、源码、测试和资源。
- 首页内容模板硬编码于 `CreatorDashboard.tsx`；Workspace 到 Runtime template 只映射字符串；`POST /creator/jobs` 仍是 blank 请求。
- 视频翻译 Runtime 只有 v1；Web 保存 `subtitleFont/subtitleSize/subtitleColor`，Adapter 只映射颜色和描边，FFmpeg 无 `fontsdir`。
- 仓库没有可交付字幕字体。Desktop 已校验 Web 和 Creator Runtime 哈希，但没有 Preset catalog/封面哈希。

### 2.2 公共命令

| 命令 ID | 运行目录与命令 | 用途 |
| --- | --- | --- |
| CMD-0 | 根目录：`git status --short --branch && git rev-parse HEAD` | 执行基线和用户文件保护。 |
| CMD-1 | 根目录：`pnpm --filter @opencreator/protocol typecheck && pnpm --filter @opencreator/protocol test -- test/creator-contract.test.ts` | Protocol 契约。 |
| CMD-2 | 根目录：`pnpm --filter @opencreator/daemon test -- test/unit/creator-preset-compiler.test.ts test/unit/creator-preset-schemas.test.ts test/unit/creator-preset-registry.test.ts` | 编译器、模块 Schema、catalog。 |
| CMD-3 | 根目录：`pnpm --filter @opencreator/daemon test -- test/unit/creator-storage.test.ts test/unit/creator-service.test.ts test/integration/creator-api.test.ts` | 持久化、创建和 API。 |
| CMD-4 | 根目录：`pnpm --filter @opencreator/web test -- src/features/conversation/CreatorDashboard.test.tsx src/features/dashboard/DashboardPage.test.tsx src/services/creator-service.test.ts` | 首页、导航和工作台。 |
| CMD-5 | `runtime/krillinai`：`go test ./internal/subtitle_style ./internal/service`；根目录：`pnpm --filter @opencreator/daemon test -- test/unit/creator-krillin-subtitle-style.test.ts test/integration/creator-subtitle-render.test.ts` | ASS、字体和渲染帧。 |
| CMD-6 | 根目录：`pnpm templates:validate && pnpm templates:compile` | 官方模板校验与唯一编译。 |
| CMD-7 | 根目录：`pnpm --filter @opencreator/daemon typecheck && pnpm --filter @opencreator/web typecheck && pnpm --filter @opencreator/desktop typecheck` | 受影响包类型检查。 |
| CMD-8 | 根目录：`pnpm playwright test apps/web/e2e/web-desktop-parity.spec.ts --grep "Creator Preset"` | Browser/Desktop Bridge 同视口一致性。 |
| CMD-9 | 根目录：`pnpm desktop:package && pnpm --filter @opencreator/desktop verify:package && pnpm --filter @opencreator/desktop e2e:package -- --grep "Creator Preset"` | 实际 App、资源哈希和恢复。 |
| CMD-10 | 根目录：`pnpm --filter @opencreator/protocol test && pnpm --filter @opencreator/daemon test && pnpm --filter @opencreator/web test && pnpm --filter @opencreator/desktop test` | 最终相关包回归。 |
| CMD-11 | 根目录：`pnpm templates:ci` | 与 `.github/workflows/ci.yml` 相同的模板 validate + compile 发布前门禁。 |
| CMD-12 | 根目录：`pnpm --filter @opencreator/daemon test -- test/acceptance/creator-presets-cli.test.ts` | 从真实 CLI 边界执行合法/非法模板、原子输出和 catalog 验收。 |
| CMD-13 | 根目录：`pnpm playwright test apps/web/e2e/creator-presets.spec.ts --project=chromium-desktop` | 启动真实 Vite、Daemon、临时 SQLite 和编译 catalog，验收 AC-1/3/4/6/7。 |
| CMD-14 | 根目录：`pnpm --filter @opencreator/desktop prepare:creator-runtime && pnpm --filter @opencreator/daemon test -- test/integration/creator-subtitle-render.test.ts` | 准备真实 Creator Runtime，再启动 KrillinAI CLI、打包 FFmpeg/libass 和固定字体执行 AC-5。 |

若 Windows PowerShell 执行不支持 `&&`，逐条运行并分别记录退出码。RED 只运行任务指定测试；正式 Desktop 打包只在 TASK-10 和最终验收执行。

### 2.3 文件地图

| 责任 | 当前入口 | 计划变更 |
| --- | --- | --- |
| Protocol | `packages/protocol/src/creator.ts`、`errors.ts`、`index.ts` | Preset、workspace、origin、联合请求和错误码。 |
| Runtime 模板 | `apps/daemon/src/creator/templates/types.ts`、`registry.ts`、`video-translation.ts` | 固定绑定验证和视频翻译 v2。 |
| Preset 编译 | 当前不存在 | `apps/daemon/src/creator/presets/{types,schema,module-schemas,compiler,catalog,requirements}.ts`、`apps/daemon/scripts/creator-presets.ts`。 |
| 官方内容 | 当前不存在 | 根 `template/` 下六个模块目录、Manifest 和 1280x720 封面。 |
| Creator Core | `creator/service.ts`、`repository.ts`、`storage/migrations.ts` | resolved state、fingerprint、来源水合和 legacy 回填。 |
| API 装配 | `api/routes.creator.ts#registerCreatorRoutes`、`api/server.ts` | `GET /creator/presets`、异步 create、Registry/config 注入。 |
| Web 首页 | `CreatorDashboard.tsx`、`AppController.tsx#applyDashboardSkill` | API 分类、搜索、推荐、局部 busy、真实 jobId 导航。 |
| Web 工作台 | `DashboardPage.tsx#CreatorWorkspaceSession`、`creator-workspace.ts` | preset 创建绕过 pending blank，精确模板版本恢复。 |
| 项目中心 | `ProjectsPage.tsx#createCreatorProject` | 优先使用来源标题。 |
| 字幕 UI | `VideoTranslationWorkspace.tsx`、`dashboard.css` | 完整结构化控件、同源 WOFF2 预览、v1 兼容。 |
| Krillin Adapter | `creator/krillin/adapter.ts#buildKrillinSubtitleStyle` | 完整 StyleSet、受控 tags、错误归一化。 |
| Krillin 渲染 | `runtime/krillinai/internal/subtitle_style/style.go`、`service/render_stage.go` | 验证完整样式、显式 fontsdir。 |
| Creator Runtime | `apps/desktop/scripts/prepare-creator-runtime.mjs` | 字体、许可证、manifest/hash/family 校验。 |
| Web 构建 | `apps/web/vite.config.ts` | dev 挂载和 build 复制同批次 Preset 封面、字体。 |
| CI | `.github/workflows/ci.yml` | 在 test/typecheck/build 前执行与本地相同的 `templates:ci`。 |
| Desktop | `prepare-daemon.mjs`、`package-release.mjs`、`verify-package.mjs`、`electron-builder.yml` | 单次编译、catalog 复制、清单/verifier、实际 App。 |
| 功能验收 | `apps/daemon/test/acceptance/creator-presets-cli.test.ts`、`apps/web/e2e/creator-presets.spec.ts`、`apps/web/e2e/fixtures/creator-presets.ts` | 真实 CLI、API、浏览器、六模块、legacy、needs_input。 |
| 一致性测试 | `apps/web/e2e/web-desktop-parity.spec.ts`、`apps/desktop/e2e/creator-packaged-app.spec.ts` | Preset 请求、state、hash、恢复和破坏性 verifier 样例。 |

## 3. 追踪矩阵

| 实施任务 | 需求/规则 | 关键决策 | 自动化测试 | 功能验收 |
| --- | --- | --- | --- | --- |
| TASK-1 | FR-4、FR-5、BR-3、BR-4 | DEC-1、DEC-2、DEC-4、DEC-5 | Protocol union/origin/workspace | AC-3、AC-4、AC-6 |
| TASK-2 | FR-1、FR-2、BR-1、BR-2、BR-6、NFR-2 | DEC-2、DEC-3、DEC-6 | compiler/security/hash/atomic output | AC-1、AC-2 |
| TASK-3 | FR-1、FR-5、BR-3、BR-6 | DEC-2、DEC-6 | six schema/locale/requirements | AC-2、AC-4 |
| TASK-4 | FR-2、FR-3、BR-2、BR-3 | DEC-1、DEC-3 | registry/API/localization/runtime binding | AC-1、AC-2、AC-4 |
| TASK-5 | FR-4、BR-3、NFR-1 | DEC-5 | migration/hydration/backfill/corruption | AC-3、AC-6 |
| TASK-6 | FR-4、BR-4、BR-5 | DEC-4、DEC-5、DEC-6、DEC-8 | resolved state/full fingerprint/needs_input | AC-3、AC-4、AC-7 |
| TASK-7 | FR-3、FR-4、BR-4、BR-5、NFR-1 | DEC-3、DEC-4、DEC-8 | dashboard/search/busy/navigation/project title | AC-1、AC-3、AC-4、AC-7 |
| TASK-8 | FR-6、BR-1、BR-3、NFR-3 | DEC-7 | runtime v2/UI/v1 compatibility/adapter input | AC-5、AC-6 |
| TASK-9 | FR-6、NFR-3 | DEC-7 | font manifest/ASS/tags/fontsdir/render frame | AC-5 |
| TASK-10 | NFR-1、NFR-2、BR-2 | DEC-3、DEC-9 | build manifest/verifier/parity/packaged App | AC-8 |
| TASK-11 | 全部 | 全部 | CMD-1 至 CMD-10、差异自审 | AC-1 至 AC-8 |

覆盖检查：FR-1..6、BR-1..6、NFR-1..3、DEC-1..9、AC-1..8 均至少映射一次。

## 4. 实施任务

### TASK-0：确认 Plan 仍然有效

**交付结果**
- 实施前确认分支、commit、未跟踪文件、来源方案、精确路径、公共符号、Runtime 模板版本和命令仍成立。

**实施步骤**
1. 运行 CMD-0，确认并保护 2.1 中两个无关未跟踪项。
2. 核对 `creator.ts`、`service.ts#createJob`、`repository.ts#CreateJobInput/hydrateJob`、`migrations.ts#migrate`、`routes.creator.ts#registerCreatorRoutes`、`CreatorDashboard`、`CreatorWorkspaceSession`、`buildKrillinSubtitleStyle`、`prepare-daemon.mjs#cleanBuildOutputs`。
3. 运行 CMD-1、现有 `creator-template-registry.test.ts`、CMD-3 现有用例、现有 `CreatorDashboard.test.tsx` 和 `DashboardPage.test.tsx`，记录基线失败与环境失败。
4. 无关变化或不改变契约的局部路径变化记录偏差后继续；任一 FR/BR/NFR/DEC/AC、公共 API、数据所有权或打包单次编译边界失效时停止并更新方案/Plan。

**TDD**
- 策略：豁免。该任务不改变行为，以 Git 证据、符号核对和基线测试退出状态替代。

**任务完成门**
- Plan 契约仍可落地，既有失败已与本次 RED 区分。

### TASK-1：建立 Preset Protocol 和共享 Workspace 身份 `[FR-4, FR-5, BR-3, BR-4, DEC-1, DEC-2, DEC-4, DEC-5, AC-3, AC-4, AC-6]`

**交付结果**
- Daemon/Web/Desktop 共享 Preset 身份、摘要、来源、locale 和互斥创建请求；公开 workspace 不再只存在于 Web。

**文件与符号**
- 修改：`packages/protocol/src/creator.ts` - 1.4 类型、`CreatorJob.presetOrigin`。
- 修改：`packages/protocol/src/errors.ts` - 1.9 错误码。
- 修改：`packages/protocol/src/index.ts` - 公开导出。
- 修改：`apps/web/src/features/dashboard/creator-workspace.ts` - 从 Protocol 引入 `CreatorRuntimeWorkspace`，保留 UI-only workspace。
- 测试：`packages/protocol/test/creator-contract.test.ts`、`apps/web/src/features/dashboard/creator-workspace.test.ts`。

**实施步骤**
1. 增加 1.4 的常量和类型；`creationKey` 在两个分支均为必填非空字符串。
2. 保持 `stickman-video/auto-clips/digital-avatar` 为 Web 工具身份，不把它们加入首期 Preset module。
3. 实现无外部依赖的 `isCreateCreatorJobRequest`，严格检查互斥字段、locale、Preset 身份、creationKey 和 JSON state；路由与测试共用，禁止手写“存在某字段就猜分支”。

**TDD**
- RED：`rejects mixed blank and preset creator job requests` 动态加载 Protocol，分别把 preset+state、preset+templateId、blank+locale 传给 `isCreateCreatorJobRequest`，断言均为 false；预期因判别函数和联合不存在失败。
- RED：`exports the six public creator preset workspaces` 断言顺序和值与 1.4 相同，且 `CreatorJob` fixture 必须包含 nullable origin；预期因导出不存在失败。
- GREEN：只增加 Preset 公共契约和 Web 类型迁移，不实现 Registry/API。
- REFACTOR：运行 CMD-1 和 workspace 定向测试。

**任务完成门**
- CMD-1 通过；联合请求不能构造混合模式；AC-3/4/6 的公共类型前置成立。

### TASK-2：实现安全、确定、原子化的 Preset 编译器 `[FR-1, FR-2, BR-1, BR-2, BR-6, NFR-2, DEC-2, DEC-3, DEC-6, AC-1, AC-2]`

**交付结果**
- 根目录模板可被统一校验并生成稳定 catalog/manifest/hash；非法路径、资源和字段会在相对路径上明确失败。

**文件与符号**
- 创建：`apps/daemon/src/creator/presets/types.ts` - Manifest/compiled catalog 内部类型。
- 创建：`apps/daemon/src/creator/presets/schema.ts` - 公共 strict Schema、身份/禁止字段。
- 创建：`apps/daemon/src/creator/presets/compiler.ts` - `validateCreatorPresets`、`compileCreatorPresets`。
- 创建：`apps/daemon/scripts/creator-presets.ts` - `validate|compile` CLI。
- 修改：根 `package.json`、`apps/daemon/package.json`、`pnpm-lock.yaml` - scripts 与纯构建期图片尺寸解析依赖 `image-size`。
- 测试：`apps/daemon/test/unit/creator-preset-compiler.test.ts`、`apps/daemon/test/acceptance/creator-presets-cli.test.ts`。
- 不可拆说明：Manifest 解析、资源安全、图片尺寸、稳定哈希、原子输出和 CLI 共同定义一个编译事务，拆开无法证明 DEC-3/NFR-2。

**实施步骤**
1. 扫描恰好四层路径，使用 `lstat/realpath/relative` 拒绝 symlink 和根目录逃逸；错误包含 POSIX 相对路径与 Zod issue path。
2. 用 `image-size` 解析白名单图片头，拒绝 MIME/扩展不符、非 16:9、过小和过大。
3. canonical JSON 对对象键排序、数组保序；`contentHash` 覆盖规范化 Manifest 与封面 hash，catalog/asset 清单稳定排序。
4. `validate` 使用注入的模块 Schema/Runtime binding registry 校验但不写磁盘；`compile` 写临时目录、fsync/rename 或同平台等价原子替换。
5. 增加 `pnpm templates:validate`、`pnpm templates:compile`；生成目录保持 `.gitignore`。

**TDD**
- RED：`rejects traversal symlink sensitive fields and mismatched directory identity` 在临时目录创建四类 fixture，断言退出非零且错误分别定位相对文件和字段；预期因编译器不存在失败。
- RED：`produces byte-stable catalog and content-addressed assets` 两次以不同文件枚举顺序编译同一输入，断言 catalogHash、assetSetHash、输出文件列表和字节完全一致；预期因输出不存在失败。
- RED：`keeps cross-module duplicate ids and multiple versions as distinct catalog entries` 使用注入的测试模块 Schema 编译同 id 不同 module 与同 Preset v1/v2，断言四个复合身份均存在且 hash 不冲突；预期因当前没有复合身份编译逻辑失败。
- RED：`does not replace the last complete catalog after a failed compile` 先成功编译再引入坏模板，断言命令失败且旧目录 hash 不变；预期因原子语义不存在失败。
- GREEN：实现公共编译事务和注入点，不在此任务加入六套生产 Schema 或首页。
- REFACTOR：运行 compiler 定向测试和 CMD-12，证明同一能力可从真实 CLI 边界工作。

**任务完成门**
- 编译器三组 RED 变 GREEN；路径/字段诊断稳定；AC-1/2 的构建前置成立。

### TASK-3：落地六套严格 Schema 和官方模板内容 `[FR-1, FR-5, BR-3, BR-6, DEC-2, DEC-6, AC-2, AC-4]`

**交付结果**
- 六个公开模块各有严格 defaults、locale 和 requirement 规则及一个可编译 published Preset。

**文件与符号**
- 创建：`apps/daemon/src/creator/presets/module-schemas.ts` - 六套 strict Schema 与 Runtime 绑定表。
- 创建：`apps/daemon/src/creator/presets/requirements.ts` - provider/model/default config 解析纯函数。
- 创建：`template/video-translation/bilibili-bilingual/1/`、`template/video-download/audio-download/1/`、`template/image-generation/ecommerce-product/1/`、`template/video-generation/product-ad/1/`、`template/cover-generator/personal-growth/1/`、`template/smart-dubbing/calm-narration/1/` 下的 `template.json` 和 `cover.webp`。
- 测试：`apps/daemon/test/unit/creator-preset-schemas.test.ts`。
- 不可拆说明：六套 Schema 必须同时覆盖首期公开模块和同一跨模块隔离矩阵；内容目录是这些契约的首批真实消费者。

**实施步骤**
1. 按 1.6 实现字段、范围、缺省、locale allowlist、禁止字段和固定 Runtime 绑定；不复用 Runtime `.passthrough()` 作为上传边界。
2. requirement resolver 接收 `CreatorServicesConfig`，只输出 provider/model/voice state patch 和 requirement 摘要，不返回凭证。
3. 对视频 model 调用 Protocol `videoGenerationModelIds`；图片 requirement 出现 model 必须失败。
4. 创建六个官方 Manifest；双语显示元数据齐全，本地化业务文本只放 defaultsByLocale；生成或裁切独立 1280x720 WebP。
5. 运行 CMD-6 并检查输出只包含 published/hidden 的完整 catalog，首页摘要候选只包含 published 最高版本。

**TDD**
- RED：`accepts only the published fields for each creator module` 参数化六个合法最小/完整 fixture，再向每个模块注入另一个模块字段，断言合法通过、跨模块和越界字段失败；预期因生产 Schema 不存在失败。
- RED：`merges locale defaults without leaking credentials or ui state` 注入 en-US 覆盖和带 API Key 的 Creator Services，断言递归合并、数组替换、provider patch 正确且序列化结果无 key/UI-only 字段；预期因 resolver 不存在失败。
- RED：`binds every public preset module to the approved runtime template version` 参数化六个 module，断言 module Schema Registry 产出的绑定与 1.5 完全一致，并拒绝 `cover-generator -> cover-generator`；预期因生产 module binding registry 不存在失败。
- GREEN：实现六套 Schema、resolver 和六个官方目录，不增加用户导入或在线目录。
- REFACTOR：运行 CMD-2、CMD-6；检查生成目录未进入 Git。

**任务完成门**
- 六套参数化测试和官方目录编译通过；AC-2/4 的字段矩阵成立。

### TASK-4：提供 Daemon Preset Registry 和目录 API `[FR-2, FR-3, BR-2, BR-3, DEC-1, DEC-3, AC-1, AC-2, AC-4]`

**交付结果**
- Daemon 启动只读取完整 catalog，校验 hash 与 Runtime 绑定，并向首页返回本地化 published 摘要。

**文件与符号**
- 创建：`apps/daemon/src/creator/presets/catalog.ts` - `createCreatorPresetRegistry`、`loadCreatorPresetCatalog`。
- 修改：`apps/daemon/src/creator/presets/types.ts` - `CreatorPresetRegistry` 接口。
- 修改：`apps/daemon/src/api/routes.creator.ts#registerCreatorRoutes` - `GET /creator/presets`。
- 修改：`apps/daemon/src/api/server.ts` - 加载 Registry 并注入 CreatorService/routes。
- 测试：`apps/daemon/test/unit/creator-preset-registry.test.ts`、`apps/daemon/test/integration/creator-api.test.ts`。

**实施步骤**
1. Registry 提供 `listPublished(locale)`、`get(ref)`、`catalogHash`；`get` 可返回 hidden，拒绝 draft。
2. catalog loader 重算 catalog/manifest hash，验证全部 asset 文件和 Runtime `templates.get(id,version)`；失败使 Creator 模板健康状态不可用，不静默跳过。
3. 路径解析优先 `OPENCREATOR_PRESET_CATALOG_ROOT`，开发使用仓库 `.runtime/generated/creator-presets`，正式包使用 Daemon 相邻 `runtime/creator-presets`。
4. 路由本地化 title/description，coverUrl 固定 `/creator-presets/<sha256>.<ext>`；排序为 sortOrder、title、复合身份。

**TDD**
- RED：`returns localized latest published presets and keeps hidden presets addressable` 加载含 v1/v2/hidden/draft catalog，断言列表只含最高 published，精确 get 可得 hidden，未知 locale 回退 zh-CN；预期因 Registry/API 不存在失败。
- RED：`fails catalog health when runtime binding asset or catalog hash is invalid` 分别替换 binding、asset、manifest hash，断言加载失败且错误码可诊断；预期因复核不存在失败。
- GREEN：只实现只读 Registry 和目录 API；不让 Web 直接读取 catalog。
- REFACTOR：运行 CMD-2、目录 API 定向测试及现有 `/creator/templates` 回归。

**任务完成门**
- 目录 API 和启动复核通过；AC-1/2/4 的 Daemon 边界成立。

### TASK-5：持久化来源、创建指纹和 legacy 回填 `[FR-4, BR-3, NFR-1, DEC-5, AC-3, AC-6]`

**交付结果**
- Job 可严格保存/恢复 Preset 来源和 fingerprint；旧 Job 不改 state，损坏数据不会被误判为 blank。

**文件与符号**
- 修改：`apps/daemon/src/storage/migrations.ts#migrate` - 两列、check、回填。
- 修改：`apps/daemon/src/creator/repository.ts` - `CreateJobInput`、`JobRow`、SELECT/INSERT、`hydrateJob`。
- 创建：`apps/daemon/src/creator/creation-fingerprint.ts` - canonical state hash 和两种 fingerprint。
- 测试：`apps/daemon/test/unit/creator-storage.test.ts`。

**实施步骤**
1. 通过 `ensureColumn` 兼容已有数据库，再执行应用级事务回填；保留 `idx_creator_jobs_creation_key`。
2. Repository 创建输入增加 `presetOrigin` 和 `creationFingerprint`，查询返回持久原始 fingerprint 供 Service 比较。
3. origin 使用 Protocol strict Schema 水合；fingerprint 必须是 64 位十六进制 SHA-256。JSON/Schema/格式损坏抛 `creator_data_corrupt`。
4. legacy 回填只处理 `creation_key IS NOT NULL AND creation_fingerprint IS NULL`，使用持久 state canonical hash；无 creationKey 行保持 null。

**TDD**
- RED：`migrates legacy creation keys to blank fingerprints without changing job state` 建旧 schema/Job，迁移前后比较 state 字节语义、origin null 和可复算 fingerprint；预期因列/回填不存在失败。
- RED：`hydrates preset origin and rejects corrupt origin or fingerprint` 分别写合法、非法 JSON、未知字段和坏 hash，断言合法恢复、三种损坏返回 `creator_data_corrupt`；预期因 strict 水合不存在失败。
- GREEN：实现两列、回填和 Repository 水合，不迁移首页卡片或改旧视频翻译 state。
- REFACTOR：运行 storage 定向测试、现有重启恢复和删除 Job 回归。

**任务完成门**
- migration 可重复运行；legacy state 不变；AC-3/6 的持久化前置成立。

### TASK-6：实现 Preset Job 解析、完整幂等和执行前需求检查 `[FR-4, BR-4, BR-5, DEC-4, DEC-5, DEC-6, DEC-8, AC-3, AC-4, AC-7]`

**交付结果**
- blank/preset 都通过异步 `createJob` 创建；Preset resolved state、来源和完整 fingerprint 原子提交，重复/冲突语义稳定。

**文件与符号**
- 修改：`apps/daemon/src/creator/service.ts#createCreatorService/createJob`。
- 修改：`apps/daemon/src/api/routes.creator.ts` - 使用 Protocol Schema、`await service.createJob`。
- 修改：`apps/daemon/src/api/server.ts` - 注入 Preset Registry 和 Creator Services Store。
- 修改：执行器 requirement preflight 所在文件：`creator/image/executor.ts`、`creator/video/executor.ts`、`creator/krillin/tts-service.ts` 的现有配置检查入口。
- 测试：`apps/daemon/test/unit/creator-service.test.ts`、`apps/daemon/test/integration/creator-api.test.ts`。
- 不可拆说明：resolved state 决定 fingerprint；来源、幂等和执行前 needs_input 必须以同一创建结果验证，拆开会产生错误重放窗口。

**实施步骤**
1. preset 分支读取精确 Preset、Creator Services snapshot，按 1.6 解析 state，再由绑定 Runtime inputSchema 最终解析。
2. 在事务外完成纯解析，在事务内重新查询 creationKey、比较完整 fingerprint、写 Job/origin/activity；activity details 记录 Preset 身份、locale、contentHash 和无凭证 requirement 摘要。
3. blank 分支也基于 resolved Runtime state 生成 fingerprint；保持已有创建 Job Activity 语义。
4. 执行阶段按 Job state provider/model/voice 校验配置；缺失时抛 `creator_preset_requirement_missing` 并由现有 StageRunner 转为 `needs_input`，不清空 state。

**TDD**
- RED：`POST /creator/jobs rejects mixed blank and preset fields` 通过真实 Fastify route 分别提交 preset+state、preset+templateId、blank+locale，断言 HTTP 400/`VALIDATION_FAILED` 且 Repository 无新增 Job；预期因当前 route 只读取 blank 字段失败。
- RED：`replays only an identical resolved preset creation fingerprint` 覆盖同 key 同请求、不同 Preset、不同 locale、blank/preset、Provider 默认变化，断言仅首类返回同 Job，其余冲突且总 Job 数为 1；预期因当前只比较 project/template 失败。
- RED：`creates a draft preset job with editable resolved state and no stage run` 断言 source origin、Runtime version、locale defaults、provider patch 正确，status=draft、stages=[]；预期因 preset 请求不支持失败。
- RED：`keeps preset state when required provider configuration is missing` 创建成功后修改 state 再执行，断言 needs_input、稳定错误码和修改值保留；预期因 requirement 语义不存在失败。
- GREEN：实现异步 create、完整 fingerprint 和现有执行器 preflight 映射，不自动运行 Stage。
- REFACTOR：运行 CMD-3 及 Service 所有 createJob 调用方回归。

**任务完成门**
- CMD-3 通过；AC-3/4/7 的服务边界成立。

### TASK-7：首页 API 化并以真实 Job 进入工作台 `[FR-3, FR-4, BR-4, BR-5, NFR-1, DEC-3, DEC-4, DEC-8, AC-1, AC-3, AC-4, AC-7]`

**交付结果**
- 首页按当前语言加载/搜索/分类 Preset；点击只有目标卡片 busy，双击只创建一个 Job，成功后以真实 jobId 进入已预填工作台。

**文件与符号**
- 修改：`apps/web/src/services/creator-service.ts` - `listPresets(locale)`。
- 修改：`apps/web/src/features/conversation/CreatorDashboard.tsx` - API 数据、分类、搜索、推荐、空白入口、busy/error。
- 修改：`apps/web/src/app/AppController.tsx` - 加载目录、`applyDashboardPreset`、稳定 creationKey、导航。
- 修改：`apps/web/src/features/dashboard/DashboardPage.tsx#CreatorWorkspaceSession`、`creator-workspace.ts` - preset Job 直接加载，blank 保持 pending 创建。
- 修改：`apps/web/src/features/projects/ProjectsPage.tsx#createCreatorProject/creatorProjectTitle` - 优先 `presetOrigin.title`。
- 测试：`CreatorDashboard.test.tsx`、`DashboardPage.test.tsx`、`creator-service.test.ts`、`ProjectsPage.test.tsx`、`apps/web/e2e/creator-presets.spec.ts`、`apps/web/e2e/fixtures/creator-presets.ts`。
- 不可拆说明：首页点击、幂等请求、路由和工作台首帧共同构成一次用户动作；只交付其中一段会造成空白值闪烁或重复 Job。

**实施步骤**
1. AppController 在 Runtime/project 可用且 language 变化时读取 `listPresets(language)` 和现有 `listTemplates()`；只展示六个公开 workspace，保留每模块 blank 入口。
2. CreatorDashboard 使用 `module/id/version` 作为 key；推荐聚合 featured，其余按 module；搜索当前 locale title/description/tags。加载、空列表和错误提供可重试状态。
3. `creationKey` 以 `projectId+preset identity+locale+用户点击意图` 为 scope 存在 ref/session storage；同一次双击和超时重试复用，创建完成或明确冲突后结束该意图。
4. 卡片创建成功后直接导航 `#/workbench?tool=<module>&jobId=<real id>`；DashboardPage 不创建 pending Job，首帧从返回 Job 或 getJob 使用 resolved state。
5. 创建失败留在首页并解除局部 busy；not_found 提示刷新目录；其他卡片保持可操作。
6. E2E Preset fixture 在启动 Vite 前复制根 `template/` 到临时目录，加入一个 React 从未声明的 published Preset，调用真实 CLI 编译到临时 catalog，再通过 `OPENCREATOR_PRESET_CATALOG_ROOT` 同时注入 Vite 和其自动启动的 Daemon；每个测试使用独立 `OPENCREATOR_DATA_DIR` 和 SQLite。

**TDD**
- RED：`loads localized presets without hard-coded React cards` 给 Fake service 新增 Preset，断言无需改组件常量即可按 module/featured/search 出现并使用 hash cover URL；预期因当前硬编码失败。
- RED：`double click creates one preset job and navigates with its real id without starting stages` 双击卡片，断言两次请求同 key、URL jobId、工作台首帧预填、无 blank state 闪烁和无 Stage；预期因当前卡片只跳 workspace 失败。
- RED：`keeps only the failed preset card busy and remains on home` 模拟创建失败，断言 URL 不变、错误可见、其他卡片可点击；预期因局部状态不存在失败。
- GREEN：替换内容卡片硬编码；保留 Dashboard 模块目录和 blank 工作流，不复制 Creator Panel。
- REFACTOR：运行 CMD-4，并运行 `pnpm playwright test apps/web/e2e/creator-presets.spec.ts --project=chromium-desktop --grep "@AC-(1|3)"`；检查 `CreatorCollaborationPanel` 仍只有唯一实现。

**任务完成门**
- CMD-4 通过；AC-1/3/4/7 的 Web 组件行为成立。

### TASK-8：升级视频翻译 Runtime v2 和完整字幕工作台 `[FR-6, BR-1, BR-3, NFR-3, DEC-7, AC-5, AC-6]`

**交付结果**
- 新视频翻译 Job 只写完整 `subtitleStyle`；工作台可编辑并预览全部字段；v1 Job 继续恢复但保存后不制造混合字段。

**文件与符号**
- 修改：`apps/daemon/src/creator/templates/video-translation.ts` - 保留 `createLegacyVideoTranslationTemplate@1`，新增 `createVideoTranslationTemplate@2`。
- 修改：`apps/daemon/src/creator/templates/registry.ts` - 同时注册 v1/v2。
- 修改：`apps/web/src/features/dashboard/VideoTranslationWorkspace.tsx` - state/parser/控件/预览/Agent patch。
- 修改：`apps/web/src/features/dashboard/dashboard.css` - 双语颜色、描边、阴影、固定字体预览。
- 修改：`apps/web/src/features/dashboard/DashboardPage.test.tsx`、`apps/daemon/test/unit/creator-template-registry.test.ts`。

**实施步骤**
1. 抽取共享 v1 Stage 图；v2 inputSchema 增加 1.8 strict `subtitleStyle` 默认并停止定义 `subtitleFont/subtitleSize/subtitleColor` 新写字段。
2. v1 水合把旧三字段和旧局部 subtitleStyle 转成完整 UI model；只读兼容不反写 v1 Job 为 v2，也不改变其 templateVersion。
3. v2 工作台提供字体、字重、字号、primary/secondary/outline、outline width、shadow 开关/color/opacity/x/y/blur；所有控件使用语义化输入并有范围校验。
4. 预览用完整 style CSS 变量，Major/Minor 分别着色；Agent guidance 只允许 `subtitleStyle`。
5. 新 blank workspace 显式创建 `video-translation@2`；Preset 已固定绑定 v2。

**TDD**
- RED：`creates video translation v2 with only structured subtitleStyle` 断言默认完整对象且无三个旧顶层字段；预期因当前只有 v1 失败。
- RED：`edits every subtitle style field and persists one structured patch` 在工作台修改 11 类字段，断言 update-settings patch 与恢复 UI 一致；预期因当前只有字体/字号/单色失败。
- 基线：`restores a video translation v1 job from legacy subtitle fields` 先固定当前可读取行为；这是兼容 characterization，不作为 RED。
- GREEN：实现 v2 和完整 UI；v1 只保留读取兼容。
- REFACTOR：运行 Creator Template、DashboardPage 视频翻译定向测试、`pnpm playwright test apps/web/e2e/creator-presets.spec.ts --project=chromium-desktop --grep "@AC-6"` 和 CMD-7 的 Daemon/Web 部分。

**任务完成门**
- v2 测试通过、v1 基线不回归；AC-5/6 的 state/UI 前置成立。

### TASK-9：打包字体并完成 KrillinAI/ASS 确定性渲染 `[FR-6, NFR-3, DEC-7, AC-5]`

**交付结果**
- 字幕样式完整映射到四个 ASS Style 和受控 tags；Web/Creator Runtime 使用同源别名字体；缺失能力明确失败。

**文件与符号**
- 创建：1.8 的 `assets/creator-subtitle-fonts/` 全部资源和 manifest。
- 修改：`apps/daemon/src/creator/krillin/adapter.ts#buildKrillinSubtitleStyle/normalizeKrillinFailure`。
- 修改：`runtime/krillinai/internal/service/render_stage.go#buildEmbedSubtitleArgs`。
- 修改：`runtime/krillinai/internal/subtitle_style/style.go` 仅补充完成本契约所需的验证，不开放任意 tags。
- 修改：`apps/desktop/scripts/prepare-creator-runtime.mjs`、`apps/desktop/package.json`、`pnpm-lock.yaml` - 复制/校验字体，使用 `fontkit` 检查 family metadata。
- 修改：`apps/web/vite.config.ts`、`apps/web/src/features/dashboard/dashboard.css` - dev/build WOFF2 与 `@font-face`。
- 测试：`creator-krillin-subtitle-style.test.ts`、`runtime/krillinai/internal/service/render_stage_test.go`、`apps/daemon/test/integration/creator-subtitle-render.test.ts`。
- 不可拆说明：字体 family、Adapter font_name、Web CSS family 和 FFmpeg fontsdir 必须同时一致，任一单独交付都不能满足 NFR-3/AC-5。

**实施步骤**
1. 获取 OFL 字体并生成固定 alias 的 desktop/web 文件；manifest 记录实际 upstream 版本和真实 hash，许可证随包分发。
2. Runtime 准备脚本验证文件 hash、family/full name、weight、license 后复制到 `fonts/` 和 `licenses/fonts/`，加入 Creator Runtime manifest。
3. Adapter 根据 1.8 表生成 horizontal/vertical Major/Minor 的完整字段；只从数值生成 `xshad/yshad/blur`，不接收用户 tags。
4. KrillinAI `buildEmbedSubtitleArgs` 在资源根存在时同时设置 ASS filter 的 `filename` 和 `fontsdir`，两条路径都使用现有 FFmpeg filter escaping；资源根不存在时保持上游独立 CLI 行为。
5. preflight/错误归一化把字体 manifest、文件、family、StyleSet Validate 和 FFmpeg font 加载失败映射为 `creator_subtitle_style_unsupported`。
6. 渲染固定背景与中英双语字幕测试帧，除 ASS 文本断言外比较非空像素区域/差异 hash，证明字号、颜色、描边、阴影确实影响输出。

**TDD**
- RED：`maps all subtitle presets to validated horizontal and vertical ASS styles` 参数化字体、字重、字号、颜色、描边、阴影，断言精确 font_name/font_size/bold/back alpha/tags；预期因 Adapter 当前只映射颜色和描边失败。
- RED：`escapes and passes packaged fontsdir to ffmpeg` 在 Windows/Unix 路径夹具断言 filter 参数，预期因当前只有 filename 失败。
- RED：`renders visibly different fixed frames and fails when a packaged font is missing` 生成两组样式帧断言像素差异，再删除一个字体断言稳定错误；预期因当前无字体包/明确错误失败。
- GREEN：完成固定映射和资源校验，不接受任意系统字体或 raw ASS。
- REFACTOR：运行 CMD-5、CMD-14、Creator Runtime contract 测试和 CMD-7。

**任务完成门**
- 字段级 ASS、fontsdir、字体 manifest 和真实帧测试通过；AC-5 完整成立。

### TASK-10：接入 CI、Web/Desktop 单次编译和发布门禁 `[NFR-1, NFR-2, BR-2, DEC-3, DEC-9, AC-8]`

**交付结果**
- 开发 Web、Daemon 和实际 Desktop App 只消费同一次 Preset 编译；清单可证明 catalog、manifest、封面和字体一致，破坏任一侧都会阻止打包。

**文件与符号**
- 修改：`apps/web/vite.config.ts` - dev middleware 和 build copy，不触发第二次编译。
- 修改：根 `package.json` - `templates:ci` 串联默认源码的 validate 和 compile。
- 修改：`.github/workflows/ci.yml` - 依赖安装后、test/typecheck/build 前执行 `pnpm templates:ci`。
- 修改：`apps/desktop/scripts/prepare-daemon.mjs#cleanBuildOutputs` - 清理 Preset 生成物后运行一次 CMD-6 compile，再构建消费者并复制 Daemon catalog。
- 修改：`apps/desktop/scripts/package-release.mjs` - `creatorPresetCatalogHash/AssetSetHash/resourceCount`。
- 修改：`apps/desktop/scripts/verify-package.mjs` - Daemon catalog/manifest 与 Web 封面逐文件验证、无陈旧文件。
- 修改：`apps/desktop/electron-builder.yml` - 只通过既有 Daemon runtime 和 Web dist 嵌入，不增加第三份 Preset。
- 测试：`apps/desktop/test/creator-preset-build-gate.test.ts`、`apps/web/e2e/web-desktop-parity.spec.ts`、`apps/desktop/e2e/creator-packaged-app.spec.ts`、相关 Desktop script 单元测试。

**实施步骤**
1. 根脚本 `templates:ci` 对默认根 `template/` 先 validate 再 compile；CI 在任何消费者 test/typecheck/build 前执行该脚本，失败立即停止 job。
2. `cleanBuildOutputs` 增加 `.runtime/generated/creator-presets`，清理后执行一次 `pnpm templates:compile`；Protocol/Config/Daemon/Web 后续只读。
3. 把 catalog/manifest 复制到 `.pack/daemon/runtime/creator-presets/`；Vite 把同源 assets 复制到 `apps/web/dist/creator-presets/`。
4. build manifest 记录两个 hash 和数量；verifier 重算 Daemon 文件、Web manifest 清单、禁止额外陈旧封面，并继续执行现有整个 Web dist hash 比较。
5. build gate 测试读取 root scripts、CI workflow 和 `prepare-daemon.mjs`，断言 CI 门禁在 test/build 前，Desktop compile 在 clean 后且只调用一次。
6. parity 使用同一 Fake Daemon/project/locale/viewport，分别 Browser/Desktop Bridge 点击同一 Preset，比较请求、URL、Job state、来源和可见文本。
7. packaged App 验证 `opencreator-app://`、目录 API、Preset 创建/重启恢复、字体资源；复制正常包到临时目录后分别删除 catalog、替换 manifest、删除 Web 封面，三次 verifier 均失败。

**TDD**
- RED：`runs the preset CI gate before every catalog consumer build` 读取 `.github/workflows/ci.yml` 和 root scripts，断言 `templates:ci` 存在且位于 test/typecheck/build 之前；预期因当前 workflow/root script 无该门禁失败。
- RED：`packages one preset catalog hash for daemon and web assets` 构造正常包清单，断言两个消费方对应同一 hash；预期因清单字段和复制步骤不存在失败。
- RED：`rejects missing stale or substituted packaged preset resources` 三类破坏样例断言 verifier 非零和精确资源路径；预期因 verifier 当前不识别 Preset 失败。
- 回归：`creates the same preset job through Browser and Desktop bridges` 在 TASK-7 功能已存在后增加跨 Bridge 场景，断言 Runtime API body 和持久结果完全相同；该测试允许首次运行即通过，不记作 RED。
- GREEN：只接入现有 Web/Daemon/Desktop 构建边界，不创建 Desktop 专属页面或业务 Bridge。
- REFACTOR：运行 build gate/Desktop script 定向测试、CMD-11、CMD-8，再运行 CMD-9。

**任务完成门**
- CMD-11、CMD-8、CMD-9 通过；CI 顺序、正常包与三类破坏样例结果符合 AC-8。

### TASK-11：执行完整功能验收

**交付结果**
- 最后一次相关修改后完成本地差异自审、相关包回归、公开边界验收和实际 App 验证；任一 P0 失败则不宣布完成或可发布。

**实施步骤**
1. 运行 `git diff --stat`、`git diff --check` 和本功能相关 `git diff`；确认未提交 2.1 的无关内容。
2. 对照契约快照、追踪矩阵和 TASK-1..10，检查漏项、范围外功能、接口/数据/错误漂移、重复 Panel、Web/Desktop 分叉、过度抽象、凭证泄漏、测试只断内部实现等问题。
3. 自审发现相关问题时按本任务 RED/GREEN 规则修复并重跑受影响命令；任何相关修改使此前对应证据失效。
4. 先运行 CMD-1、CMD-2、CMD-3、CMD-4、CMD-5、CMD-6、CMD-7、CMD-10 和 CMD-11，证明相关包与 CI 门禁回归通过。
5. 再独立运行 CMD-12、CMD-13、CMD-14、CMD-8 和 CMD-9；这些命令分别从真实模板 CLI、真实 Web/API、真实 KrillinAI/FFmpeg、双 Bridge 和实际打包 App 边界执行 AC，不以单元测试结果代替。
6. 使用本次运行的命令、工作目录、时间、退出码、输出摘要和截图/产物 hash 填写下列验收矩阵；证据保留在执行会话和现有 `test-results/`、Desktop build manifest/包输出，不新增报告文档。

**TDD**
- 策略：必须。自审发现的行为问题先补最小失败用例，确认因目标缺失失败后再修复；无新增问题时不制造形式化 RED。

**任务完成门**
- 自审无未关闭相关问题；CMD-1..14 最终证据新鲜；AC-1..8 全部 PASS。

## 5. 最终功能验收矩阵

### 5.1 验收环境和启动协议

1. CMD-12 的 acceptance test 必须通过子进程调用 `node --import tsx apps/daemon/scripts/creator-presets.ts`，为每个场景创建独立临时 source/output；不得直接 import 编译器后把内部单元断言冒充 CLI 验收。
2. CMD-13 使用 `apps/web/e2e/fixtures/creator-presets.ts`：复制根 `template/` 到临时源码、加入 E2E 专用 Preset/版本/requirement，调用真实 compile CLI；随后以 `OPENCREATOR_PRESET_CATALOG_ROOT=<临时生成目录>`、`OPENCREATOR_DATA_DIR=<临时数据目录>` 启动 `pnpm --filter @opencreator/web exec vite --host 127.0.0.1 --port <预留端口> --strictPort`。Vite 自动启动的 Daemon 继承同一 catalog/data 环境，测试输出记录实际 `runtime.origin`。
3. CMD-13 从页面和经 Vite Runtime 代理暴露的真实 `/creator/presets`、`/creator/jobs` 发起操作；Creator Core、SQLite、route 和 React 不使用业务 Mock。Codex/付费 Provider 使用现有 Fake 可执行文件或本地 HTTP 替身，只用于证明“未调用”或 `needs_input`。
4. CMD-14 先构建 `.pack/creator-runtime/krillinai`，测试通过真实 `krillinai-cli`、该目录内 FFmpeg/FFprobe、字体 manifest 和临时媒体目录生成 ASS/视频帧；只允许固定本地媒体，不访问网络。
5. CMD-8 复用相同 Fake Daemon、project、locale、偏好和内容视口分别渲染 Browser/Desktop Bridge。CMD-9 使用实际 `opencreator-app://` 包，破坏性 verifier 场景只修改正常包的临时副本。
6. 每项结束清理临时 source、catalog、OpenCreator data 和包副本；证据记录 `PASS|FAIL|BLOCKED`、实际结果、命令、工作目录、执行时间、退出码及 `test-results/playwright/` 截图/trace、catalog/build manifest/媒体 hash。

| AC ID | 优先级 | 场景 | 前置条件 | 操作 | 预期结果 | 验证方式 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AC-1 | P0 | 新增合法图像 Preset 无需改 React | CMD-13 fixture 在临时源码加入 `template/image-generation/ecommerce-product-alt/1` published Preset并编译后再启动 Vite/Daemon | 执行 CMD-13 的 `@AC-1` 场景，打开图像生成分类并切换 zh-CN/en-US | 新卡片由 API 出现，标题/简介本地化，封面 URL 为 manifest hash；fixture 移除该源码并重新启动后卡片不存在 | CMD-13，真实 CLI + Daemon + 浏览器 | test 名、实际 origin、catalog/API 摘要、两语言截图 |
| AC-2 | P0 | 复合身份、多版本、CI 和非法模板阻断 | CMD-12 创建跨模块同名、同 Preset v1/v2、cover 绑定及目录不符/未知模块/非法或敏感字段/缺封面/symlink 临时源码 | 执行 CMD-11 和 CMD-12 | 默认官方模板通过 CI 门禁；合法 fixture 唯一注册且最高 published 展示；cover 绑定 `cover@2`；每个非法 fixture 非零退出并定位相对路径/字段，旧输出不被替换 | CMD-11 + CMD-12，真实 CLI 子进程 | CI 命令退出码、每个 fixture stderr、前后目录 hash |
| AC-3 | P0 | 完整创建幂等和真实双击 | CMD-13 catalog 含两个绑定同一 Runtime 的 Preset | 执行 CMD-13 的 `@AC-3`，经真实 API 调用同 key 同 Preset、不同 Preset、不同 locale、blank/preset，再双击页面卡片 | 只有完整 fingerprint 相同重放同 Job；其余冲突且无第二 Job；双击 URL 为真实 jobId、来源/state 正确、stages 为空 | CMD-13，真实 API + 浏览器 | API body/status、SQLite 查询摘要、URL/页面截图 |
| AC-4 | P0 | 六模块 strict defaults 和工作台预填 | CMD-13 使用六个官方 Preset；CMD-12 为每模块生成跨模块/越界 fixture | 执行 CMD-12 模块校验和 CMD-13 的 `@AC-4`，逐个进入六个工作台并编辑一个预填值 | 合法字段按 1.6 解析，非法字段失败；provider/model/voice patch 正确；六个工作台首帧预填且编辑后持久化 | CMD-12 + CMD-13，CLI/API/浏览器 | 六组 resolved state、控件和刷新后值 |
| AC-5 | P0 | 字幕完整样式进入 ASS 和测试帧 | CMD-14 准备字体 manifest、固定中英 SRT/背景视频和缺字体 Runtime 副本 | 执行 CMD-14，遍历字体/字重/字号/双语颜色/描边/阴影，再对缺字体副本执行一次 | 精确 font name/file、bold、四组字号、Major/Minor 色、outline、back alpha、offset、blur 均匹配；帧有像素差异；缺字体明确失败不降级 | CMD-14，真实 KrillinAI CLI + FFmpeg/libass | CLI 退出码、StyleSet/ASS 摘要、帧 hash/像素统计、错误码 |
| AC-6 | P0 | v1 Job 与 Preset 多版本稳定恢复 | CMD-13 fixture 通过 blank API 创建视频翻译 v1 Job，并提供 bilibili-bilingual v1/v2 catalog | 执行 CMD-13 的 `@AC-6`，恢复旧 Job，创建两个 Preset 版本，重启带 hidden/升级 catalog 的 Vite/Daemon | v1 旧字段继续可用且版本不变；v1/v2 Preset 使用各自 state/origin；现有 Job 不重读新 defaults | CMD-13，真实 API + Daemon 重启 + 浏览器 | 重启前后 Job JSON、两个来源快照、UI 断言 |
| AC-7 | P0 | 缺 Provider 时可编辑但不付费执行 | CMD-13 fixture 的 Preset requirement 指向未配置 Provider/model，Fake Provider 记录调用次数 | 执行 CMD-13 的 `@AC-7`，点击卡片、修改设置、尝试执行 | draft 创建成功且不自动执行；执行进入 needs_input，显示设置入口，修改 state 保留，Provider 调用次数为 0 | CMD-13，真实浏览器/API + Fake Provider 计数 | 页面截图、Job JSON、调用计数 |
| AC-8 | P0 | CI、Web/Desktop 与包资源一致 | CMD-11 默认目录；CMD-8 同一 Fake Daemon/project/locale/视口；CMD-9 实际 App | 依次执行 CMD-11、CMD-8、CMD-9；在包副本删除 catalog、替换 manifest、删除一个 Web 封面 | CI 门禁通过；两端文案、请求、URL、state/origin 一致；正常包 hash 全匹配；三种破坏均使 verifier 失败；App 通过 `opencreator-app://` 重启恢复 Preset Job | CMD-11 + CMD-8 + CMD-9 | parity 请求快照、build manifest、包内 hash、App 截图、破坏场景 stderr |

## 6. 失败熔断

- 预期 RED 不计失败次数；必须确认失败来自目标行为缺失，不是语法、依赖或夹具错误。
- 进入 GREEN 后，每次修复前记录失败命令、断言/日志、根因假设和最小改动。
- 同一测试或命令因同一根因经过两次有实质差异的修复仍失败，立即停止当前 TASK 并标记 `BLOCKED`。
- 熔断后区分实现、测试/夹具、环境或 Plan/契约问题；不得继续盲试、放宽断言、删除失败用例或静默改变 DEC/AC。
- 任一 P0 AC 为 FAIL/BLOCKED、实际 App 未验证、catalog/Web hash 不一致或字幕样式发生降级时阻止完成和发布声明。

## 7. 偏差、回滚与最终报告

### 7.1 执行偏差

- 不改变契约的文件位置、局部命名和实现细节可调整，但最终报告必须记录原因、替代路径和影响。
- 改变任一 FR/BR/NFR/DEC/AC、Preset 身份、联合请求、SQLite 来源语义、字体映射或 Desktop 单次编译顺序时立即停止，先更新方案和 Plan。
- 不得把无关遥测提交、`.understand-anything/` 或打包信息清单纳入本功能提交。

### 7.2 回滚

- 产品回滚可停止展示 Preset 目录并保留六个模块 blank 入口；不得删除 `preset_origin_json`、`creation_fingerprint`、视频翻译 v1 定义或已有 Job。
- 内容回滚必须同时回滚 `template/` 源码、编译 catalog/manifest 和 Web hash 封面；禁止只替换 Daemon 或 Web 一侧。
- 字幕 v2 回滚时保留 v2 Runtime 定义供已创建 Job 恢复；新 blank 可临时固定到 v1，但不得把 v2 state 强转成旧字段。

### 7.3 最终报告格式

最终回复包含：

1. 实施结果、未完成项和发布结论。
2. Plan 偏差及是否改变契约。
3. 本地实现差异自审结论与修复项。
4. 每个 TASK 的 RED、GREEN、回归命令和结果。
5. AC-1..8 的 PASS/FAIL/BLOCKED、实际结果和本次证据。
6. Desktop package/build manifest 状态、回滚状态和遗留风险。

## 8. 风险

1. 字体资源会增加 Web 和 Desktop 包体积；必须以 manifest 中实际字节数报告，不得为了缩包退回系统字体。
2. OFL 字体重命名必须同时满足许可证和 internal family metadata；仅重命名文件不算完成。
3. `CreatorService.createJob` 从同步改异步会影响现有测试和所有调用方；TASK-6 必须运行全部 createJob 相关回归。
4. Creator Runtime Schema 现有 `.passthrough()` 不能成为 Preset 安全边界；严格 Schema 和最终 Runtime parse 两层均不可删除。
5. 无 requirement 的 Preset 依赖用户当前 Creator Services 默认值，因此 fingerprint 必须包含 resolvedStateHash，重试时配置变化会稳定冲突。
6. 开发 Web 需要先有最新编译 catalog；开发启动可以检测缺失并提示运行 compile，但不得在 Web 和 Daemon 各自生成。
7. ASS 阴影 blur/offset 的实际表现依赖打包 FFmpeg/libass；只有 JSON/ASS 文本测试不足，必须保留固定帧验证。

## 9. Plan 独立审核记录

> Reviewer 原始结论：REVISE
> 流程结论：PASS
> 审核日期：2026-09-08
> 审核 Agent：`01a07f60-a756-7d33-8aca-20a35720d49f`

| 问题 ID | 严重程度 | 处理决定 | 修改位置 | 关闭证据或不采纳理由 | 遗留风险 |
| --- | --- | --- | --- | --- | --- |
| R-01 | Major | 采纳 | 2.2 CMD-11/12；2.3 CI；TASK-10；AC-2/8 | 关闭条件要求具体 CI 文件、真实 RED/GREEN 和正常/非法证据。Plan 已把 `.github/workflows/ci.yml`、root `templates:ci` 和 `creator-preset-build-gate.test.ts` 纳入 TASK-10；RED 断言门禁顺序，CMD-11/12 和 AC-2/8 分别验证正常目录通过、非法目录非零退出。 | CI 实际结果只能在实施后获得，失败时按第 6 节阻止交付。 |
| R-02 | Major | 采纳 | TASK-1/2/3/6/10 的 TDD | 关闭条件要求每个 RED 可由本 TASK 的 GREEN 闭环。Plan 已从 TASK-1 移除 route 断言并移到 TASK-6；复合身份编译 RED 移到 TASK-2，TASK-3 改为生产 module binding；TASK-10 parity 明确标为允许先通过的回归，不再伪装 RED。 | 无。 |
| R-03 | Major | 采纳 | 2.2 CMD-12/13/14；TASK-7/9/11；5.1；AC-1..8 | 关闭条件要求每项 AC 有独立公开边界命令和完整环境协议。Plan 已增加真实 CLI 子进程验收、真实 Vite+Daemon+SQLite 浏览器验收、真实 KrillinAI/FFmpeg 验收及 packaged App/parity 命令；5.1 固定启动环境、fixture、URL 来源、清理和证据位置，TASK-11 在 diff 自审后逐项执行。 | 实际字体与 packaged App 验收成本较高，但属于不可降级的 P0 门禁。 |
