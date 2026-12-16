---
name: open-requirements
description: 由 SprintKit 原迭代总管按用户点名开一批需求总管会话，并保留已有会话与回执。
---

执行 `/open-requirements [需求]` 时，在原迭代总管会话按[指令协议](../sprintkit-command-support/conversation.md)调用 `conversation`，传 `args.command: "open-requirements"`。用工具返回的本版需求 ID 匹配用户点名的条目，遇同名请用户选择。传 `tickets` 数组。复用旧会话时，`bindings` 以选中需求的 ID 为键，原 Orca 会话 ID 为值。

展示新增、复用、已绑定和待核对数量。确认后只处理这一批。发生部分成功或回执未知时核对原记录，用户再次确认后才接续。派工使用独立的阶段授权。
