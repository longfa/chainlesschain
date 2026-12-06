# CLI 0.166.178 与 IDE 插件升级说明

CLI **0.166.178** 与 Open VSX **0.37.214** 已公开。JetBrains **0.4.228** 已上传，等待商店审核。当前公开版 **0.4.226** 推荐 CLI **0.166.177**。 两个新版插件都推荐 CLI **0.166.178**。

## 使用示例

```sh
npm i -g chainlesschain@0.166.178 --registry https://registry.npmjs.org
cc doctor
```

安装后重启编辑器或终端宿主。使用自定义 API 网关时，为所选连接保存网关凭据，或通过显式连接参数提供。供应商的隐式环境凭据会按注册端点解析。[npm](https://www.npmjs.com/package/chainlesschain/v/0.166.178) · [Open VSX](https://open-vsx.org/extension/chainlesschain/chainlesschain-ide/0.37.214) · [JetBrains](https://github.com/longfa/chainlesschain/actions/runs/47697127200#artifacts)

## 本次修复

- 明确启用 VERIFY01 后，CLI 可复核修正后的候选文件。冻结检查通过且文件摘要一致时，最后一轮用于提交结果。重复搜索会触发定向修正，已声明文件仍可读写。
- VS Code 在空工作区也能校验图片附件、生成预览并发送。宿主使用与保存草稿相同的图片校验，并按当前页签和修订关联结果。
- VERIFY01 的新可选 LK 配置把单次输出上限设为 10,240 tokens，使用 40 轮、48 次物理请求和 32,768 tokens 上下文。公开验收条件用实际调用和断言核对。

上一轮正式包 0.166.177 的 36+9 独立验收通过 29/45。16 个失败样本均有触发证据和工程复验记录。0.166.178 的整轮数据由后续独立验收产生。[36+9 报告](https://github.com/longfa/chainlesschain/tree/3c99fbe7dc18ff16c021f7f0d84cb2da2a3cb4bd/docs/research/cli/verify01-lk-public177-20261206) · [运行时设计](https://design.chainlesschain.com/release-runtime-update-2026-12-07-178.html) · [发布回执](https://github.com/longfa/chainlesschain/blob/main/docs/research/cli/evidence/release178-public/publication.json)

精确发布提交通过 Linux 和 Windows 的 CLI CI 与 CLI Strict Sandbox。npm 凭证记录了 CLI CI 和 CLI Strict Sandbox 因 Runner 容量延后的 macOS 检查。

发布状态仍为 **NOT_PAID_READY / NOT_ADMITTED / HOLD**。
