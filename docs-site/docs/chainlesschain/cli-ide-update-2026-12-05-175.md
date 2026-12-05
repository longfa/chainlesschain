# CLI 0.166.175 和 IDE 配套升级

CLI **0.166.175** 和 Open VSX **0.37.211** 已发布并配对。JetBrains 公开版为 **0.4.222**，推荐 CLI **0.166.174**。JetBrains **0.4.223** 正在复验。 更新 CLI 后重启 IDE，并用 `cc doctor` 确认可执行文件路径和版本。

```bash
npm i -g chainlesschain@0.166.175 --registry https://registry.npmjs.org
cc --version
cc doctor
```

## 供应商响应中断

供应商在响应流中断且未返回用量时，CLI 和 IDE 会明确提示用量未确认。此次请求不会自动重发。VS Code 会暂停循环发送，保留会话供用户查看。可用 `/model` 选择后续请求的模型。

## VERIFY01 改进

本轮为显式启用的 VERIFY01 运行增加 JavaScript 测试静态预检，检查语法和未声明标识符，并在原回合预算内提供一次修正机会。Windows 验收宿主沿用原清理时限等待已核验的子进程退出。独立验收区分普通异常、断言失败和行为变更漏检。

公开 CLI 0.166.174 的 36+9 评测首次严格通过 35/45，独立首次运行通过 5/9。八项候选测试修复在断网 Docker 回放中全部通过。0.166.175 的下一轮完整首过结果待实测。

发行限制为 `NOT_PAID_READY`、`NOT_ADMITTED` 和自动晋升 `HOLD`。

[npm](https://www.npmjs.com/package/chainlesschain/v/0.166.175) · [Open VSX](https://open-vsx.org/extension/chainlesschain/chainlesschain-ide/0.37.211) · [JetBrains 下载](https://plugins.jetbrains.com/plugin/download?rel=true&updateId=1232330)

两套 npm 门禁的 Linux、Windows 和 macOS 作业均通过。 [npm 发布](https://github.com/longfa/chainlesschain/actions/runs/47499252810) · [npm 独立回读](https://github.com/longfa/chainlesschain/actions/runs/47501202511) · [Open VSX 发布](https://github.com/longfa/chainlesschain/actions/runs/47501415812) · [JetBrains 候选验证](https://github.com/longfa/chainlesschain/actions/runs/47501415511)
