import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../plugin/src/fixture.ts'
import { migrate, encode } from '../plugin/src/store.ts'
import { pipeline, type Assignment } from '../plugin/src/state.ts'
import { stage } from '../plugin/src/settings.ts'
import { changeLinks } from '../plugin/src/links.ts'
import { active, attach, choiceHint, followChoice, guard, stageLinks } from '../plugin/src/scheduler.ts'
import { deliver } from '../plugin/src/delivery.ts'
import { authorize, finishPermit } from '../plugin/src/role-access.ts'

function sample() {
  const s = migrate(fixture().current)
  const i = s.iterations[0],
    t = s.ledger.tickets[2],
    m = s.management[t.id]
  const template = s.assignments[0]
  s.assignments = []
  t.scope = 'fullstack'
  m.run = 'run-demo'
  const row = (id: string) => pipeline(s, { ticket: t.id }).find((x) => x.stage.id === id)!
  const link = (key: string, value: string) => deliver(s.ledger, i.id, 'link', { ticket: t.id, key, value })
  const record = (id: string, state = 'done') => {
    const x = row(id)
    const n = String(s.assignments.length + 1)
    const job: Assignment = {
      ...structuredClone(template),
      id: 'job-' + n,
      manager: m.manager,
      ticket: t.id,
      externalId: t.externalId,
      stage: x.stage,
      scope: t.scope,
      versions: { ...t.inputs },
      parentResults: x.parentResults,
      materialKeys: stageLinks(i, t, x.stage).map((r) => r.id + '@' + r.revision),
      receipt: { run: m.run, task: 'task-' + n, dispatch: 'dispatch-' + n, session: '', state },
    }
    s.assignments.push(job)
    return job
  }
  return { s, i, t, m, row, record, link }
}
const contract = { kind: 'contract', url: 'https://example.invalid/contract' }
const prd = { kind: 'prd', url: 'https://example.invalid/prd' }
test('阶段复核 · 同址 PRD 改版保留回执，原分析和风险均待复核，接续后逐步放行', () => {
  const { s, i, t, row, record } = sample()
  changeLinks(s, i, t, [prd])
  const first = record('analysis')
  record('risk')
  const before = structuredClone(s.assignments)
  const id = t.links![0].id
  changeLinks(s, i, t, [{ id, read: true }])
  assert.ok(row('analysis').completed)
  changeLinks(s, i, t, [{ id, updated: true }])
  assert.equal(row('analysis').needsReview, true)
  assert.equal(row('risk').completed, false)
  assert.deepEqual(row('frontend').waiting, ['risk'])
  assert.deepEqual(s.assignments, before)
  const resumed = record('analysis', 'running')
  assert.equal(row('analysis').needsReview, false)
  assert.equal(row('analysis').completed, false)
  resumed.receipt.state = 'done'
  assert.ok(row('risk').needsReview)
  record('risk')
  assert.deepEqual(row('frontend').waiting, [])
  assert.equal(first.receipt.state, 'done')
  const fresh = migrate(encode(s))
  assert.equal(pipeline(fresh, { ticket: t.id })[1].completed, true)
})

test('阶段复核 · 更新前端设计只重开引用该版本的分支和后继，撤回仍保留复核要求', () => {
  const { s, i, t, m, row, record } = sample()
  const back = { ...stage('backend', '后端'), side: 'backend' as const }
  const front = { ...stage('frontend', '前端'), side: 'frontend' as const }
  m.config.stages = [
    stage('review', '复核', ['join']),
    stage('join', '汇合', ['backend', 'frontend']),
    front,
    back,
  ]
  changeLinks(s, i, t, [{ kind: 'design', url: 'https://example.invalid/design' }])
  record('backend')
  record('frontend')
  record('join')
  record('review')
  changeLinks(s, i, undefined, [{ kind: 'assignment', url: 'https://example.invalid/list' }])
  assert.ok(row('review').completed)
  const id = t.links![0].id
  changeLinks(s, i, t, [{ id, updated: true }])
  assert.ok(row('backend').completed)
  assert.equal(row('frontend').needsReview, true)
  assert.deepEqual(row('join').waiting, ['frontend'])
  assert.equal(row('review').needsReview, true)
  record('frontend')
  assert.equal(row('join').needsReview, true)
  record('join')
  assert.equal(row('review').needsReview, true)
  record('review')
  assert.ok(row('review').completed)
  changeLinks(s, i, t, [{ id, remove: true }])
  assert.ok(row('frontend').needsReview)
  assert.ok(row('backend').completed)
})

test('阶段复核 · 前置结果改变按稳定 ID 失效，列表排序、模型调整、缺少依赖快照的旧记录兼容', () => {
  const { row, m, record } = sample()
  const first = record('analysis')
  const risk = record('risk')
  m.config['role.analysis.model'] = 'other'
  assert.ok(row('risk').completed)
  record('analysis')
  assert.ok(row('risk').needsReview)
  delete risk.parentResults
  delete risk.materialKeys
  assert.ok(row('risk').completed)
  assert.equal(first.receipt.state, 'done')
  const current = record('risk')
  current.unverifiedSince = '2026-01-01T00:00:00.000Z'
  assert.ok(active(current))
  assert.equal(row('risk').completed, false)
  assert.equal(row('risk').needsReview, false)
  assert.deepEqual(row('frontend').waiting, ['risk'])
  delete current.unverifiedSince
  assert.ok(row('risk').completed)
})

test('阶段复核 · 手工证据忽略分工链接的新增、变更与撤回，必需输入仍会失效', () => {
  const { s, i, t, m, row, link } = sample()
  m.config = { 'role.analysis.independent': false, 'role.analysis.inputs': ['prd'] }
  link('prd', 'p1')
  const manual = {
    id: 'manual-one',
    stage: 'analysis',
    label: '分析',
    at: '2026-01-01T00:00:00.000Z',
    basis: row('analysis').basis,
    evidence: '已核对',
  }
  m.manual = [manual]
  changeLinks(s, i, undefined, [{ kind: 'galaxia', url: 'https://example.invalid/mine' }])
  assert.ok(row('analysis').completed)
  const id = i.links![0].id
  // 兼容早期把分工链接一同写进 basis 的手工记录。
  const original = JSON.parse(manual.basis)
  original[9] = { ...t.inputs }
  manual.basis = JSON.stringify(original)
  changeLinks(s, i, undefined, [{ id, updated: true }])
  assert.ok(row('analysis').completed)
  changeLinks(s, i, undefined, [{ id, remove: true }])
  assert.ok(row('analysis').completed)
  link('prd', 'p2')
  assert.ok(row('analysis').needsReview)
  assert.deepEqual(row('risk').waiting, ['analysis'])
})

test('并行实施 · 未读、已读、单边或旧授权不放行，同版契约且写入独立才允许', () => {
  const { s, t, i, record } = sample()
  changeLinks(s, i, t, [contract])
  const job = record('backend', 'running')
  job.environment = ''
  job.root = '/demo/api'
  const next = {
    ...job,
    stage: { ...stage('frontend', '前端'), write: true, paths: ['.'] },
    root: '/demo/web',
  }
  assert.throws(() => guard(s, next), /契约/)
  changeLinks(s, i, t, [{ id: t.links![0].id, read: true }])
  assert.throws(() => guard(s, next), /契约/)
  t.confirmedContract = t.inputs.contract
  next.confirmedContract = t.confirmedContract
  assert.throws(() => guard(s, next), /契约/)
  job.confirmedContract = t.confirmedContract
  guard(s, next)
  assert.throws(() => guard(s, { ...next, root: job.root }), /重叠/)
  changeLinks(s, i, t, [{ id: t.links![0].id, updated: true }])
  assert.throws(() => guard(s, next), /契约/)
})

test('并行实施 · 已登记的文本编号需要保留当前确认，供应方变动撤销后不再放行', () => {
  const { s, t, record, link } = sample()
  link('contract', 'v1')
  assert.equal(t.confirmedContract, undefined)
  t.confirmedContract = t.inputs.contract
  const job = record('backend', 'running')
  Object.assign(job, { environment: '', root: '/demo/server', confirmedContract: t.confirmedContract })
  const next = { ...job, root: '/demo/client' }
  guard(s, next)
  delete t.confirmedContract
  assert.throws(() => guard(s, next), /契约/)
})

test('接续执行 · 沿用原选择，未明确指定模型时不推断，展示与执行规则一致', () => {
  const { record } = sample()
  const job = record('analysis')
  const selected = { agent: 'codex', model: 'original-model', effort: 'high' }
  job.selection = selected
  job.stage.model = 'changed-model'
  assert.deepEqual(followChoice(job), selected)
  assert.match(choiceHint(followChoice(job), true), /原会话.*不切换模型.*original-model/)
  delete job.selection
  job.stage.model = ''
  assert.match(choiceHint(followChoice(job), true), /跟随宿主/)
})

test('回执 · 实现任务首次派出即让原验收待复核，重复核对回执不再次重开', () => {
  const { s } = sample()
  const t = s.ledger.tickets[0]
  const source = migrate(fixture().current).assignments[2]
  const job = structuredClone(source)
  assert.equal(t.criteria[0].review, false)
  attach(s, job, { ...source.receipt, state: 'running' })
  assert.equal(t.criteria[0].review, true)
  s.assignments.push(job)
  t.criteria[0].review = false
  attach(s, job, { ...source.receipt, state: 'done' })
  assert.equal(t.criteria[0].review, false)
})

test('进度 · 同需求并行单次授权明确提示带短号，不能混用或撤销另一份', async () => {
  const { progressPermit } = await import('../plugin/src/roles.ts')
  const { s, i, t, m, record } = sample()
  m.manager = 'demo-manager'
  const one = record('backend'),
    two = record('frontend')
  one.ref = 'aaaabbbb'
  two.ref = 'ccccdddd'
  for (const job of [one, two]) authorize(i, 'once', { kind: 'stage', id: job.id })
  assert.throws(() => progressPermit(s, i, t.id, m.manager), /progress.*args.ref/)
  assert.throws(() => progressPermit(s, i, t.id, m.manager, 'wrong'), /短号/)
  assert.throws(() => progressPermit(s, i, t.id, 'wrong', one.ref), /短号/)
  const target = progressPermit(s, i, t.id, m.manager, one.ref)
  assert.equal(target.id, one.id)
  finishPermit(i, target)
  assert.equal(progressPermit(s, i, t.id, m.manager).id, two.id)
})
