# CLI 0.166.183 与 IDE 配套更新

CLI **0.166.183** 已通过 GitHub Actions OIDC 发布，公开下载包与发布制品的 SHA-256 和 SHA-512 一致。Open VSX **0.37.219** 已公开并核对下载包，推荐 CLI **0.166.183**。JetBrains **0.4.233** 正在运行发布检查。 [npm](https://www.npmjs.com/package/chainlesschain/v/0.166.183) · [CLI 回读](https://github.com/longfa/chainlesschain/actions/runs/48459369548) · [Open VSX](https://open-vsx.org/extension/chainlesschain/chainlesschain-ide/0.37.219) · [JetBrains 发布检查](https://github.com/longfa/chainlesschain/actions/runs/48459446712)

## 安装 CLI

```sh
npm i -g chainlesschain@0.166.183 --registry https://registry.npmjs.org
chainlesschain --version
chainlesschain doctor
```

重启使用 CLI 的编辑器或终端，使已运行的进程加载新版本。`chainlesschain doctor` 可核对编辑器调用的 CLI 路径和版本。

## 这次修复

- **LK 响应超时**。CLI 在尚无可见输出或已完成响应时，可以重试一次超时的模型请求。默认重试间隔 60 秒，设置 `CC_LK_RETRY_SECONDS=20` 可改为 20 秒。已完成的工具操作继续保留，超时尝试的用量在日志中标为未确认。 [LK 配置](https://github.com/longfa/chainlesschain/blob/main/docs/configuration/lk-api-channel.md)
- **重复读取与搜索**。文件交付任务在重复获得相同证据时暂停重复搜索或读取，让代理根据已取得的证据继续写入、验证，或报告还缺少的信息。搜索上下文参数超限时会显示具体参数及允许范围。
- **任务工作日志**。同一个 Git 或子进程错误经过多条输出路径上报时，工作日志保留去重后的诊断，给不同的失败证据留出空间。

## VERIFY01 与发布证据

`0.166.182` 的 36+9 测试合并替代宿主补跑后通过 **27/45**，其中正式任务 **24/36**，首次运行 **3/9**。下一轮可显式选择 60 个模型轮次和 72 次实际请求的 LK 配置，同时使用新的夹具和断言检查指导。 [失败原因与回放](https://github.com/longfa/chainlesschain/blob/06ea303477d5137af69ef0e220107214ffd95812/docs/research/cli/verify01-lk-public182-20261209/failure-summary.md)

CLI 发布提交为 `b8922b06be1f1aedc864b2da8bba55b0a74f3164`。Linux 和 Windows 的 CLI CI、CLI Strict Sandbox 均已通过。npm 门禁回执记录了因运行器容量延后的 macOS 检查。发布状态为 **NOT_PAID_READY / NOT_ADMITTED / HOLD**。 [CLI CI](https://github.com/longfa/chainlesschain/actions/runs/48442911070) · [CLI Strict Sandbox](https://github.com/longfa/chainlesschain/actions/runs/48442910767) · [npm 门禁回执](https://github.com/longfa/chainlesschain/actions/runs/48456916545/artifacts/16360075517)
