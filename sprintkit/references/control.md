# 面板与对话共用操作

工具名为 `sprintkit`。所有参数是 JSON。查询用 `op` 与可选 `args`。写操作再带 `revision`。返回 `preview` 时先核对，确认调用需把原请求和返回的 `confirm` 一起传入。旧修订、重新启动或参数改变需重新预览。返回 `error` 或 `isError` 时先查原因和当前状态。无变化时可能直接返回现状。确认标识只匹配当前入口、操作、原参数和预览内容，不用作用户授权。

## 初始化与找回

1. `read` 返回精简目录与修订。按 projects、iterations、ledger.tickets 里的字符串 ID 查重。用 inspectScope 指定 iteration 或 ticket 获取相应绑定状态、资料索引和待核对事项。角色会话只用 [按需读取](sessions.md)。切换项目或迭代用 `select`，带 project 或 iteration。用户仅要查询时向其他操作传 ID 即可。
2. `inventory` 列出宿主项目和工作区。只在用户明确指定的绝对路径上用 `detect` 或 `scan`，后者只扫描伞仓。使用 `project` 传 path 和可选 name、parent、workspace、preset。仅在用户要新建空聚合目录时传 create 为 true。多仓分别接入后在需求上用 targets 映射。
3. 已有项目接入时给 `project` 传 path 和 `orcaProject`，值取自 inventory 的本机注册 ID。接入后用 `versions` 传 SprintKit 内部项目 ID 查询文件夹版本，按 [统一初始化](initialize.md) 中的 shared 方案新建。单步 `register` 仅注册文件夹，`bind` 传 project 或 iteration 和准确 workspace。`iteration` 用于创建或找回记录，`rename` 只改本地版本。共享版本禁止调用 `renameWorkspace` 接管旧工作区。
4. `legacy` 传 project、path 预览已填写的 v1.0 项目卡。用 `edit` 传 project 和 fields，可设 name、kind、root、parent、rules、tracker、test、start、dependencies、contract、branch、serial、enabled、mapping、skills。命令在面板核对信任，`refresh` 重检，不自动执行脚本。
5. [首次使用、管家与恢复](onboarding.md) 用 `onboarding` 查指定项目，`roster` 核对主机、用途和 ID，`setup` 完成。仅用户明确要新建时才预览 `offer`。面板无 Bot 聊天上下文时生成交接文案。本人确认后刷新，核对新增完整 ID。不要把顶层兼容字段 state.bot 当作当前项目的归属证明。

## 配置与示例

`effective` 带 project、iteration 或 ticket 查看 values 和 sources。个人层传 level 为 personal。内置、个人、项目、迭代、需求和 once 依次覆盖。要恢复继承，在同层对字段写 null。显式替换 stages 会重置本层角色覆盖。查模型用 `discover`，部分提供方会发起临时发现会话。按目标主机能力选择参数，不擅自更换模型。

将示例项目和修订替换为 read 的结果，只为该项目修改风险角色。

```json
{"op":"config","revision":7,"args":{"level":"project","project":"demo","fields":{"role.risk.model":"sample-large","role.risk.effort":"high"}}}
```

修改风险模板时，复制 effective 返回的完整 `report.risk`，保留需要的字段，调整 style、format、fields 的顺序及各项 label、required。模板只改变展示，事实另存。

```json
{"op":"config","revision":8,"args":{"level":"project","project":"demo","fields":{"report.risk":{"style":"发布风险","format":"table","fields":[{"key":"risk","label":"风险描述","required":true},{"key":"evidence","label":"核验材料","required":true}]}}}}
```

`config` 的 fields、preset 或 bundle 三选一。预设有 Standard、Lightweight、Fullstack 和 Fullstack + Matt。使用 `savePreset` 传 name、fields 另存模板。用 `export` 导出带校验和的预设，确认无私密内容后在目标机器用 bundle 导入。用 `backup` 保存本机快照，回滚和信任变更须在面板确认。

批量接入时先用 scan 列出指定伞仓下的可选子仓。用户选定后，调用 children，传入伞仓 path 和选中真实路径组成的 paths 数组。Core 会重检范围，整批验证成功后才保存一个修订。


## 项目清单和技能核验

用 directories 传显式绝对 path 只列可选下级目录。用 manifest 指定项目清单文件 path，只解析清单。用户核实 umbrellaRoot、sourcePath 和所选子仓后，用 importManifest 传 path、上一步的 digest 和 selected 字符串键数组。未选子仓、skillsPath 和命令不会自动执行。batch 传 projects 的稳定 ID 数组和允许的 fields，如 role、workflow、enabled、serial、mattSetupPending。目录和分支变更须单项目操作。

skillDirectory 只检查用户指定目录的技能文件；installedSkills 查询宿主发现的名称。两者都不能证明当前 Agent 被授权调用。核实可用技能后通过 edit 的 skills 数组登记。已确认 Matt 配置后将 mattSetupPending 调为 false。

在确认新模板后，renameHistory 传 iteration 或 ticket，按需加 workers 为 true。先核对可识别的原生聊天 ID、新旧名称、跳过项及冲突，再确认。缺聊天 ID 或用户保留的终端不会被强制改名。

## 配置中心

从顶部「＋ → SprintKit → 配置中心」选择范围。config.fields 支持 browser、replyStyle、taskSource、autoBoard 和 roleDuration。期限值为 once、day、week、iteration、manual。命名、阶段、预设使用原配置协议。role.<阶段标识>.independent 为 false 的阶段须在工作台「管理与验收 → 对应需求 → 阶段与会话」手工登记证据，不自动派工。授权和撤销只经面板本人确认，修改默认期限不续权。版本入口文件仅在用户批准的本机工作区内创建，不覆盖已有内容。

在「工作流编排 → 列表」排序，依赖关系由前置阶段决定。移除连线只解除依赖。删除阶段前要核对后续阶段如何继承原前置依赖，确认草稿后还要预览保存。至少保留一个阶段。删除本机自定义预设请由用户在「预设库 → 我的预设」核对并确认，已应用的配置不受影响。
