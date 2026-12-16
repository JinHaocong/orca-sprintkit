---
name: new-iteration
description: 在已绑定的 SprintKit 迭代管家中新建或找回版本工作区与迭代总管，按需登记分工和资料。
---

执行 `/new-iteration [版本]` 时，从当前迭代管家按[指令协议](../sprintkit-command-support/conversation.md)调用 `conversation`，传 `args.command: "new-iteration"` 和已给出的 `version`。项目跟随本机管家绑定。版本已给出时沿用原值。

资料可选填 `links`。用户提供或授权读取了实际分工清单时才提交 `tasks`。条目保留来源任务 ID 和需求分组 ID。确认前展示将创建或复用的工作区、迭代总管和需求卡片数量。开版后，由本版迭代总管使用 `/open-requirements` 开指定会话。
