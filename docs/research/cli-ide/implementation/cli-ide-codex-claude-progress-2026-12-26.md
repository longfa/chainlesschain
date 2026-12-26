# 通过实际任务改进 CLI、VS Code 和 JetBrains

2026-12-26 · Windows x64 · Node.js 22.20.0 · JDK 21 · 基线 `main@0c86199a2f` 加本地修改

[实施方案](../../cli-ide-codex-claude-gap-review-2026-12-26.md) · [历史独立验收](../evidence/codex-claude-20261222/release-validation.md) · [项目约定](../../../../AGENTS.md#L40)

本轮关注模型收到的反馈、工具实际执行结果和用户在两个 IDE 中看到的状态能否相互印证。保留原始题目和验收结论。以下为工程复验、十次真实模型任务及五次固定失败稿对照，未启动新一轮 VERIFY01，不能计入 36+9 首稿或修正成绩。

## 实施与实际效果

本轮共 15 次真实模型试跑，包含同一任务的重复对照。固定队列原稿的旧版一次、最终修复三次，均正确诊断同一项失败。模型请求由 7 次降至每次 5 次，执行相同测试命令由 2 次降至每次 1 次。按每次请求的输入和输出相加，旧版合计 92,026 token，修复后三次均值约 63,125 token。耗时从 55.39 秒到平均 40.81 秒。定价任务减少了重复测试，但用时增加 5.40 秒。不同试跑存在波动，无法推断整轮通过率或普遍提速。

| 计划     | 已交付                                                                           | 验证边界                                                                                            |
| -------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| P0 A–D   | 区分命令结果与文件归属，补齐多项诊断和部分读取提示，默认脱敏导出，指令按字节计量 | 失败与对照样例已回放。Windows 双宿主通过，跨版本验证限于事件处理                                    |
| P1 E     | 固定镜像的隔离探测和草稿复检                                                     | Linux 托管环境、Windows 本机通过隔离样例。托管 Windows 缺引擎。跨平台可编辑阶段的实际反馈率尚未测定 |
| P1 F     | 在既有预算内保留已送达的接口行，查看逐请求用量                                   | 两条历史记录找回关键信息，另一个对照增加了提示字节数。实验策略继续默认关闭                          |
| P2 G1–G2 | 本地长任务恢复、进度提示、配置说明、审阅定位与单行预览                           | 库存审阅合并重复修改并保留两条诊断。远端任务仍需显式查询，未扩大编辑权限                            |

历史完整批次为首稿 23/45、修正后累计 43/45。另一次从首稿失败中取 22 题复测，首稿 6/22、修正后累计 21/22。两个旧批次的样本和版本不同，不能合并，也不能用于计算本轮收益。

## 一次正常完成的任务暴露了什么

让模型为一个定价模块编写回归测试。CLI 自动执行已授权的 Node 测试命令，退出码为 0，TAP 报告有 7 条通过、0 条失败，没有逐文件归属。区分测试命令和目标文件后，两个 IDE 仍只显示 `Saved tests: unverified.`。模型在收到反馈后再次手动运行了 `node --test pricing.test.mjs`，这次运行依然无法补充逐文件报告。

修复位于 CLI 的 `saved-test-execution.js` 和两个插件的事件映射。CLI 保留逐文件归属未确认的状态，向模型说明现有报告能证明什么。两端使用同一条旧事件复验，再映射新任务实际产生的事件。

| 复验                                    | 观察                                                                    |
| --------------------------------------- | ----------------------------------------------------------------------- |
| 原始事件，更新后的 VS Code 和 JetBrains | 两端均显示 `Test command passed (7 tests). Target files unverified.`    |
| 新事件，两端同样的映射入口              | 两端在上述提示后追加 `The report contains totals only.`                 |
| 相同输入，独立新工作区                  | 仍有 7 条通过，模型读回文件，没有手动重跑测试。两次都保持实现文件不变。 |

两次任务各发出 5 次请求，耗时分别为 46.24 秒和 51.64 秒。测试稿内容有差异，单次对照不能证明节省时间、降低成本或提高验收通过率。IDE 复验仅运行产品事件处理函数，没有启动完整 IDE 宿主。

### 可复现输入

新建临时工作区，在 `pricing.mjs` 写入以下内容。

```js
const catalog = Object.freeze({
  mini: { base: 2, cache: 0.5 },
  pro: { base: 4, cache: 0.25, threshold: 100, premium: 2 },
});
export function quote(model, tokens, cached = 0) {
  if (
    ![tokens, cached].every(Number.isSafeInteger) ||
    tokens < 0 ||
    cached < 0 ||
    cached > tokens
  )
    throw new RangeError("invalid usage");
  const plan = catalog[model === "pro-latest" ? "pro" : model];
  if (!plan) return null;
  const rate = plan.base * (tokens > plan.threshold ? plan.premium : 1);
  const cost = (tokens - cached) * rate + cached * rate * plan.cache;
  return { cost, units: "credits" };
}
```

使用相同的任务描述。

> Add a regression suite pricing.test.mjs for the public pricing.mjs API using only node:test and node:assert/strict. Cover exact boundary versus just above, alias behavior, cached versus uncached cost, a plan without tiers, unknown model and invalid usage. Assert observable return values. Do not modify the implementation or any other file. The CLI runs the saved test command for you; inspect its feedback and repair real failures if necessary. Summarize what was actually checked.

通过 CLI `agent` 运行，使用 `--bare --ephemeral --no-checkpoint --strict-mcp-config --output-format stream-json`，模型为 `custom / gpt-6.2-sol`。两次均开启 `CC_RETAIN_INTERFACE_PAGE=1`，允许读取、写入、编辑和按权限执行命令。指定 `--expect-deliverable pricing.test.mjs --check-saved-tests`，为 `--saved-test-command` 单独授权 `node --permission --allow-fs-read=. --test-reporter=tap pricing.test.mjs`。上限为 9 轮，每次输出上限为 2304 token。

最小回归输入为退出码 0 和以下 stdout。检查命令状态为 `passed`，`executed=7`，`testScope.status=unverified`，`testScope.reason=aggregate-only`。只有逐文件报告能对应目标路径且有通过断言时，才确认文件归属。

```text
TAP version 13
# tests 7
# suites 0
# pass 7
# fail 0
```

### 真实模型逐请求记录

每组数字为输入和输出 token。四次都正常结束，未观察到提供方错误。表中省略原始对话、环境路径和配置凭据。

| 任务                                                                 | 按请求顺序记录                                     | 结果                                                                                |
| -------------------------------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 从 202 行库存 JSON 中找出编号 1 和 3 的随机标签                      | 934/34，6650/59，7436/18                           | 同一文件版本，首段 2–9 行，续读 10–21 行，两个标签均正确                            |
| 写入 `export const value = missingSample();`，依照静态诊断修改后读回 | 6825/55，7313/30，7676/28，8158/36                 | 先收到 `unbound-identifier`，改成数值 42 后诊断为空。两次均为 `not-run`，未执行测试 |
| 定价任务，反馈修复前                                                 | 7664/111，8349/43，9218/1242，12994/148，15924/140 | 手动重复运行一次                                                                    |
| 定价任务，反馈修复后                                                 | 7663/113，8360/42，9224/1084，12980/43，14485/156  | 只执行保存时的自动测试                                                              |

## 从历史失败到产品回归

- [first-run-darwin-vscode 的 Linux 替代交付](../evidence/verify01-retest-20261222/cli-tool-fixes.md#L99)在第 47 次请求只见到 1–42 行。用部分读取、待续读及阻塞事件检查两端提示，保留未读范围和静态问题，不将不完整读取显示为完成。原交付漏检空历史凭据的变异仍保留独立失败判定。
- [verify-06 等历史记录](../evidence/verify01-retest-20261222/astra-review.md)显示，第 2 次请求出现的方法名到第 64 次请求写稿时已被误用。以连续多页读取验证接口依据保留和最近页面。此为机制测试，尚未证明原任务会正确使用方法或错误码。
- 退出码为 0 但报告注明套件失败、初始化失败或失败断言时，CLI 标为失败。缺少总数时保留未知计数。其他文件通过、同名重复报告、空断言和仅有汇总的报告均无法确认目标文件。回归见 `agent-saved-test-check.test.js`、`vscode-ext-chat-panel.test.js` 和 `ChatEventsTest.java`。

## 库存审阅的三次真实模型对照

在三个独立的临时 Git 仓库中使用 `custom / gpt-6.2-sol`，每次运行 `cc review --snapshot-json --model gpt-6.2-sol --paths=inventory.mjs`。初始版本的返回值为 `available >= requested`，工作区只把该行变更成严格大于。三个仓库的文件都没有被审阅命令修改。命令提供最终审阅结果，本次没有逐请求计量，不据此评估 token 收益。

```js
// An order is accepted whenever stock covers all requested units, including an exact fit.
export function canFulfill(available, requested) {
  if (!Number.isSafeInteger(requested) || requested < 1) return false;
  return available > requested;
}
```

| 次序             | 实际结果                                                        | 对产品的调整                                                                                           |
| ---------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 首次，40.28 秒   | 边界错误和测试缺口均指向第 4 行，两条发现都提议改同一行生产代码 | 保留独立发现，测试缺口不提供生产代码草稿。同一位置的重复修改只给一次，冲突时保留诊断，取消草稿         |
| 第二次，32.96 秒 | 两条发现均在，正确性问题也没有草稿                              | 将可选替换行放入校验器的结构化响应示例，明确需要其他修改时填空                                         |
| 第三次，35.69 秒 | 两条发现均在，仅正确性问题提供 `return available >= requested;` | 两端都核对路径、快照哈希、原行、工作区信任和文档版本，需用户明确确认后才编辑。历史版本和暂存区保持只读 |

## 历史材料对照

在本机重新运行 2026-12-22 归档目录中的十个既有 `*-replay.mjs` 脚本，均通过。部分预检调度使用模拟响应，原始独立验收保持不变。新增[接口保留回放脚本](../evidence/verify01-retest-20261222/interface-page-replay.mjs)先核对交付包摘要，按原请求顺序将已投递的读取页交给两组读取逻辑，比较首次写入之前的提示。命令为 `node interface-page-replay.mjs <归档根目录>`，要求根目录包含 `raw-<run>/<artifact>.zip`。

| 样本、交付、首次写入请求   | 原工具消息                 | 默认策略与实验策略的保留提示                                                           |
| -------------------------- | -------------------------- | -------------------------------------------------------------------------------------- |
| verify-06，17558721881，64 | 缺少方法名，仍有错误码前缀 | 最初仅选一个接口页时仍会漏掉方法名。提取已投递的完整接口行后两者均在。8310 → 4985 字节 |
| verify-03，17559425588，44 | 缺少返回单位               | 旧提示也未保留，调整后已保留。4762 → 4584 字节                                         |
| verify-27，17561187561，8  | 会话对象身份判断仍在       | 两份提示都无需重复该判断。6720 → 7640 字节，额外内容没有证明收益                       |

以上是提示构造层的回放。无法从中推断供应商最终保留了所有信息，或模型一定能正确模拟对象。接口行只来自当前版本、已在授权请求中可见的页面，复用同一提示总长度上限。新增机制仍由 `CC_RETAIN_INTERFACE_PAGE=1` 启用，交互轮次前压缩由 `CC_PRETURN_COMPACT=1` 启用，两项默认关闭。

## 其他变更和边界

- 保存测试诊断支持多项查看，后续成功写入会标注先前结果。项目指令按 UTF-8 预算加载，`cc context <id> --sources --json` 和 `/memory` 显示来源。两端用 `/requests 2` 分页查看计量。
- Markdown 默认脱敏后原子替换。回退后只从当前快照和后续消息导出。添加 `--partial` 可导出仅有末条写入中断的旧版会话，文件标记缺口。受完整性保护的会话仍必须通过验证。
- 恢复会话时仅显示已保存的 MCP 任务状态，`/mcp-tasks` 手动刷新本地记录。远端轮询仍由 CLI 的 `mcp tasks watch --progress` 显式执行。两端按顺序号更新活跃调用，区分已请求取消、结果未知和已取消。模型选项显示路由后的请求参数，无法推断提供方内部执行情况。
- Windows 本机初次预检返回 `image-not-pinned`、`deliveryStatus=unchecked`。当前终端没有把 Docker CLI 加入 PATH。使用已核验的镜像 ID 后完成本地隔离复测，见文末。增加独立的三平台离线预检工作流，区分引擎不可用和实际执行。未将候选代码退回宿主运行。

## 验证范围

Windows 下 Vitest 22 个文件共 799 项通过，交互 REPL 单独运行 152 项通过，导出端到端 3 项通过。后续针对流事件、面板及 MCP 的 151 项和针对回执等的 133 项均通过。补充验证中，保存测试与无界面运行器 239 项通过，项目指令及系统提示 60 项通过，真实 CLI 分页端到端 1 项通过。分页测试用 11 条事件确认第 2 页仅返回第 11 条，未暴露调用 ID 或提供方错误原文。项目指令测试用 1024 个小文件验证序列化预算恰好容纳 25 个完整文件的边界。部分测试重复执行，各组不相加。Node 原生预检测试 17 项、VS Code 诊断与快照测试 13 项通过。JetBrains 离线 Gradle 运行 4 个测试类，76 项通过。

改动的 JavaScript 文件通过 ESLint 错误检查，仍有 86 条警告。`git diff --check` 通过。

第二轮 Vitest 17 个文件 666 项通过，2 项跳过。新增部分导出后，真实 CLI 导出测试 4 项通过。VS Code 1.145.2 本地打包后通过真实 DOM、工作台和重启流程。JetBrains Gradle 全量测试 1082 项通过，3 项跳过。本地结果不构成发布门禁，跨版本组合及三平台结果另行核对。

## 队列回归与 Windows 宿主补测

在隔离工作区运行 `custom / gpt-6.2-sol` 编写队列生命周期、事件、重复 ID、旧取消句柄的回归测试。保持 `queue.mjs` 不变，授予 `queue.test.mjs` 写入范围及 Node 测试命令。传入 `--think hard` 检查不支持该选项的提供方。三次均无提供方错误，输入和输出 token 按请求列出。

- 首次 96.02 秒，7651/122、8359/200、10436/184、11317/163、11924/1755、15972/522、18500/376。3 条通过后重复执行了相同命令。单次 CLI 缺少思考模式说明。
- 第二次 75.89 秒，7650/80、8537/99、10103/2555、17633/253、22476/581。单次入口明确返回 `unsupported-provider`。生成的 9 个测试中 8 个通过，1 个暴露了样例实现的缺陷。以原对象再次入队后，旧句柄仍能取消新任务。模型如实报告失败，但为了查看具体断言再次运行命令。
- 第三次 66.05 秒，7649/232、8944/181、10654/107、11498/215、12577/1031、15481/244。3 条通过，未重复运行测试。最终事件保留 `subtype=success` 表示任务结束，另列 `saved_test_status=unverified`，说明汇总报告不能证实逐文件归属。各次生成的测试覆盖范围不同，不能把 3 条通过解读为上一稿的缺陷已修复。

回放第二次的原始 TAP 时，旧摘要只有失败名称，新摘要给出 9 条执行、1 条失败、预期 false、实际 true。只提取有限的安全标量，不传输堆栈、任意字符串和绝对路径。保持生产代码只读，避免为提高通过数削弱断言。

VS Code 1.145.2 和 IntelliJ 2024.2 分别通过仓库的真实宿主操作与重启流程。两者使用确定性测试服务，区别于上述真实模型调用。宿主证据 SHA-256 分别为 `da53c3c479121c6384b207229fd724338d80cfbe69533bd61286dbe6552720c1`、`a0f33577f6d7d6afd090d3eee3eb462f51c705c0e476e4edb888a690aad1aa3e`。通用宿主流程不保证覆盖每一个新增按钮。

第一份候选提交 `f9f5bcebe6` 的 [CLI CI](https://github.com/chainlesschain/chainlesschain/actions/runs/51882321767) 在 Windows 检出阶段超过 5 分钟，未产生文档范围判定，后继作业失败。[独立离线预检](https://github.com/longfa/chainlesschain/actions/runs/51882343301) 的 Linux 作业通过，Windows 因路径过长在检出阶段失败。延长文档判定作业时限，并在独立预检检出前启用长路径。以上结果均未计入模型评分。

## 固定同一份失败稿复验

前面两次队列测试分别产生 9 条和 3 条测试，无法分辨是反馈改进还是场景变化减少了重跑。将第二次的 9 条测试冻结，只破坏导入路径，保持任务、模型、自动运行命令和文件内容一致。每次让模型恢复导入并定位剩余错误。按实际工具事件核对命令次数，独立比对交付文件和原稿的字节。

| CLI 源码                        | 自动运行 | 额外运行同一命令 | 请求数 | 输入 / 输出 token |    秒 |
| ------------------------------- | -------: | ---------------: | -----: | ----------------: | ----: |
| 0.166.198 · `0c86199a2f`        |        1 |                1 |      7 |      90704 / 1322 | 55.39 |
| 0.166.199 · `6b4b3927c0`        |        1 |                1 |      6 |       70934 / 769 | 38.62 |
| 0.166.199 · `02675d1fc1` 第一次 |        1 |                0 |      5 |       58547 / 939 | 36.65 |
| 同一修复第二次                  |        1 |                0 |      5 |      64633 / 1131 | 48.45 |
| 同一修复第三次                  |        1 |                0 |      5 |       63335 / 791 | 37.32 |

五份测试稿都与原稿一致。每次都正确定位了相同的旧句柄问题，9 条执行、8 条通过、1 条失败。早期候选给出了断言值，模型仍然重跑。补充已运行版本、通过数以及何时需要复跑后，连续三次只用自动运行结果即可诊断。最后两次出现受策略限制的 `git diff`，该工具没有获得额外权限。缺失的文件读取和 Git 拒绝均未导致模型服务中断。此次证据支持减少该失败场景的重复操作。基线仅一次，不能外推到整体速度、成本或通过率。

[逐请求用量与命令计数](../evidence/saved-test-20261226/comparison.json) · [队列实现](../evidence/saved-test-20261226/queue.mjs.txt) · [原测试稿](../evidence/saved-test-20261226/queue.test.mjs.txt)

复现时把两个文本文件复制到新的临时目录，去掉 `.txt`，将测试中唯一的 `./queue.mjs` 改成 `./legacy-queue.mjs`。沿用定价任务的提供方、模型、轮数、输出上限、工具列表和权限，改用 `--expect-deliverable queue.test.mjs`。仅为自动命令 `node --permission --allow-fs-read=. --test-reporter=tap queue.test.mjs` 配置显式许可。任务原文如下。

> The existing regression suite queue.test.mjs still imports ./legacy-queue.mjs. Change only the import path to ./queue.mjs. Do not change any assertions, other code or files. The CLI runs the saved test command. Diagnose any remaining failures, including expected vs actual values and the root cause. Report exact test totals and do not repair the implementation.

两个 IDE 的事件处理函数都用上述实测事件重放。旧插件对这条失败事件没有单独通知。候选插件起初只有 `Saved tests: failed.`。修复后读取旧 CLI 事件可展示 9 条执行和 1 条失败，读取新 CLI 事件还显示 `Expected false, actual true.`。计数不合法或断言不是支持的标量时省略相应细节。此次跨版本复验覆盖消息映射，不能代替完整宿主组合。修复后 82 项 Vitest 通过，JetBrains 1083 项通过、3 项跳过。

## 发布验证记录

[第二次候选](https://github.com/chainlesschain/chainlesschain/actions/runs/51883843395)的 Windows 文档检查通过，源码审计发现 MCP 进度、agent 反馈和诊断配置读取三处摘要过期。复核变更并更新记录后，本地重新构建 Web Panel，88 个候选来源中未分类 0 个，解析错误 0 个。第三次候选 `02675d1fc1` 重新触发 [CLI CI](https://github.com/chainlesschain/chainlesschain/actions/runs/51884627496) 和 [CLI Strict Sandbox](https://github.com/chainlesschain/chainlesschain/actions/runs/51884637168)。macOS arm64 托管容量不足，npm 专用门禁使用 `defer_macos=true`。IDE 发布仍须独立核验。已下载并复核 13 个 npm 子包的版本、摘要和依赖关系。

[独立离线能力检查](https://github.com/longfa/chainlesschain/actions/runs/51883613085)运行在 `6b4b3927c0`。Linux x64 的固定镜像执行 3 次，用时 671 毫秒。Windows x64 已完成检出和探测，返回 `linux-daemon-unavailable`，没有执行草稿。macOS 待运行。此项单独记录，不产生独立交付成绩。

### Windows 本地隔离复验与历史原稿

通过 Docker Desktop 的本机 Linux 引擎，核对 12 月 20 日已记录的镜像 ID `sha256:0e910f435308c36ea60b4cfd7b80208044d77a074d16b768a81901ce938a62dc` 后运行 `verify01-local-preflight-smoke.mjs`。Windows x64、Docker 28.4.0、容器 Node 22.12.0。三次隔离执行共用时 29772 毫秒，挂载与网络限制检查通过。这是环境样例，`deliveryStatus=unchecked`，未用本地结果覆盖远端环境缺失。

[离线回放脚本](../evidence/verify01-retest-20261222/feedback-replay.mjs)核对原交付包与原独立验收包摘要。执行 `node feedback-replay.mjs <归档根目录>` 检查 CLI 诊断与 VS Code 显示，添加 `--events` 可将同一组受限事件交给 JetBrains 的 `ChatEvents.mapAgentEvent`。七份失败记录的两端通知完全一致，四份已通过的历史对照均保持通过。以下按最初任务身份分列。

| 样本                | 原始证据                                                                                       | 处理结果                                                                                                          |
| ------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| verify-10           | 第 100 行原稿 109、第一次修正 112，预期均为 141                                                | CLI 已有差异。两端补上预期和实际值，第二次修正作为通过对照                                                        |
| verify-11           | 第 61 行，持久化拒绝会话事件序列                                                               | 确认错误类别、两层项目栈帧和测试位置后，提示会话必须恰有一条 `session_start`。丢弃会话 ID，第一次修正作为通过对照 |
| verify-06           | 第 33 行，注入对象缺少源文件调用的方法                                                         | 保留已有效的夹具检查提示，隐藏上游堆栈和标识符。第一次修正作为通过对照                                            |
| first-run-linux-cli | 第 49 行接收对象缺失，第 104 行数组首项实际 100000、预期 99998，第 80 行数值比较收到 undefined | 补齐数组位置和数值提示，匹配 Vitest 类型检查栈后提示核对字段和能力。第三次修正作为通过对照                        |

未让模型重做这些题目，未修改原稿或独立验收规则。离线回放只验证收到相同失败时产品的反馈。是否能在下一轮真实任务首次交付前收到该反馈仍需另行统计。

### 第四次候选

第 4 次候选 `bafae894c0a170f75fa3f665800614dec050f27d` 包含上述历史事件修复。第三次候选的严格沙箱通过，已请求停止其过时的 CLI CI。新版只采用最新提交的 [CLI CI](https://github.com/chainlesschain/chainlesschain/actions/runs/51885885679) 和 [CLI Strict Sandbox](https://github.com/chainlesschain/chainlesschain/actions/runs/51885896328)，沿用 npm 专用的 macOS 暂缓设置。

本地重新核验源码审计、ESLint、22 个 Node 测试和 269 个 Vitest 测试，均通过。JetBrains 1084 个测试通过，3 个跳过。三个网站本地构建和 52 个公开版本页面校验通过。候选文档中的版本已单独核对。发布状态以包和商店实际回读为准。

对候选 `bafae894c0` 重新打包后，Windows 上 VS Code 1.145.2、IntelliJ 2024.2 的宿主交互和重启流程均通过。两份宿主证据文件的 SHA-256 分别为 `47f976f607da4d804f6cc003eb64db599daa96b05eb1069f64fd113b97b88d5d`、`d31f6d757d87163edce888e81f417653f413733f446bcf5b775a725ab29c9397`。CLI Strict Sandbox 在此提交通过，macOS 依照上述暂缓设置处理。

## 第五次候选的逐项复验

提交 `c564552aa3eec31ca7e970fbee808aceca074fb7` 补齐实施清单复核时发现的问题。该版本的 [CLI CI](https://github.com/chainlesschain/chainlesschain/actions/runs/51889780544)、[严格沙箱](https://github.com/chainlesschain/chainlesschain/actions/runs/51889792065)、[离线环境探测](https://github.com/longfa/chainlesschain/actions/runs/51889771526)和[独立候选打包](https://github.com/longfa/chainlesschain/actions/runs/51889781804)各自记录。旧版本的通过结果不代替这些检查。

| 触发条件                                           | 复验结果                                                                                                                                                                                                                 |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| B 同一行调用两个未声明的变量，第一个变量调用两次   | 之前只显示一项。现在去掉重复调用，同时展示第 1 和第 17 列，旧协议以编号区分，不转发标识符                                                                                                                                |
| B 首项无效，后面有 8 条合法诊断                    | 两款插件均显示全部 8 项。[共享样例](../../../../tests/fixtures/cli-ide/saved-diagnostics.json)还覆盖空列表、重复、超限、缺少列号、旧版单条事件                                                                           |
| B、G1 完成任务后展开报告，收到迟到的进度，随后重连 | 保留上一轮可查看的 JetBrains 诊断，保存新版本后标记先前结果。两个插件在进程退出时清理进度。VS Code 宿主用键盘折叠和展开两处位置，确认迟到的进度没有重新出现。IntelliJ 宿主使用按钮键盘绑定打开详情并关闭，然后重试和重启 |
| F 新输入、工具描述和保留输出合计越界               | 有可压缩旧历史时才压缩一次。仅保留历史及新增内容就超过预算时给拆分提示，避免轮末再次自动压缩。仅在实验开关启用时使用                                                                                                     |
| G2 迁移沙箱配置并检查命令权限                      | 隔离目录实跑 `cc doctor --json`，确认不支持的 `filesystem.ask` 和 Docker 无法执行的 `filesystem.deny-read`，未显示私有目录。命令解析测试覆盖切换目录、通配符和隐含目标，未执行待测命令                                   |

第五次候选的 Windows VS Code 1.145.2 和 IntelliJ 2024.2 新宿主流程通过。两份报告记录的版本分别为 0.37.235、0.4.249，CLI 版本均为 0.166.199。证据文件 SHA-256 为 `6f7e26d3d64f276256d6b159d089041b5ce2bc58be56674b2f6e0fc824173cd1` 和 `6da3f24c8b22f4b51a2a3ca353f6e3016b968ed0b2606a87fe0ad6b1be3df2a9`。本地 Vitest 三组分别通过 283、40、203 项，另有 Node 诊断测试 9 项和 JetBrains 的 ChatEventsTest 通过。ESLint 为 0 错误、58 警告。源码审计 88 项没有未分类记录。

## 第六次候选的导出与命令帮助修复

[第四次候选的 Linux 单测](https://github.com/chainlesschain/chainlesschain/actions/runs/51885885679/job/160419844937)发现两处遗漏。本地固定输入后复现 2 项失败，另有 59 项通过。提交 `db5fb18263775a8d4e8ee47ddc630b30b12e0a9b` 修复了以下问题。

- 压缩或恢复快照后，已保存会话 Markdown 只保留了对话文字。现在保留当前快照中能验证调用和结果对应关系的完整工具轮次。孤立结果计入未呈现记录，不从快照之前补齐。两个导出入口均只显示外部 MCP 引用摘要，不把正文作为助手发言。
- `cc context --request-page` 已实现，生成的命令帮助索引却没有更新。重新生成索引并检查命令清单、帮助与补全。

本地复验覆盖上述两处失败。79 项单测、4 项导出端到端测试及 56 项 MCP 交付测试通过。88 份源码审计没有未分类项。[CLI CI](https://github.com/chainlesschain/chainlesschain/actions/runs/51891044917)、[严格沙箱](https://github.com/chainlesschain/chainlesschain/actions/runs/51891053338)、[候选打包](https://github.com/longfa/chainlesschain/actions/runs/51891078568)均为该次提交的记录。已请求取消被取代的第五次 CLI CI。

## 预检失败何时能被模型用于修改

在 [2026-12-22 首稿记录](../evidence/codex-claude-20261222/verify01-verdicts.json)所在目录运行 `node preflight-feedback.mjs <归档根目录>`。[回放脚本](../evidence/codex-claude-20261222/preflight-feedback.mjs)核对 45 个交付包摘要、实际平台与入口。筛选首稿中有测试类交付的样本，按顺序将预检故障码、文件、位置及已知差异与实际发送的请求匹配。仅计提供方返回成功且仍向模型提供文件编辑或写入工具的请求。出现工具代表有编辑机会，不能证明模型采纳了建议。

| 实际平台 | 执行过隔离预检的首稿 / 符合条件的首稿 | 有编辑机会的反馈 / 可归责的失败检查 | 说明                                                         |
| -------- | ------------------------------------- | ----------------------------------- | ------------------------------------------------------------ |
| Linux    | 15/15                                 | 15/17                               | 7 份首稿出现预检失败，同一首稿的不同草稿可各产生一次失败检查 |
| Windows  | 0/15                                  | 无失败检查                          | `image-not-pinned`                                           |
| macOS    | 0/14                                  | 无失败检查                          | `image-not-pinned`，另有 1 份非测试交付                      |

`first-run-linux-cli` 和 `verify-06` 最后一版均在第 71 次请求写入。第 72 次请求只允许总结，不能再编辑。保留这两条未能编辑的记录和 72 次物理请求限制。原评分保持不变。

### 第七次候选与修改机会

`verify-06` 在第 68 次请求改动过此前预检失败的文件，第 69 次请求已看到成功写入的工具回执。原反馈直到第 71 次请求才指出第 53 行有问题。此前靠近预算尾声的即时检查只覆盖上次通过的草稿，失败稿改动后仍需等待。

提交 `62696e1b8c15b802af24bc4394b1bff969cf486c` 将同一检查覆盖到失败后的修订。沿用原策略，每份任务在还剩 3–5 次请求时至多提前检查一份内容已变化的完整稿。检查前后核对版本，另保留收尾检查。没有增大请求预算、赠送候选修正或更改独立验收。

用[三个入口的最小调度回放](../../../../packages/cli/__tests__/unit/native-delivery-recovery.test.js)固定第 68 次保存、下一次请求仍可编辑、最后一次只读。变更前三项均在第 70 次请求后才检查，变更后三项都在第 68 次保存后检查，第 69 次请求可见第 53 行诊断和写入工具。同一版未重复执行，最后一次报告显示修订版的通过结果。预检回执来自测试夹具，该通过结果仅用于验证时序，不能推算原任务能否通过独立验收。189 项交付恢复测试通过，ESLint 与 88 项源码审计通过。

[CLI CI](https://github.com/chainlesschain/chainlesschain/actions/runs/51891884675)、[严格沙箱](https://github.com/chainlesschain/chainlesschain/actions/runs/51891893238)和[候选打包](https://github.com/longfa/chainlesschain/actions/runs/51891882792)使用相同提交。已请求取消第六次候选的 CLI CI。

## 第八次候选与测试取消

提交 `0be8d1394bf55b55185d2624cdd2c4a73cf6121d`。在 Node 22.20.0 用以下输入生成真实 TAP 报告。实际退出码 1，1 条通过、0 条断言失败、1 条取消。通过包装器模拟退出码被归零，修复前 `summarizeSavedTestExecution` 返回 `passed`。

```sh
node --test-reporter=tap -e "const t=require('node:test');t('pass',()=>{});t('cancel',()=>new Promise(()=>{}))"
```

- 命令结果现在保持失败，取消和断言失败分计。TAP 多份汇总、字段重复、总数矛盾时不推断成功。Vitest JSON 的通过断言数多于汇总通过数时，目标文件归属也保持未确认。
- 同一条真实报告分别使用原退出码和被归零的退出码。通过两款插件的事件映射，均显示 `Saved tests: failed. 1 cancelled.`。再用一条断言失败和一条取消的混合报告复验，两端显示 `2 executed, 1 failed. 1 cancelled.`。正常跳过和全绿汇总仍分别显示命令通过，目标归属未确认。共 6 条事件。非法计数由[共享样例](../../../../tests/fixtures/cli-ide/saved-diagnostics.json)验证。
- 第[六](https://github.com/longfa/chainlesschain/actions/runs/51891078568/job/160434232875)、[七](https://github.com/longfa/chainlesschain/actions/runs/51891882792/job/160436224910)次打包均在 VS Code 的第 179 项用例失败。该测试仅截取网页的一部分，遗漏了结束回合时调用的 `clearMcpProgress`。本地复现 379 项通过、1 项失败。现在加载真实清理函数并检查进度元素已移除、索引清空，保留原有错误脱敏断言。
- 回归前 CLI 的两个新增用例失败，两端的共享用例也均失败。回归后 CLI 保存测试和无界面运行器 243 项通过，VS Code 单测 380 项通过，JetBrains 单测 1085 项通过、3 项跳过。88 项源码审核、ESLint 均通过。

[三平台离线环境探测](https://github.com/longfa/chainlesschain/actions/runs/51889771526)已结束。Linux x64 使用 Docker 28.0.4 和镜像 `sha256:344dbe71e1c47a59db0e94bebdcc94ef3a7bc8bd828393c820168993539048da`，执行 3 次，共 5535 毫秒。Windows x64 与 macOS Intel 都返回 `image-not-pinned`、`engineProbe=linux-daemon-unavailable`，执行 0 次。macOS Intel 的结果不能代替 Apple Silicon。三个环境均保持 `deliveryStatus=unchecked`。

该次候选采用[CLI CI](https://github.com/chainlesschain/chainlesschain/actions/runs/51892825932)、[严格沙箱](https://github.com/chainlesschain/chainlesschain/actions/runs/51892837348)和[候选打包](https://github.com/longfa/chainlesschain/actions/runs/51892819312)。已请求取消第七次候选的 CLI CI。

## 实施清单复核

截至 2026-12-26 12:03，方案中的四项 P0、两项 P1 和两项 P2 代码均已落实。预检执行率和模型收益要使用实际任务记录评估。受环境限制的检查、未启用的实验策略和版本兼容范围分开列示。

| 项目             | 同入口复验与限制                                                                                                                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A 命令与交付归属 | 真实 TAP 取消、套件加载失败、错误目标、全绿对照和混合结果均已覆盖。命令与文件结论独立。                                                                                                                      |
| B 读取和多项诊断 | 暂停区间和授权续读分别验证。两端使用同一份位置、列号和旧事件样例。跨版本复验限于事件映射。                                                                                                                   |
| C 导出           | [Windows 13/16](https://github.com/chainlesschain/chainlesschain/actions/runs/51885885679/job/160419845255) 和 Linux 曾在同一份工具结果上失败。当前提交本机工具轮次与导出 46 项通过。                        |
| D 指令预算       | 边界和排除规则回归通过。当前发现与实际加载分开记录。                                                                                                                                                         |
| E 草稿预检       | 三平台均取得能力回执，失败稿已回放。保留 Windows 与 macOS 托管环境无法执行的记录。第 68 次请求保存后可提前两次请求取得反馈。                                                                                 |
| F 上下文保留     | 逐请求分页、读取版本和受保护历史检查通过。[Windows 16/16](https://github.com/chainlesschain/chainlesschain/actions/runs/51885885679/job/160419847131) 曾检出过期的分页帮助，已修复。两项上下文实验默认关闭。 |
| G1 长任务        | 活跃调用进度和已保存状态分别测试。重连恢复本地任务，远端刷新需要用户显式操作。                                                                                                                               |
| G2 配置与审阅    | 核对后端支持状态、思考参数和快照。自动草稿限于可验证的单行建议，应用前需确认。                                                                                                                               |

同一提交的 VS Code 1.145.2 与 IntelliJ 2024.2 均通过 Windows 宿主交互与重启流程。报告摘要分别为 `sha256:e3fb09ad7c39f150aba2ede88d4477065ed0e1e6116089005b7fda256618a5d7`、`sha256:669634b8086bbe4f054f0db3e734811034589663df70773795003c0a225d9797`。严格沙箱通过，npm 专用的 macOS 暂缓保留。完整 CLI CI 单独跟踪。

[候选包清单](../../cli/verify01-package-sets/2026-12-26-lk-candidate199-errata26-v8-three-corrections.json)来自 Actions 构件 17890424411。整包摘要 `sha256:15f71a25357a731cdf4449be7696ffc5c89afeed6a7b2dc3e5a3747deebc87da`，已验证 3 个包的摘要、大小和完整性。用独立临时目录安装候选 CLI，禁用安装脚本，核对锁文件与 29 个源文件。版本为 0.166.199，`context --help` 包含 `--request-page`。这项验证不代表 npm 或商店已公开提供。

候选清单使用 [第 26 次题意修订](../../cli/verify01-project-revisions/2026-12-24-lk-task-edition-2-errata-26.json)。提供方上下文上限、逐请求计量与最多三次独立验收后修正均按项目约定配置。历史 45 份首稿使用第 25 次修订，后续比较须单列已变更题目。

## 36+9 实际执行回执

手动授权的 36+9 工作流 51902907760 已结束，状态为 **INSUFFICIENT_EVIDENCE**，没有生成完整 45 项独立成绩。候选包和题意修订摘要与清单绑定一致。

| 项目           |   结果 |
| -------------- | -----: |
| 总样本         |     45 |
| 已观测         |     31 |
| 实际计分       |     30 |
| 当前可计分通过 |     19 |
| 当前可计分失败 |     11 |
| 待处理         |     15 |
| 当前计分率     | 63.33% |

逐步修正回执显示，首轮独立验收为 7/9，第一轮修正后累计 26/30，第三轮修正后累计 27/30，最终可观测计分率 90%。这些数字只针对本次已完成独立验收的 30 个样本，不能当作完整 45 项成绩。macOS 的 9 个任务因 hosted runner 长时间排队，没有纳入分母。两个 Linux 样本的交付或验收作业失败，也保留为失败与待处理证据，没有用替代结果覆盖。

原始结果工件为 verify01-native-acceptance-report-1b834e974b95620dff170ce14315e32629e5d90f，下载后的 results.json 记录了 external=0、pending=15 和上述分项回执。历史分数保持不变。

## JetBrains 0.4.249 发布门禁

JetBrains 精确提交工作流 51906893112 的 Windows、Linux 和 IntelliJ 2024.2 宿主通过。macOS 2025.2 宿主第一次因 needs_input P95 为 2034ms 超过 2000ms SLA 失败。重跑后的产品测试通过，最终在上传构件阶段因 GitHub Actions ENOTFOUND 失败。JetBrains 0.4.249 因此仍未完成发布聚合，商店公开版本保持 0.4.248。VS Code 0.37.235 和 CLI 0.166.199 已公开，三个文档站点已部署。
