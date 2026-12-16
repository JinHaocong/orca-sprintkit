# 本机 MCP 接入

服务器入口为 `server.mjs`，需保留同版相邻的 `../sprintkit/scripts/role.mjs`，Node.js 22.13 或更新版本，使用标准输入输出的 JSON-RPC 和 Unix 域套接字。仅使用内置模块。macOS、Linux 可采用同机、同系统账户连接。Windows 请先使用面板和手工技能，未实现命名管道。无需在业务仓库安装依赖。

1. 在已信任的本机目录保留发行包。检查 `node --version` 和 Node 的完整可执行路径。
2. 只有在用户明确允许后，才在已安装插件的「设置 → 偏好 → 本机集成与恢复」开启本机 MCP。此动作让同一账户下的本机进程访问插件状态和操作。没有设置公开 HTTP 端口。
3. 在目标智能体支持的 MCP 设置中，增加一个本地 stdio 服务。将下方的两个路径替换为实际绝对路径。只对获准的智能体启用，按客户端提示处理连接或重载。
4. 先确认客户端确有 `sprintkit` 工具。管理客户端用 read 读取精简 ID 目录与修订，inspectScope 指定 iteration 或 ticket 核对资料索引和执行记录。已绑定会话先用 context 读取本角色摘要，身份不可核实请回原会话使用配套 Skill。详细协议见 [操作参考](../sprintkit/references/control.md)。

```json
{
  "mcpServers": {
    "sprintkit": {
      "command": "/path/to/node",
      "args": ["/path/to/SprintKit-2.0.0/mcp/server.mjs"]
    }
  }
}
```

启动脚本本身不授予授权，也不启用插件。无需连接用户环境即可检查服务声明。

```sh
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"smoke","version":"1"}}}' '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | node mcp/server.mjs
```

工具会先预览变更，原参数与修订一致时才接受确认。预览不会替代用户对新建 Bot、派工或外部操作的明确授权。本机 MCP 开关、命令信任、自动派工授权、恢复备份、核对未决宿主操作和外部同步入队只能从面板操作。

连接失败时检查插件状态、系统账户、Node 路径、主目录下 `.sprintkit` 的所有权和 0700 权限。连接超时后先查询任务状态。不要把端点、聊天原文或凭证写入项目。停用时关闭插件内开关，再撤下相应客户端配置。不要删除其他服务。

## RC6 首次使用和继续初始化

调用 `{"op":"onboarding"}` 查看当前项目，或在 args 指定 project 与 iteration。按 data.status、data.bot、data.offer 继续，revision 来自顶层。旧版 state.bot 只保留兼容信息。查询进度不发起 CLI。使用 `agents`、`roster` 只读核对；需要目录时再传 `discover` 和 agent。写入前按 [向导协议](../sprintkit/references/onboarding.md) 预览，用户确认后再用同一入口、参数、修订和令牌执行。勿把交接文案、提议回执当作已创建或已绑定。

## 迭代与交接

优先使用 [统一初始化和资料协议](../sprintkit/references/initialize.md)。用 `inventory` 获取本机项目 ID，接入后用 `versions` 传 SprintKit 的 project ID 核对版本。用 `initialize` 传 `mode: "shared"` 可在原文件夹项目下新建或找回独立工作区 ID。既有工作区按明确 ID 复用。写操作需要预览和授权，回放原请求须显式指定 `replay: true`，人工解除占位仅在面板开放。

只登记时使用 `mode: "record"`。references 可追加多条、修改原链接或标记同址更新。只传链接不会自动访问网页或产生任务。外部汇总队列为与资料链接无关的可选能力，默认关闭。


## RC7 角色工具

- context 默认按当前会话返回摘要和 revision。读取具体信息时传顶层 revision 和 args.section，可选 assignments、work、materials、stages、criteria、boundary。资料目录只有名称和索引，取一条地址再传 args.index。只读所需范围，不回传全量 state。
- 初始化时明确授权后用 initialize 的 steward 和 delegate 选择分层。原管家用 steward 接续，原迭代总管和需求总管用 act 接续，args.ref 为八位短号。动作由 Core 再核对范围、授权和原会话，不接受用户输入的 actor 或 caller。
- 管理入口以 dispatch 的 viaManager 为 true 发起阶段委托。原总管调用 act，回执由原会话进程经独立工具回传。阶段结束时需求总管可用 progress 回读汇报。管理入口也可用 collect 指定原 ticket 和 stage 核对。详细步骤与降级见 [会话操作](../sprintkit/references/sessions.md)。
- MCP 客户端若不继承原会话身份，不可代管家或总管提交。此时在尚未发出动作前改用原生会话中的配套 Skill。未开启 MCP 时，在面板预览并确认本人交接后即可使用独立本机角色通道。若进程已经提交请求或结果不明，须先查原记录。不要通过重复创建试探权限。
