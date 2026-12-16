# SprintKit · 迭代协作 v2.1.0

把项目、需求、执行会话和验收证据放在 Orca 的同一个工作区。选中一条需求，在右侧查看资料和阶段，打开「更多操作」核对负责人及待确认问题。可以从单仓、单模型起步，也可以让前后端围绕同一需求协作。

**Orca 桌面版 1.4.310 及以上 · 社区维护 · MIT**

[正式版与下载](https://github.com/JinHaocong/orca-sprintkit/releases/tag/v2.1.0) · [安装与升级](../docs/安装与升级.md) · [更新记录](../CHANGELOG.md) · [查看社区目录状态](https://orca.dev/plugins/jinhaocong/orca-sprintkit)

## 从一个项目开始

在 Orca「设置 → 插件 → 添加插件 → 从 Git URL 安装」填入 `https://github.com/JinHaocong/orca-sprintkit#v2.1.0`，或运行以下命令。

```sh
orca plugin install JinHaocong/orca-sprintkit@v2.1.0 --json
```

出现 `approval_required` 时，请核对 GitHub 来源、版本、本机代码权限及 MCP 启动声明，确认信任后再使用 Orca 本次给出的批准命令。社区目录独立更新，是否已收录 v2.1.0 以目录实际显示为准。

1. 从右侧「迭代协作」或「管理与验收」打开首次向导，选择项目和版本。管家、MCP、[独立 Skill](../sprintkit/SKILL.md) 都可跳过。
2. 在中间标签栏点「＋ → SprintKit · 临时看板」。分工、PRD、设计稿和接口文档都能先贴链接，后续再补。登记地址不会自动登录、抓取资料或创建任务。
3. 录入实际分工。相同需求编号的前后端工作可交给同一个需求总管。管家负责初始化与交接，迭代总管协调版本。阶段任务按授权执行，完成结果与产品验收分别记录。

## 2.1.0 的配置中心

点「＋ → SprintKit · 配置中心」打开独立标签。配置中心、看板和侧栏跟随 Orca 主题。

| 想调整的内容 | 打开位置 |
| --- | --- |
| 阶段依赖、并行与汇合 | 工作流编排，可拖动节点、连接端口或切换列表 |
| 模型、推理强度和技能 | 点选阶段，在右侧编辑，也可以打开「智能体与角色」 |
| 会话名称和报告 | 命名规则、输出模板，边改边看示例 |
| 分享配置 | 预设库，选择内置方案、另存偏好或通过文件导入导出 |
| 看板快捷入口和角色授权期限 | 偏好设置，在选定作用范围内预览修改 |
| MCP 服务和客户端 | 偏好设置 → 本机 MCP，开关对本机所有项目生效 |

选中个人、项目、迭代或需求后，保存前先核对作用范围。下级仅覆盖自己修改的字段，正在执行的阶段保留原配置。开启自动绑定会在本机版本工作区创建或复用一个只含版本指纹的看板文件，不会提交到 Git。

## 可选的对话操作

新安装默认关闭本机 MCP 桥接。Orca 可能将新服务分发到所有适用的新会话。先在「Orca 设置 → MCP 服务器 → 来自插件」确认智能体和工作区范围，再在首次向导或配置中心单独确认开启。未开启时，插件入口新启动的服务可完成握手，但不提供工具。若拿到空工具列表，请在桥接就绪后重开目标会话。只用面板可以跳过。

需要 macOS 或 Linux，以及智能体启动环境可用的 Node.js 22.13 或更高版本。桥接启用后，同一系统账户的应用可访问项目信息并按确认流程操作。已注册不表示已连通，开启后请在目标会话做只读查询。完整步骤见 [MCP 接入与排查](../mcp/README.md)。

## 批准前

`trusted-worker` 可按当前系统账户权限运行代码、访问文件和调用 CLI。五项宿主能力包括插件私有存储、工作区读写、智能体读取和通知。模型发现与派工可能产生费用。请核对来源、提交、权限与批准指纹，详见 [安装与升级](../docs/安装与升级.md)。

按本机 Orca 1.4.310 规范，两份清单省略 `publisher`。GitHub 来源从仓库所有者 JinHaocong 推导，本地目录为 `local.sprintkit`。变更来源前请备份数据、停用旧实例并重新核对绑定，私有记录不保证跨来源迁移。

## 展示资料与许可

| 文件 | 用途 |
| --- | --- |
| [图标](../plugin/assets/sprintkit-icon.png) | 384 × 384 PNG |
| [封面](../plugin/assets/sprintkit-cover.jpg) | 1600 × 1000 JPEG，展示迭代总管、需求总管与阶段执行 |
| [看板与需求详情](../plugin/assets/board-r12.png) | 1419 × 922 PNG，2.0.0 组件、模拟宿主和虚构的商城数据 |
| [配置中心与阶段详情](../plugin/assets/center-r12.png) | 1419 × 922 PNG，2.1.0 组件、模拟宿主和虚构的商城数据 |
| [全栈工作流](../plugin/assets/workflow.png) | 1989 × 1306 PNG，[编辑 Excalidraw 源图](../plugin/assets/workflow.excalidraw) |
| [插件架构](../plugin/assets/architecture.png) | 1989 × 1149 PNG，[编辑 Excalidraw 源图](../plugin/assets/architecture.excalidraw) |
| [RC1 概览图解](../plugin/assets/overview-guide-rc1.png) | 1280 × 800 PNG，RC1 原生组件、匿名示例商城和附加说明。2.1.0 的实际界面会有差异 |

SprintKit 采用 [MIT](../LICENSE)。Microsoft Corporation 的 [VS Code Codicons 0.0.43](https://www.npmjs.com/package/@vscode/codicons/v/0.0.43) 图标按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 单独许可。保留 30 个字形，转成 WOFF 并内嵌，见 [代码和来源](../plugin/src/board-icons.ts)。

## 维护者复验

1. 使用干净源码目录，准备 Node.js 22.13 或更高版本、npm、Python 3、Git 与 Orca CLI。运行 `npm ci --ignore-scripts` 和 `npm run verify`。根清单供 GitHub 安装，`plugin/` 可独立作本地安装来源。两者引用同一份插件实现，无需前置编译。
2. `dist/2.1.0/SHA256SUMS` 只校验 `SprintKit-2.1.0.zip` 与 `sprintkit-skill-2.1.0.zip`。只分发这三项。完整包内另附逐文件校验和。`evidence/`、旧包、临时截图、日志和审批回执均留在本机。
3. 提交后在干净仓库运行 `npm run catalog`，核对 `orca plugin release-entry . --json` 的提交和内容哈希。完整 ZIP 内有额外的逐文件校验清单，压缩包摘要、本地目录指纹与 Git 发布条目各有用途。
4. 根据 [Orca 社区指南](https://orca.dev/plugins/add)，公开仓库需要 `orca-plugin` 主题和对应的 `v2.1.0` 标签。收录取决于目录抓取和检查。远端标签、安装结果与市场状态须在发布后独立核验。

Orca 1.4.310 的本地校验器提示，宿主调用静态检查只覆盖入口加载的前 64 个文件。两份清单通过格式校验，仍需结合源码复核与实际环境测试评估全部调用。

验证使用临时目录、测试宿主、模拟回执和本机 MCP 测试进程。真实设备的安装与升级、客户端分发、Bot 和模型权限、原会话身份传递、原生派工与重启恢复，以及外部平台写入仍需在目标环境核实。
