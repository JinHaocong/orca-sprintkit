import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Core } from '../plugin/src/core.ts'
import { fixture } from '../plugin/src/fixture.ts'
import { encode, migrate } from '../plugin/src/store.ts'
import { configure, portable } from '../plugin/src/projects.ts'
import { context, type Snapshot } from '../plugin/src/state.ts'
import { stage, type Stage } from '../plugin/src/settings.ts'
import type { Args } from '../plugin/src/domain.ts'

const req = 'REQ-2',
  ticket = { level: 'ticket', ticket: req }
const iteration = { level: 'iteration', iteration: 'r12' }
const project = { level: 'project', project: 'sample' }
const replace = { stages: [stage('analysis', '风险分析')] }
const phase = /风险分析.*(派工|运行|执行|核对)/
function sample(state = 'running') {
  const s = migrate(fixture().current)
  const job = s.assignments.find((x) => x.ticket === req && x.stage.id === 'risk')!
  job.receipt.state = state
  s.iterations.push({ ...s.iterations[0], id: 'other', version: 'R13', config: {} })
  return { s, job }
}
function rejected(s: Snapshot, args: Args) {
  const before = structuredClone(s)
  assert.throws(() => configure(s, args), phase)
  assert.deepEqual(s, before, '拒绝后保留原配置、历史记录、派工与待核对项')
}

test('工作流保护 · 正在执行的阶段不能被同名替换、清空、停用或裁剪到所属范围之外', () => {
  const { s } = sample()
  for (const scope of [ticket, iteration, project, { level: 'personal' }])
    rejected(s, { ...scope, fields: replace })
  rejected(s, { ...iteration, fields: { 'role.risk.side': 'backend' } })
  rejected(s, {
    ...ticket,
    fields: { stages: [stage('analysis', '需求分析'), { ...stage('risk', '风险分析'), enabled: false }] },
  })
  assert.throws(() => configure(s, { ...iteration, fields: { stages: [] } }), /阶段/)
  configure(s, { ...iteration, fields: { 'role.risk.label': '财务风险', 'role.risk.model': 'other-model' } })
  assert.equal(s.management[req].config.stages, undefined)
  assert.equal(s.assignments[1].stage.label, '风险分析')
})

test('工作流保护 · 沿用、导入和预设替换不能绕过回执未知或待核对的原阶段', () => {
  const { s, job } = sample('unknown')
  s.saved['自定义轻量'] = replace
  for (const source of [{ preset: 'Lightweight' }, { preset: '自定义轻量' }, { bundle: portable(replace) }]) {
    rejected(s, { ...ticket, ...source })
  }
  s.assignments = s.assignments.filter((x) => x !== job)
  s.pending.push({ key: 'dispatch/' + req + '/risk', action: 'dispatch', detail: '派工待核对', job })
  rejected(s, { ...project, preset: 'Lightweight' })
  s.pending[0].viaManager = true
  rejected(s, { ...iteration, fields: replace })
  s.pending = []
  configure(s, { ...iteration, fields: replace })
})

test('工作流保护 · 清除继承覆盖需考虑下级实际生效的阶段', () => {
  const { s } = sample()
  const keep = structuredClone(context(s, { ticket: req }).values.stages) as Stage[]
  s.management[req].config.stages = keep
  configure(s, { ...iteration, fields: replace })
  rejected(s, { ...ticket, fields: { stages: null } })
  configure(s, { ...project, fields: replace })
  configure(s, { level: 'personal', fields: replace })
  assert.equal(s.management[req].config.stages, keep)
})

test('工作流保护 · 只检查实际相关层级，历史已完成、失败及其他项目、需求、迭代仍可修改', () => {
  const { s, job } = sample()
  s.iterations[1].config = s.iterations[0].config
  const history = structuredClone(s.assignments)
  for (const scope of [
    { ...ticket, ticket: 'REQ-1' },
    { ...iteration, iteration: 'other' },
    { ...project, project: 'service' },
  ]) {
    configure(s, { ...scope, fields: replace })
  }
  assert.deepEqual(s.assignments, history)
  assert.equal(s.iterations[0].config.stages, undefined)
  for (const state of ['failed', 'done']) {
    const ended = sample(state).s
    configure(ended, { ...iteration, preset: 'Lightweight' })
    assert.equal(ended.assignments.length, history.length)
  }
  // 早期已缺失的节点不应锁住该需求的其他改动。
  s.management[job.ticket].config.stages = replace.stages
  configure(s, { ...ticket, fields: { hour: 6 } })
  configure(s, { ...ticket, fields: { stages: [stage('build', '其他阶段')] } })
})

test('工作流保护 · 派往子仓的阶段须保留主流程与子仓的有效角色，迭代覆盖优先', () => {
  const { s, job } = sample()
  const child = { ...project, project: 'service' }
  job.project = 'service'
  s.management[req].targets.risk = 'service'
  rejected(s, { ...child, fields: replace })
  rejected(s, { ...project, fields: replace })
  const stages = structuredClone(context(s, { ticket: req }).values.stages)
  configure(s, { ...iteration, fields: { stages } })
  configure(s, { ...child, fields: replace })
  rejected(s, { ...iteration, fields: { stages: null } })
})

test('工作流保护 · 面板和对话配置预览均拒绝覆盖派工且无需访问宿主', async () => {
  const { s } = sample()
  s.bridge = true
  const saved = encode(s)
  const core = new Core(
    { get: async () => saved, set: async () => assert.fail('不得保存') },
    {
      inventory: async () => assert.fail('不得读取工作区'),
      open: async () => assert.fail('不得打开工作区'),
      notify: async () => assert.fail('不得通知'),
    },
  )
  for (const origin of ['panel', 'mcp']) {
    const result = await core.request(
      { op: 'config', args: { ...iteration, preset: 'Lightweight' }, revision: s.revision },
      origin,
    )
    assert.match(result.error!, phase)
    assert.equal(result.confirm, undefined)
  }
})

test('下级存在角色覆盖时优先指出未结派工，已结后指向需要恢复继承的需求', () => {
  const { s, job } = sample()
  s.management[req].config['role.risk.prompt'] = '保留本需求的专属提示'
  const before = structuredClone(s)
  const cmd = { ...iteration, fields: replace }
  assert.throws(() => configure(s, cmd), phase)
  assert.deepEqual(s, before)
  job.receipt.state = 'done'
  assert.throws(() => configure(s, cmd), /需求「.+」.*risk.*恢复继承/)
  assert.equal(s.management[req].config['role.risk.prompt'], '保留本需求的专属提示')
})
