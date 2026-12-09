# CLI 0.166.182 与 IDE 插件的 VERIFY01 36+9

本轮使用 npm CLI `0.166.182`、Open VSX `0.37.218` 与 JetBrains Marketplace `0.4.232`，在 Windows、Linux 和 macOS 运行原计划的 36 个任务与 9 个独立首次运行样本。冻结项目为发行源码 `1ca0bf16044c3261f887034f0356461cb7ac0840`，提供商为 LK `gpt-6.2-sol`。每项最多 40 轮、48 次物理请求，每次输出上限 10,240 token，上下文遵循提供商限制。[工作流](https://github.com/longfa/chainlesschain/actions/runs/48343783012) · [包清单](../verify01-package-sets/2026-12-09-lk-public182.json) · [项目清单](../verify01-project-revisions/2026-12-09-lk-public182.json)

## 提供商阻塞与汇总回归

`verify-19` 在 Windows CLI 的 `provider_request` 阶段中止。第 7 次物理请求收到上游 HTTP 200 及 11 字节响应，此后响应未结束，180 秒时用量仍未知。代理保留 `DIAGNOSTIC_TIMEOUT_USAGE_UNKNOWN`、上游状态和空用量，向 CLI 返回 HTTP 403。前 6 次请求保有完整用量。[交付归档中的 `verify-19/broker/request-7.receipt.json`](https://github.com/longfa/chainlesschain/actions/runs/48343783012/artifacts/16306193182)

同形验收数据复现了汇总报告只输出 `agent-error` 且遗漏阶段的问题。修复后，汇总保留 `provider_request` 与代理记录的具体错误码。断言从失败变为通过，汇总、独立验收和代理相关的 44 项测试通过。另用离线 HTTP 200 响应停滞回放验证，代理保留未知用量，并阻止再次向上游发送请求。
