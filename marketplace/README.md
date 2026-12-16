# SprintKit · 迭代协作 2.0.0

适用于 Orca 1.4.310 及以上的社区插件。可从 [GitHub 版本页](https://github.com/JinHaocong/orca-sprintkit/releases/tag/v2.0.0) 核实版本与附件。确认标签存在后使用 `orca plugin install JinHaocong/orca-sprintkit@v2.0.0 --json`。项目由社区维护，是否已收录请查看 [Orca 目录状态](https://orca.dev/plugins/jinhaocong/orca-sprintkit)。

## 在同一份迭代记录中协作

左栏选择 Orca 项目和会话，右栏「迭代协作」或「管理与验收」打开首次向导，选版本后可跳过管家。中间标签栏点「＋ → SprintKit · 临时看板」，选卡片在右栏查看资料、阶段与证据。只登记链接时只保存地址，不自动登录、读取、写回或创建任务。

有分工后，一个版本由一位迭代总管协调，每个独立需求有自己的总管。管家只负责初始化与交接。阶段按授权派发，执行完成与产品验收分开记录。可以只用面板，也可配合独立 [Skill](../sprintkit/SKILL.md) 或可选的 [本机 MCP](../mcp/README.md)。原会话本人操作需要核实身份、工作区和授权，同账户角色通道有效期 24 小时，MCP 默认关闭。

## 批准前

`trusted-worker` 可按当前系统账户权限运行代码、访问文件和调用 CLI。五项宿主能力包括插件私有存储、工作区读写、智能体读取和通知。模型发现与派工可能产生费用。请核对来源、提交、权限与批准指纹，详见 [安装与升级](../docs/安装与升级.md)。

按本机 Orca 1.4.310 规范，两份清单省略 `publisher`。GitHub 来源从仓库所有者 JinHaocong 推导，本地目录为 `local.sprintkit`。变更来源前请备份数据、停用旧实例并重新核对绑定，私有记录不保证跨来源迁移。

## 展示资料与许可

| 文件 | 用途 |
| --- | --- |
| [图标](../plugin/assets/sprintkit-icon.png) | 384 × 384 PNG |
| [封面](../plugin/assets/sprintkit-cover.jpg) | 1600 × 1000 JPEG，展示迭代总管、需求总管与阶段执行 |
| [看板与需求详情](../plugin/assets/board-r12.png) | 1419 × 922 PNG，2.0.0 组件、模拟宿主和虚构的商城数据 |
| [RC1 概览图解](../plugin/assets/overview-guide-rc1.png) | 1280 × 800 PNG，RC1 原生组件、匿名示例商城和附加说明。2.0.0 的实际界面会有差异 |

SprintKit 采用 [MIT](../LICENSE)。Microsoft Corporation 的 [VS Code Codicons 0.0.43](https://www.npmjs.com/package/@vscode/codicons/v/0.0.43) 图标按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 单独许可。保留 30 个字形，转成 WOFF 并内嵌，见 [代码和来源](../plugin/src/board-icons.ts)。

## 维护者复验

1. 使用干净源码目录，准备 Node.js 22.13 或更高版本、npm、Python 3、Git 与 Orca CLI。运行 `npm ci --ignore-scripts` 和 `npm run verify`。根清单供 GitHub 安装，`plugin/` 可独立作本地安装来源。两者引用同一份插件实现，无需前置编译。
2. `dist/2.0.0/SHA256SUMS` 只校验 `SprintKit-2.0.0.zip` 与 `sprintkit-skill-2.0.0.zip`。只分发这三项。完整包内另附逐文件校验和。`evidence/`、旧包、临时截图、日志和审批回执均留在本机。
3. 提交后在干净仓库运行 `npm run catalog`，核对 `orca plugin release-entry . --json` 的提交和内容哈希。完整 ZIP 内有额外的逐文件校验清单，压缩包摘要、本地目录指纹与 Git 发布条目各有用途。
4. 根据 [Orca 社区指南](https://orca.dev/plugins/add)，公开仓库需要 `orca-plugin` 主题和对应的 `v2.0.0` 标签。收录取决于目录抓取和检查。远端标签、安装结果与市场状态须在发布后独立核验。

验证使用临时目录、测试宿主、模拟回执和临时 MCP 进程。未在日常 Orca 上实机安装或升级，未验证真实 Bot、模型权限、本人会话身份传递、原生派工与重启恢复、桌面看板交互或外部系统写入。
