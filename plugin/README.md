# SprintKit · Orca 迭代协作

在 Orca 里把一个版本拆成可跟进的需求。从看板选中一张卡片，就能找到资料、执行会话、当前阻塞和验收证据。一个仓库、一个模型就可以开始。

**公开稳定版 v2.2.1**　·　Orca 桌面版 1.4.310+　·　[MIT](LICENSE)　·　[社区市场](https://orca.dev/plugins/jinhaocong/orca-sprintkit)　·　[下载正式版](https://github.com/JinHaocong/orca-sprintkit/releases/tag/v2.2.1)　·　[更新记录](https://github.com/JinHaocong/orca-sprintkit/blob/v2.2.1/CHANGELOG.md)

**顶部「＋ → SprintKit」进入工作台，右侧同款单色图标处理当前事项。** 原看板和配置文件仍可打开，工作流支持直接删除阶段、移除依赖和恢复上级流程。

![示例商城 R12 的看板。中间按进度分列，选中「商品搜索」后右侧显示联调阶段、资料和模型设置。](assets/board-r12.png)

*图为 2.0 看板组件在模拟宿主中的演示，使用虚构数据。本版工作台、配置中心和右栏跟随 Orca 主题。*

## 安装

在 **Orca 设置 → 插件** 中查找 **SprintKit · 迭代协作**，核对发布者 `JinHaocong` 和版本。若社区目录仍显示旧版，可在「添加插件 → 从 Git URL 安装」粘贴 `https://github.com/JinHaocong/orca-sprintkit#v2.2.1`，或在终端执行以下命令。

```sh
orca plugin install JinHaocong/orca-sprintkit@v2.2.1 --json
```

出现 `approval_required` 时，核对来源、提交、权限和 MCP 启动声明，再决定是否执行 Orca 当次返回的批准命令。Linux 在 Orca 管理的终端外使用 `orca-ide`。

**批准前请了解权限。** SprintKit 的 `trusted-worker` 以本机账户权限执行 Node.js 代码，可访问本地文件和启动进程。插件申请私有存储、工作区读写、智能体状态读取和通知权限。只用面板无需额外安装 npm 依赖、Skill 或 Matt。

**升级用户**请先备份记录并核对未决派工。文件夹安装的 `local.sprintkit` 和 GitHub 安装的 `jinhaocong.sprintkit` 使用不同身份，切换来源前请先停用旧实例。升级后若自动推进或交接暂停，先查原会话和回执，再按新范围确认。[安装、升级与回退指南](https://github.com/JinHaocong/orca-sprintkit/blob/v2.2.1/docs/安装与升级.md)

## 第一次使用

1. 点顶部标签栏 **＋ → SprintKit**。同一工作台可切换「看板」「项目管理」「迭代管理」「配置中心」「管理与验收」。新用户跟随向导选项目和版本，例如 `R12`。可以跳过 MCP，选择「暂不绑定，继续」。要重开向导，点「管理与验收 → 高级管理 → 首次使用向导」。
2. 在 **迭代管理 → 初始化或继续交接** 粘贴任务分工链接，选择「仅登记本地迭代」。PRD、语雀、Figma 和接口契约可以稍后补充。
3. 切到「看板」，点「新增需求」创建第一张卡片。右侧仅保留一个 **SprintKit** 图标。点开后可查看选中需求的资料和阶段，直接点「处理需求与验收」登记证据。临时查看无需在项目里保存文件。

**登记链接只保存地址。** SprintKit 不会自行登录、抓取内容或写回外部平台。只登记链接时，需求数可以是零。不要粘贴带密钥或登录凭据的链接。

### 试一遍前后端分工

在「初始化或继续交接」里将「任务数据」切换到「手工分工清单」，粘贴以下三行。列顺序为任务编号、短标题、负责人、端别、需求编号、需求名称、说明。

```text
001 | 搜索列表 | 甲 | frontend | S01 | 商品搜索 | 显示无结果状态
002 | 搜索接口 | 乙 | backend  | S01 | 商品搜索 | 确认分页契约
003 | 导出入口 | 丙 | frontend | S02 | 订单导出 | 等待接口契约
```

继续选「仅登记本地迭代」。确认后，三条任务会归成「商品搜索」和「订单导出」两个需求。前两条因共用编号 `S01` 而归组。此时不会启动 Worker，也不需要模型调用。

## 看懂需求状态

只贴分工或文档链接时，需求仍为「未开始」。总管待领取的任务不计入运行数。前后端并行时，只要一端失败，卡片就会标出「部分阻塞」。已验收的需求重新写入后要复核受影响的阶段。旧基线的证据只归档，不解除当前阻塞。

并行写入前，在「处理需求与验收 → 交付范围与输入版本」确认契约版本。[查看状态判定与复核规则](https://github.com/JinHaocong/orca-sprintkit/blob/v2.2.1/docs/来源与报告.md#看板上的需求状态)

## 从分工到验收

![迭代管家交接给迭代总管，按需求派发独立 Worker。前后端满足条件后可并行，缺陷回到原实现会话，复验通过再汇总。](assets/workflow.png)

[用 Excalidraw 编辑流程图](assets/workflow.excalidraw)

| 要做的事 | 找谁或从哪里进入 |
| --- | --- |
| 建立或找回版本 | 可选的**迭代管家**负责初始化和交接。也可让插件代办管理会话。 |
| 看整个版本的进度 | **迭代总管**按需求编号整理分工，汇总风险、阻塞和待确认项。 |
| 补充某个需求、确认范围 | **需求总管**维护同一验收目标，按依赖派发分析、开发、联调和验收阶段。 |
| 查执行结果或返工 | 从需求下的**阶段会话**查看证据。修复交回原实现会话，更新基线后回原验收会话复测。 |

准备真正派工时，先核对本机工作区和既有分支，再在「管理与验收 → 对应需求 → 阶段与会话」选择阶段，预览模型、写入范围和授权。前后端只有在契约稳定、写入范围独立且项目允许时才可并行。查询模型或执行任务可能消耗额度。

**Worker 完成后仍需登记验收结论。** 如果回执不确定，先点「核对总管回执」，避免重复派工。关闭某阶段的独立执行后，可在需求总管中跟进并手工登记证据。

## 配置中心

![配置中心以画布显示前后端依赖。点选「风险分析」后，右侧可调整角色职责、使用的模型和执行规则。](assets/center-r12.png)

*2.1.0 配置中心与阶段详情，使用实际组件、模拟宿主和虚构的 R12 数据。*

在 **＋ → SprintKit → 配置中心** 先选右上角的作用范围。原 `.sprintkit-config` 文件仍可打开配置中心，文件内容不会被导入。个人偏好可以被项目、迭代、单个需求逐层覆盖。每次保存前会显示变更预览，已启动的阶段沿用原配置。

| 页面 | 可以调整 |
| --- | --- |
| 工作流编排 | 画布连线设置依赖，点击连线可移除依赖。在「列表」拖动阶段名或用上下箭头调整顺序。选中阶段后，右侧可调整模型、技能和会话保留方式。 |
| 智能体与角色 | 查看本机模型目录，按角色选择智能体、模型和推理强度。 |
| 命名规则 | 实时预览 `f-{version} {title}`、`b-{version} {title}` 等模板。改名不改变会话关联。 |
| 输出模板 | 增删和排序字段，设置必填项，预览 Markdown 或表格。 |
| 偏好设置 | 设置看板入口、角色授权期限、首选分工来源、浏览器与回复风格，核对本机 MCP 状态。 |
| 预设库 | 选择 Standard、Lightweight、Fullstack 或 Fullstack + Matt，另存自己的配置，按文件导入或导出。 |

- **恢复整套流程**可点「恢复上级流程」或个人范围的「恢复默认流程」。这会清除本层的工作流、阶段及阶段角色覆盖，保留其他设置和历史记录。
- **删除阶段**时，先查看受影响的后续阶段。运行中或回执尚未核对的阶段暂不能移除。这些阶段会继承被删阶段的前置依赖，重复项会合并。点「从草稿删除」后仍须保存并确认，至少保留一个阶段。已有会话和记录保留。
- **删除自定义预设**请到「预设库 → 我的预设」。确认后只移除本机保存的预设，已应用的配置不变。内置预设不可删除。
- **常用看板**可以开启「自动绑定看板入口」。确认后会在工作区根目录创建或复用专用的 `.sprintkit-board` 文件，文件只含版本指纹。可从状态栏、命令面板或快捷键 `⌘ + ⌥ + ⇧ + B` 打开。非 macOS 用 Ctrl 代替 ⌘。
- **角色权限**可选仅本次操作、24 小时、7 天、至迭代结束或长期有效。默认 24 小时，可提前撤销。修改偏好不会延长已授出的权限。
- **没有 Matt**时可从 Standard 或 Lightweight 开始。已有 Matt 的项目可保留原规格、任务票和验收记录。[工作流检测](https://github.com/JinHaocong/orca-sprintkit/blob/v2.2.1/docs/工作流检测.md)

## 插件架构

![看板、对话工具和角色技能通过各自的权限入口访问 SprintKit Core。Core 统一配置、调度和进度，分别对接本机存储、Orca 宿主 API 与 CLI。](assets/architecture.png)

[用 Excalidraw 编辑架构图](assets/architecture.excalidraw)

### 可选的对话接入

只用看板时可跳过此项。**新安装默认关闭本机 MCP 桥接。** Orca 在批准并启用插件后登记服务，可能将它分发给所有适用的新会话。插件后台首次运行时准备只读引导文件。引导就绪且桥接未开启时，新进程可完成握手，但工具列表为空。

1. 在 **Orca 设置 → MCP 服务器 → 来自插件** 核对 `sprintkit` 的智能体和工作区范围。名称冲突时以实际分配的名称为准。
2. 在首次向导或 **配置中心 → 偏好设置 → 本机 MCP** 开启并确认。该开关覆盖本机所有项目。启用后，同一系统账户下的应用可访问信息并按确认流程操作，请仅在可信账户下使用。
3. 重新打开此前只拿到空工具列表的会话，试说「用 SprintKit 只读列出我的项目和迭代」。配置中心会分别显示服务注册、桥接状态和活跃客户端。客户端名称仅供连接诊断。

Orca 管理的智能体无需手填 JSON。SprintKit 在 macOS 或 Linux 上通过 `/bin/sh` 短命令核实引导文件的 SHA-256，再启动 Node.js。启动环境需提供 `sha256sum` 或 `shasum`，以及 Node.js 22.13 或更新版本。若引导文件尚未生成，请先打开工作台，再重开目标会话。本机桥接恢复时不会重发写操作。原会话派工仍需独立角色授权，可用同版 Skill 或能传递原会话身份的 MCP 客户端。[对话接入与故障排查](https://github.com/JinHaocong/orca-sprintkit/blob/v2.2.1/mcp/README.md)

## v2.2.1 稳定版下载与参考

| 资源 | 用途 |
| --- | --- |
| [完整发行包](https://github.com/JinHaocong/orca-sprintkit/releases/download/v2.2.1/SprintKit-2.2.1.zip) · [SHA256SUMS](https://github.com/JinHaocong/orca-sprintkit/releases/download/v2.2.1/SHA256SUMS) | 校验后解压，从 `plugin/` 目录安装。 |
| [独立 Skill](https://github.com/JinHaocong/orca-sprintkit/releases/download/v2.2.1/sprintkit-skill-2.2.1.zip) · [操作说明](https://github.com/JinHaocong/orca-sprintkit/blob/v2.2.1/sprintkit/SKILL.md) | 在原会话中按身份读取资料、接续任务。 |
| [项目清单样例](https://github.com/JinHaocong/orca-sprintkit/blob/v2.2.1/examples/projects.json) · [来源与报告](https://github.com/JinHaocong/orca-sprintkit/blob/v2.2.1/docs/来源与报告.md) · [宿主适配](https://github.com/JinHaocong/orca-sprintkit/blob/v2.2.1/docs/宿主适配.md) | 多仓接入、数据核对和适配细节。 |
| [SOP](https://github.com/JinHaocong/orca-sprintkit/blob/v2.2.1/SOP.md) · [原有技能](https://github.com/JinHaocong/orca-sprintkit/blob/v2.2.1/orca-iteration/SKILL.md) · [离线手册](https://github.com/JinHaocong/orca-sprintkit/blob/v2.2.1/Orca-SprintKit-v1.0.html) | 保留 v1.0 的手工协作方式。 |
| [社区发布与复验](https://github.com/JinHaocong/orca-sprintkit/blob/v2.2.1/marketplace/README.md) | 在独立源码副本中运行 `npm ci --ignore-scripts` 和 `npm run verify`。 |

## 许可

SprintKit 使用 [MIT](LICENSE)。看板使用 Microsoft Corporation 的 [VS Code Codicons 0.0.43](https://github.com/microsoft/vscode-codicons) 中的 30 个字形，转换为 WOFF 子集并内嵌，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 单独许可。[上游许可与免责声明](https://github.com/microsoft/vscode-codicons/blob/main/LICENSE)
