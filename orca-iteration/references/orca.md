# Orca 操作参考

在项目的 Orca 会话中由智能体执行。文中的 `orca` 指当前会话对应的 Orca CLI。优先采用宿主给出的可执行文件；Linux 使用 Orca 开发环境的 CLI，Windows 用 `orca.exe`。命令以本机为例，`<…>` 必须替换成实际回执或已核实参数。示例按场景选择，逐条检查结果。

## 探测与选择

```sh
orca skills get orca-cli
orca skills get orchestration
orca agent installed --json
orca repo list --json
orca worktree ps --json
orca orchestration worker-start --help
orca orchestration worker-keep-open --help
```

确认主机、登录能力、可用智能体、项目类型、既有工作区和功能开关。有分页或截断时查全相关页。项目选定前只读。没有受管 Worker 能力时，使用普通长驻会话并按模板人工交接，注明哪些通知需手动转交。没有保留能力时，优先普通会话或升级后再试。

## 启动管理会话

优先定位已有工作区，按实际 ID 和所在主机核对。下列创建命令只在确认缺少该会话并获授权后使用。先将适用角色和项目资料合并为简短首条指令，避免把令牌或内部鉴权链接放入命令。

```sh
orca agent list --worktree '<精确工作区选择器>' --json
orca agent launch --worktree '<精确工作区选择器>' --agent '<可用智能体ID>' --surface 'chat' --prompt '<角色、范围、资料位置和授权>' --json
orca chat rename --session '<返回的聊天会话ID>' --name 'R12 · S01 · 搜索体验 · 需求总管' --json
```

以回执为准。返回终端时采用终端名称和实际地址，避免用聊天命令改终端。启动回执丢失时先查现有会话，按错误中提示的恢复 ID 续查。要建全新工作区时先看 `orca worktree create --help`。Git 项目可能同时新建分支或运行初始化脚本，文件夹项目的实际代码隔离需要单独核实。未知时先用已有工作区。

## 需求独立 Run 与保留执行会话

先在需求总管上下文核对绑定的 Run。首次需要编排且确认没有该需求的可用 Run 时，才执行 `run-create`，再把返回 ID 写进需求索引。每个 Run 只有明确的协调者，迭代总管通过消息或 `run-show` 查进度。

```sh
orca orchestration run-current --environment 'local' --json
orca orchestration run-create --environment 'local' --objective 'R12 S01 搜索体验' --json
orca orchestration run-show --id '<Run ID>' --json
```

从本机需求总管在**已核实的目标工作区**启动一个只读示例。把 `--agent` 换成已安装的 ID。按项目政策关联所需任务项。调用方是 Orca Bot 时，遵循 Bot 对 `--item` 和工作区选择的约定。

```sh
orca orchestration worker-start --environment 'local' --run '<Run ID>' --worktree '<精确工作区选择器>' --agent '<可用智能体ID>' --keep-open --task-title 'S01 · 风险' --spec '只读检查筛选和分页的交互风险。按原始验收条件列出反例和验证建议。禁止写入或发布。' --json
```

真实派发用 [执行会话启动词](../templates/prompts.md) 补齐资料和证据要求。长任务说明通过 `--spec-file` 传递。始终记录回执里的实际任务与派发标识。只在用户指定并经目录核实时加 `--model` 和 `--effort`。从远端派发时遵循主机的 placement 指南。

## 已经启动的 Worker

若先前忘记带保留参数，在自动释放前对它单独补设。已按预期保留的会话只读回执即可。

```sh
orca orchestration worker-keep-open --dispatch '<Dispatch ID>' --json
orca orchestration worker-show --dispatch '<Dispatch ID>' --json
orca orchestration worker-list --environment 'local' --run '<Run ID>' --json
orca orchestration worker-read --dispatch '<Dispatch ID>' --limit '50' --json
```

记录运行、完成、保留、已释放和状态未知的实际情况。`worker-read` 可用于回看已释放 Worker 的可用输出。它读到的记录不能证明原标签仍然打开。`--keep-open` 针对该 Worker 的自动释放，用户关闭、会话休眠和工作区生命周期另行管理。版本归档默认只保存索引和证据。

## 消息与回传

需求总管可向版本总管的 Orca 会话地址发登记或需要行动的交接；有明确上级 Run 时也可向 `run:<id>` 发消息。普通状态只写记录。问题用 `question`，答复使用原消息 ID。用户在任一入口给出的答复要带回原问题，并且只处理一次。

```sh
orca orchestration send --to 'orca_session_id:<版本会话ID>' --type 'handoff' --subject 'R12 S01 登记' --body '<需求键、需求会话地址、Run、修订与请求的登记动作>' --json
orca orchestration ask --question '共享分页组件是否允许纳入本轮？' --json
orca orchestration reply --id '<问题消息ID>' --body '<已有授权支持的答复>' --json
```

`ask` 由正在执行的 Worker 使用。标准受管 Worker 按其收到的任务前言回报一次 `worker_done`，携带当前 Task 和 Dispatch 标识。遇到测试失败但已完成测试工作时说明失败证据，产品结论记失败。协调者按回报检查是否具备下一阶段条件。依赖自动就绪只表示上游任务完成。

## 续做与恢复

```sh
orca orchestration send --to 'dispatch:<原派发ID>' --subject 'S01 复验' --body '沿用已确认的范围，对新构建复验 A03，报告证据。' --json
```

优先联系原执行者。可能复用已有会话、恢复可续会话或产生新的后续任务。按回执更新映射。出现新 Dispatch 时，立即检查其保留状态，按需要补设 `worker-keep-open`。若仅查看历史，使用 `worker-read`，避免触发新工作。

启动或续做结果未知时先查原 Dispatch 和已有会话，按回执恢复。活跃状态无法确认时先解决归属与存活问题，避免第二个写入者。确需更换协调者时，先核对 `run-show`、原协调者和接管授权，选用独立的新管理会话。`run-use --id '<Run ID>'` 会变更绑定，使用前确认不会让新会话丢失其他管理职责。

版本内完成回报后，保留已创建的会话。仅在用户明确选择具体对象并核对未决事项后，再单独处理释放。普通会话、受管 Worker 和工作区具有不同的生命周期。
