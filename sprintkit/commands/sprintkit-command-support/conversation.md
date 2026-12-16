# SprintKit 对话指令协议

使用本机 MCP 的 `sprintkit` 工具，传 `op: "conversation"` 和本指令的 `args`。可以直接发送带参数的 `/` 文本。参数已经足够时直接预览，工具返回 `data.missing` 时只问对应的 `data.question`。若返回选项，让用户确认目标，保留精确的字符串 ID。

仅有新链接时，传 `links` 数组，每项包含 `kind`、`name`、`url`。仅在用户提供或授权读取到实际分工后传 `tasks`。结构为 `source`、可选 `owner` 与 `pages`，每页提供 `page`、`totalPages` 和 `items`。任务保留 `externalId`、`title`、`owner`、`scope`、已有的 `requirementId` 和 `requirementTitle`。链接本身只能登记。

返回 `preview` 后，用中文展示影响并等待本人确认。用户确认后传原 `args`、返回的 `revision` 与 `confirm`。预览 15 分钟有效。范围、参数、修订或会话变化后重新预览。任何出错或回执未知时先核对原记录。只有提交确实返回成功才报告已保存，保留每项单独结果。

原会话暂无 MCP 工具时，可通过配套 Skill 支持目录内的 `role.mjs conversation` 调用同一已启用的本机桥接。把仅含 `args`、可选 `revision` 和 `confirm` 的 JSON 通过标准输入交给脚本，使用 Node 22.13 或更新版本。路径从当前 Skill 所在目录定位到相邻的 `sprintkit-command-support/role.mjs`。身份从当前 Orca 会话取得。工具输出只供处理，聊天回复使用短摘要。

桥接未开启时，提示「SprintKit → 配置中心 → 偏好设置 → 本机 MCP」。要向会话分发工具，在「Orca 设置 → MCP 服务器 → 来自插件」核对范围。角色权限到期时，在本版「迭代管理 → 初始化或继续交接」核对授权。没有授权时只整理输入，等待用户。
