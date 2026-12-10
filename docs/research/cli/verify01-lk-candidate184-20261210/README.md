# CLI 0.166.184 候选 36+9 闭环记录

本轮验证提交 `81f6784161e40c795da5881af78c416405ca08f2` 构建的 CLI、Open VSX 和 JetBrains 候选包。冻结项目也使用同一提交。评测使用 LK 的上下文限制，每样本最多 60 个模型轮次和 72 次实际请求。新档位最多重试一次尚未交付给 CLI 的失败响应，保留两次请求的独立回执。 [候选包清单](../verify01-package-sets/2026-12-10-lk-candidate184.json) · [项目清单](../verify01-project-revisions/2026-12-10-lk-candidate184.json)

## 原问题回放

- 使用原始七份 LK 失败响应重放三次超时和四次上游流错误。每个回放收到两次物理请求回执，首次失败的用量状态和供应商报告值按原样区分。第二次响应使用离线夹具。 [LK 回放记录和 Gradle 回放记录](engineering-replay.json)
- 使用 Linux JetBrains 首次运行的三份原始 Gradle 429 日志回放配置阶段。第三次恢复的模拟场景通过，持续 429 的模拟场景在三次后结束并保留失败日志摘要。
- `claude-haiku-4-9` 和带供应商前缀的同类未知型号返回未匹配价格。已知 Haiku 4.5 及明确的运营者价格覆盖通过回归。模型回退会保留外层或异常链上的禁止重放标记。
- Linux 候选预检先检查原始实现，再检查一个行为对照。反馈只包含候选路径和固定诊断码。独立验收仍运行自己的基线、候选测试和完整行为对照。

## 托管复测

原 Windows 和 Linux 样本在计划宿主运行。macOS 计划样本使用 Windows 或 Linux 功能替代，实际宿主在每项报告中标记。

| 计划样本        | 实际宿主 | 数量 | 工作流                                                                           |
| --------------- | -------- | ---: | -------------------------------------------------------------------------------- |
| Windows 三入口  | Windows  |   15 | [48520254943](https://github.com/longfa/chainlesschain/actions/runs/48520254943) |
| Linux 三入口    | Linux    |   15 | [48520311439](https://github.com/longfa/chainlesschain/actions/runs/48520311439) |
| macOS CLI       | Linux    |    5 | [48520318174](https://github.com/longfa/chainlesschain/actions/runs/48520318174) |
| macOS VS Code   | Linux    |    5 | [48520327553](https://github.com/longfa/chainlesschain/actions/runs/48520327553) |
| macOS JetBrains | Windows  |    5 | [48520338419](https://github.com/longfa/chainlesschain/actions/runs/48520338419) |

[候选打包](https://github.com/longfa/chainlesschain/actions/runs/48517604588) · [CLI CI](https://github.com/longfa/chainlesschain/actions/runs/48518216271) · [CLI Strict Sandbox](https://github.com/longfa/chainlesschain/actions/runs/48518216145)
