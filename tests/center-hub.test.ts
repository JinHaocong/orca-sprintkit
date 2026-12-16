import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Core } from '../plugin/src/core.ts'
import { fixture } from '../plugin/src/fixture.ts'
import { Native } from '../plugin/src/native.ts'
import { answerCenter, centerHub, projectCenter } from '../plugin/src/center-hub.ts'
import { scopeArgs, type CenterRequest, type Scope, type Side } from '../plugin/src/center-model.ts'
import { context, empty, type Command } from '../plugin/src/state.ts'
import { encode, migrate } from '../plugin/src/store.ts'
import { resolve } from '../plugin/src/settings.ts'

const iteration: Scope = { level: 'iteration', project: 'sample', iteration: 'r12' }
const ticket: Scope = { ...iteration, level: 'ticket', ticket: 'REQ-1' }
const personal: Scope = { level: 'personal' }

function sample() {
  const s = migrate(fixture().current)
  s.personal = { hour: 13 }
  s.projects[0].config = { hour: 14 }
  s.projects[0].root = '/sample/internal-record'
  s.iterations[0].config = { hour: 15 }
  s.iterations[0].manager = 'orca_session_id:internal-record'
  s.iterations[0].workspace = 'folder:internal-record'
  s.iterations[0].selector = 'folder:internal-record'
  s.iterations[0].links = [
    {
      id: 'ref',
      kind: 'prd',
      name: '需求文档',
      url: 'https://example.invalid/internal-record',
      revision: 1,
      read: false,
    },
  ]
  s.management['REQ-1'].config = { hour: 16 }
  s.assignments[0].result = 'internal-record'
  s.events.push({ at: '2026-01-01T00:00:00Z', op: 'handoff', target: 'r12', detail: 'internal-record' })
  s.iterations.push({
    id: 'r13',
    version: 'R13',
    project: 'sample',
    workspace: '',
    selector: '',
    manager: '',
    config: {},
  })
  const values = new Map<string, unknown>([['current', encode(s)]])
  const core = new Core(
    {
      get: async (k) => structuredClone(values.get(k)),
      set: async (k, v) => values.set(k, structuredClone(v)),
    },
    {
      inventory: async () => ({ projects: [], workspaces: [], truncated: false }),
      open: async () => assert.fail('不应打开会话'),
      notify: async () => assert.fail('不应发送通知'),
    },
    new Native(async () => assert.fail('不应访问真实 CLI')),
  )
  const request = (cmd: Command) => core.request(cmd)
  const run = (input: CenterRequest) => answerCenter(request, input)
  return { s, core, request, run }
}

test('配置中心 · 全新、个人、项目、迭代与需求的投影仅包含配置和可选 ID', async () => {
  const { s, run } = sample()
  assert.deepEqual(projectCenter(empty()).scope, personal)
  assert.deepEqual(projectCenter(s).scope, iteration)
  const scopes: Scope[] = [personal, { level: 'project', project: 'sample' }, iteration, ticket]
  for (const [index, scope] of scopes.entries()) {
    const reply = await run({ scope })
    const view = reply.view!
    assert.ok(view)
    assert.equal(view.layers.length, index + 1)
    assert.equal(resolve(view.layers).values.hour, 13 + index)
    assert.equal(view.choices.ticket.find((t) => t.id === ticket.ticket)?.parent, iteration.iteration)
    assert.equal(view.access?.ready, index >= 2 ? true : undefined)
    assert.doesNotMatch(
      JSON.stringify(reply),
      /internal-record|sample-dispatch|sample-task|验收记录|等待接口契约|成员甲/,
    )
    for (const key of ['state', 'ledger', 'bot', 'management', 'assignments', 'reports', 'events', 'pending'])
      assert.ok(!(key in view))
  }
  assert.throws(() => projectCenter(s, { ...iteration, project: 'service' }), /不匹配/)
  assert.throws(() => projectCenter(s, { ...ticket, iteration: 'r13' }), /不匹配/)
  assert.throws(() => scopeArgs({ level: 'ticket', project: 'sample', ticket: 'REQ-1' }), /请选择迭代/)
  assert.throws(() => scopeArgs({ level: 'project' }), /请选择项目/)
})

test('配置中心 · 预览与确认绑定同一版本和修订，不能跨层、重放或静默覆盖', async () => {
  const { core, run } = sample()
  const command = { op: 'config', revision: 0, args: { fields: { hour: 19 } } }
  const plan = await run({ scope: iteration, command })
  assert.ok(plan.confirm, plan.error)
  assert.ok(!('state' in plan))
  assert.equal((await core.repo.load()).iterations[0].config.hour, 15)
  const confirm = { ...command, confirm: plan.confirm }
  for (const scope of [personal, ticket, { ...iteration, iteration: 'r13' }]) {
    const invalid = await run({ scope, command: confirm })
    assert.match(invalid.error!, /预览|变化|范围/)
    assert.ok(!('state' in invalid))
  }
  const saved = await run({ scope: iteration, command: confirm })
  assert.equal(saved.error, undefined)
  assert.equal(saved.revision, 1)
  const state = await core.repo.load()
  assert.equal(context(state, { iteration: 'r12' }).values.hour, 19)
  assert.equal(context(state, { iteration: 'r13' }).values.hour, 14)
  assert.equal(context(state, { ticket: 'REQ-1' }).values.hour, 16)
  const stale = await run({ scope: iteration, command: confirm })
  assert.match(stale.error!, /修订冲突/)
  assert.equal(stale.revision, 1)
})

test('配置中心 · 拒绝内嵌范围和越权命令，角色授权与专用入口只允许迭代级操作', async () => {
  const { run, core } = sample()
  for (const key of ['level', 'ticket', 'iteration', 'project', 'once']) {
    await assert.rejects(
      run({
        scope: iteration,
        command: { op: 'config', revision: 0, args: { [key]: 'r13', fields: { hour: 20 } } },
      }),
      /范围/,
    )
  }
  for (const op of ['restore', 'dispatch', 'bridge', 'open', 'initialize', 'read', 'import', 'setup']) {
    await assert.rejects(run({ scope: iteration, command: { op, revision: 0 } }), /不支持|不允许/)
  }
  for (const op of ['boardPath', 'authorizeRoles']) {
    for (const scope of [personal, ticket]) {
      await assert.rejects(run({ scope, command: { op, args: {}, revision: 0 } }), /迭代/)
    }
  }
  for (const args of [
    { path: 'other.sprintkit-board' },
    { auto: true, path: 'other.sprintkit-board' },
    { auto: false },
  ]) {
    await assert.rejects(run({ scope: iteration, command: { op: 'boardPath', revision: 0, args } }), /入口/)
  }
  const mismatch = await run({
    scope: { ...ticket, iteration: 'r13' },
    command: { op: 'config', revision: 0, args: { fields: { hour: 17 } } },
  })
  assert.match(mismatch.error!, /不匹配/)
  assert.equal((await core.repo.load()).revision, 0)
})

type Caller = { id: string; surface: 'panel' | 'editor'; contributionId: string }
type Handler = (input: unknown, ctx: { panel: Caller }) => unknown
const editor: Caller = { id: 'editor-one', surface: 'editor', contributionId: 'center' }
const panel: Caller = { id: 'panel-one', surface: 'panel', contributionId: 'sprintkit' }
function hub() {
  const handlers = new Map<string, Handler>()
  const posts: { event: string; payload: unknown; panel?: string }[] = []
  const host = {
    panels: {
      handle: (name: string, fn: Handler) => handlers.set(name, fn),
      post: (event: string, payload: unknown, options?: { panel: string }) =>
        posts.push({ event, payload, panel: options?.panel }),
    },
  }
  const { request } = sample()
  centerHub(host as unknown as Parameters<typeof centerHub>[0], request)
  const send = async (caller: Caller, input: unknown, name = 'centerRelay') =>
    handlers.get(name)!(input, { panel: caller })
  return { send, posts }
}
test('配置中心 · 请求身份来自宿主。看板编辑器、其他面板和伪造贡献 ID 不可代办', async () => {
  const { send, posts } = hub()
  for (const caller of [
    panel,
    { ...editor, contributionId: 'board' },
    { ...panel, contributionId: 'center' },
    { ...editor, contributionId: 'sprintkit' },
  ]) {
    await assert.rejects(send(caller, { scope: ticket, panel: editor }, 'center'), /仅限/)
  }
  await assert.rejects(send({ ...editor, contributionId: 'board' }, { activate: true }), /仅限/)
  await assert.rejects(send({ ...panel, contributionId: 'management' }, { activate: true }), /仅限/)
  assert.ok(((await send(editor, { scope: ticket }, 'center')) as { view: unknown }).view)
  assert.equal(posts.length, 0)
})

test('配置中心 · 详情只定向发送，新面板取回当前选择，旧窗口和过期选择不能串改', async () => {
  const { send, posts } = hub()
  const display: Side = {
    id: 'v1',
    scope: iteration,
    revision: 0,
    title: '风险分析',
    hierarchy: ['R12'],
    labels: [],
    catalog: [],
    duration: 'day',
    customized: false,
  }
  const edit = { id: 'v1', action: 'patch', fields: { enabled: false } }
  await send(editor, { display })
  assert.equal(posts.length, 0)
  await send(panel, { activate: true })
  assert.deepEqual(posts.at(-1), { event: 'centerDisplay', payload: display, panel: panel.id })
  const second = { ...editor, id: 'editor-two' }
  const next = { ...display, id: 'v2', scope: { ...iteration, iteration: 'r13' } }
  await send(second, { display: next })
  assert.deepEqual(posts.at(-1), { event: 'centerDisplay', payload: next, panel: panel.id })
  const other = { ...panel, id: 'panel-two' }
  await send(other, { activate: true })
  assert.deepEqual(posts.at(-1), { event: 'centerDisplay', payload: next, panel: other.id })
  posts.length = 0
  await send(editor, { activate: false })
  assert.equal(await send(other, { edit }), false)
  const latest = { ...edit, id: 'v2' }
  assert.equal(await send(panel, { edit: latest }), false)
  assert.equal(posts.length, 0)
  assert.equal(await send(other, { edit: latest }), true)
  assert.deepEqual(posts, [{ event: 'centerEdit', payload: latest, panel: second.id }])
  await send(second, { activate: false })
  assert.deepEqual(posts.at(-1), { event: 'centerDisplay', payload: null, panel: other.id })
  assert.equal(await send(other, { edit: latest }), false)
  assert.ok(posts.every((p) => p.panel))
})

test('配置中心 · 明确授权后变更偏好不续期，结束本版授权保留阶段记录和其他版本', async () => {
  const { run, core } = sample()
  const original = await core.repo.load()
  const apply = async (op: string, args: Record<string, unknown>) => {
    const { revision } = await run({ scope: iteration })
    const command = { op, args, revision }
    const plan = await run({ scope: iteration, command })
    assert.ok(plan.confirm, plan.error)
    const result = await run({ scope: iteration, command: { ...command, confirm: plan.confirm } })
    assert.equal(result.error, undefined)
    assert.ok(!('state' in result))
    return (await run({ scope: iteration })).view!
  }
  const before = await apply('config', { fields: { roleDuration: 'week' } })
  assert.equal(before.access?.until, 0)
  const active = await apply('authorizeRoles', { enabled: true })
  assert.equal(active.access?.mode, 'week')
  assert.ok(active.access!.until > Date.now())
  const changed = await apply('config', { fields: { roleDuration: 'manual' } })
  assert.deepEqual(changed.access, active.access)
  const closed = await apply('authorizeRoles', { enabled: false, end: true })
  assert.equal(closed.access?.ended, true)
  assert.equal(closed.access?.until, 0)
  assert.deepEqual(closed.choices.ticket, before.choices.ticket)
  assert.deepEqual((await core.repo.load()).assignments, original.assignments)
  assert.equal((await run({ scope: { ...iteration, iteration: 'r13' } })).view?.access?.ended, false)
})
