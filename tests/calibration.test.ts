import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stageStatus, ticketFacts, ticketProgress } from '../plugin/src/activity.ts'
import { boardView } from '../plugin/src/board-model.ts'
import { deliver } from '../plugin/src/delivery.ts'
import { fixture } from '../plugin/src/fixture.ts'
import { calibrateStage } from '../plugin/src/scheduler.ts'
import { management, pipeline, type CalibrationState } from '../plugin/src/state.ts'
import { encode, migrate } from '../plugin/src/store.ts'

function sample() {
  const s = migrate(fixture().current)
  const t = s.ledger.tickets[2]
  t.scope = 'fullstack'
  t.inputs = { contract: 'v1' }
  const m = s.management[t.id]
  const request = (stage: string, state: CalibrationState) => ({
    ticket: t.id, iteration: t.iteration, stage, state, source: '历史记录', evidence: '记录第 2 节',
  })
  const record = (stage: string, state: CalibrationState) =>
    calibrateStage(s, request(stage, state), '原会话')
  const view = (stage: string) => pipeline(s, { ticket: t.id }).find((row) => row.stage.id === stage)!
  return { s, t, m, request, record, view }
}

test('未开需求总管也可校准，进行中仅展示，核实完成依当前前置和资料推进', () => {
  const { s, t, m, record, view } = sample()
  assert.equal(m.manager, '')
  m.automation = 'old-grant'
  const receipt = record('frontend', '进行中')
  assert.equal(receipt.automationRevoked, true)
  assert.equal(receipt.record.editor, '原会话')
  assert.equal(receipt.record.revision, s.revision)
  assert.equal(m.automation, '')
  assert.equal(view('frontend').completed, false)
  assert.deepEqual(view('joint').waiting, ['backend', 'frontend'])
  assert.match(ticketProgress(s, t).step, /前端实现 · 历史进行中/)
  assert.ok(record('frontend', '进行中').unchanged)
  record('analysis', '已核实完成')
  record('risk', '待核对')
  record('frontend', '已核实完成')
  assert.equal(view('frontend').completed, false)
  assert.match(stageStatus(s, t, view('frontend')), /前置待核对/)
  record('risk', '已核实完成')
  assert.equal(view('frontend').completed, true)
  assert.equal(stageStatus(s, t, view('frontend')), '历史已核实完成')
  assert.deepEqual(view('joint').waiting, ['backend'])
  assert.deepEqual(t.criteria, [])
  assert.equal(s.assignments.some((job) => job.ticket === t.id), false)
  assert.equal(m.calibrations?.length, 5)
  assert.deepEqual(migrate(encode(s)).management[t.id].calibrations, m.calibrations)
  t.inputs.contract = 'v2'
  assert.equal(view('frontend').completed, false)
  assert.equal(view('frontend').calibrationStale, true)
  assert.equal(m.calibrations?.length, 5)
})

test('原生阶段回执覆盖历史显示，已有执行与不同归属拒绝再校准', () => {
  const { s, t, request, record, view } = sample()
  record('frontend', '已核实完成')
  const job = structuredClone(s.assignments[2])
  job.ticket = t.id
  s.assignments.push(job)
  for (const [state, detail] of [
    ['running', '进行中'],
    ['failed', '执行失败'],
    ['unknown', '待核对'],
  ]) {
    job.receipt.state = state
    assert.equal(view('frontend').calibration, undefined)
    assert.equal(stageStatus(s, t, view('frontend')), detail)
    const card = boardView(s, s.iterations[0]).tickets.find((card) => card.id === t.id)!
    assert.equal(card.stages.find((stage) => stage.id === 'frontend')?.done, false)
    assert.equal(card.done, 0)
    assert.match(ticketFacts(s, t).progress, / · 0\/6 阶段/)
  }
  assert.throws(() => record('frontend', '已核实完成'), /原入口/)
  assert.throws(() => record('risk', '已核实完成'), /下游/)
  assert.throws(
    () => calibrateStage(s, { ...request('analysis', '已核实完成'), iteration: 'another' }, '原会话'),
    /不匹配/,
  )
})

test('阶段进度显示已核实的历史完成，前置阻塞和正式验收独立判断', () => {
  for (const [scope, next, downstream, total] of [
    ['fullstack', 'backend', 'joint', 6],
    ['frontend', 'verify', 'verify', 4],
  ] as const) {
    const { s, t, record, view } = sample()
    const i = s.iterations[0]
    t.scope = scope
    const accepted = boardView(s, i).accepted
    record('frontend', '已核实完成')
    record(next, '待核对')
    const selected = { project: i.project, iteration: i.id, ticket: t.id, stage: 'frontend' }
    const board = () => boardView(s, i, selected)
    const card = () => board().tickets.find((card) => card.id === t.id)!

    assert.equal(card().state, '进行中')
    assert.equal(card().current, next)
    assert.equal(card().done, 1)
    assert.equal(card().stages.length, total)
    assert.deepEqual(card().stages.filter((stage) => stage.done).map((stage) => stage.id), ['frontend'])
    assert.equal(
      card().stages.find((stage) => stage.id === 'frontend')?.detail,
      '历史已核实完成 · 前置待核对',
    )
    assert.equal(view('frontend').completed, false)
    assert.ok(view(downstream).waiting.includes('frontend'))
    assert.match(ticketFacts(s, t).progress, new RegExp(` · 1/${total} 阶段`))
    assert.equal(board().accepted, accepted)
    assert.deepEqual(t.criteria, [])

    t.inputs.contract = 'v2'
    assert.equal(card().done, 0)
    assert.match(ticketFacts(s, t).progress, new RegExp(` · 0/${total} 阶段`))
  }
})

test('存量迭代可区分前后端与交付验证，模拟、模板交付和校准均无正式验收或派工', () => {
  const s = migrate(fixture().current)
  const i = s.iterations[0]
  s.ledger = { tickets: [], seen: [] }
  s.assignments = []
  s.management = {}
  const rows = [
    ['A01', '双端流程甲', 'fullstack'],
    ['A02', '双端流程乙', 'fullstack'],
    ['A03', '端侧验证', 'frontend'],
    ['A04', '模板装载', 'frontend'],
    ['A05', '双端流程丙', 'fullstack'],
    ['A06', '下一项改动', 'frontend'],
  ]
  deliver(s.ledger, i.id, 'import', {
    source: 'manual',
    pages: [{
      page: 1, totalPages: 1, items: rows.map(([externalId, title, scope]) => ({
        externalId, title, scope, owner: '示例负责人',
      })),
    }],
  })
  for (const t of s.ledger.tickets) management(s, t)
  for (const t of s.ledger.tickets.slice(0, 4)) {
    const template = t.externalId === 'A04'
    calibrateStage(s, {
      iteration: i.id, ticket: t.id, stage: template ? 'verify' : 'frontend', state: '进行中',
      source: '旧版验收记录', evidence: template ? '模板已交付，装载与打印待测' : '前端模拟通过，实测待补',
    }, '示例操作者')
    if (!template)
      deliver(s.ledger, i.id, 'accept', {
        ticket: t.id, id: '参与范围', expected: '完成验证', actual: '模拟通过',
        versions: {}, baseline: 'fixture-1', environment: '模拟环境', evidence: '证据片段',
        owner: '执行者', coverage: 'frontend', result: 'Mock',
      })
  }
  const views = s.ledger.tickets.map((t) => ticketProgress(s, t))
  assert.deepEqual(views.map((v) => v.state), [
    '进行中', '进行中', '进行中', '进行中', '未开始', '未开始',
  ])
  assert.equal(views[0].rows.find((r) => r.stage.id === 'backend')?.completed, false)
  assert.match(views[3].step, /测试验收 · 历史进行中/)
  assert.equal(s.assignments.length + s.pending.length, 0)
})
