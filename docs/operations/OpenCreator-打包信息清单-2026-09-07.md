# OpenCreator 打包信息清单

> 核对日期：2026-09-07
> 依据：当前仓库脚本、Electron Builder 配置和 GitHub Actions 工作流。遇到旧文档冲突时，以本清单列出的当前代码行为为准。

## 1. 当前发布目标

| 项目 | 当前值 |
| --- | --- |
| Desktop 版本 | `3.1.0`，来自 `apps/desktop/package.json` |
| 产品名 | `OpenCreator` |
| App ID | `com.opencreator.desktop` |
| URL Scheme | `opencreator://` |
| 自动更新源 | GitHub Releases：`krillinai/OpenCreator` |
| Desktop 平台 | macOS arm64、macOS x64、Windows x64 |
| 独立 KrillinAI 包 | macOS arm64/x64、Windows x64、Linux arm64/x64 |
| macOS 安装格式 | DMG；自动更新使用 ZIP、ZIP blockmap 和 latest YAML |
| Windows 安装格式 | NSIS EXE；当前公开发布不启用差分包 |

## 2. 打包机前置条件

通用环境：

- Node.js 22。CI 固定使用 Node 22；当前本机检测到 Node `v24.16.0`，正式打包应切换到 Node 22。
- pnpm `9.15.0`。
- Go 1.22 或兼容版本，用于构建 KrillinAI CLI 和 Server。
- Git。
- 可访问 npm Registry、Electron headers、GitHub Releases 和 `raw.githubusercontent.com`。
- 建议预留至少 10 GB 可用磁盘空间。当前缓存和中间目录会包含 Electron、Codex、Creator Runtime、Python、媒体工具及多架构 KrillinAI 产物。

macOS：

- Xcode Command Line Tools。
- `security`、`codesign`、`spctl`、`hdiutil`、`xcrun notarytool`、`xcrun stapler`、`plutil`。
- 正式发布需要 Developer ID Application 证书和 Apple 公证权限。

Windows：

- Windows 10/11 x64。
- PowerShell、`tar.exe`。
- Python 3 和 Visual Studio C++ Build Tools，供 `node-gyp` 为 Electron 43 重建 `better-sqlite3`。
- NSIS 由 Electron Builder 使用或下载。

首次准备依赖：

```bash
corepack enable
pnpm install --frozen-lockfile
```

## 3. 安装包包含的内容

Desktop 安装包不是纯前端壳，包含：

1. Electron Main、Preload、Bootstrap。
2. 当前工作区重新构建的 `apps/web/dist`。
3. Daemon 编译产物、固定生产依赖和 Electron ABI 对应的 `better_sqlite3.node`。
4. OpenCreator Creator Agent Runtime。
5. 固定版本 Codex Runtime：
   - Codex `0.149.0`
   - app-server 协议快照
   - `rg`
   - macOS zsh 或 Windows command runner/sandbox 资源
6. Creator Runtime：
   - KrillinAI CLI
   - ffmpeg、ffprobe
   - yt-dlp
   - Python `3.13.15`
   - CA 证书包
7. 应用图标、托盘图标、macOS entitlements。

Whisper CLI 和模型不进入安装包，在功能实际需要时下载到用户数据目录。

## 4. 常用打包命令

| 命令 | 用途 | 主要结果 |
| --- | --- | --- |
| `pnpm desktop:package` | 当前平台本地验证 | 可运行目录、构建清单、自动执行包校验 |
| `pnpm --filter @opencreator/desktop package:signed` | macOS Developer ID 目录包验证 | 已签名 `.app`，不公证 |
| `pnpm desktop:dist` | 当前平台安装包 | macOS DMG/ZIP 或 Windows NSIS；不强制正式 macOS 签名、公证 |
| `pnpm desktop:release` | 正式 macOS 发布入口 | 强制 Developer ID 签名、公证、staple 和 Gatekeeper 校验 |
| `pnpm --filter @opencreator/desktop verify:package` | 复核现有包 | 校验内容、哈希、Fuses、Runtime 和签名元数据 |
| `pnpm --filter @opencreator/desktop e2e:package` | 实际打包应用 E2E | 验证 SQLite、Runtime、代理、进程生命周期等 |
| `pnpm krillinai:package` | 单独封装 KrillinAI | Server 和 CLI 独立压缩包 |

本地离线目录包：

```bash
OPENCREATOR_DESKTOP_OFFLINE=1 \
CSC_IDENTITY_AUTO_DISCOVERY=false \
pnpm desktop:package
```

离线模式不会自动回退到网络下载，必须已经具备完整 pnpm、Electron headers、Codex Runtime 和 Creator Runtime 缓存。

## 5. 常用环境变量

目标与缓存：

| 变量 | 说明 |
| --- | --- |
| `OPENCREATOR_DESKTOP_TARGET_PLATFORM` | `darwin`、`win32`、`linux`；也接受 `mac`、`win` |
| `OPENCREATOR_DESKTOP_TARGET_ARCH` | `arm64` 或 `x64` |
| `OPENCREATOR_DESKTOP_CACHE_DIR` | 统一缓存目录 |
| `OPENCREATOR_DESKTOP_BUILD_MANIFEST` | 构建清单绝对路径 |
| `OPENCREATOR_DESKTOP_OFFLINE=1` | 禁止下载，仅使用现有缓存 |
| `OPENCREATOR_DOWNLOAD_PROXY` | Runtime 资源下载代理 |

macOS CI 正式发布 Secrets：

| Secret / 变量 | 用途 |
| --- | --- |
| `MACOS_CERTIFICATE` / `CSC_LINK` | Developer ID Application `.p12` |
| `MACOS_CERTIFICATE_PASSWORD` / `CSC_KEY_PASSWORD` | `.p12` 密码 |
| `APPLE_ID` | Apple 公证账号 |
| `APPLE_APP_SPECIFIC_PASSWORD` | Apple App 专用密码 |
| `APPLE_TEAM_ID` | Apple Developer Team ID |
| `OPENCREATOR_APPLE_TEAM_ID` | OpenCreator 期望的 Team ID；当前默认值为 `NVRH5R5DJ5` |

本地 macOS 也支持使用钥匙串中已安装的 Developer ID 身份，并通过 `APPLE_KEYCHAIN_PROFILE` 使用已有的 notarytool profile。

Windows 签名脚本当前识别：

- `WIN_CSC_LINK` 和 `WIN_CSC_KEY_PASSWORD`，打包时映射为 Electron Builder 的 `CSC_LINK`、`CSC_KEY_PASSWORD`。
- 也可直接提供 `CSC_LINK` 和 `CSC_KEY_PASSWORD`。

当前 GitHub Actions 明确生成 Windows 未签名包，没有注入 Windows 证书。

Runtime 覆盖变量如 `OPENCREATOR_CODEX_BINARY`、`OPENCREATOR_FFMPEG_PATH`、`OPENCREATOR_FFPROBE_PATH`、`OPENCREATOR_YT_DLP_PATH` 主要用于受控缓存或调试，不是正常发布必填项。

## 6. 打包执行链路

`package-release.mjs` 按以下顺序执行：

1. 构建 KrillinAI CLI 和 Server。
2. 构建 Desktop Main、Preload、Bootstrap。
3. 清理旧的 Protocol、Config、Skill Market、Daemon 和 Web 构建目录。
4. 重新构建 Protocol、Config、Daemon、Web。
5. 安装并裁剪 Daemon 生产依赖。
6. 用 Electron 43 headers 从源码重建 `better-sqlite3`。
7. 准备 Creator Runtime 和 Codex Runtime，并按固定清单验证 SHA-256。
8. 删除目标架构旧 package root，运行 Electron Builder。
9. 生成构建清单。
10. 自动执行 `verify:package`。
11. 安装包模式下，只把白名单附件复制到 `apps/desktop/release/publish/<platform>-<arch>/`。

构建清单至少记录：

- Git commit、dirty 状态、生成时间。
- 平台、架构、模式、唯一 package root。
- Web 文件数和聚合哈希。
- Creator Agent Runtime 哈希。
- Codex 版本、commit、二进制和协议哈希。
- KrillinAI 版本、源码和集成补丁哈希。
- yt-dlp 和 Python 版本。
- macOS 签名模式、Team ID。
- 每个安装包或更新附件的大小和 SHA-256。

## 7. 正式发布流程

1. 更新 `apps/desktop/package.json` 的 `version`。
2. 在目标提交上运行手动 CI；发布工作流只接受同一 commit 的成功 `workflow_dispatch` CI。
3. CI 完成单元/集成测试、类型检查、全仓构建、Codex smoke、Web/Desktop 一致性 E2E 和性能门禁。
4. 创建 `v<version>` 标签；标签必须与 Desktop 版本完全一致。
5. 推送标签触发 `.github/workflows/desktop-release.yml`。
6. CI 并行构建：
   - `macos-15-intel`：macOS x64，正式签名和公证。
   - `macos-15`：macOS arm64，正式签名和公证。
   - `windows-latest`：Windows x64，当前为未签名 `desktop:dist`。
7. 每个平台运行 packaged E2E。
8. 生成 macOS、Windows、Linux 的 KrillinAI Server/CLI 独立包。
9. 校验公开附件白名单，生成 Release Notes 和总 `SHA256SUMS.txt`。
10. 先创建 Draft Release，上传完成后改为公开并标记 Latest。

标签示例：

```bash
git tag -a v3.1.0 -m "OpenCreator v3.1.0"
git push origin v3.1.0
```

## 8. 公开发布附件

正式 Release 预期共 21 个附件，其中 20 个业务文件和 1 个总校验清单：

- macOS arm64：DMG、ZIP、ZIP blockmap、`latest-mac.yml`。
- macOS x64：DMG、ZIP、ZIP blockmap、`latest-x64-mac.yml`。
- Windows x64：EXE、`latest.yml`。
- KrillinAI Server：5 个平台/架构包。
- KrillinAI CLI：5 个平台/架构包。
- `SHA256SUMS.txt`。

Desktop 文件名示例：

```text
OpenCreator-3.1.0-mac-arm64.dmg
OpenCreator-3.1.0-mac-arm64.zip
OpenCreator-3.1.0-mac-x64.dmg
OpenCreator-3.1.0-win-x64.exe
```

以下内容只保留为 CI 诊断 Artifact，不公开发布：

- Desktop 构建清单。
- `builder-debug.yml`。
- `builder-effective-config.yaml`。
- Playwright 报告。

## 9. 发布前最小确认清单

业务信息：

- [ ] 发布版本号和 Git tag。
- [ ] Release Notes。
- [ ] 是否继续允许 Windows 未签名发布；若不允许，需要补齐 Authenticode 证书和 CI 接线。
- [ ] GitHub `release` Environment、仓库写权限和 Secrets 可用。

构建信息：

- [ ] 使用 Node 22、pnpm 9.15.0、Go 1.22。
- [ ] `pnpm install --frozen-lockfile` 成功。
- [ ] 工作区状态已确认，正式版本不误带未提交修改。
- [ ] 同一提交的手动 CI 已成功。
- [ ] macOS 两个架构的证书和公证凭据完整。
- [ ] Runtime 下载缓存或网络可用。

发布验证：

- [ ] `verify:package` 通过。
- [ ] 三个平台 packaged E2E 通过。
- [ ] Web 与 App 内嵌 Web 文件列表和内容哈希一致。
- [ ] macOS `codesign`、`spctl`、`stapler` 通过。
- [ ] Windows 若签名，`Get-AuthenticodeSignature` 为 `Valid`。
- [ ] 公开附件恰好匹配白名单，`SHA256SUMS.txt` 覆盖全部 20 个业务文件。

## 10. 当前文档与实现冲突

以下旧说明不能直接作为当前打包依据：

1. `docs/operations/opencreator-desktop-windows-release.md` 写“用户预先安装 Codex CLI”，当前实现实际内置并校验 Codex `0.149.0`。
2. README 和发布手册写 Cookie Encryption 已启用；当前 `electron-builder.yml` 和测试明确要求 `enableCookieEncryption: false`，用于避免 macOS Safe Storage 访问。
3. 发布手册写 macOS 缺少证书时 `desktop:release` 可生成 unsigned artifact；当前正式 macOS release 会要求 Developer ID 身份和公证凭据，缺失时直接失败。需要 unsigned/adhoc 包应使用 `desktop:package` 或 `desktop:dist`。
4. Windows 文档写 `OpenCreator Setup <version>.exe` 和 EXE blockmap；当前公开文件名是 `OpenCreator-<version>-win-x64.exe`，并且 `differentialPackage: false`，公开白名单不包含 Windows blockmap。
5. 发布手册列出 `WINDOWS_CERTIFICATE` Secrets，但当前工作流明确不读取 Windows 证书，Windows Artifact 名也标记为 `unsigned`。
6. `apps/desktop/release/` 当前仍有历史 `0.1.0` 文件和旧构建清单，不能整目录手工上传。必须使用新构建生成的 `release/publish/<platform>-<arch>/` 白名单目录。

## 11. 关键文件

- `apps/desktop/package.json`
- `apps/desktop/electron-builder.yml`
- `apps/desktop/scripts/package-release.mjs`
- `apps/desktop/scripts/verify-package.mjs`
- `apps/desktop/scripts/release-assets.mjs`
- `apps/desktop/scripts/mac-signing.mjs`
- `apps/desktop/scripts/prepare-daemon.mjs`
- `apps/desktop/scripts/prepare-codex-runtime.mjs`
- `apps/desktop/scripts/prepare-creator-runtime.mjs`
- `.github/workflows/ci.yml`
- `.github/workflows/desktop-release.yml`
