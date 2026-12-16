# SprintKit · Orca 迭代协作

从管家对话新建或接入迭代。在看板跟踪需求，在右栏查看资料、阶段和验收。

**v2.5.0 · Orca 桌面版 1.4.310+ · [MIT](LICENSE)**

[下载正式版](https://github.com/JinHaocong/orca-sprintkit/releases/tag/v2.5.0) · [社区市场](https://orca.dev/plugins/jinhaocong/orca-sprintkit) · [更新记录](CHANGELOG.md)

[第一次使用](#第一次使用) · [接入已有迭代](#接入已有迭代) · [日常指令](#用斜杠指令协作) · [排查](#总管读不到数据时)

![示例商城 R12。中间是进度看板，右栏是所选需求的阶段与资料。](plugin/assets/board-r12.png)

*截图使用匿名示例。工作台与右栏跟随 Orca 主题。*

## 安装

在 Orca「设置 → 插件」搜索 **SprintKit · 迭代协作**，核对发布者 `JinHaocong`。社区市场还在同步时，可在「添加插件 → 从 Git URL 安装」填写 `https://github.com/JinHaocong/orca-sprintkit#v2.5.0`。已有安装请沿原来源升级。[安装、权限、升级与回退](docs/安装与升级.md)

## 第一次使用

1. 在 Orca 顶部点 **「＋ → SprintKit」**，打开首次向导，选择本机文件夹项目。在项目步骤点「使用管家对话」。
2. 选择已有的迭代管家。如果还没有管家，在 Orca 左侧 **「Bots → ＋」** 创建，再回向导刷新和选择。
3. 点 **「启用对话」**，核对预览里的项目、管家和本机桥接后确认。向导安装配套 Skill、开启 MCP 桥接并检查状态。就绪后点「打开管家对话」，发 `/new-iteration R42`。管家只问缺项，展示范围后再由你确认。

这次设置按项目和管家复用。要先体验看板，也可以在项目步骤选择登记版本，再从「迭代管理 → 初始化或继续交接」录入分工。临时看板可以直接打开。

## 接入已有迭代

在管家发 `/import-iteration R41`。按提示核对原工作区和总管会话。补部分分工时沿用来源任务 ID 与需求分组 ID，确认预览后增量登记。资料链接可分批提供。

要补录历史进度，从需求卡片或右栏点「校准阶段」。前端 Mock、后端进度、真实联调和正式验收分别记录。已有执行回执继续优先显示。[需求状态与验收证据](docs/来源与报告.md)

## 用斜杠指令协作

| 在哪里发 | 输入示例 | 会处理什么 |
| --- | --- | --- |
| 迭代管家 | `/new-iteration R42` | 预览并新建或找回版本工作区、迭代总管和需求卡片 |
| 迭代管家 | `/import-iteration R41` | 按原 ID 接入已有版本与会话，保留历史和原分工 |
| 迭代管家 | `/setup-project` | 查看或确认本项目的管家绑定 |
| 迭代总管 | `/open-requirements S01 S02` | 只给点名的需求创建或复用总管会话 |
| 迭代总管或需求总管 | `/set-stage S01 前端开发` | 按实际证据校准需求阶段，也可从右栏操作 |

项目首次启用完成后，日常开版、接入都在管家对话里操作。想派发开发、分析或联调时，再对对应阶段单独确认。

## 可复制的提示词

先发单行指令，后续信息在同一个对话补充。例如发送 `/new-iteration R42` 后，可以接着发：

```text
先保存这次的分工链接和 PRD。请给我看版本工作区、迭代总管和预计需求数，再等我确认。先只准备版本和看板。
```

接入旧版时，发送 `/import-iteration R41`，再补：

```text
请沿用原工作区、迭代总管会话和任务编号。先给我看新增、复用和待核对的范围，再等我确认。已完成的前端和未完成的后端分开记录。
```

### 试一遍前后端分工

以下三行可在「迭代管理 → 初始化或继续交接 → 手工分工清单」粘贴。确认后 `S01` 会有一条前端分工和一条后端分工，`S02` 是单独的前端需求。

```text
001 | 搜索列表 | 甲 | frontend | S01 | 商品搜索 | 显示无结果状态
002 | 搜索接口 | 乙 | backend | S01 | 商品搜索 | 确认分页契约
003 | 导出入口 | 丙 | frontend | S02 | 订单导出 | 等待接口契约
```

## 总管读不到数据时

- `/` 中找不到指令时，在首次向导核对「启用对话」结果，再重新打开原管家或总管会话。
- 向导显示 MCP 待检查时，到「Orca 设置 → MCP 服务器 → 来自插件」核对 `sprintkit` 的分发范围，再回向导刷新状态。桥接开关适用于本机。同一系统账户的客户端可以连接。
- 阶段或迭代读取提示角色未授权时，到本版「迭代管理 → 初始化或继续交接」核对授权。遇到创建或投递结果不明，先核对原回执再重试。

[详细排查](mcp/README.md) · [高级安装](docs/安装与升级.md)

## 多个迭代同时使用

在临时看板里切换版本。每个已绑定的 `.sprintkit-board` 标签定位自己的版本。右栏显示当前项目、版本和所选需求，已打开的表单在原版本确认。可在「配置中心 → 偏好设置」按需开启自动绑定看板入口。

## 登记版本提测

在版本看板顶部点「提测清单」，勾选需求，填写分支或构建、环境、证据和遗留事项。可以先保存草稿，收到外部提测回执后再登记。需求验收仍按每条需求的覆盖范围和当前基线核对。

## 更多资料

[工作流与配置中心](docs/安装与升级.md#配置中心) · [多仓工作流](docs/工作流检测.md) · [协作 SOP](SOP.md) · [Excalidraw 流程图](plugin/assets/workflow.excalidraw) · [插件架构图](plugin/assets/architecture.png)

[完整发行包](https://github.com/JinHaocong/orca-sprintkit/releases/download/v2.5.0/SprintKit-2.5.0.zip) · [独立 Skill 包](https://github.com/JinHaocong/orca-sprintkit/releases/download/v2.5.0/sprintkit-skill-2.5.0.zip) · [校验和](https://github.com/JinHaocong/orca-sprintkit/releases/download/v2.5.0/SHA256SUMS)

SprintKit 使用 [MIT](LICENSE)。内嵌的 [VS Code Codicons](https://www.npmjs.com/package/@vscode/codicons/v/0.0.43) 图标采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 许可，见[字形来源](plugin/src/board-icons.ts)。
