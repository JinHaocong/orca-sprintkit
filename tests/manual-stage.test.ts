import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Core } from '../plugin/src/core.ts'
import { fixture } from '../plugin/src/fixture.ts'
import { Native } from '../plugin/src/native.ts'
import { migrate, encode } from '../plugin/src/store.ts'
import { pipeline } from '../plugin/src/state.ts'
import { ticketFacts } from '../plugin/src/activity.ts'
import type { Args } from '../plugin/src/domain.ts'
const ticket = 'REQ-3'
const stage = 'analysis'
const manual = { ticket, stage, evidence: '范围与验收点已核对，见需求记录第 2 节' }
const owner = 'orca_session_id:manager'
async function demo(t: TestContext) {
  const path = await realpath(await mkdtemp(join(tmpdir(), 'sk-manual-')))
  t.after(() => rm(path, { recursive: true, force: true }))
  const sample = migrate(fixture().current)
  const i = sample.iterations[0],
    p = sample.projects[0],
    m = sample.management[ticket]
  i.workspace = i.selector = 'folder:manual'
  p.root = path
  m.manager = owner
  m.config = { 'role.analysis.independent': false }
  const workspace = { id: i.workspace, path, hostId: 'local', kind: 'folder', name: 'R12' }
  const disk = new Map<string, unknown>([['current', encode(sample)]])
  const calls: string[] = []
  const opts = { spoof: false }
  const native = new Native(async (args) => {
    const cmd = args.slice(0, 2).join(' ')
    calls.push(cmd)
    if (cmd === 'agent show')
      return {
        agents: [
          {
            kind: 'chat',
            state: 'idle',
            orcaSessionId: args[2],
            workspaceId: opts.spoof ? 'other' : workspace.id,
          },
        ],
      }
    throw Error('手工登记不应调用 ' + cmd)
  })
  const open = () =>
    new Core(
      { get: async (k) => disk.get(k), set: async (k, v) => disk.set(k, v) },
      {
        inventory: async () => ({ projects: [], workspaces: [workspace], truncated: false }),
        open: async () => 'ok',
        notify: async () => {},
      },
      native,
    )
  const core = open()
  const preview = async (op: string, args: Args, origin = 'panel') => {
    const revision = (await core.repo.load()).revision
    return core.request({ revision, op, args }, origin)
  }
  const apply = async (op: string, args: Args) => {
    const revision = (await core.repo.load()).revision
    const pre = await core.request({ revision, op, args })
    assert.equal(pre.error, undefined)
    assert.ok(pre.confirm)
    const result = await core.request({ revision, op, args, confirm: pre.confirm })
    assert.equal(result.error, undefined)
    return result.state
  }
  return { core, calls, opts, preview, apply, open, disk }
}
test('手工阶段必须单独预览和确认，登记只记录证据，不创建会话、派工、通知或产品结论', async (t) => {
  const x = await demo(t)
  const before = await x.core.repo.load()
  assert.deepEqual(pipeline(before, { ticket })[1].waiting, ['analysis'])
  const pre = await x.preview('manualStage', manual)
  assert.equal(pre.error, undefined)
  assert.match(pre.preview!, /不代替产品验收/)
  assert.equal((await x.core.repo.load()).management[ticket].manual, undefined)
  const changed = await x.core.request({
    op: 'manualStage',
    args: { ...manual, evidence: '另一证据' },
    revision: before.revision,
    confirm: pre.confirm,
  })
  assert.match(changed.error!, /预览/)
  await x.apply('manualStage', manual)
  const after = await x.open().repo.load()
  assert.deepEqual(after.assignments, before.assignments)
  assert.deepEqual(after.ledger, before.ledger)
  const rows = pipeline(after, { ticket })
  assert.equal(rows[0].manual?.evidence, manual.evidence)
  assert.equal(rows[0].last, undefined)
  assert.ok(rows[0].completed)
  assert.deepEqual(rows[1].waiting, [])
  assert.match(ticketFacts(after, after.ledger.tickets[2]).progress, /进行中.*1\//)
  assert.match((await x.preview('manualStage', manual)).error!, /已登记/)
  assert.ok(x.calls.length && x.calls.every((c) => c === 'agent show'))
})
test('配置为手工后，原生派发、总管委托、临时覆盖及定时任务都不能启动该阶段或越过它', async (t) => {
  const x = await demo(t)
  const fields = { 'role.analysis.auto': true, 'role.risk.auto': true }
  await x.apply('config', { level: 'ticket', ticket, fields })
  for (const viaManager of [false, true]) {
    assert.match((await x.preview('dispatch', { ticket, stage, viaManager })).error!, /手工/)
    assert.match(
      (
        await x.preview('dispatch', {
          ticket,
          stage,
          viaManager,
          once: { 'role.analysis.independent': true },
        })
      ).error!,
      /手工/,
    )
  }
  assert.match((await x.preview('dispatch', { ticket, stage: 'risk' })).error!, /前置/)
  await x.apply('automate', { ticket, enabled: true })
  const state = await x.core.schedule(new Date())
  assert.ok(state.management[ticket].automation)
  assert.equal(state.pending.length, 0)
  assert.ok(x.calls.every((c) => c === 'agent show'))
})
test('手工证据按角色、版本、范围、输入和前置状态核验，原输入更新后留存旧凭证并重新阻塞下游', async (t) => {
  const x = await demo(t)
  const fields = { 'role.analysis.inputs': ['prd'], 'role.risk.independent': false }
  await x.apply('config', { level: 'ticket', ticket, fields })
  assert.match((await x.preview('manualStage', manual)).error!, /缺少输入/)
  await x.apply('link', { ticket, key: 'prd', value: 'v1', handoff: false })
  assert.match((await x.preview('manualStage', { ...manual, stage: 'risk' })).error!, /前置/)
  await x.apply('manualStage', manual)
  await x.apply('manualStage', { ...manual, stage: 'risk' })
  const changed = await x.apply('link', { ticket, key: 'prd', value: 'v2', handoff: false })
  assert.equal(changed.management[ticket].manual!.length, 2)
  assert.equal(pipeline(changed, { ticket })[0].completed, false)
  assert.deepEqual(pipeline(changed, { ticket })[1].waiting, ['analysis'])
  assert.deepEqual(pipeline(changed, { ticket })[2].waiting, ['risk'])
  const fresh = await x.apply('manualStage', { ...manual, evidence: '第 2 版已核对' })
  assert.equal(pipeline(fresh, { ticket })[1].manual, undefined)
  assert.equal(fresh.management[ticket].manual!.length, 3)
})
test('错误归属、缺少证据、一次性覆盖、MCP、运行中的原会话或阻塞状态不能代为登记', async (t) => {
  const x = await demo(t)
  for (const args of [
    { ...manual, evidence: ' ' },
    { ...manual, stage: 'backend' },
    { ...manual, once: {} },
    { ...manual, iteration: 'other' },
    { ...manual, ticket: '' },
  ])
    assert.ok((await x.preview('manualStage', args)).error)
  await x.apply('bridge', { enabled: true })
  assert.match((await x.preview('manualStage', manual, 'mcp')).error!, /面板/)
  x.opts.spoof = true
  assert.ok((await x.preview('manualStage', manual)).error)
  x.opts.spoof = false
  const blocked = await x.apply('block', { ticket, reason: '待决策' })
  assert.match((await x.preview('manualStage', manual)).error!, /阻塞/)
  const job = structuredClone(blocked.assignments[0])
  blocked.ledger.tickets[2].blocks = {}
  job.id = 'running-before-switch'
  job.ticket = ticket
  job.manager = owner
  job.workspace = blocked.iterations[0].workspace
  job.receipt = { run: 'r', task: 't', dispatch: 'd', session: 'orca_session_id:worker', state: 'running' }
  blocked.management[ticket].run = 'r'
  blocked.assignments.push(job)
  x.disk.set('current', encode(blocked))
  assert.match((await x.preview('manualStage', manual)).error!, /Worker/)
  assert.equal(pipeline(await x.core.repo.load(), { ticket })[0].last!.receipt.state, 'running')
})

test('手工模式继承目标子仓约束，不能跨越已停用仓库或正在执行的串行阶段', async (t) => {
  const x = await demo(t)
  const s = await x.core.repo.load()
  const m = s.management[ticket]
  m.config = {}
  const child = s.projects[1]
  child.config = { 'role.analysis.independent': false }
  child.enabled = false
  m.targets.analysis = child.id
  x.disk.set('current', encode(s))
  assert.equal(pipeline(s, { ticket })[0].stage.independent, false)
  assert.match((await x.preview('dispatch', { ticket, stage })).error!, /手工/)
  assert.match((await x.preview('manualStage', manual)).error!, /停用/)
  child.enabled = true
  m.targets = {}
  m.config = { 'role.analysis.independent': false }
  s.projects[0].serial = true
  s.assignments[0].receipt.state = 'running'
  x.disk.set('current', encode(s))
  assert.match((await x.preview('manualStage', manual)).error!, /串行/)
})
