# CLI 0.166.170 与 IDE 升级说明

## 概述

CLI **0.166.170** 已在 npm 发布。配套 Open VSX **0.37.206** 和 JetBrains **0.4.218** 正在发布。当前已上架的 Open VSX **0.37.204** 和 JetBrains **0.4.217** 推荐 CLI **0.166.168**。 [上一套 IDE 配对](./cli-ide-update-2026-11-30-168)

## 使用示例

```sh
npm i -g chainlesschain@0.166.170 --registry https://registry.npmjs.org
cc --version
cc doctor
```

更新插件后重启 IDE 聊天宿主，在 Doctor 中检查实际 CLI 路径及版本。 [npm](https://www.npmjs.com/package/chainlesschain/v/0.166.170) · [签名回读](https://github.com/longfa/chainlesschain/actions/runs/46879347910)

## 核心特性

- 回合预算耗尽时，CLI 请求一次有界的交付检查点，并报告已核验的保存文件。恢复前查看文件清单和未完成事项。
- 自定义提供方的请求结果不明确时，CLI 保留请求阶段和诊断信息。只有确认在发送前连接失败的请求才会自动重放。
- 配套的 VS Code 和 JetBrains 插件显示后台恢复诊断。遇到长任务中断时，可在原会话查看交付结果和恢复状态。

## 系统架构

CLI 在工作区核验交付文件并生成收据。IDE 使用历史与实时游标读取会话，展示后台恢复和请求阶段。

## 配置参考

IDE 使用插件内的推荐 CLI 版本检查兼容性。安装多个 CLI 时，在 Doctor 中查看插件实际使用的可执行文件，核对版本与路径。

## 性能指标

交付检查点受现有回合和请求预算约束。已验证的 npm 压缩包大小为 9,729,037 字节。

## 测试覆盖

CLI 发行提交为 `ecd3014052f2d52f2898eae395ddb372438760d6`。Linux 和 Windows 的 CLI CI 与 Strict Sandbox 均已通过，npm 发布门禁记录了 macOS 暂缓项。 [npm 发布与门禁凭证](https://github.com/longfa/chainlesschain/actions/runs/46875521258)

## 安全考虑

付费准入、原生准入和自动晋升的状态分别为 `NOT_PAID_READY`、`NOT_ADMITTED` 和 `HOLD`。

## 故障排查

- 升级后仍显示旧版本时，重启聊天宿主并核对 Doctor 显示的路径。
- 请求结果不明确时，先查看请求阶段与已有交付文件，再决定是否重试。
- 商店尚未提供对应版本时，安装当前公开的 IDE 配对。 [公开版本记录](./agent-platform-release)

## 关键文件

- `packages/cli/src/lib/workspace-delivery-receipt.js` 核验交付文件。
- `packages/cli/src/lib/transport-error-details.js` 记录请求阶段和连接状态。
- `.github/workflows/npm-publish.yml` 发布 npm 制品并验证签名来源。

## 相关文档

- [CLI 安装指南](./installation)
- [IDE 插件](./ide-plugin)
- [Agent Platform 发布与升级指南](./agent-platform-release)
