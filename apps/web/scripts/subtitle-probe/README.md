# 字幕 Worker 本地探针

在仓库安装依赖后，进入 `apps/web` 执行 `npm run probe:subtitles`。需要 Go 1.25 或更新版本、Playwright 桌面 Chromium 或本地 Chrome。已安装 Playwright WebKit 时会额外运行 WebKit。脚本不使用账号、网关或正式工作台入口。

脚本独立调用 Vite，把页面和模块 Worker 输出到仓库忽略的 `.runtime/subtitle-probe/`，使用当前 Go 工具链编译 `cmd/web-subtitle-wasm` 并复制匹配的 `wasm_exec.js`。本地服务仅监听回环地址的随机端口，使用严格 CSP，不启用跨源隔离，结束时关闭浏览器和服务。

探针核验依赖、压缩体积、两轮长文本、四种外语、异步取消、错误与 CSP 事件。长文本含连续缺失的 30 字和另外 223 个零时长词，模拟过滤后以 1,854 个时间锚点还原 2,107 字。脚本将简体结果与预先写好的独立文本逐字比较。模拟模型只检验接口与排版约束，不能证明真实翻译质量。

`instantiateMs` 从加载 Go 引导脚本到完成 WASM 实例化，`readyMs` 包括 Go 初始化。`linearBytes` 是任务结束时 WASM 线性内存的容量。`heap` 是页面脚本堆，`rss` 是当前浏览器所有渲染进程的常驻内存合计，单位均为字节。后两者是抽样值，浏览器或操作系统缺少对应接口时为 `null`。短期驻留内存变化不能单独判定泄漏。

桌面回归在 `runtime/krillinai` 下运行 `go test -v ./internal/subtitlecore/...` 和 `go build ./...`。桌面原有 JASSUB 渲染器依赖两个 WASM 文件，核验隔离时应比对它们与依赖包原件，同时排除新增探针文件。正式 Web 和桌面均不应导入此页面。
