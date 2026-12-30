---
name: oc-pr
description: 评估和处理 OpenCreator GitHub PR，先审查实际功能与风险，英文 review/comment 须先展示草稿并经用户确认后提交，再将满足门禁的 PR 合并到 master。用于查看、评审或处理 https://github.com/krillinai/OpenCreator/pulls；不用于创建 tag 或发布。
---

# OpenCreator PR

处理 `https://github.com/krillinai/OpenCreator/pulls` 的实时开放 PR。遵守根目录 `AGENTS.md`，以 `master` 为唯一集成目标；PR 的 GitHub base 可以是 `master` 或旧的 `develop`，不因 base 是 `develop` 单独拒绝功能正确的 PR。

## 先确定授权模式

- 用户说“查看、评估、review”时只读：不得提交 GitHub review、修改 PR、合并或推送。
- 用户说“处理 PR、反馈并合并、合并可用 PR”时可开展评审和本地集成准备，并按现有验证交接门禁把满足条件的 PR 合并到 `master`；不自动授权提交 GitHub review/comment。
- 不把处理 PR 的授权扩展为强制管理员合并、创建 tag 或发布。

### GitHub 反馈提交确认

- 任何 GitHub review、普通 PR comment 或逐行评论，包括 `APPROVE`、`COMMENT`、`REQUEST_CHANGES` 和冲突反馈，都必须先在当前对话展示 PR 编号、head SHA、拟提交类型及完整英文草稿，然后暂停等待用户明确确认。禁止先提交再汇报。
- “处理 PR”“继续处理”“反馈并合并”等笼统任务授权不视为确认某条反馈。用户确认只覆盖已展示的指定 PR、提交类型和正文；多个 PR 不得共用未明确涵盖它们的确认。
- 提交前重新核对 PR head SHA；head、提交类型或正文有实质变化时，必须展示更新后的草稿并重新确认。用户尚未确认、拒绝或仅要求修改草稿时，不得通过 `gh pr review`、`gh pr comment`、GitHub API 或其他工具发送反馈。
- 反馈提交确认与 `$oc-verify`/push 确认相互独立：确认验证或合并不自动授权发送反馈，确认反馈也不自动授权验证、合并或推送。

## 获取事实

1. 使用 GitHub API/`gh pr list` 获取当前开放 PR；不得用本地陈旧 `refs/pr/*` 代替页面状态。
2. 对每个 PR 读取 base/head、提交、文件、描述、checks、reviews、mergeability 和已有讨论。
3. 网络慢时可设置 `HTTP_PROXY`、`HTTPS_PROXY` 为 `http://127.0.0.1:7897`；先确认 `gh auth status`。
4. base 与 `master` 不同时，以 `master` 的最新提交检查实际集成范围与冲突；不得只依据 GitHub 针对原 base 的 mergeability 判定可合入，也不要求作者仅为切换 base 而 retarget。
5. 对比 `origin/master..PR head` 的提交和合并后的文件差异，确认不会顺带引入无关历史或改动；若不能隔离本 PR，不得直接合并整个 head。

## 评审顺序

先解释 PR 为用户增加或改变什么功能，再检查实现。不要只根据 CI 颜色或文件数量判断。

执行评审前读取 [references/review-checklist.md](references/review-checklist.md)。重点确认业务正确性、失败/取消/重试、数据与历史版本、凭据隐私、协议边界、Web/Desktop 一致性和 Creator Panel 架构。

测试证据按风险选择：先运行最接近的定向测试和受影响包 typecheck；只有共享层或真实交互无法局部覆盖时扩大。不要为评审普通 PR 自动运行 Desktop 打包。

## 决策

- `APPROVE`：功能正确、边界合理、必要验证通过、无阻断问题。
- `COMMENT`：有非阻断建议，不影响合入。
- `REQUEST_CHANGES`：存在可复现功能错误、安全/数据风险、架构违规或必要验证缺口。
- `BLOCKED_BY_CONFLICTS`：与最新 `master` 冲突，必须更新分支并重新验证。

不能合入时，按 reference 中的格式生成具体英文 review 草稿：说明当前行为、用户影响、证据和期望修复。展示草稿后按“GitHub 反馈提交确认”暂停等待确认，不得因 draft、冲突、CI 失败或阻断问题而跳过确认。不要只写 “tests missing” 或泛泛的风险。

## 合并到 master

处理模式下，先验证合并结果，再修改远端 `master`。只有以下条件全部满足才推送：

1. PR 非 draft；base 是 `develop` 的旧 PR 也可按实际改动集成到 `master`。
2. 没有未解决的阻断 review；base 是 `master` 时还须 GitHub 报告 mergeable，其他 base 以本地针对最新 `origin/master` 的合并结果为准。
3. required checks 通过；无 checks 的高风险改动不得直接合并。
4. 功能评审没有阻断问题，必要的定向验证通过。
5. 合并前重新获取 `origin/master`，避免基于过期状态判断。
6. PR 与最新 `origin/master` 形成的独立 merge commit 已通过 `$oc-verify` L1；多个重叠 PR 或共享层改动使用 L2。

### 本地合并和验证

1. 要求当前 Git 已跟踪文件没有未提交修改；不得把用户已有修改带入 PR merge commit。获取最新 `origin/master`，记录 base SHA 和 PR head SHA。
2. 从精确的 `origin/master` 创建仅供本次 PR 使用的本地集成分支，例如 `review/pr-<number>-merge`。不创建 worktree，也不并行处理其他 PR。
3. 确认 PR head 不携带无关提交后，使用 `git merge --no-ff <pr-head>` 创建一个只包含该 PR 的独立 merge commit，提交信息标明 PR 编号和来源分支。发生冲突时执行 `git merge --abort`，切回原工作分支，将本地评审结论记为 `BLOCKED_BY_CONFLICTS`，并拟定要求提交者更新分支的英文反馈，展示草稿并等待用户确认后才能提交。除非用户明确授权代为解决，否则不得在维护者分支解决冲突。
4. 创建 merge commit 后完成本轮 `$oc-pr`，不得自动调用 `$oc-verify`。向用户报告 PR 功能、评审结论、base SHA、PR head SHA、merge commit，以及建议的验证级别和预计范围，然后暂停等待确认。

### 显式验证交接

交接提示必须明确说明下一步会做什么，例如：

```text
PR #<number> 已完成评审并生成基于 origin/master 的本地 merge commit <sha>，尚未更新 master。
建议继续执行 $oc-verify L1（或 L2），预计验证：<测试范围>。
验证通过后将 fast-forward 并 push master；失败则保持远端不变。是否继续？
```

只有用户明确确认后，才读取并执行 `$oc-verify`，以记录的 `origin/master` SHA 为验证基线。确认同时授权完成提示中已明确写出的后续动作：验证通过后继续 fast-forward 和 push `master`；如果提示没有说明 push，则验证后必须再次询问，不得自行推送。

验证失败或仅得到 `PARTIALLY_VERIFIED` 时切回原工作分支，不得 fast-forward、push 或改写远端；保留失败集成分支供诊断，是否删除由后续明确操作决定。只有 `VERIFIED` 或适用于该精确 merge commit 的 `VERIFIED_BY_CI` 才能继续合并；L3 的 `MASTER_SOURCE_READY` 不属于普通 PR 必需条件。

验证通过后再次 fetch，并确认 `origin/master` 仍是记录的 base SHA。若已前进，当前 merge commit 失效：切回原工作分支，从新的 `origin/master` 重新创建独立集成分支、merge commit 并验证，不得直接 rebase 后复用旧结果。

base 未变化时，切回本地 `master`，确保它可以 `--ff-only` 到已验证 merge commit，然后 push `master`。不得调用会重新生成另一个 merge/squash commit 的 GitHub 合并方式；远端必须收到本机已经验证的精确 commit。push 后确认 `origin/master`、本地 `master` 和已验证 commit 完全一致，并检查 GitHub PR 状态；若 base 仍是 `develop` 且 PR 未自动关闭，如实报告，不得虚称已在 GitHub 标记 merged 或擅自关闭 PR。

多个 PR 必须逐个处理：每个 PR 一个 `--no-ff` merge commit，每次验证通过并 push 后刷新 `origin/master`，再处理下一个。不要在一个提交里混合多个 PR；后续 PR 出现回归时通过 revert 对应 merge commit 恢复，不对共享 `master` reset 或 force push。

## 交付

逐个列出功能、关键发现、拟定的 GitHub 决策、反馈确认/提交状态、merge commit 和合并后验证。未确认的反馈必须标明“草稿，尚未提交”；未执行的真实 Provider、跨平台或 Packaged App 验证必须明确说明。
