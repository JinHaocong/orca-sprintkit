# SprintKit · 迭代协作

把项目、需求、执行会话和验收证据放在 Orca 的同一个工作区。选中一条需求，在右侧查看资料和阶段，打开「更多操作」核对负责人及待确认问题。可以从单仓、单模型起步，也可以让前后端围绕同一需求协作。

**Orca 桌面版 1.4.310 及以上 · 社区维护 · MIT**

[正式版与下载](https://github.com/JinHaocong/orca-sprintkit/releases/tag/v2.5.0) · [安装与升级](../docs/安装与升级.md) · [更新记录](../CHANGELOG.md) · [查看社区目录状态](https://orca.dev/plugins/jinhaocong/orca-sprintkit)

[第一次使用](#第一次使用) · [接入已有迭代](#接入已有迭代) · [可复制的提示词](../README.md#可复制的提示词)

## 安装公开稳定版 v2.5.0

在 Orca「设置 → 插件 → 添加插件 → 从 Git URL 安装」填入 `https://github.com/JinHaocong/orca-sprintkit#v2.5.0`，或运行以下命令。

```sh
orca plugin install JinHaocong/orca-sprintkit@v2.5.0 --json
```

出现 `approval_required` 时，请核对 GitHub 来源、版本、本机代码权限及 MCP 启动声明，确认信任后再使用 Orca 本次给出的批准命令。社区目录独立更新，是否已收录 v2.5.0 以目录实际显示为准。

## 需求状态与复验

看板、总管和报告共用需求状态。链接登记与开工分开记录。并行失败会显示部分阻塞，失联的派工保留原回执并等待核对，旧版通过证据不会覆盖当前失败。并行写入前请在「处理需求与验收 → 交付范围与输入版本」确认契约版本。[了解判定规则](../docs/来源与报告.md#看板上的需求状态)

## 第一次使用

1. 装完从 Orca 顶部「＋ → SprintKit」打开首次向导，选本机文件夹项目，点「使用管家对话」。
2. 选已有管家，或在 Orca「Bots → ＋」创建后刷新。确认「启用对话」，向导会安装配套 Skill 并开启本机 MCP 桥接。
3. 点「打开管家对话」，输入 `/new-iteration R42`。管家问清缺项并展示预览，确认后才开版。也可以直接在向导登记版本，先从面板使用。[首次使用与示例](../README.md#第一次使用)

## 接入已有迭代

1. **找回原工作区。** 在向导的版本入口选择已有版本，用「查找已有版本工作区」核对原 ID。工作台还支持从「迭代管理 → 迭代总管」读取并绑定工作区。
2. **按原编号导入。** 用「仅登记本地迭代」导入核对过的分工。保留原任务编号和组号，按预览检查原需求是否正确复用。
3. **绑定原对话。** 版本总管在「迭代总管」填写已有 ID。需求总管从卡片进入「处理需求与验收 → 复用已有总管」，填写原会话 ID，核对预览后确认。
4. **同步真实进度。** 先从原会话、提交和交付文件整理证据，核对前后端剩余阶段。确认后可在「管理与验收」补录验收记录。已有前端 Mock 的全栈需求仍需核对后端和真实联调。[接入已有迭代完整步骤](../README.md#接入已有迭代)

完成一次对话启用后，可直接在管家发 `/import-iteration R41`，核对原工作区、会话和分工范围。[斜杠指令教程](../README.md#用斜杠指令协作) · [可复制的提示词](../README.md#可复制的提示词)

## 配置中心

在顶部「＋ → SprintKit」打开的工作台点「配置中心」。旧 `.sprintkit-config` 文件仍可进入此页。配置中心、看板和侧栏跟随 Orca 主题。

| 想调整的内容 | 打开位置 |
| --- | --- |
| 阶段依赖、并行与汇合 | 工作流编排，在画布连线，或在列表中排序及增删前置条件 |
| 模型、推理强度和技能 | 点选阶段，在右侧编辑，也可以打开「智能体与角色」 |
| 会话名称和报告 | 命名规则、输出模板，边改边看示例 |
| 分享配置 | 预设库，选择内置方案、另存偏好或通过文件导入导出 |
| 看板快捷入口和角色授权期限 | 偏好设置，在选定作用范围内预览修改 |
| MCP 服务和客户端 | 偏好设置 → 本机 MCP，开关对本机所有项目生效 |

在「工作流编排 → 列表」拖动阶段或点上下箭头排序。只移除依赖会保留两端阶段。删除阶段会将其前置依赖接给后续阶段，确认草稿后仍须保存。已有会话与记录保留。可从「预设库 → 我的预设」删除本机自定义预设，已应用配置不受影响。

选中个人、项目、迭代或需求后，保存前先核对作用范围。下级仅覆盖自己修改的字段，正在执行的阶段保留原配置。开启自动绑定会在本机版本工作区创建或复用一个只含版本指纹的看板文件，不会提交到 Git。

## 可选的对话操作

新安装默认关闭本机 MCP 桥接。首次向导「启用对话」会在用户确认后开启，也可在配置中心管理。Orca 控制 MCP 的会话分发范围，可从「设置 → MCP 服务器 → 来自插件」核对。桥接就绪前已打开的会话可重新打开，刷新工具目录。

本版使用 `/bin/sh` 短命令核对引导文件的完整 SHA-256 后启动 Node。需要 macOS 或 Linux、系统的 `sha256sum` 或 `shasum` 和 Node.js 22.13 或更高版本。引导文件缺失或校验失败时不会启动服务。桥接启用后，同一系统账户的应用可访问项目信息并按确认流程操作。已注册不表示已连通，开启后请在目标会话做只读查询。完整步骤见 [MCP 接入与排查](../mcp/README.md)。

## 批准前

`trusted-worker` 可按当前系统账户权限运行代码、访问文件和调用 CLI。五项宿主能力包括插件私有存储、工作区读写、智能体读取和通知。模型发现与派工可能产生费用。请核对来源、提交、权限与批准指纹，详见 [安装与升级](../docs/安装与升级.md)。

按本机 Orca 1.4.310 规范，两份清单省略 `publisher`。GitHub 来源从仓库所有者 JinHaocong 推导，本地目录为 `local.sprintkit`。变更来源前请备份数据、停用旧实例并重新核对绑定，私有记录不保证跨来源迁移。

## 展示资料与许可

| 文件 | 用途 |
| --- | --- |
| [插件图标](../plugin/assets/sprintkit-icon.png) | 384 × 384 PNG |
| [工作台标签图标](../plugin/assets/sprintkit-mark.png) | 单色叠层对勾，右栏使用同款线形标记 |
| [封面](../plugin/assets/sprintkit-cover.jpg) | 1600 × 1000 JPEG，展示迭代总管、需求总管与阶段执行 |
| [看板与需求详情](../plugin/assets/board-r12.png) | 1419 × 922 PNG，2.0.0 组件、模拟宿主和虚构的商城数据 |
| [配置中心与阶段详情](../plugin/assets/center-r12.png) | 1419 × 922 PNG，2.1.0 组件、模拟宿主和虚构的商城数据 |
| [全栈工作流](../plugin/assets/workflow.png) | 1989 × 1306 PNG，[编辑 Excalidraw 源图](../plugin/assets/workflow.excalidraw) |
| [插件架构](../plugin/assets/architecture.png) | 1989 × 1149 PNG，[编辑 Excalidraw 源图](../plugin/assets/architecture.excalidraw) |
| [RC1 概览图解](../plugin/assets/overview-guide-rc1.png) | 1280 × 800 PNG，RC1 原生组件、匿名示例商城和附加说明。2.5.0 的实际界面会有差异 |

SprintKit 采用 [MIT](../LICENSE)。Microsoft Corporation 的 [VS Code Codicons 0.0.43](https://www.npmjs.com/package/@vscode/codicons/v/0.0.43) 图标按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 单独许可。保留 30 个字形，转成 WOFF 并内嵌，见 [代码和来源](../plugin/src/board-icons.ts)。

## 维护者复验

工作台的管理界面由原有 TSX 生成。在源码副本中安装开发依赖后，可用 `node scripts/management.mjs` 校验一致性。修改管理界面源文件后用 `node scripts/management.mjs --write` 同步。

1. 使用干净源码目录，准备 Node.js 22.13 或更高版本、npm、Python 3、Git 与 Orca CLI。运行 `npm ci --ignore-scripts` 和 `npm run verify`。根清单供 GitHub 安装，`plugin/` 可独立作本地安装来源。两者引用同一份插件实现，无需前置编译。
2. 正式版输出目录为 `dist/2.5.0/`。同目录 `SHA256SUMS` 校验 `SprintKit-2.5.0.zip` 与 `sprintkit-skill-2.5.0.zip`。完整包内另附逐文件校验和。`evidence/`、旧包、临时截图、日志和审批回执均留在本机。
3. 提交后在干净仓库运行 `npm run catalog`，核对 `orca plugin release-entry . --json` 的提交和内容哈希。完整 ZIP 内有额外的逐文件校验清单，压缩包摘要、本地目录指纹与 Git 发布条目各有用途。
4. 根据 [Orca 社区指南](https://orca.dev/plugins/add)，公开仓库需要 `orca-plugin` 主题和对应的稳定版本标签。收录取决于目录抓取和检查。远端标签、安装结果与市场状态须在发布后独立核验。

Orca 1.4.310 的本地校验器提示，宿主调用静态检查只覆盖入口加载的前 64 个文件。请结合源码复核与实际环境测试评估全部调用。

真实 Orca 管家会话核实了 `/new-iteration` 和 `/import-iteration` 的 Skill 候选、参数传递和只读预览。写入流程使用隔离账本、测试宿主和模拟回执复验。目标客户端的 MCP 分发、原生派工、来源切换和重启恢复请在使用环境核对。
