# OpenCreator Desktop 发布运行手册

当前用户约定：发布只负责安装包生成与发布，不运行测试，也不等待普通 CI。保留签名、公证、源码来源、Web 资源一致性和附件完整性校验。下文历史的测试、E2E 和 CI 前置门禁不适用于此发布口径；仅用户另行明确要求测试时才执行。优先用 `reuse_run_id` 复用同源码输入的成功平台附件，只补打缺失平台。

## 环境与基线

在仓库根目录先检查 `git status --short --branch`、`git rev-parse HEAD`、`origin/master` 和 `gh auth status --hostname github.com`。所有 `git fetch`、GitHub 下载和 `gh` 命令设置：

```bash
HTTP_PROXY=http://127.0.0.1:7897
HTTPS_PROXY=http://127.0.0.1:7897
```

在实际执行验证的环境检查 Node、pnpm 和 `runtime/krillinai/go.mod` 要求的 Go 版本。用户要求仅在 GitHub 执行时，不运行本机构建、测试或 App E2E，也不要求补跑本机 preflight。使用本机时运行 `command -v go` 和 `go version`，确认系统 Go 满足要求；不得把未经验证的 `.tools/go-*` 放在 PATH 前面。整个 `.codex/` 目录（包括项目级 Skills）和 `.tools/` 只保留在本地，不得提交；不得用强制添加绕过忽略规则。

## Diagnose：只读诊断

先定位现有 run，不启动新 run：

```bash
gh run list --repo krillinai/OpenCreator --workflow desktop-release.yml --limit 10
gh run view <run-id> --repo krillinai/OpenCreator --json url,headSha,event,status,conclusion,jobs
gh run view <run-id> --repo krillinai/OpenCreator --log-failed
```

判断失败属于编译、测试、资源准备、签名、公证、包校验、实际 App E2E、artifact 上传还是 publish。引用首个决定性错误，不把后续连锁错误当根因。日志不完整时下载该 run 已有 diagnostics artifact，不用 rerun 获取诊断。

## Notes：修正已有 Release 说明

用户明确要求修正指定 Release 正文时，该请求已授权正文编辑，不再索要新版本或新 tag 的发布确认。

1. 读取并备份 `gh release view "$TAG" --repo krillinai/OpenCreator --json tagName,name,body,url,isDraft,isPrerelease,publishedAt,targetCommitish,assets`。保留现有英文下载链接、附件和安装信息，只翻译需要修正的内容。
2. 将完整英文正文写入临时 Markdown 文件；审读所有标题与条目，运行 `node apps/desktop/scripts/verify-release-notes.mjs <完整正文文件>`。用 `gh release edit "$TAG" --repo krillinai/OpenCreator --notes-file <完整正文文件>` 更新线上正文。避免把 Markdown 正文插入 shell 命令字符串。
3. 重新读取 GitHub Release，比较正文与准备文件完全一致，并运行相同校验器检查回读正文。对比编辑前后的其他元数据和附件列表，确认没有额外变化。
4. 同步 `apps/desktop/release-notes/<tag>.md` 的英文功能段落，防止后续生成正文时再次覆盖。已有 tag 及其历史提交保持不动；不要为修正文案触发构建、重发版本或改写 tag。

排查语言遗漏时检查三个落点：源说明、tag 注释、最终正文。仅在 Skill 写“必须英文”不构成自动门禁；确认 `verify-desktop-release-tag.mjs` 在 tag 校验时读取说明，`release-assets.mjs` 在写校验和、更新元数据和生成正文前调用语言校验器，缺失说明必须失败。涉及脚本修复时只运行对应定向测试。

## Preflight：本地候选包

仅在用户未要求 GitHub-only 验证时使用本节。先按改动影响运行定向测试。发布门禁包括实际 App 打包和完整 packaged App E2E，也可由 GitHub 完整候选执行。macOS arm64 本机示例：

```bash
command -v go
go version

PATH="/usr/local/bin:$PATH" \
HTTP_PROXY=http://127.0.0.1:7897 HTTPS_PROXY=http://127.0.0.1:7897 \
OPENCREATOR_DESKTOP_TARGET_PLATFORM=darwin OPENCREATOR_DESKTOP_TARGET_ARCH=arm64 \
pnpm desktop:package

PATH="/usr/local/bin:$PATH" \
HTTP_PROXY=http://127.0.0.1:7897 HTTPS_PROXY=http://127.0.0.1:7897 \
pnpm --filter @opencreator/desktop e2e:package
```

记录实际 `.app` 路径和测试总数。当前完整套件预期 18 项；以仓库当时清单为准，但 skipped/failed 必须说明。发布实现有变化时补充：

```bash
pnpm --filter @opencreator/web test -- src/features/settings/CreatorServicesSettingsView.test.tsx
pnpm --filter @opencreator/desktop test -- test/stickman-runtime-package.test.mjs test/creator-runtime-signing.test.mjs test/mac-signing.test.mjs
./node_modules/.bin/tsc -p apps/desktop/tsconfig.test.json --noEmit
```

本机 preflight 失败时先定位修复；用户要求 GitHub-only 时，转由 GitHub CI 和完整候选验证，不补跑本机。

## Candidate：master 远端候选构建

用户已要求远端候选或指定版本发布时，在现有授权内执行。GitHub-only 模式由完整候选承担实际包验证：

1. 确认目标 commit 已推送到 `master`。不要求 `ci.yml` 成功，不为发布运行测试。
2. 检查 `.github/workflows/desktop-release.yml`，确认 `publish.if` 只允许 tag ref 或明确的 `target=publish` 提升；`target=all` 必须跳过 publish。
3. 记录现有 tags 和 Releases，供运行后比对。
4. 每轮只触发一次：

```bash
HTTP_PROXY=http://127.0.0.1:7897 HTTPS_PROXY=http://127.0.0.1:7897 \
gh workflow run desktop-release.yml --repo krillinai/OpenCreator --ref master -f target=all
```

5. 任一 package job 首次失败，立即 `gh run cancel <run-id>`，再读取现有日志和 artifacts。不得为了拿日志直接 rerun；定位修复后，在既有发布授权内仅补打缺失平台，不重复询问许可。
6. `target=all` 的成功标准：verify、三个 package jobs、Linux package 和 `candidate-ready` 成功；仅运行安装包生成、签名、公证及包校验；不执行 E2E；用户附件、KrillinAI 附件及 `opencreator-release-candidate-<build-input-digest>` 身份凭据存在；publish skipped；tag 和 Release 未变化。

只验证某个已知平台问题时，可在既有授权范围内选择单平台 target；单平台结果不能用于正式发布，完整跨平台候选验收必须使用 `all`。

## Release：从 master 创建新 tag

用户必须明确指定版本并要求创建 tag 或发布；该授权持续覆盖该版本的必要准备、故障修复、候选重试和最终发布，不逐轮索取确认。未指定版本时只询问版本，不猜测或自动递增。用户提供纯版本号时按仓库约定加 `v` 前缀，不改变版本本身。

1. 刷新 `origin/master` 和远端 tags，以远端 master 的精确 commit 为目标。记录当前分支和 dirty 状态；不得直接给功能分支 HEAD 打发布 tag，也不得自动合并用户分支或提交已有改动。
2. 校验用户指定的 tag 格式符合当前发布脚本要求，且 `apps/desktop/package.json` 的版本与 tag 去掉 `v` 后一致。缺少版本准备提交时，在已有发布授权内将必要文件纳入 master；版本不一致时不能直接打 tag。
3. 检查本地与远端是否已有同名 tag。任一处已存在则停止，请用户指定新版本；不得覆盖、移动、删除后重建或强制推送。
4. 读取上一个正式发布版本与目标 master 的日志及相关 diff，编写 `apps/desktop/release-notes/<tag>.md`。标题及全部条目必须使用英文，按用户实际可感知的功能、改进和修复组织；没有证据的能力、验证结果和兼容性承诺不得写入。即使文件已存在，也必须审读并执行语言校验，不能直接复用。
5. 展示用户指定的版本、master commit 和完整英文说明；已有该版本的发布授权时直接继续，不再增加确认步骤。将说明文件纳入 master 后，重新固定最终 `MASTER_SHA`；说明文件已存在且准确时直接复用。必要的版本号、说明提交只包含发布准备文件。
6. 确认安装包、签名、公证及 Web 资源一致性校验已完成，不要求功能测试或 master push CI。确认完整 candidate run 已生成身份凭据和全部附件。通常 candidate 与 tag commit 相同；若只有发布基础设施或说明文件变化，确认 candidate 是 tag 的祖先，且 tag 与 candidate 的应用构建输入 SHA-256 相同。
7. 创建前重新核验远端 master、最终 commit 和 tag 不存在。发布修复导致 SHA 变化时，核验最终提交及相关门禁并展示更新后的目标，沿用已有发布授权；若远端出现无关新提交，先检查其范围并重新确定所需验证，不能默默切换到未验证的新 HEAD。
8. 以英文说明文件创建 annotated tag，核验 tag 的类型、目标 commit 和完整注释后只推送这个 tag。禁止 lightweight tag、仅版本标题的注释、`git push --tags` 和强制推送。
9. 监控由 tag 触发的唯一 promotion run。tag workflow 只能下载并校验该 candidate 的 artifacts，不得重新打包、签名、公证或运行 packaged App E2E。promotion 失败时读取候选解析、身份凭据或附件校验错误，不通过移动 tag 或重新付费打包绕过。
10. 成功后验证 Release 非 draft、附件完整、命名和下载说明正确，并记录被提升的 candidate run。将 `gh release view` 回读的完整正文写入临时文件，运行语言校验器，并与 `renderReleaseNotes` 使用已确认源说明生成的正文逐字比较；同时审读英文标题。只有下载链接、安装说明或自动生成的提交列表不算完成；校验失败不能声明发布完成，应在已有授权内修正正文。

### 英文说明的落点

- `apps/desktop/release-notes/<tag>.md` 是版本功能说明的来源，必须存在于被打 tag 的 master commit。`verify-desktop-release-tag.mjs` 在 tag 入口检查说明；`release-assets.mjs` 必须拒绝缺失、空白、仅标题、中文或中英混排的说明，再合入最终 Release 正文。不要恢复“文件缺失时只生成下载说明”的旧回退。
- 使用 `## What's New` 等英文标题和具体的英文条目。纯内部重构应说明有证据的用户影响；没有用户可见的新功能时可明确列出实际修复或维护改进，不编造新功能。
- tag 注释使用同一份说明；它不会自动代替 GitHub Release 正文。源文件、完整 tag 注释和回读正文均须校验，不能以英语模板或测试里的英文示例替代真实输入检查。

以下变量只能来自用户指定的版本、已验证的最终 master commit 和已提交的说明文件，不能把示例版本当默认值。仅在全部门禁通过且已有创建/推送授权后执行：

```bash
set -eu
: "${TAG:?Use the tag version provided by the user}"
: "${MASTER_SHA:?Use the validated final master commit}"
[ "$(git rev-parse origin/master)" = "$MASTER_SHA" ]
NOTES_PATH="apps/desktop/release-notes/${TAG}.md"
git show "${MASTER_SHA}:${NOTES_PATH}" | cmp - "$NOTES_PATH"
test -s "$NOTES_PATH"
node apps/desktop/scripts/verify-release-notes.mjs "$NOTES_PATH"
git tag -a --cleanup=verbatim "$TAG" "$MASTER_SHA" -F "$NOTES_PATH"
git cat-file -t "refs/tags/$TAG"
git rev-parse "refs/tags/${TAG}^{}"
git for-each-ref --format='%(contents)' "refs/tags/$TAG"
TAG_NOTES_PATH="$(mktemp)"
git for-each-ref --format='%(contents)' "refs/tags/$TAG" > "$TAG_NOTES_PATH"
node apps/desktop/scripts/verify-release-notes.mjs "$TAG_NOTES_PATH"
rm "$TAG_NOTES_PATH"
git push origin "refs/tags/${TAG}:refs/tags/${TAG}"
```

创建前必须确认工作区中的说明文件与 `git show "${MASTER_SHA}:${NOTES_PATH}"` 的内容完全相同，且没有未提交的说明修改；上面的类型检查必须得到 `tag`，解引用结果必须等于已确认的 `MASTER_SHA`。发布后使用 `gh release view "$TAG" --repo krillinai/OpenCreator --json url,isDraft,name,body,assets` 回读，核验完整英文正文、标题和发布状态；不能只确认请求返回成功。

## 故障分类与已知陷阱

- **依赖**：Daemon 精确依赖声明必须与 lockfile 解析结果一致。例如 `toml` 版本不一致会确定性失败，无需远端重跑确认。
- **macOS 签名**：`Resources/daemon`、`Resources/creator-runtime`、`Resources/stickman-runtime` 内的 dylib、ffmpeg、Chromium 等 Mach-O 必须递归签名。GitHub `release` Environment secrets 会持续保存，不需每次上传。
- **包校验**：签名会改变 Mach-O 字节。不能把签名后 Chromium 哈希直接与未签名源文件比较；应保留文件列表、版本、manifest、来源绑定检查，并验证所有 Mach-O 的 Developer ID 签名。
- **Stickman Chromium**：它是 Stickman 自动化运行时携带的浏览器，体积大且包含需要签名的原生文件，不是陌生外部应用。
- **Electron 竞态**：首次并发解压可能报 `icudtl.dat: File exists` 或安装损坏。CI 构建前用 `pnpm --filter @opencreator/desktop exec node -e "require('electron')"` 预热；Linux 不执行 `electron --version`，避免 SUID sandbox 错误。
- **E2E 平台能力**：测试从 `/creator-services/capabilities` 获取事实，不复制平台规则。已知矩阵是 macOS arm64 `WhisperKit / large-v2`、macOS x64 无本地 provider 且入口禁用、Windows x64 `Whisper.cpp / tiny`。
- **体积**：macOS arm64 App 曾约 1.35 GB，主要来自 Electron、Creator/KrillinAI 依赖与模型、Remotion FFmpeg、Stickman Chromium、libvips。优化前按 bundle 子目录统计并查重复文件，再评估按需下载、去重、压缩或拆包；不能破坏离线契约、签名、公证、manifest 和 packaged App E2E。
