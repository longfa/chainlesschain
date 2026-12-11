# CLI 0.166.184 正式包 36+9 复测

[本轮 Actions](https://github.com/longfa/chainlesschain/actions/runs/48788641106) 使用 npm CLI `0.166.184`、Open VSX `0.37.220` 和 JetBrains Marketplace `0.4.234`。任务项目固定为产品发布提交 `f50dda1a2b4ac543755a0fe43dc0ffd621a0005d`，Windows、Linux 和 macOS 各执行 CLI、VS Code 和 JetBrains 三个入口。LK Sol 6.2 使用提供方上下文上限，每次物理请求保留用量和错误回执。独立验收验证候选产物和行为对照。[正式包下载核验](../evidence/release184-public/publication.json) · [执行配置](../verify01-package-sets/2026-12-11-lk-public184.json)

## Linux IDE 虚拟显示准备失败

Linux VS Code 的 `verify-05` 在 `Install Linux virtual display` 步骤结束。`apt-get update` 请求 runner 预配置的 `https://packages.microsoft.com/ubuntu/24.04/prod/dists/noble/InRelease` 时收到 HTTP `403 Forbidden`。样本尚未调用模型，也未提交候选。修正后的工作流在 `Xvfb`、`xvfb-run` 和 `xauth` 已安装时直接使用它们，需要安装时仅使用 runner 的 Ubuntu 签名软件源。[触发日志](https://github.com/longfa/chainlesschain/actions/runs/48788641106/job/150010715822)
