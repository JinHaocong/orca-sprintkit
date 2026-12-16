import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Args, Ledger, RecordMap, Template } from '../plugin/src/domain.ts'
import { deliver, progress, summary } from '../plugin/src/delivery.ts'
import { render, templates, validateTemplate } from '../plugin/src/reports.ts'

const ledger = (): Ledger => ({ tickets: [], seen: [] })
const row = (externalId: string, extra: Args = {}) => ({
  externalId,
  title: '搜索',
  owner: '甲',
  scope: 'frontend',
  ...extra,
})
const pages = (...items: Args[]) => [{ page: 1, totalPages: 1, items }]
const sync = (db: Ledger, source: string, items: Args[], extra: Args = {}, iteration = 'R1') =>
  deliver(db, iteration, 'import', { source, pages: pages(...items), ...extra }) as Record<string, unknown>
function setup() {
  const db = ledger()
  sync(db, 'manual', [row('草稿')])
  const t = db.tickets[0]
  const run = (op: string, args: Args) => deliver(db, 'R1', op, { ticket: t.id, ...args })
  return { db, t, run }
}
const evidence = (extra: Args = {}) => ({
  id: 'A1',
  owner: '验收甲',
  expected: '页码归一',
  actual: '返回首页',
  evidence: '记录 E01',
  versions: { contract: 'V1' },
  baseline: 'B1',
  environment: '测试集群',
  result: '已验收',
  ...extra,
})

test('乱序分页、去重、同名、长编号、负责人和版本过滤，重放保持一致', () => {
  const db = ledger()
  const item = row('00090071992547409931234', { version: 'R1' })
  const request = {
    source: '个人',
    owner: '甲',
    pages: [
      { page: 2, totalPages: 2, items: [item, row('B'), row('C', { owner: '乙' })] },
      { page: 1, totalPages: 2, items: [item, row('D', { iteration: 'R2' })] },
    ],
  }
  const result = deliver(db, 'R1', 'import', request) as Args
  assert.equal(result.added, 2)
  assert.equal(result.filtered, 2)
  assert.equal(result.duplicates, 1)
  assert.deepEqual(
    db.tickets.map((t) => t.externalId),
    [item.externalId, 'B'],
  )
  assert.notEqual(db.tickets[0].id, db.tickets[1].id)
  const before = structuredClone(db)
  deliver(db, 'R1', 'import', request)
  assert.deepEqual(db, before)
  sync(db, 'board', [item, row('B')])
  assert.equal(db.tickets.length, 2)
  sync(db, 'board', [row('B')], {}, 'R2')
  assert.equal(db.tickets.length, 3)
  assert.equal(summary(db, 'R2').total, '1')
  assert.throws(() => deliver(db, 'R2', 'link', { ticket: db.tickets[0].id, key: 'prd', value: 'v2' }))
})

test('过滤范围内追踪改派、改名与缺失，保留证据和其他负责人的记录', () => {
  const db = ledger()
  sync(db, '看板', [row('a'), row('b'), row('c', { owner: '乙' })])
  const [a, b, c] = db.tickets
  deliver(db, 'R1', 'accept', { ...evidence(), ticket: b.id })
  const result = sync(db, '看板', [row('a', { owner: '丙', title: '新名' })], { owner: '甲' })
  assert.equal(result.reassigned, 1)
  assert.equal(result.renamed, 1)
  assert.deepEqual(result.missing, [b.id])
  assert.deepEqual([a.owner, a.title], ['丙', '新名'])
  assert.deepEqual(c.blocks, {})
  assert.equal(progress(b), '阻塞')
  const before = structuredClone(db)
  sync(db, '看板', [], { owner: '甲' })
  assert.deepEqual(db, before)
  sync(db, '看板', [row('b')], { owner: '甲' })
  assert.equal(progress(b), '已验收')
  assert.equal(b.criteria[0].evidence, '记录 E01')
})

test('手工转正式保留内部编号、证据和别名，重复同步不能降级或误并同名项', () => {
  const { db, t, run } = setup()
  const original = t.id
  run('accept', evidence())
  const items = [row('正式001', { alias: '草稿' }), row('正式002')]
  assert.equal(sync(db, 'board', items).promoted, 1)
  sync(db, 'board', items)
  sync(db, '手工', [row('草稿')])
  assert.equal(db.tickets.length, 2)
  assert.equal(t.id, original)
  assert.equal(t.externalId, '正式001')
  assert.equal(t.source, 'board')
  assert.deepEqual(t.aliases, ['草稿'])
  assert.equal(progress(t), '已验收')
  assert.throws(() => sync(db, 'board', [row('正式002', { alias: '草稿' })]))
})

test('文档、清单与扩展来源编号隔离，版本名可以与内部迭代 ID 不同', () => {
  const db = ledger()
  for (const source of ['文档', '清单', 'tracker:商城']) {
    sync(
      db,
      source,
      [row('001', { version: 'R8', iteration: 'I1' }), row('002', { version: 'R9' })],
      { version: 'R8' },
      'I1',
    )
  }
  assert.deepEqual(
    db.tickets.map((t) => t.externalId),
    ['001', '001', '001'],
  )
})

test('手工录入与增量页不误标缺失，快照仅核对该来源', () => {
  const { db, t } = setup()
  sync(db, '手工', [row('另一条')])
  assert.equal(progress(t), '未开始')
  sync(db, '看板', [row('A'), row('B')])
  sync(db, '个人', [row('A')])
  assert.equal(progress(db.tickets[3]), '未开始')
  sync(db, '看板', [row('C')], { snapshot: false })
  assert.equal(summary(db, 'R1').blocked, '0')
  sync(db, '手工', [row('另一条')], { snapshot: true })
  assert.equal(progress(t), '阻塞')
  assert.equal(summary(db, 'R1').blocked, '1')
})

test('缺页、重复页、编号冲突、错误别名和非法字段整批拒绝，已有台账不变', () => {
  const { db } = setup()
  const before = structuredClone(db)
  const first = { page: 1, totalPages: 2, items: [row('X')] }
  for (const bad of [
    [],
    [first],
    [first, first],
    [{ ...first, page: 0 }, first],
    pages(row('X'), row('X', { owner: '乙' })),
    pages(row('X'), row('Y', { alias: '不存在' })),
    pages(row('X', { alias: '草稿' }), row('Y', { alias: '草稿' })),
    pages(row('X'), row('Y', { externalId: 123 })),
    pages(row('X', { scope: 'other' })),
    pages(row('X', { owner: ' ' })),
    pages(row('X', { title: '坏\x00标题' })),
  ]) {
    assert.throws(() => deliver(db, 'R1', 'import', { source: 'board', pages: bad, eventId: 'E1' }))
    assert.deepEqual(db, before)
  }
})

test('范围突变先核对，拒绝变更保留证据，确认新范围重开验收', () => {
  const { db, t, run } = setup()
  run('accept', evidence())
  const change = () => sync(db, 'manual', [row('草稿', { scope: 'fullstack' })])
  assert.equal(change().scopeChanges, 1)
  assert.equal(t.scope, 'frontend')
  assert.equal(progress(t), '阻塞')
  run('scope', { scope: 'frontend' })
  assert.equal(progress(t), '已验收')
  change()
  run('scope', { scope: 'fullstack' })
  assert.equal(t.scope, 'fullstack')
  assert.equal(t.criteria[0].review, true)
  assert.equal(progress(t), '进行中')
  assert.equal(t.history[0].review, false)
})

test('契约和资料按依赖复核，不误伤无关验收项，迟到证据只存档', () => {
  const { t, run } = setup()
  run('link', { key: 'contract', value: 'V1' })
  const initial = evidence()
  run('accept', initial)
  run('accept', evidence({ id: 'A2', versions: { design: 'D1' } }))
  assert.equal(progress(t), '已验收')
  run('link', { key: 'prd', value: 'P2' })
  assert.equal(progress(t), '已验收')
  assert.deepEqual(run('link', { key: 'contract', value: 'V2' }), { affected: ['A1'] })
  assert.deepEqual(run('link', { key: 'contract', value: 'V2' }), { affected: [] })
  assert.deepEqual(
    t.criteria.map((item) => item.review),
    [true, false],
  )
  assert.equal(t.history.length, 1)
  assert.equal(progress(t), '进行中')
  assert.deepEqual(run('accept', evidence({ versions: {} })), { stale: true, criterion: 'A1' })
  run('accept', evidence({ versions: { contract: 'V2' }, evidence: '记录 E02' }))
  run('accept', initial)
  assert.equal(t.criteria[0].evidence, '记录 E02')
  assert.equal(progress(t), '已验收')
  assert.ok(t.history.some((item) => item.versions.contract === 'V1'))
  assert.deepEqual(run('link', { key: 'design', value: 'D2' }), { affected: ['A2'] })
  assert.deepEqual(
    t.criteria.map((item) => item.review),
    [false, true],
  )
})

test('提交、推送、部署、提测与验收独立，模拟和真实联调均不自动放行', () => {
  const { t, run } = setup()
  for (const key of ['commit', 'push', 'deploy', 'test']) run('release', { key, value: '完成' })
  assert.equal(progress(t), '未开始')
  assert.throws(() => run('release', { key: '已验收', value: '是' }))
  for (const result of ['Mock', '真实联调', '未测', '部分通过', '不适用']) {
    run('accept', evidence({ result }))
    assert.notEqual(progress(t), '已验收')
  }
  run('accept', evidence({ id: 'A2' }))
  assert.equal(progress(t), '已验收')
  assert.deepEqual(t.delivery, { commit: '完成', push: '完成', deploy: '完成', test: '完成' })
  run('accept', evidence({ id: 'A3', result: '阻塞' }))
  assert.equal(progress(t), '阻塞')
})

test('全栈验收需要确认双端覆盖，保留未注明范围的旧证据并核对当前基线', () => {
  const { db, t, run } = setup()
  run('scope', { scope: 'fullstack' })
  run('accept', evidence())
  assert.equal(progress(t), '进行中')
  assert.match(summary(db, 'R1').unverified, /前端正式验收覆盖待确认.*\n.*后端正式验收覆盖待确认/)
  run('accept', evidence({ coverage: 'frontend' }))
  assert.equal(progress(t), '进行中')
  assert.match(summary(db, 'R1').unverified, /后端正式验收覆盖待确认/)
  run('accept', evidence({ id: 'A2', coverage: 'backend', result: 'Mock' }))
  assert.equal(progress(t), '进行中')
  run('accept', evidence({ id: 'A2', coverage: 'backend' }))
  assert.equal(progress(t), '已验收')
  run('link', { key: 'code', value: 'B2' })
  run('accept', evidence({ coverage: 'frontend', baseline: 'B2' }))
  assert.equal(progress(t), '进行中')
  run('accept', evidence({ id: 'A2', coverage: 'backend', baseline: 'B2' }))
  assert.equal(progress(t), '已验收')
  assert.equal(t.criteria.length, 2)
  assert.equal(t.history[0].coverage, undefined)
})

test('真实双端验收可以直接注明全栈覆盖，单端需求拒绝范围不匹配', () => {
  const { t, run } = setup()
  assert.throws(() => run('accept', evidence({ coverage: 'backend' })), /分端/)
  run('scope', { scope: 'fullstack' })
  run('accept', evidence({ coverage: 'fullstack' }))
  assert.equal(progress(t), '已验收')
})

test('失败按原实现、原验收排序，重放去重，修复后仅复验，旧基线不得覆盖', () => {
  const { db, t, run } = setup()
  const failure = evidence({ result: '失败', actual: '仍在第 2 页' })
  run('accept', failure)
  run('accept', failure)
  assert.equal(progress(t), '阻塞')
  assert.deepEqual(
    t.routes.map((r) => [r.to, r.criterion]),
    [
      ['implement', 'A1'],
      ['verify', 'A1'],
    ],
  )
  assert.match(summary(db, 'R1').next, /实现修复/)
  run('link', { key: 'code', value: 'B2' })
  assert.deepEqual(
    t.routes.map((r) => r.done),
    [true, false],
  )
  assert.match(summary(db, 'R1').next, /验收复核/)
  run('accept', evidence())
  assert.equal(progress(t), '阻塞')
  run('accept', evidence({ baseline: 'B2' }))
  assert.ok(t.routes.every((r) => r.done))
  assert.equal(progress(t), '已验收')
  run('accept', failure)
  assert.equal(progress(t), '已验收')
  assert.ok(t.history.some((item) => item.result === '失败'))
})

test('同一验收项两轮失败升级，停止重复返工，独立验收仍可推进', () => {
  const { db, t, run } = setup()
  run('accept', evidence({ result: '失败' }))
  run('link', { key: 'code', value: 'B2' })
  run('accept', evidence({ result: '失败', baseline: 'B2' }))
  assert.ok(t.routes.every((r) => r.done))
  assert.match(summary(db, 'R1').decisions, /A1，升级决策/)
  run('accept', evidence({ id: 'A2', baseline: 'B2' }))
  assert.equal(t.criteria[1].result, '已验收')
  assert.equal(progress(t), '阻塞')
  run('link', { key: 'contract', value: 'V2' })
  assert.ok(t.routes.every((r) => r.done || r.criterion !== 'A1'))
  run('accept', evidence({ baseline: 'B2', versions: { contract: 'V2' } }))
  run('accept', evidence({ id: 'A2', baseline: 'B2', versions: { contract: 'V2' } }))
  assert.equal(progress(t), '已验收')
})

test('事件编号按需求隔离，重复内容的两次明确复验也可升级', () => {
  const { db, t, run } = setup()
  sync(db, 'manual', [row('其他')])
  const first = evidence({ result: '失败', eventId: '001' })
  run('accept', first)
  run('accept', first)
  run('accept', { ...first, ticket: db.tickets[1].id })
  assert.deepEqual(t.blocks, { '验收项 A1': 1 })
  assert.deepEqual(db.tickets[1].blocks, t.blocks)
  run('accept', { ...first, eventId: '002' })
  assert.match(summary(db, 'R1').decisions, /升级决策/)
})

test('显式阻塞按原因计轮，重启重放不重复，解除后重新计数', () => {
  const { db, run, t } = setup()
  const reason = '缺联调环境'
  assert.deepEqual(run('block', { reason, eventId: 'E1' }), { reason, count: 1, escalated: false })
  const restored: Ledger = JSON.parse(JSON.stringify(db))
  const retry = (args: Args) => deliver(restored, 'R1', 'block', { ticket: t.id, reason, ...args })
  retry({ eventId: 'E1' })
  assert.deepEqual(restored, db)
  assert.deepEqual(retry({ eventId: 'E2' }), { reason, count: 2, escalated: true })
  assert.equal(summary(restored, 'R1').blocked, '1')
  retry({ resolved: true })
  assert.equal(progress(restored.tickets[0]), '未开始')
  assert.deepEqual(retry({}), { reason, count: 1, escalated: false })
})

test('拒绝伪造验收、数字编号、危险属性与访问器，失败无副作用', () => {
  const { db, run } = setup()
  const before = structuredClone(db)
  for (const bad of [
    { id: 42 },
    { owner: null },
    { result: '完成' },
    { evidence: ' ' },
    { review: false },
    { environment: 'Mock' },
    { environment: '模拟环境' },
    { baseline: '' },
    { versions: { design: 2 } },
    { versions: JSON.parse('{"__proto__":"x"}') },
    { versions: Object.create({ prd: '隐式' }) },
  ])
    assert.throws(() => run('accept', evidence(bad)))
  for (const op of ['release', 'link']) {
    assert.throws(() => run(op, { key: '__proto__', value: 'x' }))
    assert.throws(() => run(op, { key: 'prototype', value: 'x' }))
  }
  assert.throws(() => run('block', { reason: 'constructor' }))
  assert.throws(() => run('other', {}))
  assert.throws(
    () =>
      deliver(db, 'R1', 'accept', {
        get ticket() {
          throw new Error('被调用')
        },
      }),
    /访问器/,
  )
  assert.deepEqual(db, before)
})

test('汇总只读，迭代隔离，重启后仍能用原事实重绘报告', () => {
  const { db, run } = setup()
  run('accept', evidence())
  run('release', { key: 'commit', value: '尚未提交' })
  sync(db, 'manual', [row('其他版本')], {}, 'R2')
  const before = structuredClone(db)
  const facts = summary(db, 'R1')
  assert.deepEqual(db, before)
  assert.deepEqual(summary(JSON.parse(JSON.stringify(db)), 'R1'), facts)
  assert.ok(Object.values(facts).every((v) => typeof v === 'string'))
  assert.equal(facts.accepted, '1')
  assert.match(facts.changes, /尚未提交/)
  assert.match(facts.next, /交付/)
  const report = render(templates.iteration, facts, true)
  assert.match(report, /尚未提交/)
  assert.match(report, /记录 E01/)
  assert.doesNotMatch(report, /其他版本/)
  run('link', { key: 'contract', value: 'V2' })
  assert.equal(summary(db, 'R1').accepted, '0')
  assert.equal(render(templates.iteration, facts, true), report)
  assert.equal(summary(db, '不存在').total, '0')
})

test('五类内置模板可渲染，预览与严格模式区分缺失字段', () => {
  assert.deepEqual(Object.keys(templates), ['boundary', 'risk', 'stage', 'ticket', 'iteration'])
  for (const template of Object.values(templates)) {
    validateTemplate(template)
    assert.match(render(template, {}), /待补充/)
    assert.throws(() => render(template, {}, true), /必填/)
    const facts = Object.fromEntries(template.fields.map(({ key }) => [key, '样例']))
    assert.match(render(template, facts, true), /样例/)
  }
})

test('自定义字段顺序、名称、风格和表格，内容转义，原事实和模板均不变', () => {
  const template: Template = {
    style: '本周短报',
    format: 'table',
    fields: [
      { key: 'b', label: '观察', required: true },
      { key: 'a', label: '依据', required: true },
      { key: 'c', label: '可选', required: false },
    ],
  }
  const facts = { a: 'A1', b: 'X|Y\n<script>[外链](url)', extra: '不展示' }
  const before = structuredClone({ template, facts })
  const report = render(template, facts)
  assert.ok(report.indexOf('观察') < report.indexOf('依据'))
  assert.ok(report.includes('X\\|Y<br>&lt;script&gt;'))
  assert.ok(!report.includes('[外链]'))
  assert.match(report, /本周短报/)
  assert.doesNotMatch(report, /可选|不展示/)
  assert.match(render({ ...template, format: 'markdown' }, facts), /- \*\*观察\*\*/)
  assert.deepEqual({ template, facts }, before)
})

test('拒绝非法模板、重复键、保留键和非文本事实', () => {
  const field = { key: 'x', label: '说明', required: true }
  for (const invalid of [
    { style: '' },
    { fields: [] },
    { format: 'html' },
    { fields: [field, field] },
    { fields: [{ ...field, key: '__proto__' }] },
    { fields: [{ ...field, label: 'a\nb' }] },
    { fields: [{ ...field, required: 1 }] },
  ])
    assert.throws(() => validateTemplate({ ...templates.risk, ...invalid } as Template))
  assert.throws(() => render(templates.ticket, { a: 1 } as unknown as RecordMap))
  assert.throws(() => render(templates.ticket, JSON.parse('{"constructor":"x"}')))
})
