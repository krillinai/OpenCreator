# 视频翻译配音交付工作台收敛方案

日期：2026-12-13  
状态：已完成代码级可实施性核查，可直接实施  
范围：分段配音行内审校、口播与烧录字幕一致性、轻量问题定位、双画幅样式预览联动、可解释合成门禁

## 1. 方案结论

当前代码库已经具备 `compositionReview` 与 `reviewLayout` 两栏审校工作台基础（见 `VideoTranslationResultWorkspace.tsx`），**不应推倒重做成“四阶段跨页向导 + 工作台内三栏 + 独立全屏合成检查页”的重型结构**。

本方案的核心策略是：**保留单工作台两栏同屏闭环，在不破坏现有 Stage 契约与 `dubbingSubtitleId` 关联的前提下消除前后端口播与烧录字幕断层，并用轻量问题导航和可解释门禁补齐“查问题—修配音—看画面—出成片”的最后一公里。**

```text
单工作台同屏闭环（不拆跨页阶段）：
左侧：行内配音段 / 字幕审校列表（顶部轻量筛选 + 上下问题跳转 + 行内改词/AI改写/重配/试听）
右侧：大尺寸真实视频实时预览（音轨/字幕层/画幅/成片对比 + 按需展开的样式/配音/输出抽屉）
底部：紧凑型配音与原声波形对比时间轴（调时模式与配音编辑显式隔离）
顶栏：现有 5 步任务流水线状态 + 可定位阻断原因的合成操作区与具体产物提示
```

同时自然兼容两条主路径：

- **开启配音（`dubbing: true`）**：以 `CreatorDubbingSegment` 为左侧行内审校单位，遵循**“最终口播台词与成片烧录目标语字幕一致”**原则，单输入框直接完成改词、AI 缩句与重配。
- **未开启配音（`dubbing: false`）**：复用同一套右侧大画面实时预览与样式抽屉，左侧保持 `SubtitleCue` 编辑，不被配音专属流程阻塞。

---

## 2. 代码基线与真实缺口

### 2.1 当前代码已具备的能力（直接复用，不重复建设）

| 能力 | 当前代码位置 | 现状说明 |
| --- | --- | --- |
| 两栏行内配音审校布局 | `VideoTranslationResultWorkspace.tsx` 中的 `reviewLayout`、`reviewList` | 左侧行内展示原文与目标语台词框，右侧展示自适应大尺寸视频预览 |
| 单段重配并自动采用 | `VideoTranslationResultWorkspace.tsx` 中的 `regenerateSegment` | 调用 `dubbing.generate` 后自动执行 `dubbing.decide(..., true)`，一步生效 |
| 单段 AI 改写缩句与撤销 | `routes.creator-dubbing.ts` 中的 `/:segmentId/rewrite`、`undo-rewrite` | 对照源语自动改写台词并重配，通过 `previousAiTake` 支持一键撤销恢复 |
| 后端分段音频时长拟合 | `apps/daemon/src/creator/krillin/dubbing-segments.ts` | `<= 1.3x` 自动 `ffmpeg atempo` 变速入窗；`> 1.3x` 返回 `dubbing_segment_too_long` |
| 语速倍率计算与三色分级 | `TimelineDubbing.tsx` 中的 `DubbingRatio`、`dubbingRatioTone` | 已按 `<= 1.0` (`normal`)、`<= 1.5` (`warning`)、`> 1.5` (`danger`) 渲染时间轴与行内徽标 |
| 顶部 5 步流水线指示 | `VideoTranslationResultWorkspace.tsx` 中的 `subtitle-workflow-steps` | 已有 `素材 -> 转录 -> 翻译 -> 配音 -> 合成` 进度呈现 |
| 画面与音轨实时预览 | `SubtitleCompositionPreview.tsx`、`subtitlePreviewSelectors` | 支持 `原声 / 配音`、`原文 / 译文 / 双语`、`当前样式 / 已生成成片` 实时切换 |
| 对比时间轴与调时隔离 | `SubtitleTimeline.tsx` 中的 `review`、`compareDubbing`、`subtitleTiming` | 默认展示配音段与波形对比，需改字幕时间时显式切入 `subtitleTiming` 模式 |
| 一步确认合成与前置校验 | `requiresReviewedTakes`、`outputActionDisabled`、`command-dispatcher.ts` | 审校无阻断时点击 `确认合成` 一步直接触发渲染；前后端均校验 `dubbingTakeIds` |
| 共享协作面板 | `CreatorCollaborationPanel.tsx`、`VideoTranslationAgentPanel.tsx` | 负责任务运行进度、取消、恢复与失败诊断，工作台内默认收起按需呼出 |

### 2.2 当前真正存在的产品与工程缺口（本次改造范围）

1. **【P0 正确性缺口】行内修改/AI 改写的口播台词未同步到成片烧录字幕**  
   前端在试听配音时通过 `dubbingPreviewCues()` 将画面预览字幕替换成了 `segment.adopted.text`；但后端 `adapter.ts` 在 `segmentedDubbing === true` 执行 `render-horizontal` / `render-vertical` 时，只用 `timeline-dubbing.wav` 替换了 `dubbed_audio`，而 `cli-runner.ts` 生成 `--subtitle-document`（读取 `target_subtitle.metadata.renderCues ?? metadata.cues`）及传入 CLI 的 `target_subtitle.path` 仍是改词前的旧字幕。这会导致**预览画面显示新台词，最终成片烧录的却是旧字幕**。
2. **【定位效率缺口】长列表中缺少问题筛选、快捷跳转与合成禁用原因定位**  
   当视频有 100+ 个片段时，语速偏快片段（如 `> 1.10x`）、改了台词尚未重配的草稿片段、未决候选分散在长列表中；当 `outputActionDisabled` 生效时，`确认合成` 按钮仅沉默置灰，未告知用户具体卡在哪几段，也无法一键跳过去。
3. **【超长恢复缺口】手改台词超长（`> 1.3x`）报错后无法直接基于草稿触发 AI 缩句**  
   用户手改台词后重配若触发 `dubbing_segment_too_long`，此时 `changed === true` 会禁用行内 AI 改写按钮，且后端 `/:segmentId/rewrite` 的 `rewriteRequest`（`.strict()`）目前不接收前端草稿 `text`，无法针对用户刚输入的超长台词做缩句。
4. **【试听体验缺口】缺少视频画音联动的“单段上下文播放”**  
   行内独立 `<audio>` 仅干听单段 WAV，无法结合画面节奏与前后半秒语境判断衔接；点主播放器又会一路播到底，不会在当前段末尾停住。
5. **【双画幅预览缺口】`videoFormat === 'all'` 时预览被锁死在竖屏，无法在样式抽屉切换横/竖屏**  
   `VideoTranslationWorkspace.tsx` 中 `previewVerticalOutput = videoFormat === 'vertical' || videoFormat === 'all'` 把双画幅模式的 `editorSettings.previewFormat` 固定成了 `'vertical'`，导致双画幅任务在工作台里无法切回横屏检查字幕样式。
6. **【影响透明度缺口】合成更新产物说明与调时重置边界不够直观**  
   合成按钮旁缺少本次将生成的具体产物提示；切入 `subtitleTiming` 改字幕时间时，也缺少对“修改时间窗会导致对应配音段需重新生成”的提醒。

---

## 3. 明确砍掉的过度设计（反复杂度边界）

1. **不新增“四阶段导航栏”和独立的“合成前检查全屏页”**：复用现有 5 步任务进度条，把检查与定位内嵌到列表头部筛选栏和合成按钮旁。
2. **不做“工作台内三栏 + 右侧 Agent 面板”的四栏同屏布局，不新增独立候选配音时间轴轨道**：保持左列表 + 右大视频预览的两栏结构。
3. **不拆分“译文”与“朗读稿”双编辑框**：配音模式下口播台词即成片烧录目标语字幕，避免音画台词不一致及合并段（`cueIndexes.length > 1`）无法反向拆分的问题。
4. **不退回“每次单段重配后必须再点一次采用候选”的两步确认，不把单步`确认合成`改成二次确认弹窗**：保持重配自动采用与 `确认合成` 一步触发（兼容现有测试契约）。
5. **不虚构 `speech_overflow` 状态，不篡改 `dubbingRatioTone` 现有阈值（`1.0 / 1.5`）**：对齐后端 `<= 1.3x` 自动变速、`> 1.3x` 报错拒绝生成的真实规则。
6. **不默认隐藏正常片段，不在单段重配后自动跳走**：默认展示`全部`片段保留上下文，重配后焦点留在原地供试听。
7. **不做多预设卡片实时视频抽帧渲染，不做阻断合成的前端排版测量引擎**。
8. **不为每次改词、采用或调样式递增版本号 `Vn`**：`Vn` 仅在执行 `run-stage` / `commit-version` 时递增。

---

## 4. 收敛后的单工作台布局与信息架构

沿用并增强 `reviewLayout`（`data-review-layout="true"`）的两栏 + 底栏结构：

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ 顶栏：返回 | 项目与版本 Vn | 5 步流水线状态 | 下载菜单 | AI 助手开关 | 合成操作区 │
├───────────────────────────────────┬─────────────────────────────────────┤
│ 左侧：片段审校列表（约 35%–42% 宽） │ 右侧：同步视频预览区（自适应剩余宽度） │
│                                   │                                     │
│ [全部 118] [待处理 2] [语速偏快 5]  │ 顶栏：音轨(原声/配音) | 字幕(原/译/双) │
│ [↑ 上一处] [↓ 下一处]   [🔍 查找]   │       [横屏/竖屏预览] | [字幕样式] [⋯] │
│ ───────────────────────────────── │ ─────────────────────────────────── │
│ 01  00:00–00:03  [1.02x] [🎧][✨][↻]│                                     │
│ 原文：You're watching study...     │      真实视频画面 + 实时字幕渲染      │
│ 台词：[你在看学习相关的视频...    ] │      （展开设置时右侧滑出设置抽屉）    │
│ ───────────────────────────────── │                                     │
│ 02  00:03–00:04  [1.24x] [🎧][✨][↻]│ ─────────────────────────────────── │
│ ...                               │ 底栏：当前样式 / 已生成成片 | 播放本段 │
├───────────────────────────────────┴─────────────────────────────────────┤
│ 底部：紧凑对比时间轴（原声波形 + 配音段色块 / 显式切换“调整字幕时序”）        │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 5. 配音段状态模型与行内审校交互

### 5.1 基于现有协议派生的轻量分类

直接基于 `CreatorDubbingSegment` 与前端 `dialogueDrafts` 实时派生，不扩充冗余持久化状态字段：

1. **阻断合成项（`待处理`，存在时禁用`确认合成`并给出定位入口）**：
   - `missing_take`：`!segment.adopted`（缺少已采用配音）；
   - `draft_unapplied`：`row.text !== row.baseline`（台词草稿已修改但尚未重新生成配音）；
   - `candidate_pending`：`Boolean(segment.candidate)`（存在未决候选配音）。
2. **听感关注项（`语速偏快`，不阻断合成）**：
   - 保持 `TimelineDubbing.tsx` 中 `dubbingRatioTone(ratio)` 现有的视觉着色阈值不变（`<= 1.0` 为 `normal`，`1.0 < ratio <= 1.5` 为 `warning`，`> 1.5` 为 `danger`），确保时间轴与行内徽标行为及现有测试完全兼容。
   - 列表筛选中的**`语速偏快`**聚合 `ratio !== undefined && ratio > 1.10` 的片段（与后端配音优化的 `1.10x` 自然度目标对齐）。用户抽听后若觉得自然，无需清零即可直接合成。

### 5.2 列表筛选、跳转与查找联动边界

在左侧 `片段编辑` 标题栏下方增加紧凑筛选导航（仅在 `inlineDubbing` 时显示）：

- **筛选芯片**：`全部 (N)`（**默认选中**）、`待处理 (B)`、`语速偏快 (W)`。
- **固定原始段号**：筛选视图下每行继续显示其在全片 `reviewRows` 中的**原始段号**（如 `27`），绝不按过滤后子集重新编号为 `01`。
- **上下跳转**：`上一处待关注` / `下一处待关注`（按 `待处理` 优先、其次 `语速偏快` 顺序循环定位并同步 `seekSubtitle`）；单段重配或 AI 改写完成后**焦点保持在当前段**，不自动跳走。
- **与查找替换/时间轴的安全联动**：当用户通过 `SubtitleFindReplace`（`onLocate`）或点击底部 `SubtitleTimeline` 选中某个当前被筛选隐藏的片段时，**自动将筛选重置回 `全部`** 后再滚动聚焦目标行，防止出现 DOM 未挂载无法定位的问题。

### 5.3 手改台词超长（`dubbing_segment_too_long`）一键 AI 缩句重配

为解决用户手改草稿超长（`> 1.3x`）报错后无法直接用 AI 缩句的问题，做最小向后兼容扩展：

- **后端（`routes.creator-dubbing.ts` & `dubbing-rewrite.ts`）**：
  - `rewriteRequest` 增加可选字段 `text: z.string().trim().min(1).max(5000).optional()`。
  - 未传 `text` 时保持现有行为不变（基于 `segment.adopted.text` 改写，兼容所有存量调用与测试）；
  - 传入 `text` 时，将该草稿作为 `currentText` 传入 `rewriteDubbingDialogue`，并显式开启缩句提示（视同超出时间窗需缩短表达），生成新音频后自动采用为 `adopted`（若原本已有 `adopted`，仍将其存入 `previousAiTake` 支持一键 `undoRewrite`；若原本无 `adopted`，允许省略 `takeId` 直接生成并采用）。
- **前端（`creator-service.ts` & `VideoTranslationResultWorkspace.tsx`）**：
  - `dubbing.rewrite` 支持传入可选 `text`；
  - 当单段重配返回 `dubbing_segment_too_long` 且 `service.rewrite` 可用时，在行内错误条旁直接提供**`AI 改写并配音`**按钮，携带当前输入框草稿 `text.trim()` 一键完成缩句与配音。

### 5.4 视频画音联动的“播放当前段上下文”

在右侧视频预览控制区提供**`播放当前段`**（及可选循环）按钮：

- **启动条件**：视频源可用（`Boolean(activeSubtitleVideo?.src)`）且存在选中配音段。点击时若处于“已生成成片”预览则自动切回“当前样式”实时预览（`setGeneratedPreviewId(null)`）；若整轨配音 `Boolean(voicePreviewSrc)` 已就绪则自动切到“配音”音轨，若因仍有缺失段尚未拼出整轨则仅用原声播放视频区间，绝不在缺段时请求 `/track` 触发 409 错误。
- **区间控制与退出机制**：
  - 使用 `segmentPlaybackRangeRef` 记录播放窗口 `[max(0, startMs / 1000 - 0.4), min(duration, endMs / 1000 + 0.6)]`，跳至窗口起点开始播放；
  - 播放期间通过 `requestAnimationFrame`（配合 `onTimeUpdate` 兜底）精确检测到达窗口终点后自动暂停（开启循环时跳回窗口起点）；
  - 一旦用户手动拖动视频/时间轴进度条到窗口外、切换选中片段或点击播放器原生播放控件继续播放，立即清除 `segmentPlaybackRangeRef`，确保不干扰正常全片播放。

---

## 6. 口播台词与烧录字幕一致性方案（P0 关键修复）

### 6.1 为什么不能在渲染阶段新建独立 ID 的 `target_subtitle` 产物

经核查后端契约，存在三个硬约束：

1. **CLI 实际烧录源**：`cli-runner.ts` 在 `render-horizontal` 和 `render-vertical`（当 `dubbed === true` 时两者均读取 `target_subtitle`）中，优先从 `stage.inputArtifacts` 里 `target_subtitle` 的 `metadata.renderCues ?? metadata.cues` 生成 `subtitle-document.json`（`--subtitle-document`），并与 `source_subtitle` 的 `originals[index]` **按 cue 数组下标一一配对**双语原文。
2. **Stage 输出门禁**：`adapter.ts` 的 `expectedOutputKinds('render-horizontal' | 'render-vertical')` 仅允许输出视频产物，渲染 Stage 不能产出新的 `target_subtitle` 产物。
3. **版本配音段绑定契约**：`dubbing-segments.ts` 的 `dubbingSubtitle(job, version)` 与前端的 `reviewedDubbingAudio` 均依赖 `dubbed_audio.metadata.dubbingSubtitleId === target_subtitle.id` 来读取初始 `dubbingSegments`（含合并段 `cueIndexes` 与稳定 `segment.id`）。若新结果版本替换了 `target_subtitle.id`，新版本会立即丢失所有分段配音 `takes.json` 映射。

### 6.2 零副作用的精确同步实现（`adapter.ts` 渲染输入注入）

在 `apps/daemon/src/creator/krillin/adapter.ts` 处理 `if (stage.stageRun.progress.segmentedDubbing === true)`（组装 `timeline-dubbing.wav` 的同一位置）同步构造本次渲染专用的烧录字幕输入：

1. 读取当前版本 `target_subtitle`（`artifact`）的原始 cues（通过 `validateSrtFile(path, { allowOverlaps: true })` 及 `artifact.metadata.cues / renderCues`）。
2. 采用与前端 `dubbingPreviewCues()` **完全同构的逐 cue 映射规则**：
   - 遍历原始 `target_subtitle` 的每一条 cue（保留原有的 cue 数量、编号与起止时间不变）；
   - 通过 `segment.cueIndexes?.includes(cue.index)`（或毫秒时间窗匹配）找到对应的 `segment`，用 `segment.adopted!.text.trim()` 替换该 cue 的目标语 `text`（对于 `cueIndexes: [67, 68]` 的合并段，第 67、68 条原字幕的时间窗连续展示同一句合并口播，与 KrillinAI 原生 `dubbing_plan` 写回规则及前端 `dubbingPreviewCues` 完全一致）。
3. 将替换后的 cues 写出到 `join(stage.workdir, 'timeline-dubbing.srt')`，并在构造 `stage.inputArtifacts` 时，将本次渲染 Stage 的 `target_subtitle` 输入项替换为：
   - `path`: `timeline-dubbing.srt`
   - `metadata`: 更新 `cues`（若原 metadata 含 `renderCues` 则同步更新其目标语文本）
4. **收益验证**：
   - `cli-runner.ts` 生成的 `--subtitle-document` 与 CLI 接收的 SRT 在横屏、竖屏配音渲染中 100% 烧录最新口播台词；
   - 原 cue 数量与顺序未变，开启双语时 `originals[index]` 源语逐条配对 100% 准确无错位；
   - 不改动持久化 `target_subtitle.id`，不违反 `KrillinStageContract`，合成出 `V2` 后继续在工作台微调配音合成 `V3` 时，所有配音段与历史 Take 关联 100% 保持完好；
   - 同时在前端字幕下载菜单（`subtitleDownloads` / `subtitleExportMenu`）中，当存在已采用的审校配音段且台词与原译文不同时，额外提供**`配音台词 SRT`**导出项（按已采用台词生成下载），既保留原`译文 SRT`，又满足导出最新口播字幕的需求。

---

## 7. 字幕样式抽屉与双画幅预览联动

不将字幕样式拆成独立阶段页，直接在现有 `reviewLayout` 右侧预览区与“字幕样式”抽屉上做精准打通：

1. **修复双画幅（`videoFormat === 'all'`）无法切换横/竖屏预览的问题**：
   - 在 `VideoTranslationWorkspace.tsx` 增加预览画幅选择状态（如 `selectedPreviewFormat: 'horizontal' | 'vertical'`）：当 `videoFormat === 'horizontal'` 或 `'vertical'` 单画幅时直接跟随 `videoFormat`；当 `videoFormat === 'all'` 时默认 `'horizontal'` 并允许用户在 `'horizontal'` 与 `'vertical'` 之间自由切换。
   - **关键隔离约束**：画幅预览切换仅通过 `editorSettings.previewFormat`（及新增的 `editorSettings.onPreviewFormatChange`）改变右侧播放器画幅比例、`SubtitleCompositionPreview` 渲染变体及“已生成成片”对比目标视频（`requestedVideo` 按当前预览画幅匹配），**绝不修改左侧的 `selectedSubtitleVariant`（保持 `'horizontal'`）**，确保切换到竖屏预览时左侧的 `reviewSegments` 配音段列表不会消失。
   - 在视频预览区顶栏及“字幕样式”抽屉顶部同步展示 `横屏 16:9 / 竖屏 9:16` 切换控件（仅当 `videoFormat === 'all'` 时显示）。
2. **保留轻量预设与实时主画面联动**：
   - 预设卡片保持现有的 `SubtitlePresetThumbnail` 轻量缩略图，点击即在左侧主播放器实时渲染；
   - 保持明确说明：`样式用于视频预览和合成的视频；SRT 文件仅包含字幕文本与时间。`

---

## 8. 可解释的合成门禁、更新提示与调时边界

### 8.1 合成阻断原因提示与一键定位（不破坏一步确认合成）

在 `VideoTranslationResultWorkspace.tsx` 的合成操作区：

- **无阻断项时**：保持现有点击 `确认合成`（`Confirm composition`）**一步直接触发 `onRender(takeIds)`** 的交互，不增加多余的二次确认点击。
- **存在阻断项导致按钮禁用时**（`requiresReviewedTakes && !enablingDubbing`）：
  - 若音轨正在后台组装加载（`timelineDubbing.loading || (adoptedTrackKey && loadedTrackKey !== adoptedTrackKey)`）：显示轻量状态 `正在准备配音音轨…`；
  - 若存在未完成片段（按优先级检查：缺少配音 `!segment.adopted` -> 未决候选 `segment.candidate` -> 台词草稿未更新配音 `row.text !== row.baseline`）：旁侧显示明确原因（如 `2 段台词修改未更新配音`）及可点击的**`定位`**按钮，点击后自动将筛选切回 `全部`、选中并滚动到第一处阻断片段。

### 8.2 具体产物更新说明

- 在工作台合成按钮旁 / 设置抽屉头部（`outputActionDetail`），将原本仅在复用旧配音时才显示的副标题扩展为清晰的目标产物说明，例如：
  - `确认合成`（双画幅 + 配音）：`将生成：横屏成片、竖屏成片（使用当前配音与样式）`
  - `确认合成`（单画幅）：`将生成：横屏成片（使用当前配音与样式）`
- 当用户修改了源/目标语言或翻译模型触发 `plannedStage === 'subtitle'` 进入现有的 `regenerationPending` 二次确认条时，明确列出将被新版本重新生成的上游产物并提示历史版本保留。

### 8.3 时间轴调时（`subtitleTiming`）与配音段的边界提示

- 继续保持“片段配音审校（`inlineDubbing`）”与“字幕时间轴调时（`subtitleTiming`）”互斥切换。
- 当当前版本已有已采用配音（`reviewed || timelineDubbing.segments.some(s => s.adopted)`）且用户点击时间轴“调整字幕时序”进入 `subtitleTiming` 模式时，在时间轴工具栏展示明确提示：
  > `调整字幕时间窗或拆分/合并字幕后，变更片段的配音需要重新生成。`

---

## 9. 实施顺序与验证策略

### Step 1：后端烧录字幕与口播同步 + 前端可定位合成门禁（P0）

1. 在 `apps/daemon/src/creator/krillin/adapter.ts` 的 `segmentedDubbing` 分支实现 `timeline-dubbing.srt` 及 `target_subtitle` 输入 `metadata.cues / renderCues` 的同构映射注入；前端字幕导出菜单支持在口播台词有变更时导出`配音台词 SRT`。
2. 在 `VideoTranslationResultWorkspace.tsx` 为禁用态合成按钮增加阻断原因说明与一键定位第一处待处理片段按钮。
3. **验证**：
   - 先在 `apps/daemon` 编写回归测试：模拟单段重配/AI 改写及合并段（`cueIndexes: [1, 2]`）后执行 `segmentedDubbing` 的 `render-horizontal` / `render-vertical`，断言传给 CLI 的 `--subtitle-document` 与 SRT 内容为最新 `adopted.text`，且新版本 `dubbingSubtitle(job, newVersion)` 仍能完整读取配音段与 `takes.json`。确认未修复前失败、修复后通过。
   - 在 `VideoTranslationResultWorkspace.test.tsx` 增加阻断原因展示、一键定位及无阻断时一步点击 `Confirm composition` 的测试。

### Step 2：行内配音审校效率增强（筛选跳转 + 超长一键 AI 缩句 + 片段上下文播放）（P1）

1. 左侧列表头部增加 `全部 / 待处理 / 语速偏快` 筛选芯片（固定原始段号、查找/时间轴跨筛选定位自动回退`全部`）与 `上一处 / 下一处` 跳转。
2. 扩展 `routes.creator-dubbing.ts` 的 `/:segmentId/rewrite` 支持可选草稿 `text`，前端在 `dubbing_segment_too_long` 错误条中提供一键 `AI 改写并配音`。
3. 视频预览区增加 `播放当前段`（`start - 0.4s` 至 `end + 0.6s` 画音联动播放与自动暂停）。
4. **验证**：
   - `routes.creator-dubbing` 路由测试覆盖传入草稿 `text` 的 AI 缩句重配与未传 `text` 的向后兼容；
   - `VideoTranslationResultWorkspace.test.tsx` 覆盖筛选计数、原始段号保持、重配后焦点留在原地、查找自动切回`全部`、超长报错触发 AI 改写；
   - 执行 `@opencreator/daemon` 与 `@opencreator/web` 的 targeted tests 及 `typecheck`。

### Step 3：双画幅样式预览切换 + 产物更新说明与调时提示（P1）

1. 在 `VideoTranslationWorkspace.tsx` 解锁 `videoFormat === 'all'` 下的 `previewFormat` 横/竖屏自由切换，并在预览顶栏与样式抽屉顶部透出切换入口（保持左侧 `selectedSubtitleVariant` 为 `'horizontal'` 不中断配音列表）。
2. 完善 `outputActionDetail` 具体目标产物提示及 `subtitleTiming` 模式下的配音重置提示。
3. **验证**：
   - 补充双画幅模式下切换横/竖屏预览时左侧配音段列表不丢失、成片对比视频跟随当前画幅、多语言文案（`l(...)`）完整性的单元测试；
   - 在本地 `127.0.0.1:19861` 开发服务上进行真实样片浏览器交互检查。

---

## 10. 验收清单

- [ ] 单段改词重配或 AI 改写（含合并段）后合成横屏/竖屏视频，`--subtitle-document` 烧录进成片的字幕与实际口播音频、前端实时预览完全一致，且新版本不丢失分段配音映射。
- [ ] 当口播台词与原译文不同时，支持下载与口播一致的`配音台词 SRT`，同时保留原`译文 SRT`。
- [ ] 默认进入工作台展示**全部片段**，筛选时保持原始段号不变，查找替换或时间轴定位被隐藏片段时自动切回`全部`。
- [ ] 单段重配报 `dubbing_segment_too_long` 时，可直接基于当前草稿台词一键触发`AI 改写并配音`。
- [ ] 存在缺失配音、未决候选或未重配草稿时，合成区明确展示原因并支持一键滚动定位；无阻断时点击`确认合成`一步直接开始合成。
- [ ] 支持结合视频画面播放当前配音段（含前后短暂缓冲并自动暂停），手动跳出区间后不干扰正常全片播放。
- [ ] 双画幅（`videoFormat === 'all'`）任务可在预览顶栏与样式抽屉直接切换横屏/竖屏预览，且切换竖屏预览不会导致左侧配音段列表消失。
- [ ] 所有新增用户可见文案均走现有本地化机制 `l(...)`，无硬编码中文，纯 UI 状态不写入 `CreatorCollaborationPanel` 的 Activity。
