import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../plugin/src/fixture.ts'
import { migrate, encode } from '../plugin/src/store.ts'
import { Core } from '../plugin/src/core.ts'
import { attach } from '../plugin/src/scheduler.ts'
import { Native } from '../plugin/src/native.ts'
import { pipeline, type Assignment } from '../plugin/src/state.ts'
import { boardView } from '../plugin/src/board-model.ts'
import { deliver } from '../plugin/src/delivery.ts'
import { changeLinks } from '../plugin/src/links.ts'
import { iterationFacts, status, ticketFacts, nextStep, acceptancePercent } from '../plugin/src/activity.ts'
import { defaultFields, type Stage } from '../plugin/src/settings.ts'
import type { Args, Result } from '../plugin/src/domain.ts'

function sample() {
  const s = migrate(fixture().current),
    i = s.iterations[0],
    t = s.ledger.tickets[1],
    m = s.management[t.id]
  const example = structuredClone(s.assignments[0])
  s.assignments = []
  s.ledger.tickets = [t]
  s.management = { [t.id]: m }
  t.blocks = {}
  m.manager = 'demo-req'
  const evidence = (result: Result = '已验收', baseline = 'B1', versions = { ...t.inputs }) => ({
    ticket: t.id,
    id: 'E1',
    owner: '甲',
    versions,
    baseline,
    environment: 'UAT',
    expected: '翻页成功',
    actual: '结果',
    evidence: '示例记录',
    result,
  })
  const accept = (result?: Result, baseline?: string) =>
    deliver(s.ledger, i.id, 'accept', evidence(result, baseline))
  const link = (key: string, value: string) => deliver(s.ledger, i.id, 'link', { ticket: t.id, key, value })
  function job(id = 'analysis', state = 'running', fields: Partial<Assignment> = {}) {
    const a = structuredClone(example)
    a.id = 'job' + s.assignments.length
    a.manager = m.manager
    a.scope = t.scope
    a.workspace = i.workspace
    a.stage = structuredClone((defaultFields.stages as Stage[]).find((x) => x.id === id)!)
    a.versions = { ...t.inputs }
    a.receipt = { ...a.receipt, state, dispatch: 'dispatch-' + a.id, task: 'task-' + a.id }
    Object.assign(a, fields)
    s.assignments.push(a)
    return a
  }
  function finish() {
    for (const id of ['analysis', 'risk', 'frontend', 'verify']) job(id, 'done')
  }
  const read = () => {
    const restored = migrate(encode(s)),
      view = boardView(restored, restored.iterations[0]),
      card = view.tickets[0],
      row = restored.ledger.tickets[0],
      facts = iterationFacts(restored, i.id)
    assert.equal(card.state, status(restored, row))
    assert.equal(view.accepted, card.state === '已验收' ? 1 : 0)
    assert.equal(view.blocked, card.state === '阻塞' ? 1 : 0)
    assert.ok(facts.progress.includes(card.state + ' 1'))
    assert.ok(ticketFacts(restored, row).progress.startsWith(card.state))
    return { card, view, facts, next: nextStep(restored, row) }
  }
  function rig(native?: Native) {
    const mem = new Map<string, unknown>([['current', encode(s)]])
    const core = new Core(
      { get: async (k) => structuredClone(mem.get(k)), set: async (k, v) => mem.set(k, structuredClone(v)) },
      {
        notify: async () => {},
        inventory: async () => ({ projects: [], workspaces: [], truncated: false }),
        open: async () => assert.fail('不触及真实工作区'),
      },
      native ?? new Native(async () => assert.fail('禁止真实宿主请求')),
    )
    async function apply(op: string, args: Args) {
      const cmd = { op, args, revision: (await core.repo.load()).revision }
      const preview = await core.request(cmd)
      assert.ok(preview.confirm, preview.error)
      const result = await core.request({ ...cmd, confirm: preview.confirm })
      assert.ok(!result.error, result.error)
      return result
    }
    return { core, apply }
  }
  return { s, i, t, m, job, link, accept, evidence, finish, read, rig }
}

test('状态 · 仅全部通过才能显示 100%，无需求时显示零', () => {
  assert.equal(acceptancePercent(0, 0), 0)
  for (const total of [200, 5000]) {
    assert.ok(Number(acceptancePercent(total - 1, total).toFixed(1)) < 100)
    assert.equal(acceptancePercent(total, total), 100)
  }
})
test('状态 · 改需求端别不得隐藏仍在运行的前端或待核对任务', async () => {
  const x = sample()
  x.job('frontend')
  const { core } = x.rig()
  const res = await core.request({
    op: 'scope',
    args: { ticket: x.t.id, scope: 'backend', handoff: false },
    revision: 0,
  })
  assert.match(res.error ?? '', /仍在执行|待核对/)
  assert.equal(res.confirm, undefined)
  assert.equal((await core.repo.load()).ledger.tickets[0].scope, 'frontend')
})
test('状态 · B2 失败后用默认 B2 输入补录 B1 通过，只能归档，阻塞与两条返工路径不变', async () => {
  const x = sample()
  x.link('code', 'B2')
  x.accept('失败', 'B2')
  const { core, apply } = x.rig()
  const old = await apply('accept', x.evidence('已验收', 'B1'))
  const saved = (await core.repo.load()).ledger.tickets[0]
  assert.equal(saved.criteria[0].result, '失败')
  assert.equal(saved.routes.filter((x) => !x.done).length, 2)
  assert.equal(saved.blocks['验收项 E1'], 1)
  assert.equal(boardView(old.state, x.i).accepted, 0)
  assert.ok(saved.history.some((v) => v.review && v.baseline === 'B1'))
  const fixed = await apply('accept', x.evidence('已验收', 'B2'))
  assert.equal(boardView(fixed.state, x.i).accepted, 1)
})
test('状态 · 历史错误验收读取时能发现基线矛盾，重复打开不新增记录', () => {
  const x = sample()
  x.accept()
  x.t.inputs.code = 'B2'
  x.t.criteria[0].versions.code = 'B2'
  const s = migrate(encode(x.s))
  assert.equal(boardView(s, x.i).accepted, 0)
  assert.equal(s.ledger.tickets[0].criteria[0].review, true)
  assert.deepEqual(migrate(encode(s)), s)
})
test('状态 · 首次建卡、仅有分工链接、PRD 和 Figma 均未开始，分工按来源排序去重', () => {
  const x = sample()
  assert.equal(x.read().card.state, '未开始')
  const url = 'https://example.invalid/list?filter=1#member'
  changeLinks(x.s, x.i, undefined, [
    { kind: 'yuque', url: 'https://example.invalid/board' },
    { kind: 'assignment', url },
    { kind: 'galaxia', url },
  ])
  changeLinks(x.s, x.i, x.t, [
    { kind: 'prd', url: 'https://example.invalid/prd' },
    { kind: 'design', url: 'https://example.invalid/figma' },
  ])
  assert.equal(x.read().card.state, '未开始')
  assert.deepEqual(
    x.read().view.assignments.map((a) => a.kind),
    ['galaxia', 'yuque'],
  )
  x.i.config.taskSource = 'yuque'
  assert.deepEqual(
    x.read().view.assignments.map((a) => a.kind),
    ['yuque', 'assignment'],
  )
})
test('状态 · 待领取、正常执行、执行失败和回执未知都有可操作的提示', () => {
  const x = sample(),
    job = x.job()
  x.s.assignments.pop()
  job.ref = '0123abcd'
  x.s.pending.push({
    action: 'dispatch',
    detail: '等待',
    key: 'dispatch/REQ-2/analysis',
    job,
    viaManager: true,
    order: {
      phase: 'waiting',
      mode: '新派发',
      ref: job.ref,
      start: {
        title: '演示',
        workspace: x.i.selector,
        cwd: '',
        manager: x.m.manager,
        keep: true,
        spec: '演示',
      },
      args: { ticket: x.t.id, stage: job.stage.id },
    },
  })
  assert.match(x.read().card.step, /待领取/)
  assert.equal(x.read().view.workers, 0)
  x.s.pending = []
  x.s.assignments.push(job)
  assert.equal(x.read().view.workers, 1)
  job.receipt.state = 'failed'
  assert.equal(x.read().card.state, '阻塞')
  assert.match(x.read().next, /失败|重试/)
  assert.match(x.read().facts.risks, /失败/)
  job.receipt.state = 'unknown'
  assert.equal(x.read().card.state, '阻塞')
  assert.match(x.read().card.step, /核对/)
  assert.match(x.read().card.question, /核对/)
})
test('状态 · 后端失败不能被运行中的前端掩盖', () => {
  const x = sample()
  x.t.scope = 'fullstack'
  for (const k of ['analysis', 'risk']) x.job(k, 'done')
  x.job('backend', 'failed')
  x.job('frontend')
  const { card, view, facts } = x.read()
  assert.equal(view.workers, 1)
  assert.equal(view.blocked, 1)
  assert.match(card.step, /后端.*失败/)
  assert.match(facts.risks, /后端.*失败/)
})
test('状态 · 补录前端 Mock 或未测记录时仍须核对未登记的全栈阶段', () => {
  const x = sample()
  x.t.scope = 'fullstack'
  for (const result of ['Mock', '未测'] as const) {
    x.accept(result)
    const { card, view, next } = x.read()
    assert.equal(card.state, '进行中')
    assert.equal(card.step, '阶段进度待核对')
    assert.equal(next, '核对已完成阶段与剩余工作')
    assert.equal(view.accepted, 0)
  }

  x.accept('Mock')
  for (const id of ['analysis', 'risk', 'frontend']) x.job(id, 'done')
  assert.equal(x.read().card.step, '后端实现')
  assert.equal(x.read().view.accepted, 0)
})
test('状态 · 全部 Worker 完成、仅 Mock、有效验收、再次执行、执行失败、明确阻塞分别计算', () => {
  const x = sample()
  x.finish()
  assert.equal(x.read().card.step, '待验收')
  x.accept('Mock')
  assert.equal(x.read().view.accepted, 0)
  x.accept()
  assert.equal(x.read().view.accepted, 1)
  const active = x.job('frontend', 'running')
  assert.equal(x.read().view.accepted, 0)
  assert.match(x.read().card.step, /返工|接续/)
  active.receipt.state = 'failed'
  assert.equal(x.read().view.blocked, 1)
  x.t.blocks['缺少环境'] = 1
  assert.match(x.read().card.step, /缺少环境/)
})
test('状态 · 资料修订只影响相关证据，分工页更新不要求复测，PRD 变化能识别', () => {
  const x = sample()
  changeLinks(x.s, x.i, undefined, [{ kind: 'assignment', url: 'https://example.invalid/list' }])
  changeLinks(x.s, x.i, x.t, [{ kind: 'prd', url: 'https://example.invalid/prd' }])
  x.finish()
  x.accept()
  changeLinks(x.s, x.i, undefined, [{ id: x.i.links![0].id, updated: true }])
  assert.equal(x.read().view.accepted, 1)
  changeLinks(x.s, x.i, x.t, [{ id: x.t.links![0].id, updated: true }])
  assert.equal(x.read().view.accepted, 0)
  assert.match(x.read().card.step, /复核|复验/)
  assert.ok(pipeline(x.s, { ticket: x.t.id }).some((x) => x.needsReview))
})
test('状态 · 连续失联只标记一次，不虚报在跑，身份匹配才清除并恢复计数', async () => {
  const x = sample()
  const job = x.job()
  let online = false
  const native = new Native(async () => {
    throw Error('模拟离线')
  })
  const disconnected = native.check.bind(native)
  native.check = async (id) => (online ? { ...job.receipt } : disconnected(id))
  const { core } = x.rig(native)
  const first = await core.schedule(new Date())
  const second = await core.schedule(new Date())
  assert.equal(second.revision, first.revision)
  const b = boardView(second, x.i)
  assert.equal(b.workers, 0)
  assert.match(b.tickets[0].step, /核对/)
  assert.equal(b.blocked, 1)
  assert.ok(second.assignments[0].unverifiedSince)
  online = true
  const next = await core.schedule(new Date())
  assert.equal(boardView(next, x.i).workers, 1)
  assert.equal(next.assignments[0].unverifiedSince, undefined)
})
test('状态 · 真实前置链上的写阶段重开，返工时不被下游失效抢占，提交后要复核再复验', async () => {
  const x = sample(),
    { s, t, i } = x
  for (const id of ['analysis', 'risk', 'frontend', 'verify']) {
    const parentResults = pipeline(s, { ticket: t.id }).find((r) => r.stage.id === id)!.parentResults
    x.job(id, 'done', { parentResults })
  }
  x.accept()
  const replacement = x.job('frontend', 'running', {
    previous: s.assignments[2].id,
    parentResults: s.assignments[2].parentResults,
  })
  s.assignments.pop()
  attach(s, replacement, replacement.receipt)
  s.assignments.push(replacement)
  assert.equal(t.criteria[0].review, true)
  const active = x.read()
  assert.equal(active.view.accepted, 0)
  assert.equal(active.card.state, '进行中')
  assert.match(active.card.step, /返工中/)
  const { core } = x.rig()
  const rejected = await core.request({ op: 'accept', args: x.evidence(), revision: 0 })
  assert.match(rejected.error!, /待核对|收取回执/)
  attach(s, replacement, { ...replacement.receipt, state: 'done' })
  assert.equal(x.read().card.state, '阻塞')
  assert.equal(x.read().view.accepted, 0)
  assert.match(x.read().card.step, /复核/)
  assert.equal(t.history.length, 1)
  x.job('verify', 'done', { parentResults: [{ stage: 'frontend', result: replacement.id }] })
  assert.equal(x.read().card.step, '待复验')
  x.accept()
  assert.equal(boardView(s, i).accepted, 1)
})
test('状态 · 新增设计稿核实影响，明确无关可保留原验收，若有关则保留历史并转复验', async () => {
  for (const affected of [true, false]) {
    const x = sample()
    x.finish()
    x.accept()
    const { apply } = x.rig()
    const ticket = x.t.id
    const result = await apply('references', {
      ticket,
      handoff: false,
      items: [{ kind: 'design', url: 'https://example.invalid/design' }],
    })
    const t = result.state.ledger.tickets[0]
    assert.equal(status(result.state, t), '阻塞')
    assert.match(nextStep(result.state, t), /新增资料/)
    const resolved = await apply('reviewImpact', { ticket, id: t.links![0].id, affected })
    assert.equal(boardView(resolved.state, x.i).accepted, affected ? 0 : 1)
    assert.equal(resolved.state.ledger.tickets[0].criteria[0].review, affected)
  }
})
test('状态 · 手填契约号未确认不能替代授权，改提供方或修订后清除确认', async () => {
  const x = sample()
  x.link('contract', 'draft-7')
  assert.equal(x.t.confirmedContract, undefined)
  const { apply } = x.rig()
  const ticket = x.t.id
  const response = await apply('confirmContract', { ticket, version: 'draft-7' })
  assert.equal(response.state.ledger.tickets[0].confirmedContract, 'draft-7')
  const changed = await apply('targets', { ticket, targets: {}, provider: 'service' })
  assert.equal(changed.state.ledger.tickets[0].confirmedContract, undefined)
})
test('状态 · 验收项漏填既有资料修订时，同址更新需核对影响', () => {
  const x = sample()
  changeLinks(x.s, x.i, x.t, [{ kind: 'prd', url: 'https://example.invalid/p' }])
  deliver(x.s.ledger, x.i.id, 'accept', x.evidence('已验收', 'B1', {}))
  changeLinks(x.s, x.i, x.t, [{ id: x.t.links![0].id, updated: true }])
  assert.equal(x.read().view.accepted, 0)
  assert.match(x.read().next, /核对.*资料/)
})
test('状态 · 旧表单带入的分工页不阻止新证据按真实业务版本复验', async () => {
  const x = sample()
  changeLinks(x.s, x.i, undefined, [{ kind: 'galaxia', url: 'https://example.invalid/list' }])
  x.accept()
  changeLinks(x.s, x.i, undefined, [{ id: x.i.links![0].id, updated: true }])
  x.link('code', 'B2')
  const { apply } = x.rig()
  const saved = await apply('accept', x.evidence('已验收', 'B2', { code: 'B2' }))
  assert.equal(boardView(saved.state, x.i).accepted, 1)
})
test('状态 · 未读链接不能代表已确认契约，确认绑定具体修订，换版后必须重新确认', async () => {
  const x = sample()
  changeLinks(x.s, x.i, x.t, [{ kind: 'contract', url: 'https://example.invalid/contract' }])
  const { core, apply } = x.rig()
  const ticket = x.t.id
  const denied = await core.request(
    { op: 'confirmContract', args: { ticket, version: x.t.inputs.contract }, revision: 0 },
    'mcp',
  )
  assert.ok(denied.error)
  const confirmed = await apply('confirmContract', { ticket, version: x.t.inputs.contract })
  assert.equal(confirmed.state.ledger.tickets[0].confirmedContract, x.t.inputs.contract)
  const updated = await apply('references', {
    ticket,
    handoff: false,
    items: [{ id: x.t.links![0].id, updated: true }],
  })
  assert.equal(updated.state.ledger.tickets[0].confirmedContract, undefined)
})
