# VERIFY01 36+9 公开版 0.166.170

本轮使用 npm CLI `0.166.170`、Open VSX `0.37.206` 和 JetBrains Marketplace `0.4.218`。冻结 36 个项目任务和 9 个独立首次运行样本，沿用 Windows、Linux 和 macOS 的原定分配。生成使用 LK `gpt-6.2-sol`，每个样本上限为 40 个模型轮次和 48 次实际请求。生成结束后由独立验收检查候选文件和任务约束。[公开包身份](../verify01-package-sets/2026-12-02-lk-public170.json) · [项目修订](../verify01-project-revisions/2026-12-02-lk-public170.json) · [36+9 运行](https://github.com/longfa/chainlesschain/actions/runs/46900235363)

## 复现与修复

| 入口      | 触发条件与修复前证据                                                                                                                                                                             | 修复后的同条件回归                                                                                                                                                                                        |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CLI       | 固定回复连续执行七轮只读工具，第八轮写入 `test.js`。原实现只在剩余 6 轮时发提醒，即使文件尚未保存也跳过最后检查。此测试复现了上一轮 `verify-18` 观察到的持续探索。                               | 第一次提醒后再检查磁盘。仍未保存时分别在剩余 6 轮和 2 轮提醒，已经写入时只发第一次。两种路径均保持 9 次请求并保留交付文件。见 `native-delivery-recovery.test.js`。                                        |
| VS Code   | 注入带 `tests/saved.test.js` 的真实事件格式 `error_max_turns`，重新显示同一会话。宿主发出的转录只有预算耗尽原因，已保存文件提示只存在于原来的 Webview。                                          | 宿主将文件提示随停止原因放入转录，恢复同一会话后仍显示。继续按钮可以预填空白草稿，现有草稿与发送操作仍由用户掌控。见 `vscode-ext-transcript-sync.test.js`。                                               |
| JetBrains | 固定输入包含部分回复的轮次或费用耗尽事件。原映射在无持久化回复引用时把停止原因写入助手回复。费用耗尽时，状态播报仍显示 `ready`。有引用时宿主另有预算提示逻辑，但会覆盖映射层已经给出的交付诊断。 | 统一由事件映射提供预算诊断与状态。宿主分别显示助手文本和停止原因，带持久化引用的成功结果也保留交付核实提示。共享协议夹具检查用户可见文本的顺序。见 `ChatEventsTest.java` 和 `ProtocolFixturesTest.java`。 |

Windows 本地通过 1,482 项 CLI 和 VS Code Vitest 用例。JetBrains Gradle 全量套件 1,047 项通过、3 项跳过。正式样本结果以公开包运行的独立验收为准。[修复候选包构建](https://github.com/longfa/chainlesschain/actions/runs/46903286306)

二进制回放也复现了三项差异。已安装的 CLI `0.166.170` 仅在剩余 6 轮时提醒，修复源码在剩余 6 轮和 2 轮各提醒一次。已发布 VSIX 的转录只保留停止原因，本地打包的 `0.37.207` VSIX 也保留 `tests/saved.test.js`。Marketplace `0.4.218` 的映射把费用耗尽写进回复，本地候选 JAR 独立提供停止诊断和实际状态。VSIX 通过 18 项包检查，JetBrains 公开 ZIP 的 SHA-256 与公开读取凭据一致。

## 候选包复测

三端候选包构建通过。原定 Windows VS Code `verify-02`、Windows JetBrains `verify-03` 及 macOS JetBrains `verify-18` 曾在前轮遇到过轮次耗尽，用这三个样本复测候选包。候选包与其任务项目使用同一修复提交 `704219f7aab198287c6430fbd41134a6e636566a`，沿用 40 轮和 48 次请求上限。候选运行按现有工作流配置使用 32,768 token 规划窗口。PR 另将 VS Code 版本递增到 `0.37.207` 以满足版本检查。[候选包身份](../verify01-package-sets/2026-12-02-lk-public170-fix-candidate.json) · [候选项目修订](../verify01-project-revisions/2026-12-02-lk-public170-fix-candidate.json)

Windows VS Code `verify-02` 和 Windows JetBrains `verify-03` 均完成候选生成并通过独立验收。[VS Code 复测](https://github.com/longfa/chainlesschain/actions/runs/46906344492) · [JetBrains 复测](https://github.com/longfa/chainlesschain/actions/runs/46906345243)

## 本轮发现的问题

公开版 Windows JetBrains `verify-21` 在第 22 次模型响应后触发 `CC_AGENT_REPEATED_FILE_READ`。运行期间先写出了 3,500 字节的 `verify-followup-21.test.js`，随后六批重复读取未取得进展。重启前快照与最终交付副本的 SHA-256 一致，均为 `914c70f0fafc7e692b3dccefb1d9063d342b294fe9edac761456d865f4bd51d8`。原生生成失败，候选内容留待独立验收。[失败任务](https://github.com/longfa/chainlesschain/actions/runs/46900235363/job/143538264292)

Linux VS Code `verify-32` 在第 35 次模型响应后触发同一保护。运行已写出 2,922 字节的 `verify-followup-32.test.js`，文件 SHA-256 为 `c962eb02d0eefdc909ac516e2596f1cdb93dbea6d6e5b53ebddd7a9d67de294c`。两个入口都保留原始失败和候选供验收。[失败任务](https://github.com/longfa/chainlesschain/actions/runs/46900235363/job/143557073540)

CLI 在已确认预期文件被本轮改动、没有待处理写入的情况下，允许用当前预算内的一轮生成交付摘要。该轮隐藏所有工具。文件仍是占位内容，或模型继续请求工具、输出被截断、没有正文时，循环保留失败状态。`agent-core-read-file-range.test.js` 固定回复重放了已保存、未修改和模型尝试继续写入三个分支。读取循环与交付恢复共 95 项通过、1 项跳过。[新候选包构建](https://github.com/longfa/chainlesschain/actions/runs/46910503949) · [候选包身份](../verify01-package-sets/2026-12-02-lk-public170-read-loop-candidate.json)

`verify-32` 候选复测在第 23 轮已保存交付，最后 8 轮仍持续搜索或读取，最终用尽 40 轮。CLI 现在可在至少六轮连续读取并确认预期文件已有本轮改动后，把最后一个模型轮次用于无工具摘要。模型继续请求工具时，保持预算耗尽结果。两条用例先在旧代码上复现最后请求仍携带工具，修复后对应回归共 97 项通过、1 项跳过。[复测失败任务](https://github.com/longfa/chainlesschain/actions/runs/46914225046/job/143579031525)

CLI `0.166.171`、VS Code `0.37.207` 和 JetBrains `0.4.219` 候选包绑定同一源码 `cffb5260f7b044ee115f71ac4d3b06b2d72d2f34`。该产物用于复测 `verify-32` 和 `verify-18`，以覆盖最后一个模型轮次的交付摘要与 macOS JetBrains 上的历史预算耗尽场景。[候选包构建](https://github.com/longfa/chainlesschain/actions/runs/46920111816) · [候选包身份](../verify01-package-sets/2026-12-02-lk-public170-release171-candidate.json)

## 候选验收问题

Linux CLI `verify-04` 完成生成，候选的计价分组断言失败。它构造了两个各 272,001 token 的同档请求，却要求出现两个分组。用相同输入复查现有实现，结果是一个长上下文分组、两次调用、合计 544,002 token。边界对照的三次调用也归入一个标准分组。错误位于候选断言，本轮保留该样本失败。[独立验收](https://github.com/longfa/chainlesschain/actions/runs/46915837295/job/143587929219)

Linux VS Code `verify-14` 的候选对同一组合法 GIF 与损坏 PNG 提出了冲突的断言，一处要求 `resolveImages` 报告 `Image 2` 并拒绝该组，另一处要求调用成功返回 GIF。实际接口在派发前拒绝整个组合，并报告损坏项位置。[独立验收](https://github.com/longfa/chainlesschain/actions/runs/46915837295/job/143587929352)

Windows VS Code `verify-11` 的原实现与候选检查通过。变异版把已完成的交互暴露为待处理状态，候选在到达断言前因交互已结算而抛出异常。验收要求候选通过断言识别变异，本样本按 `MUTANT_NOT_REJECTED_BY_ASSERTION` 记录失败。[独立验收](https://github.com/longfa/chainlesschain/actions/runs/46915839149/job/143588408386)

## 宿主准备失败

- Linux JetBrains `verify-15` 在 Gradle 配置阶段从 Maven Central 拉取 Kotlin BOM 等依赖时收到 HTTP 429，宿主自动重试仍受限。两个准备阶段都早于模型生成。[原始任务](https://github.com/longfa/chainlesschain/actions/runs/46900235363/job/143562233712)
- Linux JetBrains `verify-24` 的 Gradle 日志显示无法解析 Kotlin BOM、JetBrains `structure-base` 等依赖。运行停在宿主准备，尚未开始模型生成。[原始任务](https://github.com/longfa/chainlesschain/actions/runs/46900235363/job/143563485468)

两项均用同一公开包和原 Linux JetBrains 宿主配置重试。[宿主重试](https://github.com/longfa/chainlesschain/actions/runs/46912475421)

`verify-15` 在重试中完成原生生成并通过独立验收。`verify-24` 重试时 Gradle 准备成功，随后模型提供方返回 `HTTP 403 / DIAGNOSTIC_LK_PROVIDER_ERROR`，运行仍失败。两次 `verify-24` 的失败分别发生在宿主准备和提供方请求阶段。[重试通过任务](https://github.com/longfa/chainlesschain/actions/runs/46912475421/job/143581098442) · [重试失败任务](https://github.com/longfa/chainlesschain/actions/runs/46912475421/job/143572713327)

默认 macOS 执行器长时间未分配。同仓库 `macos-15-intel` 已完成 VS Code 宿主诊断，也已分配 JetBrains 诊断宿主。将未启动的 15 个样本改用该原生执行器，按实际 `darwin/x64` 记录。[宿主诊断](https://github.com/longfa/chainlesschain/actions/runs/46903964191) · [CLI 样本](https://github.com/longfa/chainlesschain/actions/runs/46916597257) · [VS Code 样本](https://github.com/longfa/chainlesschain/actions/runs/46916598305) · [JetBrains 样本](https://github.com/longfa/chainlesschain/actions/runs/46916596395)
