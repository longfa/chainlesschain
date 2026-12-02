# LK GPT-6.2 Sol 的公开 CLI 与 IDE 36+9 诊断

本轮用 LK 聚合平台的 `gpt-6.2-sol` 执行 36 个项目任务和 9 个独立首次运行。安装包为 CLI 0.166.168、Open VSX 0.37.204、JetBrains 0.4.217，三者均绑定到公开发布提交 `53c6bf14167284cf51ebbdd8cf69ae9701bfb914`。该提交也用作本轮冻结的项目源码。每个样本最多 40 个模型轮次和 48 次物理请求，保留模型默认思考策略。实际费用以 LK 账单为准。[公开安装包清单](../verify01-package-sets/2026-12-02-lk-public168.json) · [项目及任务绑定](../verify01-project-revisions/2026-12-02-lk-public168.json) · [原始 GitHub Actions 运行](https://github.com/longfa/chainlesschain/actions/runs/46766136917)

## Windows 和 Linux 的原始成绩

独立验收在断网的 Linux Docker 中读回原始产物，检查候选改动、回归断言和指定的行为变异。严格通过同时要求原生生成及独立验收通过。

| 原生入口  | Windows | Linux |
| --------- | ------: | ----: |
| CLI       |     4/5 |   2/5 |
| VS Code   |     3/5 |   5/5 |
| JetBrains |     1/5 |   3/5 |
| 合计      |    8/15 | 10/15 |

30 个样本中 26 个完成原生生成，18 个严格通过。常规任务通过 13/24，首次运行通过 5/6。`verify-02` 和 `verify-03` 的候选各自通过独立检查，原生生成轮次耗尽使两项严格验收失败。[Windows 验收](https://github.com/longfa/chainlesschain/actions/runs/46777429865) · [Linux 验收](https://github.com/longfa/chainlesschain/actions/runs/46777463112)

## 45 个功能样本的最终结果

33 个样本在原计划平台完成执行，另外 12 个在 Windows 或 Linux 执行等价功能用例。45 个样本均有生成与独立验收记录，39 个通过生成阶段。首次严格验收 23/45，修正基线判定后用同一批产物重验，严格通过 25/45，含常规任务 19/36、首次运行 6/9。[逐项结果、运行与产物 ID](results.json)

| 覆盖范围             | 样本 | 生成通过 | 首次严格通过 | 修正验收后 |
| -------------------- | ---: | -------: | -----------: | ---------: |
| 原计划平台           |   33 |       28 |           18 |         20 |
| Windows CLI 替代     |    4 |        4 |            3 |          3 |
| Linux VS Code 替代   |    5 |        5 |            1 |          1 |
| Linux JetBrains 替代 |    3 |        2 |            1 |          1 |
| 合计                 |   45 |       39 |           23 |         25 |

## 修复和复验

| 触发样本    | 原因与修复                                                                                                                                     | 复验                                                                                                                                                                                                                            |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `verify-02` | Windows VS Code 的诊断入口缺少可选的预算保存提醒。候选 CLI 支持该入口，提醒及继续执行仍受原定请求和文件范围限制。                              | 控制测试触发提醒。候选 CLI 配合公开 VS Code 插件通过严格验收，用了 30 次请求，提早完成交付。 [证据](../evidence/verify01-lk-public168-verify02-vscode-budget.json)                                                              |
| `verify-29` | Windows VS Code 的诊断请求在抵达本地代理前发生 `ECONNRESET`。本地诊断代理完成每个响应后关闭连接。                                              | 同一公开包与冻结源码通过严格验收，用了 5 次请求。发生重置的具体套接字仍未确定。 [证据](../evidence/verify01-lk-public168-verify29-local-transport.json)                                                                         |
| `verify-03` | Windows Node 22.12.0 / libuv 1.49.1 的路径和句柄卷标识不同，JetBrains 验证脚本拒绝已生成的文件。复用可信父目录文件身份校验后保留重启前的快照。 | 同一 Windows JetBrains 样本通过独立验收，1844 字节快照与最终候选 SHA-256 一致。使用 38 次请求。 [证据](../evidence/verify01-lk-public168-jetbrains-snapshot.json)                                                               |
| `verify-06` | Linux JetBrains 的 Gradle 准备阶段收到 Maven HTTP 429，模型请求为零。诊断脚本保留首个宿主错误，宿主成功后才检查恢复握手。                      | 同一公开包严格通过，用了 9 次请求。 [证据](../evidence/verify01-lk-public168-verify06-maven-limits.json)                                                                                                                        |
| `verify-33` | VS Code 原有上限提示只显示在对话记录。批量添加有效图片，超限错误未送达读屏状态区。修复后通过已有的播报队列发布错误。                           | 定向回归用同一输入从失败变为通过，前四张仍全部保留。三个相关测试文件通过 45 项，VS Code 单元测试共通过 360 项。原候选断言的 DOM 角色与现有实现不同。 [证据](../evidence/verify01-lk-public168-verify33-image-announcement.json) |

独立验收器在 `verify-16`、`verify-21` 和 `verify-22` 执行候选前中止。Linux 上的可信基线按平台跳过 Windows 专项用例，Vitest 输出 `skipped`，验收器原先只识别 `pending`。修复后三份原始报告均通过基线验证。候选与变异测试继续要求实际执行。托管复验从原产物重新验收，`verify-21` 和 `verify-22` 严格通过，`verify-16` 的候选未识别出指定变异。[基线失败及重放证据](../evidence/verify01-lk-public168-vitest-baseline-skips.json)

其余候选失败各自保留原始判定。例如 `verify-28` 将下拉框值设成了夹具没有提供的选项，`verify-04` 的费用对照遗漏缓存写入时长，`verify-31` 声明的故障注入未接到实际调用。`verify-30` 的基准和候选均通过，变异版产生了解码异常，未满足要求的行为断言判定。Windows JetBrains 首次运行的候选把项目已明确列价的 Claude 5.5 型号当成未知型号。复验保留独立结果，原批次成绩固定在对应产物。

功能替代批次的失败也保留阶段。两份 `verify-08` 候选分别从错误的投影事件读取消息，以及把有意保留的分支系统标记算进可见消息。另有分页数量假设错误（`verify-07`）、对未知表单格式的安全回退预期错误（`verify-26`）、变异仍通过（`verify-17`）及权限变更原因预期错误（`verify-36`）。`verify-18` 收到预算保存提醒后用尽 40 轮，3597 字节的候选快照与最终候选一致。其独立候选检查和变异检查通过，生成没有成功结束，严格结果为失败。[逐项记录](results.json)

## macOS 队列与功能替代

原批次 macOS 留下三份交付。CLI `verify-16` 与 JetBrains `verify-09` 完成原生生成。JetBrains 首次运行在收到预算保存提醒后继续调用模型，40 次请求后用尽轮次，已保存 1615 字节的候选快照，状态仍为生成失败。其余 12 个用例分配给 Windows 或 Linux，原生队列在两项在跑作业结束后停止。已排队的 macOS 26 补跑取消。最初的补跑曾因新增预检缺少默认值失败，修正后成功排入队列，预检失败期间模型请求为零。[首次运行队列记录](https://github.com/longfa/chainlesschain/actions/runs/46766136917/job/143094297192) · [JetBrains 首次运行记录](https://github.com/longfa/chainlesschain/actions/runs/46766136917/job/143111502092) · [macOS 26 首次预检](https://github.com/longfa/chainlesschain/actions/runs/46779882152)

替代用例沿用原样本 ID、公开安装包、冻结源码、模型及预算，实际宿主为 Windows CLI 4 项、Linux VS Code 5 项、Linux JetBrains 3 项。首次运行样本使用独立工作区和配置，照常经过独立 Linux Docker 验收。运行产物同时记录原计划平台和实际宿主，功能替代可以检验相同用例，macOS 安装、权限和宿主细节仍以原生证据为准。新增选择和验收约束通过 218 项预检。[Windows CLI](https://github.com/longfa/chainlesschain/actions/runs/46781422765) · [Linux VS Code](https://github.com/longfa/chainlesschain/actions/runs/46781422718) · [Linux JetBrains](https://github.com/longfa/chainlesschain/actions/runs/46781423551) · [macOS CLI 验收补读](https://github.com/longfa/chainlesschain/actions/runs/46781635157) · [macOS JetBrains 验收补读](https://github.com/longfa/chainlesschain/actions/runs/46782206602)

本地 Docker 补充验收的两个尝试都在锁定依赖安装阶段遇到 `spawnSync docker ETIMEDOUT`，候选尚未执行。最终成绩依据托管验收产物。
