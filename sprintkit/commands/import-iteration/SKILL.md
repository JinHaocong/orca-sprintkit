---
name: import-iteration
description: 在 SprintKit 迭代管家中按原工作区和会话 ID 接入已有迭代，保留历史并增量登记分工。
---

执行 `/import-iteration [版本]` 时，从当前迭代管家按[指令协议](../sprintkit-command-support/conversation.md)调用 `conversation`，传 `args.command: "import-iteration"` 和已给的 `version`。返回 `workspace` 缺项时，从选项向用户展示匹配范围及完整 ID。同名、归属不明时等核实。已有迭代总管可传原 `session`。

原任务及需求分组 ID 沿用原值。只登记用户给出的 `links` 或经授权核对的 `tasks`，增量保留旧分工。完成后可从看板或 `/set-stage` 校准历史。分工和链接不能推断阶段完成或正式验收。
