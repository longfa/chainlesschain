# CLI 0.166.168：计价、任务诊断与 IDE 配对

## 概述

此页记录候选发行准备，尚不代表版本已公开。目标配对为 CLI **0.166.168**、Open VSX **0.37.204**、JetBrains **0.4.217**；两个插件均推荐该 CLI。必须先完成测试及准确发行提交的 Linux、Windows、macOS 门禁，合并后重新核对准确提交，再通过 GitHub Actions OIDC 发布 CLI。公开包回读通过后，才发布 IDE 插件。

## 核心特性

- 未知的版本化 Seed 模型家族不再落入旧家族价格兜底；没有明确价格时保留未知状态，用户明确配置的价格继续有效。
- CLI 任务记录实际模型响应长度、工具调用和可区分的终态失败原因，保留可用的用量证据。
- 显式配置的原生验证会话可在文件未交付时有界续跑，并在 IDE 重启前保留候选文件证据；原有工具范围、文件范围、验收和请求额度继续生效。
- VS Code 保留现有交互流程，JetBrains 配对新 CLI。

## 系统架构

CLI 在实际模型响应边界记录尺寸摘要，在同一个任务循环中核对文件是否真正交付；显式启用恢复策略的验证会话最多续跑一次，并继续消耗原有轮次和请求额度。JetBrains 在重启之前保存候选文件证据；独立验收仍检查交付范围、终态及行为变异。发行顺序为上游子包、CLI、IDE 插件，每一步都要求公开包回读后才进入下游。

## 使用示例

仅在发布与独立公开回读确认后安装新版本：

```bash
npm i -g chainlesschain@0.166.168 --registry https://registry.npmjs.org
cc --version
cc doctor
```

然后升级对应 IDE 插件并重启聊天宿主。在 Doctor 中核对实际 CLI 路径和版本。插件上传成功与商店审核、公开下载是不同阶段，安装前以公开渠道的版本及配对信息为准。

## 配置参考

一般用户无需开启验证专用恢复配置。验证活动通过已绑定软件包和源码的 package-set 显式声明 `nativeDeliveryRecovery`；该设置不改变普通会话默认行为，也不扩张工具或文件权限。升级 IDE 后使用 Doctor 核对其推荐 CLI 与实际运行版本。

## 性能指标

本轮没有新增吞吐、响应延迟或费用基准。模型输出摘要分别记录 Unicode 字符数、UTF-8 文本字节数、工具参数字节数与调用数量；这些指标不等同于 token 数或账单。一次有界续跑和接近预算时收尾均不增加既有执行额度。

## 测试覆盖

已完成的本地修复回归及候选验证记录在 [改进与验收清单](https://github.com/longfa/chainlesschain/blob/main/VERIFY01-cli-and-ide-plugin-improvements.md)。原生模型触发样本和发行提交的跨平台结果仍需补齐。本页不把历史 23/45、受控 loopback 测试或跨版本累计当作新一轮 45/45，也不把 CLI 的估计当作服务商账单。

恢复源码的 92 项 Node 检查及 251 项 Vitest 检查通过；修复修订清单路径校验后，完整本地原生预检 181 项通过。已安装 Actions 候选包的受控接口测试覆盖首装自检、一次续跑后交付及持续未交付仍失败。这些本地结果不能替代最终发行提交的 Actions 矩阵或真实模型样本。

## 安全考虑

发布限制仍为 **NOT_PAID_READY**、**NOT_ADMITTED** 和自动晋级 **HOLD**。候选快照拒绝越界、链接别名、超大文件与凭据内容；失败时明确记录原因。尺寸摘要不保存模型正文或工具参数内容。此轮不发布移动端或桌面客户端。

## 故障排查

| 现象                         | 检查方式                                                                            |
| ---------------------------- | ----------------------------------------------------------------------------------- |
| 升级后仍显示旧 CLI           | 用 `cc --version` 和 Doctor 核对实际可执行文件路径，重启聊天宿主。                  |
| 商店尚无目标插件版本         | 检查对应渠道的公开版本及配对信息，等待审核与下载验证完成。                          |
| 原生任务没有交付文件         | 核对交付清单、恢复事件、工具统计和独立验收收据；未变更文件仍判定失败。              |
| JetBrains 预算耗尽且无法重启 | 检查 `budget-exhausted-without-checkpoint` 与重启前候选快照，不将缺失终态视为成功。 |
| 终端协议失败                 | 查看区分后的噪声、缺少结果、多结果或错误结果失败码，并保留原始日志。                |

## 关键文件

- `packages/cli/src/lib/native-delivery-recovery.js`：同一循环内的交付核对与有界恢复。
- `packages/cli/src/lib/eval/stream-terminal.js`：终态验证与可区分诊断。
- `packages/cli/scripts/verify01-native-task-campaign.mjs`：首装自检与原生任务执行。
- `packages/jetbrains-plugin/scripts/verify01-native-task-adapter.mjs`：重启前候选快照和失败归因。
- `.github/workflows/npm-publish.yml`、`.github/workflows/ide-extensions.yml`：正式发行与下游前置核验。

## 相关文档

- [安装指南](./installation) · [IDE 插件](./ide-plugin)
- [上一轮公开发行说明](./cli-ide-update-2026-11-29-167)
- [改进与验收清单](https://github.com/longfa/chainlesschain/blob/main/VERIFY01-cli-and-ide-plugin-improvements.md)
- [发行准备 PR](https://github.com/longfa/chainlesschain/pull/55)
