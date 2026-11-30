# CLI 0.166.168：计价、任务诊断与 IDE 配对

## 发布状态

此页记录候选发行准备，尚不代表版本已公开。目标配对为 CLI **0.166.168**、Open VSX **0.37.204**、JetBrains **0.4.217**；两个插件均推荐该 CLI。必须先完成测试及准确发行提交的 Linux、Windows、macOS 门禁，合并后重新核对准确提交，再通过 GitHub Actions OIDC 发布 CLI。公开包回读通过后，才发布 IDE 插件。

## 本轮变化

- 未知的版本化 Seed 模型家族不再落入旧家族价格兜底；没有明确价格时保留未知状态，用户明确配置的价格继续有效。
- CLI 任务记录实际模型响应长度、工具调用和可区分的终态失败原因，保留可用的用量证据。
- 显式配置的原生验证会话可在文件未交付时有界续跑，并在 IDE 重启前保留候选文件证据；原有工具范围、文件范围、验收和请求额度继续生效。
- VS Code 保留现有交互流程，JetBrains 配对新 CLI。

## 升级步骤

仅在发布与独立公开回读确认后安装新版本：

```bash
npm i -g chainlesschain@0.166.168 --registry https://registry.npmjs.org
cc --version
cc doctor
```

然后升级对应 IDE 插件并重启聊天宿主。在 Doctor 中核对实际 CLI 路径和版本。插件上传成功与商店审核、公开下载是不同阶段，安装前以公开渠道的版本及配对信息为准。

## 验证边界

已完成的本地修复回归及候选验证记录在 [改进与验收清单](https://github.com/longfa/chainlesschain/blob/main/VERIFY01-cli-and-ide-plugin-improvements.md)。原生模型触发样本和发行提交的跨平台结果仍需补齐。本页不把历史 23/45、受控 loopback 测试或跨版本累计当作新一轮 45/45，也不把 CLI 的估计当作服务商账单。

发布限制仍为 **NOT_PAID_READY**、**NOT_ADMITTED** 和自动晋级 **HOLD**。此轮不发布移动端或桌面客户端。
