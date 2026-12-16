# 来源与证据

## 核对需求状态

优先用 `inspectScope` 核对指定需求的 progress、step 和 next。已绑定角色按授权使用 context 或 progress。仅贴入资料链接保持未开始。待领取、失联和已结束的派工不能算作运行中。一个分支仍在跑时，其他分支的失败也需单独汇报。对回执存疑时核对原单，不重复派工。

实测 baseline 必须与当前 code 及 versions.code 一致，版本不符的证据只归档。验收前先复核受资料变更或返工影响的阶段。新增资料的影响和并行开发契约版本须在面板确认，不能根据链接或已读标记自行推定。

## 对账

先核实迭代、负责人、筛选、总页数和数据来源。导入源可以是 manual、list、document、personal、board，或按系统隔离的来源名。每项 externalId 为原始字符串，不能转数值。手工转正式时在新条目传 alias，引用原内部 ID。完整快照须包含全量分页。用户分批补录要显式传 snapshot 为 false。

```json
{"op":"import","revision":2,"args":{"iteration":"demo","source":"board","owner":"示例甲","snapshot":true,"pages":[{"page":1,"totalPages":1,"items":[{"externalId":"0001","title":"搜索分页","owner":"示例甲","scope":"frontend"}]}]}}
```

只登记资料时使用 [统一链接入口](initialize.md) 的 references，范围为迭代或需求。不读取链接正文，不要求平台授权。兼容旧记录的 link 操作可选用于代码基线和输入版本。需要导入实际任务时，file 传 iteration 和用户指定的本地 path，支持 JSON、Markdown 表格、TSV。自动归组使用 initialize 的 tasks 或 file。网页仅在另获授权后按用户指定浏览器处理。

用 `scope` 传 ticket、scope 确认范围，可选 frontend、backend、fullstack、light、bug。手工记录独立交付范围时各用独立编号。重复消息用相同 eventId 去重，新的阻塞轮次要用不同事件编号。

## 验收

```json
{"op":"accept","revision":10,"args":{"ticket":"REQ-1","id":"A03","expected":"清空筛选返回第一页","actual":"仍停在第三页","evidence":"隔离样例记录 E03","baseline":"B1","environment":"测试环境","owner":"示例乙","versions":{"contract":"C1","design":"D2"},"result":"失败","eventId":"sample-round-1"}}
```

- 依赖的输入修订逐项放入 versions，尚缺设计时可先记为「待提供」，以便补齐后只复核对应结论。结果可用 Mock、真实联调、失败、部分通过、阻塞、未测、不适用、已验收。缺少真实接口时不得把 Mock 当作已验收。
- 失败后将复现、证据与版本交原实现。修复后更新 code 和基线，再由原验收者复验。不自动改写业务系统。两轮相同阻塞需升级决策。用 `block` 传 ticket、reason 登记，已解决时传 resolved 为 true。
- 提交、推送、部署、提测分别用 `release` 传 ticket、key、value，仅登记已发生的事实。用 `report` 传 iteration 或 ticket 获取汇总。自定义事实用 `record` 传 iteration、kind、facts，按模板验证必填项。
- `outbox` 只读取面板明确授权的待同步汇总。使用目标连接器前另核实账户和目的地，以记录 id 去重。外部操作成功后才用 `ack` 传 id 和 receipt 登记。回执丢失先查目的地，禁止盲目重发。
