import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Core } from '../plugin/src/core.ts'
import { Bridge } from '../plugin/src/bridge.ts'
import { call, rpc } from '../mcp/server.mjs'
import { Native } from '../plugin/src/native.ts'
import { context, pipeline } from '../plugin/src/state.ts'
import { empty } from '../plugin/src/state.ts'
import { graph, plan, stage, defaultFields, type Stage } from '../plugin/src/settings.ts'
import { status, iterationFacts } from '../plugin/src/activity.ts'
import type { Args } from '../plugin/src/domain.ts'

async function sample(t: any) {
  const dir = await mkdtemp(join(tmpdir(), 'sk-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const data = new Map<string, unknown>()
  const storage = {
    get: async (k: string) => structuredClone(data.get(k)),
    set: async (k: string, v: unknown) => data.set(k, structuredClone(v)),
  }
  const notifications: string[] = [],
    calls: string[][] = []
  const workspace = {
    id: 'folder:sample',
    path: dir,
    hostId: 'local',
    kind: 'folder',
    name: '示例',
    projectId: 'demo',
  }
  const host = {
    inventory: async () => ({ projects: [], workspaces: [workspace], truncated: false }),
    open: async (id: string) => id,
    notify: async (m: string) => notifications.push(m),
  }
  let count = 0,
    runs = 0,
    fail = false
  const native = new Native(async (args) => {
    calls.push(args)
    const command = args.slice(0, 2).join(' ')
    const flag = (x: string) => args[args.indexOf(x) + 1]
    if (command === 'repo add') return { id: 'demo', kind: 'folder' }
    if (command === 'bot list') return { bots: [{ name: '已有', id: 'example' }] }
    if (command === 'agent show')
      return { agents: [{ orcaSessionId: args[2], kind: 'chat', state: 'idle', workspaceId: workspace.id }] }
    if (command === 'agent list') return { agents: [] }
    if (command === 'agent send')
      return { accepted: true, requestId: 'transfer-' + calls.length, orcaSessionId: args[2] }
    if (command === 'agent installed') return { agents: [{ id: 'local', default: true }] }
    if (command === 'agent models') return { models: [{ id: 'small' }, { id: 'large' }], efforts: ['high'] }
    if (command === 'orchestration run-create') return { runId: 'run' + ++runs }
    if (command === 'orchestration worker-show') {
      const n = flag('--dispatch').slice(1)
      return { dispatchId: 'd' + n, taskId: 't' + n, runId: 'run1', state: 'done' }
    }
    if (command === 'orchestration worker-keep-open') return {}
    if (['orchestration worker-start', 'orchestration send'].includes(command)) {
      ++count
      return {
        runId: flag('--run'),
        taskId: 't' + count,
        dispatchId: 'd' + count,
        state: 'ready',
        keepOpen: true,
      }
    }
    if (command === 'agent launch' && fail) throw Error('timeout')
    throw Error('意外调用 ' + command)
  })
  const core = new Core(storage, host, native)
  const apply = async (op: string, args: Args = {}, origin = 'panel', c = core) => {
    const revision = (await c.repo.load()).revision
    const res = await c.request({ op, args, revision }, origin)
    assert.equal(res.error, undefined, op + ' 预览 ' + res.error)
    if (!res.confirm) return res
    const saved = await c.request({ op, args, revision, confirm: res.confirm }, origin)
    assert.equal(saved.error, undefined, op + ' 确认 ' + saved.error)
    return saved
  }
  const ready = async () => {
    await apply('project', { path: dir, workspace: workspace.id })
    await apply('iteration', { version: 'R12' })
    await apply('import', {
      source: 'manual',
      pages: [
        {
          page: 1,
          totalPages: 1,
          items: ['00001', '900719925474099300'].map((externalId) => ({
            externalId,
            owner: '甲',
            title: '同名',
            scope: 'frontend',
          })),
        },
      ],
    })
    await apply('manager', { ticket: 'REQ-1', session: 'orca_session_id:demo-one' })
  }
  return {
    core,
    apply,
    ready,
    dir,
    data,
    calls,
    notifications,
    storage,
    host,
    native,
    fail: () => {
      fail = true
    },
  }
}
test('v1.1 空目录、重复项目、同名异 ID、重命名、重启和非分支注册', async (t) => {
  const { dir, apply, core, ready, calls, storage, host, native } = await sample(t)
  await ready()
  const first = await core.repo.load()
  const { state } = await apply('project', { path: dir })
  assert.equal(state.projects.length, 1)
  assert.equal(state.current, first.current)
  assert.notEqual(first.ledger.tickets[0].id, first.ledger.tickets[1].id)
  assert.equal(first.ledger.tickets[1].externalId, '900719925474099300')
  await apply('rename', { version: 'R13' })
  assert.equal((await apply('iteration', { version: 'R13' })).state.current, first.current)
  const extra = await apply('project', { path: join(dir, 'unbound'), create: true })
  await apply('register', { project: extra.state.selected })
  assert.ok(calls.some((x) => x.includes('--kind') && x.includes('folder')))
  await apply('bot', { id: 'example', bind: true })
  assert.equal((await new Core(storage, host, native).repo.load()).bot.status, '已绑定')
  const path = join(dir, 'group')
  await apply('project', { path, create: true })
  assert.equal((await apply('project', { path, create: true })).state.projects.length, 3)
})
test('v1.1 预览修订冲突、失败写入、配置回滚、校验损坏与 v1 迁移', async (t) => {
  const { core, apply, storage, data } = await sample(t)
  data.set('current', { schema: 1, preferences: { hour: 10 } })
  await apply('backup')
  const stale = await core.request({
    op: 'config',
    revision: 1,
    args: { level: 'personal', fields: { hour: 11 } },
  })
  await apply('config', { level: 'personal', fields: { hour: 12 } })
  assert.match(
    (
      await core.request({
        op: 'config',
        revision: 1,
        args: { level: 'personal', fields: { hour: 11 } },
        confirm: stale.confirm,
      })
    ).error!,
    /冲突/,
  )
  const write = storage.set
  storage.set = async (k, v) => {
    if (k === 'current') throw Error('模拟配额不足')
    return write(k, v)
  }
  await assert.rejects(() => apply('config', { level: 'personal', fields: { hour: 13 } }), /配额/)
  assert.equal((await core.repo.load()).personal.hour, 12)
  storage.set = write
  assert.equal((await apply('restore')).state.personal.hour, 10)
  data.set('current', { schema: 2, state: empty(), checksum: 'broken' })
  assert.match((await core.request({ op: 'read' })).error!, /校验/)
  const preview = await core.request({ op: 'restore', revision: 0 })
  assert.equal(
    (await core.request({ op: 'restore', revision: 0, confirm: preview.confirm })).state.personal.hour,
    10,
  )
})
test('v1.1 宿主超时保留未核对项，重开后阻止重复创建', async (t) => {
  const { core, apply, fail, calls, ready } = await sample(t)
  await ready()
  fail()
  await assert.rejects(() => apply('manager', { ticket: 'REQ-2' }))
  const pending = (await core.repo.load()).pending[0]
  assert.equal(pending.key, 'manager/REQ-2')
  await assert.rejects(() => apply('manager', { ticket: 'REQ-2' }), /禁止重复/)
  assert.equal(calls.filter((x) => x[1] === 'launch').length, 1)
  await apply('recover', { key: pending.key, verified: true, reason: '已在宿主核实 ID' })
  await apply('manager', { ticket: 'REQ-2', session: 'orca_session_id:demo-two' })
})
test('v1.2 阶段裁剪、图校验与恢复继承', () => {
  const stages = defaultFields.stages as Stage[]
  assert.deepEqual(
    plan(stages, 'frontend').map((x) => x.id),
    ['analysis', 'risk', 'frontend', 'verify'],
  )
  assert.deepEqual(plan(stages, 'backend').at(-1)?.deps, ['backend'])
  assert.deepEqual(
    plan(stages, 'light').map((x) => x.id),
    ['analysis', 'frontend', 'verify'],
  )
  assert.throws(() => graph([stage('a', 'A', ['a'])]), /循环/)
  assert.throws(() => graph([stage('a', 'A', ['b'])]), /悬空/)
  assert.throws(() => graph([{ ...stage('a', 'A'), enabled: false }, stage('b', 'B', ['a'])]), /停用/)
})
test('v1.2 至 v2.0 单模型、多阶段、失败回原实现、原验收复验与进度恢复', async (t) => {
  const { apply, ready, core, calls, storage, host, native } = await sample(t)
  await ready()
  const ticket = 'REQ-1'
  const finish = async (stage: string, follow = false) => {
    const { state } = await apply('dispatch', {
      ticket,
      stage,
      follow,
      ...(follow ? { criterion: 'A03', route: stage === 'verify' ? 'verify' : 'implement' } : {}),
    })
    const job = state.assignments.at(-1)!
    assert.equal(job.receipt.state, 'running')
    await assert.rejects(() => apply('dispatch', { ticket, stage }), /重复派工/)
    const done = await apply('check', { ticket, job: job.id, result: '离线回执' })
    assert.equal(done.state.assignments.at(-1)?.receipt.state, 'done')
    assert.equal((await apply('check', { ticket, job: job.id })).state.revision, done.state.revision)
  }
  await finish('analysis')
  const before = await core.repo.load()
  const next = pipeline(before, { ticket }).map((x) => x.stage)
  next[1] = { ...next[1], model: 'large', effort: 'high' }
  await apply('config', { ticket, level: 'ticket', fields: { stages: next } })
  await finish('risk')
  await finish('frontend')
  await finish('verify')
  const evidence = {
    ticket,
    id: 'A03',
    expected: '分页重置',
    actual: '页码错误',
    baseline: 'b1',
    environment: '隔离样例',
    owner: '甲',
    evidence: '样例记录',
    versions: {},
  }
  const failed = await apply('accept', { ...evidence, result: '失败' })
  assert.equal(status(failed.state, failed.state.ledger.tickets[0]), '阻塞')
  await assert.rejects(
    () => apply('dispatch', { ticket, stage: 'verify', follow: true, criterion: 'A03', route: 'verify' }),
    /修复后的代码基线/,
  )
  await finish('frontend', true)
  await apply('link', { ticket, key: 'code', value: 'b2' })
  await finish('verify', true)
  const done = await apply('accept', {
    ...evidence,
    baseline: 'b2',
    result: '已验收',
    actual: '重置成功',
    versions: { code: 'b2' },
  })
  const loaded = await new Core(storage, host, native).repo.load()
  assert.deepEqual(loaded, done.state)
  assert.match(iterationFacts(loaded, loaded.current).progress, /已验收 1/)
  assert.equal(calls.filter((c) => c[1] === 'run-create').length, 1)
  assert.deepEqual(
    calls.filter((c) => c[0] === 'orchestration' && c[1] === 'send').map((c) => c[c.indexOf('--to') + 1]),
    ['dispatch:d3', 'dispatch:d4'],
  )
  assert.ok(calls.some((c) => c.includes('large') && c.includes('--keep-open')))
  assert.equal(loaded.assignments[0].stage.model, '')
})
test('派工 · 仅建 Run 未取得 Task 时保留占位，核实为空后沿用原 Run，不盲目重发', async (t) => {
  const { ready, apply, native, core, calls } = await sample(t)
  await ready()
  const original = native.start.bind(native)
  native.start = async () => ({ run: 'run1', task: '', dispatch: '', state: 'unknown', session: '' })
  const args = { ticket: 'REQ-1', stage: 'analysis' }
  const result = await apply('dispatch', args)
  const pending = result.state.pending[0]
  assert.equal(result.state.assignments.length, 0)
  assert.equal(pending.job?.receipt.run, 'run1')
  assert.equal(status(result.state, result.state.ledger.tickets[0]), '阻塞')
  const recovery = { key: pending.key, verified: true, absent: true, reason: '已确认未派出' }
  native.runTasks = async () => [{ runId: 'run1', id: 'other' }]
  await assert.rejects(() => apply('recover', recovery), /已有任务/)
  assert.equal((await core.repo.load()).pending.length, 1)
  native.runTasks = async () => []
  await apply('recover', recovery)
  native.start = original
  const launched = await apply('dispatch', args)
  assert.equal(launched.state.assignments[0].receipt.run, 'run1')
  assert.equal(calls.filter((c) => c[1] === 'run-create').length, 0)
})
test('v1.2 写冲突、相同环境限制和中断后未知回执', async (t) => {
  const { core, ready, apply, native } = await sample(t)
  await ready()
  const stages = [{ ...stage('build', '实现'), paths: ['src'], write: true }]
  await apply('config', { fields: { stages } })
  await apply('manager', { ticket: 'REQ-2', session: 'orca_session_id:demo-two' })
  native.start = async () => ({ run: 'run1', dispatch: 'd1', task: 't1', state: 'unknown', session: '' })
  await apply('dispatch', { ticket: 'REQ-1', stage: 'build', environment: 'test' })
  await assert.rejects(
    () => apply('dispatch', { ticket: 'REQ-2', stage: 'build', environment: 'test' }),
    /环境/,
  )
  await assert.rejects(() => apply('dispatch', { ticket: 'REQ-2', stage: 'build' }), /重叠/)
  const job = (await core.repo.load()).assignments[0]
  await apply('check', { job: job.id })
  assert.equal((await core.repo.load()).assignments[0].receipt.state, 'done')
})
test('v1.4 本地 MCP socket、面板双向写、继承层级、跨项目导入与停用定时汇总', async (t) => {
  const { dir, core, ready, apply } = await sample(t)
  await ready()
  const path = join(dir, 'ipc')
  await apply('bridge', { enabled: true })
  const server = new Bridge(path)
  await server.open(({ caller, ...c }: any) => core.client(c, caller || ''))
  t.after(() => server.close())
  const invoke = async (args: Args) => {
    const result = await rpc(
      { id: 'one', method: 'tools/call', params: { name: 'sprintkit', arguments: args } },
      (cmd: Args) => call(cmd, path),
    )
    return JSON.parse(result.result.content[0].text)
  }
  const read = await invoke({ op: 'read' }),
    project = read.state.selected
  const risk = { ...(defaultFields['report.risk'] as object), style: '风险清单' }
  const args = {
    level: 'project',
    project,
    fields: { 'report.risk': risk, weekly: true, daily: true, hour: 9 },
  }
  const command = { op: 'config', args, revision: read.state.revision }
  const preview = await invoke(command)
  const saved = await invoke({ ...command, confirm: preview.confirm })
  assert.equal(saved.revision, command.revision + 1)
  assert.deepEqual(context(await core.repo.load()).values['report.risk'], risk)
  await apply('config', { level: 'iteration', fields: { hour: 11 } })
  await apply('config', { level: 'ticket', ticket: 'REQ-1', fields: { hour: 12 } })
  const readBack = await invoke({ op: 'effective', args: { ticket: 'REQ-1', once: { hour: 14 } } })
  assert.equal(readBack.data.values.hour, 14)
  assert.equal(readBack.data.sources.hour, '本次指令')
  assert.equal((await invoke({ op: 'effective', args: { ticket: 'REQ-1' } })).data.values.hour, 12)
  await apply('config', { level: 'ticket', ticket: 'REQ-1', fields: { hour: null } })
  assert.equal(context(await core.repo.load(), { ticket: 'REQ-1' }).values.hour, 11)
  const now = new Date(2026, 11, 18, 19)
  const one = await core.schedule(now),
    two = await core.schedule(now)
  assert.equal(one.reports.length, 2)
  assert.equal(two.reports.length, 2)
  await apply('config', { fields: { daily: false, weekly: false } })
  assert.equal((await core.schedule(new Date(2026, 11, 25, 19))).reports.length, 2)
  const bundle = (await invoke({ op: 'export', args: { project } })).data
  assert.ok(!JSON.stringify(bundle).includes(dir))
  const next = await apply('project', { path: join(dir, 'second'), create: true })
  assert.notDeepEqual(context(next.state).values['report.risk'], risk)
  await apply('config', { bundle })
  assert.deepEqual(context(await core.repo.load()).values['report.risk'], risk)
  await assert.rejects(() => apply('config', { bundle: { ...bundle, checksum: 'bad' } }), /校验/)
  await apply('bridge', { enabled: false })
  assert.match((await invoke({ op: 'read' })).error, /开启/)
})

test('v1.2 授权自动推进、重启幂等与资料变化暂停', async (t) => {
  const { ready, apply, core, calls } = await sample(t)
  await ready()
  const ticket = 'REQ-1'
  await apply('config', { level: 'project', fields: { 'role.analysis.auto': true, 'role.risk.auto': true } })
  await core.schedule(new Date())
  assert.equal(
    calls.some((c) => c[1] === 'worker-start'),
    false,
  )
  await apply('automate', { ticket, enabled: true })
  const first = await core.schedule(new Date())
  assert.equal(first.assignments.length, 1)
  const second = await core.schedule(new Date())
  assert.equal(second.assignments.length, 2)
  assert.equal(second.assignments[0].receipt.state, 'done')
  await apply('link', { ticket, key: 'prd', value: 'r2' })
  const stopped = await core.schedule(new Date())
  assert.equal(stopped.management[ticket].automation, '')
  assert.match(stopped.management[ticket].pause!, /已变化/)
  assert.equal(calls.filter((c) => c[1] === 'worker-start').length, 2)
})
test('v1.2 派工已受理但末次持久化失败，凭原 Dispatch 恢复占位', async (t) => {
  const { ready, core, apply, calls, storage } = await sample(t)
  await ready()
  const write = storage.set
  storage.set = async (k, v) => {
    if (k === 'current' && (v as any).state.assignments.length) throw Error('故障注入')
    return write(k, v)
  }
  const args = { ticket: 'REQ-1', stage: 'analysis' }
  await assert.rejects(() => apply('dispatch', args), /故障注入/)
  storage.set = write
  const before = await core.repo.load()
  assert.equal(before.assignments.length, 0)
  assert.equal(before.pending[0].job?.ticket, args.ticket)
  await assert.rejects(() => apply('dispatch', args), /禁止重复/)
  const { state } = await apply('recover', {
    key: before.pending[0].key,
    verified: true,
    dispatch: 'd1',
    reason: '核对原派发',
  })
  assert.equal(state.assignments[0].receipt.state, 'done')
  assert.equal(calls.filter((x) => x[1] === 'worker-start').length, 1)
})
test('v1.4 对话修改单项目模型，面板修改不同阶段，继承与越权拒绝', async (t) => {
  const { ready, apply, core, dir } = await sample(t)
  await ready()
  await apply('bridge', { enabled: true })
  const project = (await core.repo.load()).selected
  await apply(
    'config',
    { project, level: 'project', fields: { 'role.risk.model': 'large', 'role.risk.effort': 'high' } },
    'mcp',
  )
  await apply('config', { level: 'personal', fields: { 'role.analysis.model': 'small' } })
  const first = context(await core.repo.load(), { project })
  assert.deepEqual(
    (first.values.stages as Stage[]).slice(0, 2).map((x) => x.model),
    ['small', 'large'],
  )
  assert.equal(first.sources['role.risk.model'], '项目')
  const second = await apply('project', { path: join(dir, 'new-machine'), create: true })
  assert.equal((context(second.state).values.stages as Stage[])[1].model, '')
  await assert.rejects(() => apply('trust', { value: true }, 'mcp'), /面板/)
  await assert.rejects(() => apply('config', { fields: { 'role.risk.effort': 'high' } }), /指定模型/)
})
test('v1.4 同步授权、去重、停用和外部回执', async (t) => {
  const { ready, apply, core } = await sample(t)
  await ready()
  await apply('bridge', { enabled: true })
  await apply('config', { fields: { external: true } })
  const args = { destination: '演练目标' }
  await apply('queue', args)
  await assert.rejects(() => apply('queue', args), /已入队/)
  const read = async () => (await core.request({ op: 'outbox' }, 'mcp')).data as { id: string }[]
  const queue = await read()
  assert.equal(queue.length, 1)
  await apply('config', { fields: { external: false } })
  assert.deepEqual(await read(), [])
  await apply('config', { fields: { external: true } })
  await apply('ack', { id: queue[0].id, receipt: '外部样例' }, 'mcp')
  assert.deepEqual(await read(), [])
})
test('v1.2 不同仓库、同仓路径隔离、串行约束和脚本指纹失效', async (t) => {
  const { dir, core, ready, apply, native } = await sample(t)
  await ready()
  const first = await core.repo.load()
  await writeFile(join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'demo one' } }))
  await apply('trust', { project: first.selected, value: true })
  await writeFile(join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'demo two' } }))
  assert.equal((await apply('refresh', { project: first.selected })).state.projects[0].trusted, false)
  await mkdir(join(dir, 'lib'))
  await symlink(join(dir, 'lib'), join(dir, 'alias'))
  await apply('config', {
    fields: { stages: [{ ...stage('build', '写入'), write: true, paths: ['alias'] }] },
  })
  await assert.rejects(() => apply('dispatch', { ticket: 'REQ-1', stage: 'build' }), /符号链接/)
  await apply('config', { fields: { 'role.build.paths': ['src'] } })
  await apply('manager', { ticket: 'REQ-2', session: 'orca_session_id:demo-two' })
  await apply('dispatch', { ticket: 'REQ-1', stage: 'build' })
  const other = await apply('project', { path: join(dir, 'second'), create: true })
  await apply('targets', { ticket: 'REQ-2', targets: { build: other.state.selected } })
  await apply('edit', { project: other.state.selected, fields: { serial: true } })
  await assert.rejects(() => apply('dispatch', { ticket: 'REQ-2', stage: 'build' }), /串行/)
  await apply('edit', { project: other.state.selected, fields: { serial: false } })
  const launched = await apply('dispatch', { ticket: 'REQ-2', stage: 'build' })
  assert.equal(launched.state.assignments[1].receipt.run, 'run2')
})

test('v1.0 项目卡和 v1.3 本地 Markdown 文件导入、变更重验和拒绝文件链接', async (t) => {
  const { dir, core, ready, apply } = await sample(t)
  await ready()
  const card = join(dir, 'card.md'),
    table = join(dir, 'items.md')
  await writeFile(
    card,
    '项目简称 / 所在主机：旧项目 / 演练\n记录位置：已有 spec.md\n验证入口：演练用命令\n并发：串行',
  )
  const imported = await apply('legacy', { path: card })
  const p = imported.state.projects[0]
  assert.equal(p.name, '旧项目')
  assert.equal(p.serial, true)
  assert.equal(p.trusted, false)
  const body = '|编号|标题|负责人|范围|\n|--|--|--|--|\n|0003|确认|乙|backend|'
  await writeFile(table, body)
  const cmd = { op: 'file', args: { path: table }, revision: imported.state.revision }
  const first = await core.request(cmd)
  await writeFile(table, body.replace('确认', '新标题'))
  assert.match((await core.request({ ...cmd, confirm: first.confirm })).error!, /变化/)
  const added = await apply('file', cmd.args)
  assert.equal(added.state.ledger.tickets.at(-1)?.title, '新标题')
  const soft = join(dir, 'soft.md')
  await symlink(table, soft)
  await assert.rejects(() => apply('file', { path: soft }), /普通文件/)
})
test('v2.0 从独立进程经 stdio 发现工具、查询状态并写回配置', async (t) => {
  const { dir, core, apply } = await sample(t)
  await apply('bridge', { enabled: true })
  const server = new Bridge(join(dir, '.sprintkit'))
  await server.open((c) => core.request(c, 'mcp'))
  t.after(() => server.close())
  const { spawn } = await import('node:child_process')
  const { createInterface } = await import('node:readline')
  const child = spawn(process.execPath, ['mcp/server.mjs'], {
    env: { HOME: dir },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let next = 0
  const rpc = async (method: string, params: Args = {}) => {
    child.stdin.write(JSON.stringify({ id: ++next, jsonrpc: '2.0', method, params }) + '\n')
    const line = await lines.next()
    assert.ok(line.value)
    return JSON.parse(line.value).result
  }
  try {
    assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).serverInfo.name, 'sprintkit')
    assert.equal((await rpc('tools/list')).tools[0].name, 'sprintkit')
    const tool = async (args: Args) =>
      JSON.parse((await rpc('tools/call', { name: 'sprintkit', arguments: args })).content[0].text)
    const read = await tool({ op: 'read' })
    const req = {
      op: 'config',
      revision: read.state.revision,
      args: { level: 'personal', fields: { 'name.bot': '集成助手' } },
    }
    const preview = await tool(req)
    assert.ok(preview.confirm)
    await tool({ ...req, confirm: preview.confirm })
    assert.equal((await core.repo.load()).personal['name.bot'], '集成助手')
    const initial = await tool({ op: 'onboarding' })
    assert.equal(initial.data.status, 'fresh')
    assert.ok((await tool({ op: 'agents' })).data[0].isDefault)
    const project = (await apply('project', { path: dir })).state.selected
    const entry = {
      op: 'setup',
      revision: (await core.repo.load()).revision,
      args: { action: 'entry', project, version: '0007' },
    }
    await tool({ ...entry, confirm: (await tool(entry)).confirm })
    const current = await tool({ op: 'onboarding' })
    const bot = (await tool({ op: 'roster' })).data.bots[0]
    const finish = {
      op: 'setup',
      revision: current.revision,
      args: {
        action: 'finish',
        project,
        iteration: current.data.iteration,
        id: bot.id,
        proof: bot.proof,
        verified: true,
      },
    }
    const saved = await tool({ ...finish, confirm: (await tool(finish)).confirm })
    assert.equal(saved.revision, current.revision + 1)
    const panel = await core.request({ op: 'onboarding' })
    assert.deepEqual(JSON.parse(JSON.stringify(panel.data)), (await tool({ op: 'onboarding' })).data)
    assert.equal((await core.repo.load()).projects[0].setup?.bot?.id, bot.id)
  } finally {
    child.stdin.end()
  }
})

test('v1.1 批量接入选定的两个单仓、拒绝越界并保留分支和修改', async (t) => {
  const { dir, core, apply } = await sample(t)
  const paths = [join(dir, 'api'), join(dir, 'web'), join(dir, 'ignore')]
  for (const root of paths) {
    await mkdir(join(root, '.git', 'objects'), { recursive: true })
    await mkdir(join(root, '.git', 'refs'), { recursive: true })
    await writeFile(join(root, '.git', 'HEAD'), 'ref: refs/heads/main\n')
  }
  await writeFile(join(paths[0], 'local.txt'), '已有内容')
  await assert.rejects(() => apply('children', { path: dir, paths: [paths[0], dir] }), /范围外/)
  assert.equal((await core.repo.load()).projects.length, 0)
  const { state } = await apply('children', { path: dir, paths: paths.slice(0, 2) })
  assert.equal(state.projects.length, 3)
  assert.equal(state.projects[1].parent, state.projects[0].id)
  assert.ok(state.projects[1].report.dirty.some((x) => x.includes('local.txt')))
  assert.equal(state.projects[1].branch, 'main')
  assert.ok(!state.projects.some((p) => p.name === 'ignore'))
  const repeated = await apply('children', { path: dir, paths: paths.slice(0, 2) })
  assert.equal(repeated.state.projects.length, 3)
  const id = state.projects[1].id,
    other = state.projects[2].id
  await apply('edit', { project: id, fields: { dependencies: [other] } })
  await assert.rejects(() => apply('edit', { project: other, fields: { dependencies: [id] } }), /成环/)
})
test('v1.2 严格检查阶段技能、模型能力与证据门槛', async (t) => {
  const { ready, apply, native, core } = await sample(t)
  await ready()
  const ticket = 'REQ-1'
  await apply('config', { fields: { workflow: 'Matt' } })
  await assert.rejects(() => apply('dispatch', { ticket, stage: 'analysis' }), /domain-modeling/)
  await apply('config', {
    fields: { workflow: 'Standard', 'role.analysis.model': 'small', 'role.analysis.effort': 'high' },
  })
  native.discover = async () => [
    {
      agent: 'local',
      isDefault: true,
      models: ['small', 'large'],
      efforts: ['low', 'high'],
      modelEfforts: { small: ['low'], large: ['high'] },
      note: '',
    },
  ]
  await assert.rejects(() => apply('dispatch', { ticket, stage: 'analysis' }), /强度/)
  await apply('config', { fields: { 'role.analysis.effort': 'low', 'role.analysis.complete': '需登记证据' } })
  const job = (await apply('dispatch', { ticket, stage: 'analysis' })).state.assignments[0].id
  await apply('check', { ticket, job })
  await assert.rejects(() => apply('dispatch', { ticket, stage: 'risk' }), /前置/)
  await apply('check', { ticket, job, result: '证据 E01' })
  await apply('dispatch', { ticket, stage: 'risk' })
  assert.equal((await core.repo.load()).assignments.length, 2)
})
test('v1.1 至 v2.0 共享入口拒绝无效 ID、跨版本导入、未披露写入和错误参数', async (t) => {
  const { ready, core, dir, apply } = await sample(t)
  await ready()
  const state = await core.repo.load()
  for (const [op, args] of [
    ['config', { project: 0, fields: { hour: 8 } }],
    ['edit', { fields: { root: '.' } }],
    ['project', { path: dir, create: 'false' }],
    ['scope', { ticket: '', scope: 'light' }],
    ['import', { version: 'other', source: 'manual', pages: [] }],
    ['dispatch', { ticket: 'REQ-1', stage: 'analysis', follow: 'false' }],
    ['config', { level: 'project', fields: {}, preset: 'Standard' }],
    ['config', { fields: JSON.parse('{"__proto__":{"pollute":true}}') }],
    ['check', { job: 99 }],
    ['read', { extra: true }],
  ] as [string, Args][]) {
    assert.ok((await core.request({ op, args, revision: state.revision })).error, op)
  }
  assert.deepEqual(await core.repo.load(), state)
  const cmd = { op: 'config', revision: state.revision, args: { fields: { hour: 10 } } }
  const preview = await core.request(cmd)
  assert.ok((await core.request({ ...cmd, args: { fields: { hour: 13 } }, confirm: preview.confirm })).error)
  await apply('config', { level: 'personal', fields: { hour: 11 } })
  await apply('config', { level: 'project', fields: { hour: 18 } })
  assert.equal(
    ((await core.request({ op: 'effective', args: { level: 'personal' } })).data as any).values.hour,
    11,
  )
})
test('v1.2 未绑定的回执或工作区不能取代原管理会话', async (t) => {
  const { ready, apply, core, host } = await sample(t)
  await ready()
  const inventory = await host.inventory()
  host.inventory = async () => ({
    ...inventory,
    workspaces: [...inventory.workspaces, { ...inventory.workspaces[0], id: 'folder:other' }],
  })
  const iteration = (await core.repo.load()).current
  await assert.rejects(() => apply('bind', { iteration, workspace: 'folder:other' }), /不能更换/)
  const { state } = await apply('dispatch', { ticket: 'REQ-1', stage: 'analysis' })
  await assert.rejects(() => apply('check', { ticket: 'REQ-2', job: state.assignments[0].id }), /不匹配/)
})

test('v1.2 排序面板的拖放和箭头使用同一预览，发生跨入口修订冲突时停止', async (t) => {
  const { runInNewContext } = await import('node:vm')
  const { readFile } = await import('node:fs/promises')
  const { core, ready, apply } = await sample(t)
  await ready()
  class Element {
    children: Element[] = []
    textContent = ''
    replaceChildren() {
      this.children = []
    }
    append(child: Element) {
      this.children.push(child)
    }
    setAttribute() {}
  }
  const nodes: Record<string, any> = {}
  const document = {
    querySelector: (s: string) => (nodes[s] ??= new Element()),
    createElement: () => new Element(),
  }
  const plugin = {
    request: async (name: string, command: any) => {
      assert.equal(name, 'sprintkit')
      return JSON.parse(JSON.stringify(await core.request(JSON.parse(JSON.stringify(command)))))
    },
  }
  const source = await readFile('plugin/src/sort.js', 'utf8')
  await runInNewContext(source, { document, window: { orca: { plugin } } })
  const rows = nodes.ol.children
  rows[2].ondragstart({ dataTransfer: { setData() {} } })
  rows[3].ondrop({ preventDefault() {} })
  assert.match(nodes.ol.children[2].children[0].textContent, /前端实现/)
  await nodes['#save'].onclick()
  assert.match(nodes['#notice'].textContent, /确认|影响/)
  await nodes['#save'].onclick()
  const stages = context(await core.repo.load()).values.stages as Stage[]
  assert.equal(stages[2].id, 'frontend')
  nodes.ol.children[3].children[1].onclick()
  await nodes['#save'].onclick()
  await apply('config', { fields: { hour: 8 } })
  await nodes['#save'].onclick()
  assert.match(nodes['#notice'].textContent, /冲突/)
  assert.equal((context(await core.repo.load()).values.stages as Stage[])[2].id, 'frontend')
})
test('v2.0 发行样例的旧偏好、分页与脱敏预设安全', async (t) => {
  const { readFile } = await import('node:fs/promises')
  const { resolve } = await import('node:path')
  const { core, ready, apply } = await sample(t)
  await ready()
  await apply('config', { bundle: JSON.parse(await readFile('examples/preferences-v1.json', 'utf8')) })
  await apply('file', { path: resolve('examples/tasks.json') })
  await apply('file', { path: resolve('examples/tasks.md') })
  const s = await core.repo.load()
  assert.equal(s.ledger.tickets.length, 6)
  assert.equal(context(s).values['name.bot'], '版本管家')
  await apply('config', { fields: { 'bot.purpose': '私人链接 https://example.invalid/demo' } })
  assert.match((await core.request({ op: 'export' })).error!, /本机路径/)
})

test('默认只核对已派发任务，保留执行回报，不自动验收或派发下一阶段', async (t) => {
  const { core, ready, apply, calls } = await sample(t)
  await ready()
  await apply('dispatch', { ticket: 'REQ-1', stage: 'analysis' })
  const settled = await core.schedule(new Date())
  assert.equal(settled.assignments[0].receipt.state, 'done')
  assert.deepEqual(
    settled.reports.map((row) => row.kind),
    ['stage', 'ticket'],
  )
  assert.equal(status(settled, settled.ledger.tickets[0]), '进行中')
  const again = await core.schedule(new Date())
  assert.equal(again.revision, settled.revision)
  assert.equal(calls.filter((args) => args[1] === 'worker-start').length, 1)
  assert.equal(calls.filter((args) => args[1] === 'worker-show').length, 1)
})
