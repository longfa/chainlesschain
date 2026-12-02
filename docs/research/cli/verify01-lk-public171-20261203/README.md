# VERIFY01 36+9 公开版 0.166.171

本轮重新执行 36 项项目任务和 9 次独立首次安装。公开包为 npm CLI `0.166.171`、Open VSX `0.37.207` 和 JetBrains Marketplace `0.4.219`。三个包均来自 `5c8d1d1ab902ff9c11486d119aa5d133e5b5106c`，公开下载已和发布记录中的哈希核对。[包身份](../verify01-package-sets/2026-12-03-lk-public171.json) · [发布证据](../evidence/release171-public/publication.json)

任务项目仍为 `a4ad6c7274bcb2e52260e0808785e1ea71c616af`。生成使用 LK `gpt-6.2-sol`，沿用上轮的提示词、行为对照、每项 40 个模型轮次、48 次实际请求和 8,192 个输出 token 上限。每项生成和独立验收使用不同的运行阶段。[冻结项目身份](../verify01-project-revisions/2026-12-02-lk-public170.json) · [0.166.170 对照结果](../verify01-lk-public170-20261202/README.md)

## 执行记录

运行提交为 `618d579858b5c46530eba484bf09defc1655b338`。macOS 从原生 Intel 运行器开始，三种入口各有五项样本。实际宿主、生成、对照验收和失败阶段按样本保留。

| 宿主        | 样本数 | 运行                                                                                                                                                                                                                                     |
| ----------- | -----: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows     |     15 | [CLI、VS Code、JetBrains](https://github.com/longfa/chainlesschain/actions/runs/46989767391)                                                                                                                                             |
| Linux       |     15 | [CLI、VS Code、JetBrains](https://github.com/longfa/chainlesschain/actions/runs/46989774186)                                                                                                                                             |
| macOS Intel |     15 | [CLI](https://github.com/longfa/chainlesschain/actions/runs/46989788167) · [VS Code](https://github.com/longfa/chainlesschain/actions/runs/46989794840) · [JetBrains](https://github.com/longfa/chainlesschain/actions/runs/46989781318) |

## 触发与修复

### CLI 和 JetBrains 的重复读取停止诊断

历史 Windows JetBrains `verify-21` 已保存候选测试，随后重复读取保护结束了本轮。在实际 `model-stream.ndjson` 中，最后的错误报告了重复读取原因，结构化 CLI 事件省略了保护返回的 `CC_AGENT_REPEATED_FILE_READ`。在 `0.166.171` 对应源码上，用相同的停止类型分别回放一次性 JSON、一次性流式 JSON 和 IDE 输入流，三条路径均复现错误码缺失，退出码均为 1。[原始触发作业](https://github.com/longfa/chainlesschain/actions/runs/46900235363/job/143538264292)

两个 CLI 包装器现在保留这一个本地停止码。复测三种输出均返回 `subtype: "error"` 和 `code: "CC_AGENT_REPEATED_FILE_READ"`，退出码仍为 1。JetBrains 将这条状态作为停止诊断显示，保留已经流式输出的助手内容。`headless-stream.test.js` 和 `ChatEventsTest.java` 固定重放了各自的结果投影。

### VS Code 预算停止状态及部分回复

回放带部分回复的 `error_max_turns` 和 `error_max_budget`。公开版在有持久化回复引用时同时把相同回复写入助手行和错误行，两种停止都会在缺少继续提示时显示 `ready`。修复后状态栏显示实际预算停止原因，部分回复作为助手内容仅显示一次，保存文件提示继续随停止诊断保留。回归还覆盖旧 CLI 缺少回复引用时仍能显示部分回复。见 `vscode-ext-transcript-sync.test.js`。

Windows 上的 7 套 CLI 与 VS Code 回归共通过 146 项，JetBrains 的事件映射与共享协议回归共通过 47 项。源码出站审计已通过，继续沿用现有请求和预算约束。
