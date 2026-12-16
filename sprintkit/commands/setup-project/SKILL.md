---
name: setup-project
description: 在本机迭代管家中接入已有 Orca 文件夹项目，预览并绑定当前管家。不创建版本或需求会话。
---

执行 `/setup-project` 时，从当前迭代管家按[指令协议](../sprintkit-command-support/conversation.md)调用 `conversation`，传 `args.command: "setup-project"`。已有项目绑定时直接告知下一步。需要选择时使用返回的 Orca 项目选项，只问项目，核对用户选中的完整 `orcaProject` ID。

确认前展示项目目录和当前管家。确认后告诉用户可运行 `/new-iteration` 或 `/import-iteration`。若项目在 Orca 中还不存在，请先添加为本机文件夹项目。待审核的原生 Bot 卡片在 Orca 中由用户确认。
