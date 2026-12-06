# CLI 0.166.177 和 IDE 配套升级

CLI **0.166.177** 与 Open VSX **0.37.213** 已公开。JetBrains 当前公开版 **0.4.224** 推荐 CLI **0.166.176**。候选 **0.4.226** 正在验证，推荐 CLI **0.166.177**。 升级后重启 IDE，用 Doctor 确认它读取的 CLI 路径和版本。 [npm](https://www.npmjs.com/package/chainlesschain/v/0.166.177) · [Open VSX](https://open-vsx.org/extension/chainlesschain/chainlesschain-ide/0.37.213) · [JetBrains](https://plugins.jetbrains.com/plugin/download?rel=true&updateId=1233021)

## 使用示例

```bash
npm i -g chainlesschain@0.166.177 --registry https://registry.npmjs.org
cc --version
cc doctor
```

本次使用 Windows 从 npm 官方仓库全新安装，`cc --version` 返回 `0.166.177`。公开安装包与正式构建制品的字节和签名来源均已核验。

## 本版修复

显式启用 VERIFY01 时，CLI 会在剩四轮时检查已保存的候选测试。晚保存的候选可在剩两轮时再检查。测试脚本中的常见 Vitest 全局变量可直接识别。在普通回调里使用 `await` 时，诊断会提示检查回调是否应该声明为 `async`。已经出现的修正指令会保留到最终可用轮次。

JetBrains 的 Sessions Workbench 在一项操作执行完成后，由同一个后台线程读取最新会话状态。候选 0.4.226 正在复验 macOS 2025.2 的 100 次观测。 [候选宿主验证](https://github.com/longfa/chainlesschain/actions/runs/47652300567)

## 复验结果

上一正式版的 36+9 首次验收为 **24/45**，首次运行 **1/9**。其中 5 个原定 macOS JetBrains 样本由 Windows 进行功能验证。21 个未通过的候选在修正后使用原验收规则复跑，均通过。CLI 新流程使用同一份失败交付重放，提前两轮给出语法诊断。 [逐项结果](https://github.com/longfa/chainlesschain/tree/main/docs/research/cli/verify01-lk-public176-20261206)

## 发布核验

精确发布提交通过两套 Linux 和 Windows 发布门禁。npm 门禁凭证记录了 CLI CI、CLI Strict Sandbox 因 Runner 容量延后的 macOS 检查。 [npm 发布](https://github.com/longfa/chainlesschain/actions/runs/47646478822) · [npm 独立回读](https://github.com/longfa/chainlesschain/actions/runs/47648395791) · [Open VSX 发布](https://github.com/longfa/chainlesschain/actions/runs/47648561417) · [JetBrains 候选复验](https://github.com/longfa/chainlesschain/actions/runs/47652300567)

发行限制为 `NOT_PAID_READY`、`NOT_ADMITTED` 和自动晋升 `HOLD`。

- [CLI 安装指南](./installation)
- [IDE 插件指南](./ide-plugin)
- [运行时设计](https://design.chainlesschain.com/release-runtime-update-2026-12-06-177.html)
