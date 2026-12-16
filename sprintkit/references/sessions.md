# 角色会话、读取和派工

## 先核对本会话

只使用当前 Orca 会话。新会话先等宿主登记身份。旧会话按原绑定识别，必要时在工作台「迭代管理 → 初始化或继续交接」选择复用并按已配置期限授权。未绑定、远端、不唯一、身份缺失或结果未明时，回原入口核实。勿猜测、改写环境变量、拼接身份或自行创建替代会话。

使用可调用的 sprintkit MCP 工具，操作名为 context，默认返回本会话摘要与 revision。业务资料按下表分次读取，当前 revision 放在请求顶层，section 放在 args。项目、迭代、需求、阶段标识可进一步限定，传错拒绝。修订变化重读摘要。

| 角色 | 按需读取 |
| --- | --- |
| 迭代总管 | assignments 查看全部需求、负责人、端别、进展和总管绑定。使用其中返回的 ticket 查询 summary、work、criteria、stages 和该需求的专属 materials。省略 ticket 时，materials 返回版本共享资料 |
| 需求总管 | work、criteria、stages 和 materials。只看本需求，个人任务和看板不随需求下发 |
| 执行者 | boundary 核对目标仓、分支、可写相对路径、所需技能、契约、工作流、补充要求和输出。按需读取 work、criteria 和本阶段材料 |
| 初始化管家 | 仅接续自己的初始化短号，无需查询全量状态 |

materials 先读名称目录。需要某一份时再附同一修订和同一 ticket 的 index，从 0 开始。版本资料用不带 ticket 的目录索引。读取链接不会打开网页，访问地址需另有授权。只向原总管说明所缺的资料名，未读标为待分析。阶段单接收后直到宿主回执确认归属前，可能暂时查不到执行者。此时通知原总管先核对回执。

## 本机 Skill 入口

在原生会话中直接调用本技能目录下的 Node 脚本。MCP 未装、会话未提供该工具、仅开启本机桥接或工具缺少会话身份时，可在发出动作前选此入口。路径以当前 SKILL.md 所在目录为准。示例中的修订、索引和八位短号须用本会话实际值。只有已获准的动作才执行对应一行。

```sh
node "<技能目录>/scripts/role.mjs" context
node "<技能目录>/scripts/role.mjs" context boundary 26
node "<技能目录>/scripts/role.mjs" context materials 26
node "<技能目录>/scripts/role.mjs" context materials 26 0
node "<技能目录>/scripts/role.mjs" steward 1a2b3c4d
node "<技能目录>/scripts/role.mjs" act 1a2b3c4d
node "<技能目录>/scripts/role.mjs" progress
```

使用 MCP 时，steward 和 act 仅在 args 填 ref。只有一条阶段授权时，progress 可以省略参数。单次授权并行时，按各自原阶段单的 8 位短号分别回报，脚本用 `progress 1a2b3c4d`，MCP 在 args 中传 `ref`。禁止用需求标题猜测短号。两种入口共用原单及核对流程。脚本读取原会话身份，管家还要由本机 Bot 清单证实 self。运行需要 Node 22.13 以上、同账户的受信任 Unix 环境和当前 Orca CLI。脚本不安装服务、不切目录、不新建业务文件。无法访问时简报「本会话未连通。请核对本版授权和原交接记录，勿重发。」缺身份不能用别人的地址补齐。

## 操作与回执

1. 初始化单由原管家用 steward 处理，仅办版本工作区和迭代总管。交接单由迭代总管用 act 接手。Core 校验本机、真实路径和原工作区，按授权需求编号逐一复用或建立管理会话，记录每一个结果。只有被委托的阶段单才允许创建 Worker。
2. 用户从面板或管理客户端用 dispatch 传 ticket、stage、viaManager 为 true，经预览和确认后只投递一次。原需求总管以 act 接续。脚本在本会话执行已批准的本机 Orca 编排请求，参数由 Core 核实，正文经标准输入提交。第一次先建 Run 并持久化，再按明确的 Run 核对任务，最后才允许一次派工。未绑定 Run 时不要自行调用 task-list。
3. 宿主返回的结构化结果直接回到工具。Core 比对原总管、工作区、Run、Task、正文摘要与 Dispatch。调度器回查已获得的回执，也可在面板点「核对总管回执」或管理入口用 collect 并指定 ticket、stage。不能用标题、聊天结论或投递成功代替回执。原生 Worker 必须按宿主前言执行 worker_done 等协议，SprintKit 不替代这些动作。
4. 续做用原需求、原 stage、follow 为 true 和 note。返工再给 criterion 与 route（implement 或 verify），修复后先更新 code 基线，再回原验收。复用策略开启时沿用原 Dispatch，已核实失败的任务按原 Task 重试。保留状态以宿主回查为准。明确授权的自动推进才会在前置条件满足后交接下一阶段。
5. 直接启动由插件以自己的身份提交。不同提交者不互借已绑定的 Run。consumer_fenced 必须停止，无副作用且未创建 Run 时可以重新预览本人路径。工具已领取、提交中、结果未知或断线时禁止重复创建。旧版委托按原回执与原始正文核对，保留原会话与证据。
6. 管理客户端用 inspectScope 传 ticket 查执行记录。以 job 调用 check 或 readWorker，真实验收另按 [来源与证据](delivery.md) 登记。需求总管用 progress 回读原派发并按通知设置向迭代总管汇报变化，不把执行结束等同产品验收。已有结果时不得另开相同阶段。
