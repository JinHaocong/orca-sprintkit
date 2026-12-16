# 给迭代管家版本和资料

用户希望继续首次设置、检查管家或恢复原生申请时，先按 [首次向导](onboarding.md) 读进度。用户只要保存入口时不启动 Chat。每版一个迭代总管 Chat，每个需求另有独立总管 Chat。管家只初始化与交接。

工作台「迭代管理 → 初始化迭代」和 MCP 工具 `sprintkit` 的 `initialize` 进入相同服务。先读 `{"op":"read"}`，按稳定 ID 选择已接入的项目。未接入时先用 [项目控制](control.md) 的 project。用户只给版本和链接就足以登记，不要索要正文、独立版本、文件、登录或接口。当前链接不代表已经读过。

## 选择交接方式

用户管理客户端明确核实授权后，在 initialize 的 args 里传 `steward:true, delegate:true`，使用已绑定且已复核用途的本项目管家。只传 `delegate:true` 时由插件代办版本入口，迭代总管本人接收分工。两项均为 false 时由插件代办管理会话。record 不启用角色通道。委托方式和阶段单会在预览中说明对应期限的本机同账户角色授权。创建、复用、通知和派工须分别符合用户授权。管家或总管收到短号后按 [会话操作](sessions.md) 继续，不能再调用 initialize 发第二次请求。

## 只登记和重开

示例的修订号、项目 ID 和链接均须替换。预览成功后按原参数、原 revision 和返回的 confirm 再执行。mode 为 record 时只更新本地状态，不启动总管或 Worker。

```json
{"op":"initialize","revision":1,"args":{"project":"demo-project","version":"R12","mode":"record","links":[{"kind":"galaxia","url":"https://example.invalid/tasks?owner=0001&task=9007199254740993123#mine"},{"kind":"yuque","url":"https://example.invalid/board#r12"},{"kind":"assignment","name":"分工表","url":"https://example.invalid/work"}]}}
```

链接可省略，可同一类型传多条。支持 galaxia、yuque、assignment、prd、document、design、contract、other。也可以只设 name 和 url。完整 URL 只允许 HTTP/HTTPS，不要携带登录凭证。保留参数顺序、重复筛选、长编号和锚点。用户点击才打开。需要分析时，总管按用户实际授权和指定工具按需查阅，不自动登录、抓取、监控或写回。

## 原项目下开版本

1. `inventory` 核对本机文件夹项目。尚未接入时，先用 `project` 传其绝对 path 与精确 orcaProject。空聚合根可通过 `project` 和 `create:true` 先创建。后续 `project` 参数传 read 返回的 SprintKit 内部项目 ID，区别于宿主注册 ID。
2. 已注册时只读查询 `{"op":"versions","args":{"project":"demo-project"}}`。逐个核对完整工作区 ID、显示名和目录。Git、远端、类型不明、目录有冲突或结果截断时停止自动创建。空目录尚未注册时，必须把先注册原目录一并纳入预览。
3. 用户要在原项目下建新版本时，预览下方命令。核对项目、路径、版本名称、交接和额度范围，获得授权后按原参数加 confirm 再调用。要只创建工作区而不新建总管，传 `createManagers:false`。共享版本使用同一份源码与未提交改动。不要另注册同名项目、调用 workspace.create 或自行启动 CLI。

```json
{"op":"initialize","revision":2,"args":{"project":"demo-project","version":"R12","mode":"shared","links":[{"kind":"yuque","url":"https://example.invalid/board#r12"}]}}
```

新建返回后按 iteration 调 inspectScope，核实 workspaceBound、managerBound 与 delegation。完整标识留在工具内。只有链接时不会产生需求或阶段。再次初始化按原 ID 找回，不按标题接管。

## 绑定与交接

- 使用 `mode:"existing"` 和从 versions 或 inventory 取得的 workspace，或使用已经核对过的原绑定。传完整原始 ID，不加选择器前缀。同名未绑定版本先核实原始 ID，确认原版名称与模板一致，不能替换另一个迭代的绑定。Git 项目只能使用已有工作区。
- 用户明确要求独立目录时，传 `mode:"folder"` 和 `dedicated:true`。在指定聚合根下创建普通子目录并另行注册，不移动源码。宿主没有发布可核对的文件夹工作区时保留已完成步骤，待用户打开该目录后用 existing 指定 ID。旧版只传 folder 的请求在已注册项目新建版本时走共享模式，旧版未完成的注册仍可按原流程找回。
- 当前版本按 ID 找回。有同名未绑定聊天时不凭标题认领。用 `bindings` 对象传 iteration 和内部需求 ID 对应的真实 Orca 会话地址。自动创建与交接服从设置，可用 createManagers、createRequirements 明确本次范围。只允许复用时不会自动新建。配置了 Bot 不等于已在 Bot 对话完成平台授权，普通聊天也能调用本工具。
- 初始化只交接实际资料和任务。不能主动覆盖旧会话。创建和发送可能消耗模型额度。不要把投递成功说成对方完成阅读。

## 丢失回执时

先用 inspectScope 指定 iteration 核对 pending，再用 versions 核对新出现的工作区。只有对应项 canReplay 为 true 时，可在原项目、原版本和原模板的 shared 请求里加 `replay:true`，按最新修订重新预览并授权。工具只使用宿主最初返回的请求号。过期、失败或丢失请求号时禁止退回普通新建。

已有回执或须人工核对时，在工作台「管理与验收 → 高级管理 → 本机集成与恢复」填完整 ID 和核对依据。核对会排除创建前的旧 ID、同名歧义、错误项目和不一致回执。只有独立证明原动作未执行、无已确认回执、清单仍与创建前一致或所有其他新增版本均逐个独立核实后才能登记未创建。恢复绑定不启动会话，再按原版本和资料预览交接。会话启动、投递或派工本身丢失回执时，另行核对相应 pending 和原始 ID。

## 给出实际任务

在上面同一请求的 args 里新增 tasks 对象，也可改用 file 指向用户选择的本地任务文件。两者均可省略。手工清单默认增量，完整分页可以指定 snapshot。

```json
{"source":"manual","pages":[{"page":1,"totalPages":1,"items":[{"externalId":"001","owner":"示例甲","scope":"frontend","title":"筛选界面","requirementId":"S1","requirementTitle":"搜索体验"},{"externalId":"002","owner":"示例乙","scope":"backend","title":"筛选接口","requirementId":"S1","requirementTitle":"搜索体验"}]}]}
```

同 requirementId 的前端与后端默认归入一个全栈需求。独立交付项用 separate 为 true 按范围拆开。无分组编号时保留各自 externalId，不能按同名或同链接推断归属。title 填短标题，description 填完整任务说明。分工条目可附自己的 links。只在用户要求执行后按 [会话生命周期](sessions.md) 派发阶段。

## 后补、修改和复核

```json
{"op":"references","revision":4,"args":{"ticket":"REQ-1","items":[{"kind":"prd","url":"https://example.invalid/prd"},{"kind":"design","url":"https://example.invalid/design#node-00001"}]}}
```

迭代资料用 iteration 替代 ticket。编辑时用 inspectScope 返回的 links[].id，提供新 url 或 name。链接不变但内容更新传 `{"id":"资料ID","updated":true}`，已核验内容后才可传 read 为 true。handoff 为 false 仅保存，默认在已开启变更交接且绑定总管时投递。预览会提示投递行为。验收时只把确实依赖的 inputs 中对应 `ref.资料ID` 或类型键填到 versions，变更只重开受影响的结论。

撤回时只传原资料 id 和 `remove:true`，不会删除外部资料。同址明确更新建议附本轮唯一 eventId，重复调用沿用同一个 eventId。普通保存相同链接、已读标记变化、补全会话地址均不重发。完整快照缺失项暂停并待核对。不要把缺失解释为删除。
