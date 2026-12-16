import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Core } from '../plugin/src/core.ts'
import type { Args } from '../plugin/src/domain.ts'
import { fixture } from '../plugin/src/fixture.ts'
import { Native } from '../plugin/src/native.ts'
import { encode, migrate } from '../plugin/src/store.ts'
import { authorize, finishPermit, hasAccess, shorten, transfer } from '../plugin/src/role-access.ts'
import { grant } from '../plugin/src/scheduler.ts'

const day = 86_400_000
const scope = { project: 'sample', iteration: 'r12', level: 'iteration' }
const actor = 'orca_session_id:version'
const manager = 'orca_session_id:requirement'
async function demo(t: TestContext) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sprintkit-access-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const s = migrate(fixture().current)
  const i = s.iterations[0]
  const p = s.projects[0]
  Object.assign(i, { workspace: 'folder:sample', selector: 'folder:sample', manager: actor })
  p.root = root
  const workspace = { id: i.workspace, path: root, hostId: 'local', kind: 'folder', name: 'R12' }
  const disk = new Map<string, unknown>([['current', encode(s)]])
  const calls: string[] = []
  const demoJob = {
    spec: '',
    data: {
      runId: 'run_demo',
      taskId: 'task_sample',
      dispatchId: 'ctx_sample',
      worktreeId: i.workspace,
      orcaSessionId: 'orca_session_id:worker',
      state: 'running',
      keepOpen: true,
    },
  }
  const native = new Native(async (args) => {
    const name = args.slice(0, 2).join(' ')
    calls.push(name)
    if (name === 'agent show')
      return { agents: [{ orcaSessionId: args[2], kind: 'chat', state: 'idle', workspaceId: i.workspace }] }
    if (name === 'agent send')
      return { accepted: true, requestId: 'demo-' + calls.length, orcaSessionId: args[2] }
    if (name === 'agent installed') return { agents: [{ id: 'local', default: true }] }
    if (name === 'agent models') return { models: [{ id: 'small' }], efforts: ['high'] }
    if (name === 'orchestration task-list')
      return {
        runId: demoJob.data.runId,
        tasks: demoJob.spec
          ? [{ run_id: demoJob.data.runId, id: demoJob.data.taskId, spec: demoJob.spec }]
          : [],
      }
    if (name === 'orchestration worker-show')
      return { ...demoJob.data, terminalResource: { releaseState: 'retained' } }
    throw Error('意外调用 ' + name)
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
  async function apply(op: string, args: Args) {
    const cmd = { op, args, revision: (await core.repo.load()).revision }
    const preview = await core.request(cmd)
    assert.equal(preview.error, undefined)
    assert.ok(preview.confirm)
    const saved = await core.request({ ...cmd, confirm: preview.confirm })
    assert.equal(saved.error, undefined)
    return { state: saved.state, preview: preview.preview! }
  }
  return { core, apply, open, disk, calls, demoJob }
}

test('v2.1 旧授权不丢失，24 小时与 7 天按确认时刻计，配置变更不续期', async (t) => {
  const x = await demo(t)
  const s = await x.core.repo.load()
  const i = s.iterations[0]
  i.roleUntil = Date.now() + 100
  assert.equal(migrate(encode(s)).iterations[0].roleUntil, i.roleUntil)
  const now = Date.now()
  authorize(i, 'day', undefined, now)
  assert.ok(hasAccess(i, undefined, now + day - 1))
  assert.ok(!hasAccess(i, undefined, now + day))
  await x.apply('config', { ...scope, fields: { roleDuration: 'week' } })
  const start = Date.now()
  const grant = await x.apply('authorizeRoles', { ...scope, enabled: true })
  assert.match(grant.preview, /7 天/)
  const until = grant.state.iterations[0].roleUntil!
  assert.ok(until >= start + 7 * day && until <= Date.now() + 7 * day)
  await x.apply('config', { ...scope, fields: { roleDuration: 'manual' } })
  assert.equal((await x.open().repo.load()).iterations[0].roleUntil, until)
  await assert.rejects(
    x.apply('authorizeRoles', { iteration: i.id, enabled: true, once: { roleDuration: 'manual' } }),
  )
  await assert.rejects(x.apply('authorizeRoles', { iteration: i.id, enabled: true, end: true }))
})

test('v2.1 迭代期限按本地日终收回，延长周期不自动延权，结束后重新开放也不恢复权限', async (t) => {
  const x = await demo(t)
  const i = (await x.core.repo.load()).iterations[0]
  i.period = { start: '2020-03-01', end: '2020-03-10' }
  const now = new Date(2020, 2, 1).getTime()
  authorize(i, 'iteration', undefined, now)
  assert.equal(i.roleUntil, new Date(2020, 2, 11).getTime())
  i.period.end = '2020-03-08'
  shorten(i)
  i.period.end = '2020-03-15'
  shorten(i)
  assert.equal(i.roleUntil, new Date(2020, 2, 9).getTime())
  assert.throws(() => authorize(i, 'iteration', undefined, new Date(2020, 2, 16).getTime()), /截止日/)
  await x.apply('config', { ...scope, fields: { roleDuration: 'iteration' } })
  await x.apply('authorizeRoles', { ...scope, enabled: true })
  const ended = await x.apply('authorizeRoles', { ...scope, enabled: false, end: true })
  assert.equal(ended.state.iterations[0].rolesEnded, true)
  assert.equal(ended.state.iterations[0].roleUntil, undefined)
  assert.equal(ended.state.assignments.length, 3)
  await assert.rejects(x.apply('authorizeRoles', { ...scope, enabled: true }))
  const resumed = await x.apply('authorizeRoles', { ...scope, enabled: false, reopen: true })
  assert.ok(!hasAccess(resumed.state.iterations[0]))
  assert.equal(resumed.state.iterations[0].manager, actor)
})

test('v2.1 单次交接只允许原单接力，禁止跨单、借用 MCP 或完成后重放', async (t) => {
  const x = await demo(t)
  await x.apply('config', { ...scope, fields: { roleDuration: 'once' } })
  await x.apply('bridge', { enabled: true })
  await assert.rejects(x.apply('authorizeRoles', { ...scope, enabled: true }))
  const { state, preview } = await x.apply('initialize', {
    project: 'sample',
    version: 'R12',
    mode: 'existing',
    delegate: true,
    createManagers: false,
    bindings: { 'REQ-3': manager },
  })
  assert.match(preview, /仅本次操作/)
  const i = state.iterations[0]
  const ref = i.delegation!.ref
  assert.ok(hasAccess(i, { kind: 'handoff', id: ref }))
  assert.ok(!hasAccess(i, { kind: 'stage', id: ref }))
  const core = x.open()
  assert.match((await core.role({ actor, action: 'context' }, 'mcp')).error!, /过期|授权/)
  assert.match((await core.role({ actor, action: 'act', ref: '123invalid' })).error!, /过期|授权/)
  const answer = await core.role({ actor, action: 'act', ref })
  assert.equal(answer.error, undefined)
  const after = await core.repo.load()
  assert.equal(after.management['REQ-3'].manager, manager)
  assert.equal(after.iterations[0].roleUntil, undefined)
  assert.ok((await core.role({ actor, action: 'act', ref })).error)
})

test('v2.1 并发单次操作分别过期，管家转交总管不能续权或重复领取', () => {
  const i = migrate(fixture().current).iterations[0]
  const now = Date.now()
  const first = { kind: 'handoff' as const, id: 'first' }
  const second = { kind: 'stage' as const, id: 'second' }
  authorize(i, 'once', first, now)
  authorize(i, 'once', second, now + 100)
  transfer(i, 'first', 'new')
  assert.ok(!hasAccess(i, first))
  assert.ok(hasAccess(i, { kind: 'handoff', id: 'new' }))
  assert.ok(!hasAccess(i, { kind: 'handoff', id: 'new' }, now + day))
  assert.ok(hasAccess(i, second, now + day))
  finishPermit(i, second)
  assert.equal(i.roleUntil, now + day)
  finishPermit(i, { kind: 'handoff', id: 'new' })
  assert.ok(!i.roleUntil)
})

test('v2.1 长期授权须明确确认，撤销即时生效，MCP 和备份都不能恢复已撤销权限', async (t) => {
  const x = await demo(t)
  await x.apply('config', { ...scope, fields: { roleDuration: 'manual' } })
  await x.apply('bridge', { enabled: true })
  const cmd = {
    op: 'authorizeRoles',
    args: { ...scope, enabled: true },
    revision: (await x.core.repo.load()).revision,
  }
  assert.match((await x.core.request(cmd, 'mcp')).error!, /面板/)
  const show = await x.core.request(cmd)
  assert.match(show.preview!, /长期有效/)
  assert.equal((await x.core.repo.load()).iterations[0].roleUntil, undefined)
  await x.apply(cmd.op, cmd.args)
  assert.ok(hasAccess((await x.open().repo.load()).iterations[0], undefined, Date.now() + 10000 * day))
  assert.equal((await x.core.role({ actor, action: 'context' }, 'mcp')).error, undefined)
  await x.apply('backup', {})
  await x.apply('authorizeRoles', { ...scope, enabled: false })
  assert.ok((await x.core.role({ actor, action: 'context' }, 'mcp')).error)
  await x.apply('restore', {})
  assert.equal((await x.open().repo.load()).iterations[0].roleUntil, undefined)
})

test('v2.1 定时任务在角色授权到期后暂停，不能替总管续期', async (t) => {
  const x = await demo(t)
  const s = await x.core.repo.load()
  const i = s.iterations[0]
  const m = s.management['REQ-3']
  m.manager = manager
  m.executor = 'manager'
  i.layered = true
  authorize(i, 'day')
  m.automation = grant(s, 'REQ-3')
  x.disk.set('current', encode(s))
  const after = await x.open().schedule(new Date(i.roleUntil! + 1))
  assert.equal(after.management['REQ-3'].automation, '')
  assert.match(after.management['REQ-3'].pause!, /失效/)
  assert.equal(after.iterations[0].roleUntil, i.roleUntil)
  assert.equal(x.calls.length, 0)
})

test('v2.1 单次派工只为原角色与阶段开放，已撤销的旧单无法借新授权领取', async (t) => {
  const x = await demo(t)
  const s = await x.core.repo.load()
  const ticket = 'REQ-3'
  s.management[ticket].manager = manager
  x.disk.set('current', encode(s))
  await x.apply('config', {
    ...scope,
    fields: { roleDuration: 'once', browser: 'ego lite', replyStyle: '中文 · 简洁' },
  })
  const response = await x.apply('dispatch', { ticket, stage: 'analysis', viaManager: true })
  const original = response.state.pending[0]
  assert.match(response.preview, /仅本次/)
  assert.match(original.order!.start.spec, /ego lite/)
  assert.match(original.order!.start.spec, /中文 · 简洁/)
  assert.ok(hasAccess(response.state.iterations[0], { kind: 'stage', id: original.job!.id }))
  const action = { actor: manager, action: 'act', ref: original.order!.ref }
  assert.ok((await x.core.role({ ...action, ref: 'not-this-order' })).error)
  assert.ok((await x.core.role({ ...action, actor })).error)
  await x.apply('authorizeRoles', { ...scope, enabled: false })
  await x.apply('config', { ...scope, fields: { roleDuration: 'day' } })
  await x.apply('authorizeRoles', { ...scope, enabled: true })
  assert.match((await x.open().role(action)).error!, /撤销/)
  assert.equal((await x.core.repo.load()).pending[0].order?.phase, 'waiting')
})

test('v2.1 单次授权覆盖原 Run、回执与工作中阶段，首个最终进度回报即收回', async (t) => {
  const x = await demo(t)
  const s = await x.core.repo.load()
  const ticket = 'REQ-3'
  s.management[ticket].manager = manager
  x.disk.set('current', encode(s))
  await x.apply('config', { ...scope, fields: { roleDuration: 'once' } })
  const { state } = await x.apply('dispatch', { ticket, stage: 'analysis', viaManager: true })
  const item = state.pending[0]
  const command = { actor: manager, ref: item.order!.ref }
  const result = await x.open().role({ ...command, action: 'act' })
  assert.equal(result.error, undefined)
  assert.match(JSON.stringify(result), /run-create/)
  const receipt = { ...command, action: 'receipt' }
  const started = await x.core.role({
    ...receipt,
    envelope: { ok: true, result: { runId: x.demoJob.data.runId } },
  })
  assert.equal(started.error, undefined)
  assert.match(JSON.stringify(started), /worker-start/)
  x.demoJob.spec = item.order!.start.spec
  const sent = await x.core.role({ ...receipt, envelope: { ok: true, result: x.demoJob.data } })
  assert.equal(sent.error, undefined)
  const read = { actor: x.demoJob.data.orcaSessionId, action: 'context' }
  assert.equal((await x.open().role(read)).error, undefined)
  assert.ok((await x.core.role({ ...read, stage: 'frontend' })).error)
  assert.ok((await x.core.role({ ...read, actor: manager })).error)
  x.demoJob.data.state = 'completed'
  const report = await x.open().role({ ...command, action: 'progress' })
  assert.equal(report.error, undefined)
  assert.match(JSON.stringify(report), /1 次执行结束/)
  const after = await x.core.repo.load()
  assert.equal(after.iterations[0].roleUntil, undefined)
  assert.equal(after.assignments.at(-1)?.receipt.state, 'done')
  assert.ok((await x.core.role({ ...command, action: 'progress' })).error)
})
