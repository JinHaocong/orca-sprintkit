---
name: set-stage
description: 在 SprintKit 原总管会话按已有证据校准需求阶段，适用于需求分析、风险审查、前后端开发与联调。
---

执行 `/set-stage [需求] [阶段]` 时，按[指令协议](../sprintkit-command-support/conversation.md)调用 `conversation`，传 `args.command: "set-stage"`。按工具给出的本版范围核对 `ticket` 与 `stage` ID。需求总管自动沿用当前需求。`state` 取「未开始」「进行中」「待核对」或「已核实完成」，同时提供 `source` 和 `evidence`。

旧证据不足时用「待核对」或已知的进行中状态。展示变化和已有自动推进授权的影响，再等待用户确认。保留原生执行回执，正式验收另按实际覆盖范围登记。
