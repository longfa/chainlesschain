# Claude、Codex 对照方案实施记录

2027-01-01，原实施方案保存在本地 `docs/research/claude-codex-chainlesschain-optimization-2026-12-31.md`。

## 已发布范围

CLI 0.166.203 的代码固定在 `fb5a2bd9a6`。它包含能力清单和项目级、用户级子 Agent 配置。Agent Protocol 0.1.16 和 Agent SDK 0.2.22 已先于 CLI 发布。[CLI CI](https://github.com/chainlesschain/chainlesschain/actions/runs/53093984738) 和 [Strict Sandbox](https://github.com/chainlesschain/chainlesschain/actions/runs/53093989229) 的 Linux、Windows 检查已通过。npm 门禁记录 macOS 容量延期。[OIDC 发布](https://github.com/chainlesschain/chainlesschain/actions/runs/53103290146)和[独立回读](https://github.com/chainlesschain/chainlesschain/actions/runs/53108281360)已通过。

两款 IDE 的发行候选固定在 `e41a912409`。VS Code 0.37.240 的 [Actions 构建](https://github.com/chainlesschain/chainlesschain/actions/runs/53107472354)通过 Linux、Windows 和 macOS 宿主测试。两次上传均收到 Open VSX 发布者协议错误。已重新下载该次构建的 VSIX，核对版本、提交、文件摘要和工作流。详见[发行说明](../design/release-runtime-update-2027-01-01-203.md)。JetBrains 0.4.254 的[发行记录](https://github.com/chainlesschain/chainlesschain/actions/runs/53107472458)与公开商店的可下载状态分开核对。

## 发行标签之后的改动

以下命令和接口需要包含本次改动的源码。此前的 npm 包和 IDE 标签不含这些改动。

| 阶段       | 已实现并可复查的行为                                                                                                                                                                                                       | 还需核验或补全                                                                                                      |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 0 能力清单 | 从独立 JSON Schema 生成 TypeScript、Python、Kotlin 和 Swift 绑定及摘要。会话初始化列出工具、模型、权限及已知禁用原因。双 IDE 显示已知禁用原因。                                                                            | 未确认的并发上限、实际推理强度等保持未知。真实供应商的能力差异仍需独立验证。                                        |
| 1 子 Agent | `cc agents profiles [name] --json` 显示来源和解析值。重新加载时清除旧项目文件配置，避免跨项目复用。后台启动回执包含工具、权限、预算和工作树请求。结果列出摘要、工具及检查点引用、已知文件和遗留问题。                      | 直接文件工具报告的路径不能覆盖脚本或外部进程产生的改动。时间上限通过协作式取消执行。                                |
| 2 恢复     | `thread/read` 与 `thread/resume` 支持 `projection: "runtime.v1"` 和绑定线程、序号、事件哈希的游标。按页返回脱敏事件。SDK 协商 `bound_approvals_v1`，新连接回显审批绑定，旧客户端保持原路径。拒绝过期、错配或中断后的决定。 | 只读投影不生成额外的持久恢复事件。旧客户端应升级后再依赖绑定回显。                                                  |
| 3 Hook     | `cc hooks trace <sessionId> --request-page 1 --json` 和 `cc hooks replay <sessionId> --event <eventId> --dry-run --json` 校验审计记录并按会话过滤。输出输入输出摘要、变更字段、超时和退出码。                              | 只支持已有审计的事件。旧版记录缺少关联字段时不推断会话。                                                            |
| 4 上下文   | `cc context <sessionId> --request-page 1 --json` 关联适配器调用前的角色分组摘要及供应商用量。启动记忆召回与格式化都拒绝显式标记为过期、冲突、已撤销或已替代的记录。                                                        | 适配器输入不能证明供应商收到的最终请求。缺少的排除数和截断状态保留为空。尚无全量 99% 保留率或线上零过期注入率结论。 |
| 5 宿主     | 双 IDE 的 `/agent-center 1` 共用 `cc context <sessionId> --agent-center 1`，先验证会话完整性与工作区再关联 Hook。桌面任务历史按会话显示模型、子 Agent、工作树隔离、事件标识和序号。                                        | 桌面仍消费本机事件。统一控制入口、三个真实宿主同一任务的标识和结果一致性、独立桌面安装包验收仍未完成。              |
| 6 验证     | 新增跨存储读取基准、错配审批、迟到事件、跨会话隔离、配置重载、只读回放和记忆过滤回归。                                                                                                                                     | 这些补充测试未全部接入托管发布门禁。尚未在后续源码上执行新一轮跨平台发行。                                          |

## 存储读取对比

运行 `node packages/cli/scripts/benchmark-runtime-page.mjs`。Windows、Node.js 22.20.0。用同一组人工事件填充临时数据库，不接触用户数据。每种规模预热一次，读取末页最多 20 条，记录接下来三次的中位数，单位为毫秒。每次读取都校验三个适配器的事件标识、序号、摘要及结果一致。写入、迁移、冷启动不计时。

| 事件数 | 内存优化前 / 后 | JSONL 优化前 / 后 | SQLite 优化前 / 后 |
| -----: | --------------: | ----------------: | -----------------: |
|     10 |     0.08 / 0.04 |       0.31 / 0.21 |        0.25 / 0.14 |
|    100 |     0.20 / 0.06 |       1.97 / 0.92 |        1.59 / 0.84 |
|  1,000 |     1.70 / 0.11 |      18.77 / 9.72 |       15.86 / 6.47 |
| 10,000 |    16.66 / 0.11 |    165.86 / 80.76 |    170.07 / 100.41 |

两次读取合并成一次经过完整校验的快照，避免版本号与分页内容来自不同的时间点。两个持久化适配器仍会按事件总数校验整条链。本次样本不足以支持默认切换数据库，保留当前存储选择。更大规模评估应覆盖多线程写入、异常断电和迁移回滚。

## 复测记录

- 初始化请求带未声明的顶层字段时，协议校验拒绝请求。迁移到已有的 features 协商数组，重跑新旧两条审批路径。
- 同一个 Hook 超时样本经 trace 与 replay 两次均返回 timeout，执行标记为 false。篡改记录与跨会话回放会被拒绝。
- VS Code 单元测试的 CDP 弹窗用例在并行执行时两次超过 2 秒。未改断言和时限，串行执行全部 382 项通过。并行稳定性仍待观察。
- 未运行 VERIFY01 36+9 或付费模型。正式发行门禁与本地回归结果分别记录。

本机 CLI 20 个定向测试文件，459 项通过，2 项跳过。Agent Protocol 22 项、Agent SDK 125 项、JetBrains ChatEventsTest 56 项和桌面任务历史组件 2 项通过。运行时预算审查脚本覆盖 88 个源文件。三个网站的 52 个页面在独立部署目录通过检查。

### 工具结果未知时的跨端回放

触发样本为 `{"type":"tool_result","tool":"write_file","event_id":"evt-77","seq":77,"is_error":false,"result":{"status":"unknown"}}`。旧桌面转换逻辑把缺少错误标志或错误标志为 false 的结果都归为完成，JetBrains 的正常分支会显示对勾。VS Code 还可能清除文件草稿检查提示。

现在 CLI 在开启序号和追踪的工具结果上附加独立事件 ID。三端复用同一个编号和序号。显式未知的结果保留为未知，不再确认文件写入，也不清除草稿检查。App Server 的只读恢复页区分已知成功、失败和未知。三端组件使用相同输入做回放。组件回放不能代替真实安装包验收。

此轮 CLI 461 项通过、2 项跳过。VS Code 串行 383 项通过，JetBrains 冒烟检查 1,478 项通过，JUnit 1,086 项通过、3 项跳过，桌面端两组测试 57 项通过。另在隔离会话中从 CLI 实际读取历史。未汇报成功状态的工具记录返回 tool.unknown，包含序号和事件哈希，未输出工具内容。

### 子 Agent 达到迭代上限

原用例 `sub-agent-contract-extended.test.js` 让本地模拟模型持续请求 list_dir，把 maxTurns 固定为 1。子任务按上限退出后，失败分支只返回了错误和绑定，导致 iterationCount 丢失。修复后同时保留部分摘要、已用工具、令牌计数、迭代次数和启动回执。原断言保留，并增加对未完成标记、未解决原因和启动限制的校验。扩展回归首次 402 项通过、1 项失败，修复后 403 项通过。合并前述测试并去重后的最终 CLI 回归覆盖 37 个文件，755 项通过，2 项跳过。

## 商店和网站

- VS Code 0.37.240 仍需发布账号持有人确认 Open VSX 发布者协议，公开版为 0.37.238。
- JetBrains 0.4.254 在 Ubuntu、Windows 和 macOS 的 2024.2 与 2025.2 六个宿主上通过验证。构建、兼容性检查和上传均通过。首次回读显示等待人工审核。2027-01-01 再次查询确认 approve 和 listed 均为 true，hidden 为 false。[商店 0.4.254](https://plugins.jetbrains.com/plugin/download?rel=true&updateId=1245164) 可直接下载。商店 ZIP 的 SHA-256 为 `cad091f4e98217eb9fb3105c29473c1c3e426838ac2687f9a2629ad992b1ea8d`。已核验插件 ID 和版本，商店版与 Actions 归档版的 ZIP 摘要不同，解压后逐项比对的两个文件完全一致。
- 网站提交 `7428c483e0` 保留商店公开版，提供两个经过校验的 [IDE 安装包说明](https://docs.chainlesschain.com/chainlesschain/cli-update-2027-01-01-203.html)。两个 IDE 包与已发布 CLI 0.166.203 配套，均不含后续源码修复。

## Open VSX 可信发布

提交 `8698560bfb` 将官方仓库 `chainlesschain/chainlesschain` 的 `ide-extensions.yml` 切换至 Open VSX OIDC。只有通过制品来源和公开 CLI 复核的发布任务能够申请 ID 令牌。补发入口使用原标签运行 `53107472354` 的不可变制品 `18387918653`，不会重建 VSIX。原始 GitHub 记录、版本、字节和工作流关联已通过本机复核。发布流程测试 24 项通过，工作流语法和商店校验器自测均通过。命名空间所有者需要在 Open VSX 签署发布协议并配置可信发布者。

[官方仓库的 OIDC 补发](https://github.com/chainlesschain/chainlesschain/actions/runs/53152386010/job/164594659966)已于 2027-01-01 14:34 UTC 实际执行。上游 CLI、原运行的宿主检查、标签和 VSIX 摘要复核均通过。Open VSX 回执为 `No trusted publisher matches the presented token.`，该回执不能区分未登记、配置字段不匹配和账号状态问题。0.37.240 的公开接口仍返回 HTTP 404，0.37.238 可下载。Microsoft Marketplace 本轮未发布。

由命名空间所有者登录 [Open VSX 个人资料](https://open-vsx.org/user-settings/profile)，确认 GitHub 和 Eclipse 账号关联、发布协议状态及命名空间所有权。在[可信发布者](https://open-vsx.org/user-settings/trusted-publishers)核对扩展 `chainlesschain.chainlesschain-ide`，仓库 `chainlesschain/chainlesschain`，工作流文件名 `ide-extensions.yml`，环境名 `open-vsx`。完成后先查询目标版本，仍未上架时只重跑上述运行中的失败任务，并对照原 VSIX 复核商店下载文件。详见 [Open VSX 可信发布说明](https://github.com/eclipse-openvsx/openvsx/wiki/Trusted-Publishing)。

网站提交 `37cfaa10ca` 已通过 `20270101-143434-37cfaa10ca-docs` 部署，保留部署前备份。更新了根目录中英文 README、CLI 和 IDE 的发行说明，以及 [官网](https://www.chainlesschain.com)、[用户文档](https://docs.chainlesschain.com/chainlesschain/cli-update-2027-01-01-203.html)和[设计文档](https://design.chainlesschain.com/release-runtime-update-2027-01-01-203.html)。经公网逐页校验，用户文档 28 页、设计文档 12 页、官网中英文 12 页共 52 页与构建产物一致。

## 发布后源码复测

### 请求证据与 Agent Center

同一请求标识重复使用时，请求页拒绝归属，Agent Center 原本仍保留最近一次请求体摘要。新增回放首次 1 项失败、34 项通过。现在两处都拒绝歧义记录。投影只在相同调用和请求身份下关联逻辑输入、物理请求准备、重试和用量结算。输出仅含计数、允许的类型、阶段、原因和摘要。适配器已准备请求体并不能证明服务端已收到或计费。

使用本地 OpenAI 和 Anthropic 适配器回环测试，核对摘要及有绑定和缺少绑定两条路径。没有可验证来源关联时保留 `projection_unbound` 和空值。另用临时工作区运行流式会话，写入压缩事件后，从真实 CLI 入口分别运行 `context --request-page` 和 `context --agent-center`。两个入口的摘要一致，读取不改写日志，附加伪造记录后均以错误退出且不泄露内容。定向复测 35 项、扩展回归 13 个文件 113 项均通过。未调用外部模型。
