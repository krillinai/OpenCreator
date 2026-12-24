---
name: oc-deploy
description: 从 master 为 OpenCreator 发布用户指定的新 tag，或修正已有 GitHub Release 的英文更新说明。用于“从 master 打新 tag”“发布指定版本”“修正 Release 更新说明”或明确调用 oc-deploy；不自动选择版本，也不为普通打包、验证或诊断请求创建 tag。
---

# OpenCreator Deploy

交付动作是从 `master` 创建用户指定版本的新 tag，并携带真实、可读的英文功能更新说明。遵守仓库根目录 `AGENTS.md`，尤其是 Desktop 打包和 Web/Desktop 一致性门禁。用户已明确要求发布只负责安装包生成：发布流程不运行测试，不等待普通 CI，不以本机或 GitHub E2E 作为发布前置条件。保留构建、签名、公证、Web 资源一致性、附件完整性及来源校验；不把这些检查表述为功能测试通过。

**发布语言门禁**：版本说明文件、annotated tag 完整注释、GitHub Release 标题与完整正文必须使用英文，包括功能条目和下载说明；不能只有标题为英文。这些是对外发布材料，优先适用英文要求，不受项目内部文档用中文的约定影响。复用已有说明前也必须审读并运行 `node apps/desktop/scripts/verify-release-notes.mjs <说明文件>`；空说明、仅标题、中文或中英混排必须先修正，不能因为文件已提交或 tag 已存在而跳过检查。语言校验通过后仍须逐条审读英文内容。

## 必填输入与 tag 契约

- **版本由人指定**：用户必须明确给出版本号。缺少版本时先询问并停止发布动作；不得自动递增、根据已有 tag 猜测，或把 `package.json` 的现有版本当成用户已指定的版本。tag 按仓库约定为 `v<version>`。
- **只从 master 打 tag**：刷新远端后以 `origin/master` 的精确 commit 为发布目标，不能使用当前功能分支的 HEAD 或未合并改动。创建前再次确认该 commit 仍是已确认的 master 目标。
- **必须是新 tag**：同时检查本地和远端不存在同名 tag；已存在则停止，让用户指定新版本。禁止覆盖、移动、删除后重建或强制推送旧 tag。
- **必须有英文功能更新说明**：依据上一个正式发布版本到目标 master commit 的实际变化，准备 `apps/desktop/release-notes/<tag>.md`。说明以英文描述用户可见的新功能、改进和修复，不能只有版本标题、下载说明、提交列表或未经证实的功能。
- **说明与发布绑定**：说明文件必须进入目标 master commit；使用 annotated tag，把同一份英文说明写入 tag 注释，并确认 GitHub Release 正文包含这些说明。禁止 lightweight tag、仅版本号的 tag message 或仅依赖自动生成的更新日志。
- **沿用发布授权**：用户已明确指定版本并要求创建 tag 或发布，即授权完成该版本所需的准备、修复、验证和发布。展示最终 master commit 和完整英文说明；在该目标范围内直接执行，不逐轮询问候选重试、修复后 SHA 或最终发布确认。只有缺少必要输入、目标发生实质变化或将覆盖既有 tag 时才需停止。

## 先选择模式

- **notes**：用户明确要求修正已有 Release 说明时使用。先更正线上正文，再同步版本说明源文件和修补门禁；这项授权已经包含更新指定 Release 正文，无需再次确认。只改说明不要求重新构建候选包、创建 tag 或重跑发布 workflow。按运行手册的 Notes 章节备份、编辑并回读验证。
- **diagnose**：用户问为什么失败时，只读取现有本地输出和已存在的 GitHub 日志。先给出失败阶段、原始错误和根因；未经要求不得触发新构建。
- **preflight**：在当前提交上执行本地候选包验证，不产生 GitHub 外部变更。
- **candidate**：用户明确要求远端验证时，从 `master` 对精确提交手动触发一次 `desktop-release.yml`。不得创建、移动或复用 tag，不得发布 Release。
- **release**：本 skill 的正式交付流程。仅当用户明确要求正式发布或创建 tag，且已给出版本时使用；从 master 创建新 annotated tag。完整候选安装包和发布附件未准备齐全前不得创建或推送 tag。

执行任何模式前先读取 [references/runbook.md](references/runbook.md) 中对应章节。涉及失败时同时读取“故障分类”。

## 强制门禁

1. 先记录分支、HEAD、dirty 状态、远端同步状态和目标平台。不得把用户已有改动带入提交或发布，也不得自动合并功能分支。已有指定版本的发布授权包含必要的版本号、英文说明及发布故障修复提交；仅处理相关文件，并确保它们已进入 master。
2. 发布只负责安装包生成与发布，不运行单元测试、类型检查或 packaged App E2E，也不要求 master CI 成功。构建和包完整性校验仍须完成；测试属于独立的开发 CI。
3. Desktop 打包必须重建当前 `apps/web`，并通过包校验器确认 App 内 Web 资源与本次构建一致。不得手工替换 App 内资源或复用来源不明的 `dist`。
4. 候选打包前确认 workflow 的 `publish` 只允许 tag ref 或明确的 `target=publish` 提升，`target=all` 不得发布 Release。
5. GitHub 下载和 `gh` 命令设置 `HTTP_PROXY` 与 `HTTPS_PROXY` 为 `http://127.0.0.1:7897`，并先用 `gh auth status` 确认认证身份。GitHub 保存的签名 secrets 会跨 workflow 运行持续存在，不要要求重复上传。
6. package、签名、公证或上传失败时，立即取消仍在运行的付费 sibling jobs，读取已有日志和 artifacts；不得为了拿日志直接 rerun。优先复用构建输入一致的成功平台附件，只补打缺失平台。不要为发布触发普通 CI 或测试，也不重复请求许可。
7. candidate 只能通过 `workflow_dispatch` 从 `master` 运行。正式发布候选必须选择 `target=all`；结束后确认候选身份凭据和全部 artifacts 已生成、`publish` skipped，并确认 tag 和 Release 均未变化。单平台 candidate 只用于诊断，不能提升为 Release。
8. release 通常只对已经通过上述门禁和完整 candidate 的精确 commit 创建 tag。候选之后若只有 workflow、Release 附件整理、对应测试或发布文档变化，可由 tag workflow 通过祖先关系和应用构建输入 SHA-256 复用不可变 artifacts；任何 App、Runtime、依赖或打包输入变化都必须重新通过完整 candidate。tag workflow 不得重新执行付费打包。

## 完成标准

notes 模式只报告 Release URL、英文正文回读结果、说明源文件和门禁修复、实际执行的定向验证；不套用以下新版本发布交付清单。

报告精确 master commit、打包平台、包完整性校验、candidate run URL、各 job 结果、候选身份凭据及 artifacts。明确本次不运行功能测试，不作功能测试通过的声明。本机验证仅在实际执行时报告；仅 GitHub 验证时提供对应 run 证据。candidate 明确说明未创建 tag/Release；release 同时列出用户指定的版本、新 annotated tag、英文说明文件、tag 注释核验、Release 正文核验、被提升的 candidate run 和发布附件。区分仅本地创建、已推送 tag 与 Release 已发布，不能混报。任何未执行门禁都必须说明原因和残余风险，不得声称可发布。
