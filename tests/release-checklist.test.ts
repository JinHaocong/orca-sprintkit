import assert from 'node:assert/strict'
import test from 'node:test'
import { boardView } from '../plugin/src/board-model.ts'
import { fixture } from '../plugin/src/fixture.ts'
import { planReleaseChecklist, validateReleaseChecklist } from '../plugin/src/release-checklist.ts'
import { encode, migrate } from '../plugin/src/store.ts'

function sample() {
  const state = migrate(fixture().current)
  const iteration = state.iterations[0]
  const next = { ...iteration, id: 'second-version', version: 'R13' }
  const ticket = { ...state.ledger.tickets[0], id: '00090000123456789012', iteration: next.id }
  state.iterations.push(next)
  state.ledger.tickets.push(ticket)
  state.management[ticket.id] = structuredClone(state.management[state.ledger.tickets[0].id])
  const args = {
    project: iteration.project,
    iteration: iteration.id,
    tickets: ['REQ-2', 'REQ-3'],
    branch: 'sample/qa',
    build: 'build-9',
    environment: '测试环境',
    evidence: '回归记录 QA-9',
    outstanding: '打印实机待验证',
  }
  return { state, iteration, next, ticket, args }
}

test('提测草稿只纳入选定需求，并按同一项目的版本隔离回执和验收统计', () => {
  const { state, iteration, next, args } = sample()
  const before = structuredClone(state)
  const accepted = boardView(state, iteration).accepted
  const first = planReleaseChecklist(state, iteration, args)
  assert.deepEqual(state, before)
  assert.match(first.preview, /保存提测草稿/)
  assert.match(first.preview, /纳入范围（2 项）/)
  assert.match(first.preview, /外部回执 · 待登记/)
  assert.equal(first.record.receipt, '')
  iteration.releaseChecklist = first.record
  assert.equal(boardView(state, iteration).releaseChecklist?.receipt, '')
  assert.equal(boardView(state, next).releaseChecklist, undefined)

  const receipt = 'QA-2026-014'
  const confirmed = planReleaseChecklist(state, iteration, { ...args, receipt })
  assert.match(confirmed.preview, /登记外部提测回执/)
  assert.match(confirmed.preview, new RegExp(receipt))
  assert.equal(iteration.releaseChecklist.receipt, '')
  iteration.releaseChecklist = confirmed.record
  assert.equal(boardView(state, iteration).releaseChecklist?.receipt, receipt)
  assert.equal(boardView(state, iteration).accepted, accepted)
  assert.deepEqual(state.assignments, before.assignments)
  assert.equal(migrate(encode(state)).iterations[0].releaseChecklist?.receipt, receipt)
  assert.equal(migrate(encode(state)).iterations[1].releaseChecklist, undefined)
})

test('提测拒绝跨版本、重复或空范围，明确登记回执且不会将旧回执用于新构建', () => {
  const { state, iteration, ticket, next, args } = sample()
  const plan = (patch = {}) => planReleaseChecklist(state, iteration, { ...args, ...patch })
  assert.throws(() => plan({ tickets: ['REQ-2', ticket.id] }), /其他迭代/)
  assert.throws(() => plan({ iteration: next.id }), /明确的项目和迭代/)
  assert.throws(() => plan({ tickets: ['REQ-2', 'REQ-2'] }), /重复需求/)
  assert.throws(() => plan({ tickets: [] }), /请选择/)
  assert.throws(() => plan({ branch: '', build: ' ' }), /分支或构建/)
  assert.throws(() => plan({ evidence: '' }), /验证证据/)
  const receipt = 'QA-2026-014'
  iteration.releaseChecklist = plan({ receipt }).record
  assert.throws(() => plan({ receipt, build: 'build-10' }), /回执已用于原提测清单/)
  assert.equal(plan({ receipt, tickets: [...args.tickets].reverse() }).record.receipt, receipt)
  assert.equal(plan({ receipt: 'QA-2026-015', build: 'build-10' }).record.build, 'build-10')
  assert.throws(() => validateReleaseChecklist({ ...iteration.releaseChecklist, revision: -1 }), /无效/)
  assert.throws(() => validateReleaseChecklist({ ...iteration.releaseChecklist, receipt: null }), /回执/)
})
