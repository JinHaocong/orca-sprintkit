import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm, readdir, writeFile, mkdir, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import childProcess from 'node:child_process'
import { hash, migrate } from '../plugin/src/store.ts'
import { Core } from '../plugin/src/core.ts'
import { Native } from '../plugin/src/native.ts'
import type { Args } from '../plugin/src/domain.ts'
import type { Inventory } from '../plugin/src/projects.ts'
import type { Snapshot, SharedIntent } from '../plugin/src/state.ts'
import { status } from '../plugin/src/activity.ts'

const repoId = '000123456789012345678901234567890'
const links = [
  { kind: 'galaxia', url: 'https://example.invalid/tasks?v=00001&n=90071992547409931234&x=1&x=2#F' },
]
const tasks = {
  source: 'manual',
  pages: [
    {
      page: 1,
      totalPages: 1,
      items: [
        {
          externalId: '001',
          owner: '甲',
          title: '搜索列表',
          scope: 'frontend',
          requirementId: 'S01',
          requirementTitle: '搜索',
        },
        {
          externalId: '002',
          owner: '乙',
          title: '搜索接口',
          scope: 'backend',
          requirementId: 'S01',
          requirementTitle: '搜索',
        },
        { externalId: '003', owner: '丙', title: '导出', scope: 'frontend' },
      ],
    },
  ],
}
const flag = (args: string[], k: string) => args[args.indexOf(k) + 1]
async function fixture(t: TestContext, registered = true) {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'sprintkit-v3-')))
  t.after(() => rm(home, { recursive: true, force: true }))
  const root = join(home, '示例 总目录')
  const project = { id: repoId, path: root, kind: 'folder', name: '匿名聚合', hostId: 'local' }
  const inv: Inventory = { projects: [], workspaces: [], truncated: false }
  const rows: Args[] = []
  const chats: Args[] = []
  const jobs: Args[] = []
  const events: string[][] = []
  const recorded = new Map<string, unknown>()
  const options = {
    shown: {} as Args,
    list: {} as Args,
    receipt: {} as Args,
    lost: '',
    invalidChat: false,
    corruptPost: false,
    conflict: false,
    failAt: '',
    pending: false,
    reuseChat: false,
    fenced: false,
    managerReport: '',
    taskSpec: '',
    sentTo: '',
    scopeMismatch: false,
  }
  const put = (name: string, changes: Args = {}) => {
    const w = {
      id: repoId + '::' + root + '::workspace:' + randomUUID(),
      displayName: name,
      path: root,
      branch: '',
      isMainWorktree: false,
      parentWorktreeId: null,
      ...changes,
    }
    rows.push(w)
    return w
  }
  const storage = {
    get: async (k: string) => structuredClone(recorded.get(k)),
    set: async (k: string, v: unknown) => {
      const s = (v as { state: Snapshot }).state
      if (k === 'current' && s.events.at(-1)?.op === options.failAt) {
        options.failAt = ''
        throw Error('模拟存储不可写')
      }
      recorded.set(k, structuredClone(v))
    },
  }
  const calls = (op: string) => events.filter((args) => args.slice(0, 2).join(' ') === op)
  const host = {
    inventory: async () => structuredClone(inv),
    open: async (id: string) => id,
    notify: async () => {},
    rename: async () => {
      throw Error('禁止自动改名')
    },
  }
  const api = new Native(async (args) => {
    events.push(args)
    const cmd = args.slice(0, 2).join(' ')
    assert.equal(flag(args, '--environment'), 'local')
    assert.equal(args.at(-1), '--json')
    if (['repo show', 'worktree list', 'worktree create'].includes(cmd))
      assert.equal(flag(args, '--repo'), 'id:' + repoId)
    if (cmd === 'repo add') {
      assert.equal(flag(args, '--path'), root)
      assert.equal(flag(args, '--kind'), 'folder')
      assert.equal(inv.projects.length, 0)
      inv.projects.push(project)
      return { repo: project }
    }
    if (cmd === 'repo show') return { repo: { id: repoId, kind: 'folder', path: root, ...options.shown } }
    if (cmd === 'worktree list')
      return { worktrees: structuredClone(rows), truncated: false, ...options.list }
    if (cmd === 'worktree create') {
      const pending = (recorded.get('current') as { state: Snapshot }).state.pending
      options.pending = !!pending.find(
        (x) => x.shared?.repoId === repoId && x.shared?.name === flag(args, '--name'),
      )
      if (args.includes('--retry-request')) {
        assert.equal(flag(args, '--retry-request'), 'req-demo')
        if (options.lost === 'expired') throw { code: 'retry_not_replayable' }
        return { worktree: rows.at(-1) }
      }
      const worktree = put(flag(args, '--name'))
      if (options.conflict) put(flag(args, '--name'))
      if (options.corruptPost) options.list = { truncated: true }
      if (options.lost) throw options.lost === 'unknown' ? Error('模拟超时') : { requestId: 'req-demo' }
      return { worktree: { ...worktree, ...options.receipt } }
    }
    if (cmd === 'agent installed') return { agents: [{ id: 'codex', default: true }] }
    if (cmd === 'agent models') return { models: [{ id: 'model' }] }
    if (cmd === 'agent list')
      return { agents: chats.filter((x) => 'id:' + x.worktreeId === flag(args, '--worktree')) }
    if (cmd === 'agent launch') {
      if (options.reuseChat)
        return {
          launch: {
            outcome: { kind: 'structured', sessionId: chats[0].sessionId, handle: chats[0].orcaSessionId },
            prompt: { outcome: 'journaled' },
          },
        }
      const sessionId = 'session-' + (chats.length + 1)
      const handle = 'orca_session_id:' + sessionId
      chats.push({
        kind: 'chat',
        state: 'done',
        sessionId,
        title: '未命名',
        orcaSessionId: handle,
        worktreeId: options.invalidChat ? 'wrong' : flag(args, '--worktree').slice(3),
      })
      return {
        launch: { outcome: { kind: 'structured', sessionId, handle }, prompt: { outcome: 'journaled' } },
      }
    }
    if (cmd === 'agent show') return { agents: chats.filter((x) => x.orcaSessionId === args[2]) }
    if (cmd === 'chat rename') {
      chats.find((x) => x.sessionId === flag(args, '--session'))!.title = flag(args, '--name')
      return { renamed: true }
    }
    if (cmd === 'agent send') {
      options.sentTo = args[2]
      if (args[3].includes('[SprintKit ')) {
        const spec = args[3].slice(args[3].lastIndexOf('[SprintKit '))
        options.taskSpec = spec
        options.managerReport =
          'SprintKit ' + spec.split(']')[0].slice('[SprintKit '.length) + ' run_demo task_demo ctx_demo'
      }
      return { accepted: true, requestId: 'sent-' + events.length }
    }
    if (cmd === 'agent wait')
      return { requestId: args[2], orcaSessionId: options.sentTo, status: 'done', outcome: 'success' }
    if (cmd === 'agent read')
      return {
        kind: 'chat',
        orcaSessionId: options.sentTo,
        entries: [{ kind: 'message', role: 'assistant', text: options.managerReport }],
      }
    if (cmd === 'orchestration task-list')
      return { runId: 'run_demo', tasks: [{ id: 'task_demo', run_id: 'run_demo', spec: options.taskSpec }] }
    if (cmd === 'orchestration run-create' && options.fenced)
      throw { code: 'consumer_fenced', effectsApplied: false }
    if (cmd === 'orchestration run-create') return { runId: 'run-demo' }
    if (cmd === 'orchestration worker-start' || cmd === 'orchestration send') {
      const n = jobs.length + 1
      const job = {
        worktreeId:
          cmd === 'orchestration worker-start' ? flag(args, '--worktree').slice(3) : chats[0].worktreeId,
        runId: flag(args, '--run'),
        taskId: 'task-' + n,
        dispatchId: 'dispatch-' + n,
        state: 'ready',
        keepOpen: true,
      }
      jobs.push(job)
      return job
    }
    if (cmd === 'orchestration worker-show' && flag(args, '--dispatch') === 'ctx_demo')
      return {
        dispatch: { id: 'ctx_demo', taskId: 'task_demo', runId: 'run_demo', status: 'completed' },
        worker: { worktreeId: options.scopeMismatch ? 'foreign' : chats[0].worktreeId, state: 'succeeded' },
        terminalResource: { releaseState: 'retained' },
      }
    if (cmd === 'orchestration worker-show')
      return { ...jobs.find((x) => x.dispatchId === flag(args, '--dispatch')), state: 'done' }
    throw Error('意外命令 ' + cmd)
  })
  const newCore = () => new Core(storage, host, api)
  let core = newCore()
  const read = () => core.repo.load()
  async function apply(op: string, args: Args = {}, source = 'panel') {
    const cmd = { op, args, revision: (await read()).revision }
    const pre = await core.request(cmd, source)
    assert.ok(!pre.error, op + ' 预览 ' + pre.error)
    if (!pre.confirm) return pre
    const result = await core.request({ ...cmd, confirm: pre.confirm }, source)
    assert.ok(!result.error, op + ' 执行 ' + result.error)
    return result
  }
  if (registered) {
    await mkdir(root)
    inv.projects.push(project)
  }
  const projectId = (
    await apply('project', { path: root, ...(registered ? { orcaProject: repoId } : { create: true }) })
  ).state.selected
  const args = { project: projectId, version: 'R1', mode: 'shared' }
  const initialize = (changes: Args = {}) => apply('initialize', { ...args, ...changes })
  return {
    read,
    apply,
    initialize,
    args,
    inv,
    rows,
    events,
    root,
    home,
    chats,
    calls,
    options,
    put,
    newCore,
    // 以 RC4 留存的记录验证向后兼容，不以新聊天拼装回执。
    legacy: async () => {
      const s = await read(),
        item = s.pending[0]
      delete item.order
      options.taskSpec = '[SprintKit ' + item.job!.id + ']\n旧版原文'
      options.managerReport = 'SprintKit ' + item.job!.id + ' run_demo task_demo ctx_demo'
      item.job!.managerSpecHash = hash(options.taskSpec)
      delete item.job!.actor
      delete item.job!.ref
      await core.repo.save(s, 'legacy', item.key, '迁移旧记录')
    },
    restart: () => {
      core = newCore()
    },
  }
}

test('RC3 空目录仅注册一次，原路径新 ID，链接原样保留供唯一总管读取，多版本重开不改名不重复', async (t) => {
  const x = await fixture(t, false)
  await x.apply('bridge', { enabled: true })
  const cmd = { ...x.args, links }
  const { state } = await x.apply('initialize', cmd, 'mcp')
  const first = state.iterations[0]
  assert.equal(first.workspace, x.rows[0].id)
  assert.equal(first.selector, 'id:' + first.workspace)
  assert.equal(first.shared?.repoId, repoId)
  assert.equal(x.options.pending, true)
  assert.deepEqual(await readdir(x.root), [])
  assert.equal(state.ledger.tickets.length, 0)
  assert.equal(x.chats.length, 1)
  assert.equal(x.chats[0].worktreeId, first.workspace)
  assert.ok(!flag(x.calls('agent launch')[0], '--prompt').includes(links[0].url))
  assert.equal(first.links![0].url, links[0].url)
  assert.deepEqual(x.calls('worktree create')[0], [
    'worktree',
    'create',
    '--environment',
    'local',
    '--repo',
    'id:' + repoId,
    '--name',
    'R1',
    '--no-parent',
    '--setup',
    'skip',
    '--json',
  ])
  x.restart()
  await x.initialize({ links })
  const second = (await x.initialize({ version: 'R2' })).state.iterations[1]
  assert.notEqual(second.workspace, first.workspace)
  assert.notEqual(first.manager, second.manager)
  assert.deepEqual(
    x.rows.map((w) => w.path),
    [x.root, x.root],
  )
  x.inv.workspaces.push(
    ...x.rows.map((w) => ({
      kind: 'git',
      hostId: 'local',
      path: x.root,
      projectId: repoId,
      id: w.id as string,
      name: w.displayName as string,
    })),
  )
  await x.apply('config', {
    level: 'project',
    project: x.args.project,
    fields: { 'name.workspace': '发布-{version}' },
  })
  assert.equal((await x.initialize({ links })).state.iterations[0].workspace, first.workspace)
  assert.equal(x.calls('repo add').length, 1)
  assert.equal(x.calls('worktree create').length, 2)
  assert.equal(x.calls('agent launch').length, 2)
  assert.equal(x.calls('chat rename').length, 2)
  assert.equal(x.calls('agent send').length, 0)
  assert.equal(x.calls('orchestration worker-start').length, 0)
  assert.equal((await x.read()).pending.length, 0)
})

test('RC3 已有聚合项目和旧版本，真实分工归组，按 ID 六阶段派发与原会话返工复验', async (t) => {
  const x = await fixture(t)
  const old = x.put('旧版本')
  x.inv.workspaces.push({
    id: old.id,
    name: '旧版本',
    kind: 'git',
    path: x.root,
    projectId: repoId,
    hostId: 'local',
  })
  await x.apply('project', { path: x.root, orcaProject: repoId, workspace: old.id })
  const s = (await x.initialize({ tasks, links })).state
  const i = s.iterations[0]
  assert.notEqual(i.workspace, old.id)
  assert.equal(s.projects[0].workspace, old.id)
  assert.equal(s.ledger.tickets.length, 2)
  assert.equal(s.ledger.tickets[0].scope, 'fullstack')
  assert.equal(x.chats.length, 3)
  assert.ok(x.chats.every((c) => c.worktreeId === i.workspace))
  assert.equal(x.calls('repo add').length, 0)
  assert.equal(x.calls('orchestration run-create').length, 0)
  const ticket = s.ledger.tickets[0].id
  const finish = async (stage: string, route?: string) => {
    const { state } = await x.apply('dispatch', {
      ticket,
      stage,
      ...(route === 'refresh' ? { follow: true } : route ? { route, criterion: 'A01', follow: true } : {}),
    })
    const job = state.assignments.at(-1)!
    assert.equal(job.workspace, i.workspace)
    assert.equal(job.manager, s.management[ticket].manager)
    await x.apply('check', { ticket, job: job.id, result: '隔离样例' })
  }
  for (const stage of ['analysis', 'risk', 'backend', 'frontend']) await finish(stage)
  await assert.rejects(() => finish('joint'), /contract/)
  await x.apply('references', {
    ticket,
    items: [{ kind: 'contract', url: 'https://example.invalid/contract' }],
  })
  for (const stage of ['joint', 'verify']) await finish(stage)
  const evidence = {
    ticket,
    id: 'A01',
    expected: '通过',
    actual: '失败样例',
    baseline: '1',
    environment: '离线',
    versions: {},
    evidence: '复现',
    owner: '甲',
  }
  await x.apply('accept', { ...evidence, result: '失败' })
  await finish('frontend', 'implement')
  await assert.rejects(() => finish('verify', 'verify'), /基线/)
  await x.apply('link', { ticket, key: 'code', value: '2' })
  await assert.rejects(() => finish('verify', 'verify'), /joint/)
  await finish('joint', 'refresh')
  await finish('verify', 'verify')
  await x.apply('accept', {
    ...evidence,
    versions: { code: '2' },
    actual: '通过',
    baseline: '2',
    result: '已验收',
    coverage: 'fullstack',
  })
  assert.deepEqual(
    x.calls('orchestration send').map((c) => flag(c, '--to')),
    ['dispatch:dispatch-4', 'dispatch:dispatch-5', 'dispatch:dispatch-6'],
  )
  assert.equal(x.calls('orchestration run-create').length, 1)
  assert.ok(x.calls('orchestration worker-start').every((c) => flag(c, '--worktree') === i.selector))
  x.restart()
  const after = (await x.initialize({ tasks, links })).state
  assert.equal(after.assignments.length, 9)
  assert.equal(status(after, after.ledger.tickets[0]), '已验收')
  assert.equal(x.chats.length, 3)
  x.rows[1].path = x.home
  await assert.rejects(() => x.apply('dispatch', { ticket, stage: 'analysis', follow: true }))
  assert.equal(x.calls('orchestration send').length, 3)
})

test('RC3 同名不接管，旧版本显式绑定，禁止替换、改名、跨项目与跨版本选错', async (t) => {
  const x = await fixture(t)
  const first = x.put('R1')
  const second = x.put('R1')
  await assert.rejects(() => x.initialize(), /同名/)
  const choices = (await x.apply('versions', { project: x.args.project })).data as Args[]
  assert.deepEqual(
    choices.map((w) => w.id),
    [first.id, second.id],
  )
  const existing = { mode: 'existing', workspace: second.id, createManagers: false }
  const i = (await x.initialize(existing)).state.iterations[0]
  assert.equal(i.workspace, second.id)
  await assert.rejects(() => x.initialize({ ...existing, workspace: first.id }))
  await assert.rejects(() => x.initialize({ ...existing, version: 'R2' }))
  await assert.rejects(() => x.initialize({ iteration: i.id, version: 'R2' }))
  await assert.rejects(() => x.apply('bind', { iteration: i.id, workspace: first.id }))
  await assert.rejects(() => x.apply('renameWorkspace', { iteration: i.id }))
  await assert.rejects(() => x.apply('edit', { project: x.args.project, fields: { root: x.home } }))
  x.rows[1].displayName = '外部改名'
  await assert.rejects(() => x.initialize())
  assert.equal(x.calls('worktree create').length + x.chats.length, 0)
})

test('RC3 Git、远端、类型不明、截断、目录替身、重复 ID 均不发起创建', async (t) => {
  const x = await fixture(t)
  for (const shown of [
    { kind: 'git' },
    { kind: undefined },
    { id: 1234 },
    { id: 'another' },
    { path: x.home },
    { hostId: 'ssh:demo' },
    { environment: 'remote' },
    { host: { kind: 'ssh' } },
    { sshConnectionId: 'remote' },
  ]) {
    x.options.shown = shown
    await assert.rejects(() => x.initialize(), JSON.stringify(shown))
  }
  x.options.shown = {}
  for (const list of [
    { truncated: true },
    { nextCursor: 'more' },
    { hasMore: true },
    { totalCount: 4 },
    { scope: { notCovered: ['local'] } },
    { repoId: 'wrong' },
    { worktrees: null },
  ]) {
    x.options.list = list
    await assert.rejects(() => x.initialize(), JSON.stringify(list))
  }
  x.options.list = {}
  const w = x.put('历史')
  x.rows.push(w)
  await assert.rejects(() => x.initialize())
  x.rows.length = 0
  const original = { ...x.inv.projects[0] }
  for (const changes of [
    { kind: 'git' },
    { kind: undefined },
    { hostId: null },
    { hostId: 'runtime:remote' },
    { path: x.home },
    { id: 'new' },
  ]) {
    x.inv.projects[0] = { ...original, ...changes }
    await assert.rejects(() => x.initialize(), JSON.stringify(changes))
  }
  x.inv.projects[0] = original
  x.inv.truncated = true
  await assert.rejects(() => x.initialize())
  x.inv.truncated = false
  x.inv.projects.push({ ...original, id: 'another' })
  await assert.rejects(() => x.initialize())
  x.inv.projects.pop()
  const alias = join(x.home, '目录别名')
  await symlink(x.root, alias)
  x.inv.projects.push({ ...original, id: 'another', path: alias })
  await assert.rejects(() => x.initialize(), /别名/)
  x.inv.projects.pop()
  await writeFile(join(x.root, '.git'), 'gitdir: ./other')
  await assert.rejects(() => x.initialize(), /Git/)
  const y = await fixture(t)
  const other = join(y.home, '替换目录')
  await mkdir(other)
  await rm(y.root, { recursive: true })
  await symlink(other, y.root)
  await assert.rejects(() => y.initialize())
  for (const f of [x, y]) {
    assert.equal(f.calls('worktree create').length + f.calls('repo add').length + f.chats.length, 0)
    assert.equal((await f.read()).iterations.length, 0)
  }
})

test('RC3 预览只读，跨入口、过时修订、目标变化及并发确认不能二次创建', async (t) => {
  const x = await fixture(t)
  await x.apply('bridge', { enabled: true })
  const a = x.newCore(),
    b = x.newCore()
  const cmd = { op: 'initialize', revision: (await x.read()).revision, args: x.args }
  const p = await a.request(cmd)
  assert.ok(p.confirm && p.preview?.includes('共享工作区') && !p.preview.includes(x.root))
  assert.ok((await a.request({ ...cmd, confirm: p.confirm }, 'mcp')).error)
  x.put('后来加入')
  assert.ok((await a.request({ ...cmd, confirm: p.confirm })).error)
  assert.equal(x.calls('worktree create').length, 0)
  const panel = await a.request(cmd)
  const mcp = await b.request(cmd, 'mcp')
  const results = await Promise.all([
    a.request({ ...cmd, confirm: panel.confirm }),
    b.request({ ...cmd, confirm: mcp.confirm }, 'mcp'),
  ])
  assert.equal(results.filter((r) => !!r.error).length, 1)
  assert.equal(x.calls('worktree create').length, 1)
  assert.equal(x.chats.length, 1)
  assert.ok((await a.request({ ...cmd, confirm: panel.confirm })).error)
})

test('RC3 结果未知时只按原请求回放，过期也不降级为新建', async (t) => {
  const x = await fixture(t)
  x.options.lost = 'reply'
  await assert.rejects(() => x.initialize())
  x.restart()
  const pending = (await x.read()).pending[0]
  assert.equal(pending.shared?.requestId, 'req-demo')
  await assert.rejects(() => x.initialize(), /未知/)
  await assert.rejects(() => x.initialize({ version: 'R2', replay: true }))
  await assert.rejects(() => x.initialize({ mode: 'existing', workspace: x.rows[0].id }))
  x.options.lost = 'expired'
  await assert.rejects(() => x.initialize({ replay: true }))
  assert.equal(x.chats.length, 0)
  x.options.lost = ''
  const { state } = await x.initialize({ replay: true })
  assert.equal(state.iterations[0].workspace, x.rows[0].id)
  assert.equal(state.pending.length, 0)
  assert.equal(x.rows.length, 1)
  assert.equal(x.chats.length, 1)
  assert.deepEqual(
    x.calls('worktree create').map((c) => c.includes('--retry-request')),
    [false, true, true],
  )
  await assert.rejects(() => x.initialize({ replay: true }))
})

test('RC3 无请求号时须人工核对新增 ID，禁止用旧 ID 或空结果强行解锁', async (t) => {
  const x = await fixture(t)
  const old = x.put('旧版')
  x.options.lost = 'unknown'
  await assert.rejects(() => x.initialize())
  x.restart()
  await assert.rejects(() => x.initialize({ replay: true }))
  const args = {
    key: (await x.read()).pending[0].key,
    verified: true,
    reason: '原生创建时间与 ID 已独立核实',
  }
  await assert.rejects(() => x.apply('recover', args))
  await assert.rejects(() => x.apply('recover', { ...args, workspace: old.id }))
  await assert.rejects(() => x.apply('recover', { ...args, absent: true }))
  await x.apply('bridge', { enabled: true })
  await assert.rejects(() => x.apply('recover', { ...args, workspace: x.rows[1].id }, 'mcp'))
  const { state } = await x.apply('recover', { ...args, workspace: x.rows[1].id })
  assert.equal(state.iterations[0].workspace, x.rows[1].id)
  assert.equal(x.chats.length, 0)
  await x.initialize()
  assert.equal(x.chats.length, 1)
  assert.equal(x.calls('worktree create').length, 1)
})

test('RC3 回执已落盘但回查截断，重启先核对原 ID 再交接', async (t) => {
  const x = await fixture(t)
  x.options.corruptPost = true
  await assert.rejects(() => x.initialize())
  const { pending } = await x.read()
  assert.equal(pending[0].shared?.receiptId, x.rows[0].id)
  x.restart()
  await assert.rejects(() => x.initialize())
  assert.equal(x.chats.length, 0)
  x.options.list = {}
  await x.apply('recover', {
    key: pending[0].key,
    verified: true,
    workspace: x.rows[0].id,
    reason: '核实回执',
  })
  await x.initialize()
  assert.equal(x.calls('worktree create').length, 1)
  assert.equal(x.chats.length, 1)
})

test('RC3 错误归属、返回旧 ID、意外分支、主工作区、父级、重名竞态都阻止交接', async (t) => {
  for (const receipt of [
    { repoId: 'other' },
    { id: 'wrong' },
    { path: '/wrong' },
    { branch: 'main' },
    { isMainWorktree: true },
    { parentWorktreeId: 'other' },
    { displayName: '别的版本' },
    { hostId: 'ssh:remote' },
    { id: 'old' },
    {},
  ]) {
    const x = await fixture(t)
    if (receipt.id === 'old') receipt.id = x.put('旧版').id
    if (!Object.keys(receipt).length) x.options.conflict = true
    x.options.receipt = receipt
    await assert.rejects(() => x.initialize(), JSON.stringify(receipt))
    assert.ok((await x.read()).pending[0].shared)
    await assert.rejects(() => x.initialize())
    assert.equal(x.calls('worktree create').length, 1)
    assert.equal(x.chats.length, 0)
  }
})

test('RC3 写前日志或写后存储失败不重复，错误会话位置不改名不投递', async (t) => {
  for (const step of ['pending', 'receipt', 'workspace', 'manager']) {
    const x = await fixture(t)
    if (step === 'manager') x.options.invalidChat = true
    else x.options.failAt = step
    await assert.rejects(() => x.initialize())
    x.restart()
    if (step === 'pending') assert.equal(x.calls('worktree create').length, 0)
    else {
      await assert.rejects(() => x.initialize())
      assert.equal(x.calls('worktree create').length, 1)
      assert.ok((await x.read()).pending.length)
    }
    assert.equal(x.calls('chat rename').length + x.calls('agent send').length, 0)
  }
})

test('RC3 默认执行器在 execFile 边界验证匿名原始 JSON、精确参数和恢复请求号', async (t) => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'sk-cli-')))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const name = '发布 R01'
  const receipt = {
    id: repoId + '::' + dir + '::workspace:' + randomUUID(),
    displayName: name,
    path: dir,
    branch: '',
    isMainWorktree: false,
    parentWorktreeId: null,
  }
  const intent: SharedIntent = { iteration: 'i', version: 'R01', repoId, root: dir, name, before: [] }
  const calls: string[][] = []
  let lost = true
  t.mock.method(
    childProcess,
    'execFile',
    (_bin: string, args: string[], opts: Args, finish: (error: Error | null, stdout: string) => void) => {
      calls.push(args)
      assert.equal(opts.shell, false)
      assert.equal(flag(args, '--environment'), 'local')
      assert.equal(flag(args, '--repo'), 'id:' + repoId)
      const result =
        args[1] === 'show'
          ? { repo: { id: repoId, path: dir, kind: 'folder' } }
          : args[1] === 'list'
            ? { worktrees: lost ? [] : [receipt], truncated: false, totalCount: lost ? 0 : 1 }
            : { worktree: receipt }
      if (args[1] === 'create' && lost) {
        lost = false
        finish(
          Error('模拟丢失'),
          JSON.stringify({
            ok: false,
            error: { code: 'runtime_timeout', data: { requestId: 'req-original' } },
          }),
        )
      } else finish(null, JSON.stringify({ ok: true, result }))
      return {}
    },
  )
  const native = new Native()
  await assert.rejects(() => native.folders.issue(intent))
  assert.equal(intent.requestId, 'req-original')
  assert.equal(await native.folders.issue(intent), receipt.id)
  const expected = [
    'worktree',
    'create',
    '--environment',
    'local',
    '--repo',
    'id:' + repoId,
    '--name',
    name,
    '--no-parent',
    '--setup',
    'skip',
  ]
  assert.deepEqual(
    calls.filter((c) => c[1] === 'create'),
    [
      [...expected, '--json'],
      [...expected, '--retry-request', 'req-original', '--json'],
    ],
  )
  assert.deepEqual(
    calls.map((c) => c[1]),
    ['show', 'list', 'show', 'create', 'show', 'list', 'show', 'create'],
  )
})

test('RC3 早期共享意图按原迭代补全版本，同名旧工作区不能绑定其他版本', async (t) => {
  const x = await fixture(t)
  const old = x.put('原始')
  await assert.rejects(() => x.initialize({ mode: 'existing', workspace: old.id }), /名称与目标版本/)
  x.options.lost = 'unknown'
  await assert.rejects(() => x.initialize())
  const s = await x.read()
  const load = () => migrate({ schema: 2, state: s, checksum: hash(s) })
  const shared = s.pending[0].shared!
  shared.version = 'R999'
  assert.throws(load, /原始目标/)
  delete (shared as Partial<SharedIntent>).version
  const recovered = load()
  assert.equal(recovered.pending[0].shared?.version, 'R1')
  assert.equal(recovered.pending[0].shared?.iteration, s.iterations[0].id)
  assert.equal(x.calls('worktree create').length, 1)
})

test('RC3 旧会话回执和错位的总管不改名、不发送、不接管', async (t) => {
  const x = await fixture(t)
  const w = x.put('R1')
  x.chats.push({
    kind: 'chat',
    sessionId: 'old',
    orcaSessionId: 'orca_session_id:old',
    title: '原总管',
    state: 'done',
    worktreeId: w.id,
  })
  const args = { mode: 'existing', workspace: w.id }
  x.options.reuseChat = true
  await assert.rejects(() => x.initialize(args), /已存在的会话/)
  assert.equal(x.calls('chat rename').length + x.calls('agent send').length, 0)
  assert.equal(x.chats[0].title, '原总管')
  const y = await fixture(t)
  const i = (await y.initialize({ tasks })).state.iterations[0]
  y.chats[1].worktreeId = 'unexpected'
  const previous = y.calls('agent send').length
  await assert.rejects(() => y.initialize({ links, tasks }))
  await assert.rejects(() => y.apply('dispatch', { ticket: 'REQ-1', stage: 'analysis' }))
  assert.equal((await y.read()).iterations[0].workspace, i.workspace)
  assert.equal(y.calls('agent send').length, previous)
  assert.equal(y.calls('orchestration run-create').length, 0)
})

test('RC3 模板冲突、未授权回放与危险名称零创建，原项目的 folder 入口兼容共享版本', async (t) => {
  const x = await fixture(t)
  for (const version of ['--setup', '../bad', 'R1\nR2', 'R1/../R2'])
    await assert.rejects(() => x.initialize({ version }))
  await assert.rejects(() => x.initialize({ replay: true }))
  await assert.rejects(() => x.initialize({ dedicated: true }))
  await assert.rejects(() => x.apply('initialize', { version: 'R1', mode: 'shared' }))
  assert.equal(x.calls('worktree create').length, 0)
  await x.apply('config', { fields: { 'name.workspace': '固定名称' } })
  const { state } = await x.initialize({ mode: 'folder', createManagers: false })
  assert.equal(state.iterations[0].workspace, x.rows[0].id)
  await assert.rejects(() => x.initialize({ version: 'R2' }), /同名/)
  assert.equal(x.calls('worktree create').length, 1)
  assert.equal(x.calls('repo add').length, 0)
  assert.equal(x.chats.length, 0)
})

test('RC3 已有总管时省略交接模式仅登记链接，不触发原生动作', async (t) => {
  const x = await fixture(t)
  const original = await x.initialize()
  const count = x.events.length
  const { state } = await x.apply('initialize', { project: x.args.project, version: 'R1', links })
  assert.equal(state.iterations[0].workspace, original.state.iterations[0].workspace)
  assert.equal(state.iterations[0].links?.[0].url, links[0].url)
  assert.equal(x.events.length, count)
})

function registeredRow(root: string, main = true) {
  const git = { path: root, head: '', branch: '', isBare: false, isMainWorktree: main }
  return {
    ...git,
    id: repoId + '::' + root + (main ? '' : '::workspace:' + randomUUID()),
    repoId,
    projectId: 'repo:' + repoId,
    projectHostSetupId: repoId,
    hostId: 'local',
    instanceId: randomUUID(),
    displayName: main ? '示例 总目录' : 'R1',
    parentWorktreeId: null,
    git,
  }
}

test('RC4 实测形状的主项、版本、项目别名和 hostScope 按注册 ID 交叉核验', async (t) => {
  const x = await fixture(t)
  const main = registeredRow(x.root)
  x.rows.push(main)
  x.inv.projects[0].id = 'repo:' + repoId
  x.inv.workspaces.push({
    id: main.id,
    kind: 'worktree',
    name: main.displayName,
    path: x.root,
    projectId: main.projectId,
    hostId: 'local',
  })
  x.options.list = { hostScope: { hostIds: ['local'], omittedHostIds: [] } }
  x.options.receipt = registeredRow(x.root, false)
  delete x.options.receipt.id
  const { state } = await x.initialize()
  const i = state.iterations[0]
  assert.equal(i.workspace, x.rows[1].id)
  assert.equal(i.shared?.repoId, repoId)
  assert.notEqual(i.workspace, main.instanceId)
  Object.assign(x.rows[1], x.options.receipt)
  await x.apply('project', { path: x.root, workspace: main.id, orcaProject: main.projectId })
  await x.initialize()
  assert.equal(x.calls('worktree create').length, 1)
  assert.equal(x.chats.length, 1)
})

test('RC4 拒绝错误项目别名、设置 ID、嵌套 Git、主机截断及混合归属', async (t) => {
  const x = await fixture(t)
  const main = registeredRow(x.root)
  x.rows.push(main)
  for (const bad of [
    { repoId: main.instanceId },
    { projectId: 'repo:' + main.instanceId },
    { projectId: 'repo:repo:' + repoId },
    { projectHostSetupId: main.instanceId },
    { hostId: 'ssh:test' },
    { head: 'abc' },
    { parentWorktreeId: 'unexpected' },
    { git: { ...main.git, path: x.home } },
    { git: { ...main.git, branch: 'main' } },
    { git: { ...main.git, isMainWorktree: false } },
    { git: { ...main.git, head: 'abc' } },
    { git: { ...main.git, isBare: true } },
  ]) {
    x.rows[0] = { ...main, ...bad }
    await assert.rejects(() => x.initialize(), JSON.stringify(bad))
  }
  x.rows[0] = main
  for (const scope of [
    { hostIds: ['local'], omittedHostIds: ['local'] },
    { hostIds: ['ssh:elsewhere'], omittedHostIds: [] },
    { hostIds: ['local', 'ssh:elsewhere'], omittedHostIds: [] },
    { hostIds: ['local'], omittedHostIds: null },
  ]) {
    x.options.list = { hostScope: scope }
    await assert.rejects(() => x.initialize(), JSON.stringify(scope))
  }
  assert.equal(x.calls('worktree create').length, 0)
})

test('RC4 RC3 注册成功后原版本待核对，已有独立他版时须逐项确认才能解除占位', async (t) => {
  const x = await fixture(t)
  const main = registeredRow(x.root)
  x.rows.push(main)
  const { state } = await x.initialize({ mode: 'record', links })
  const i = state.iterations[0]
  const key = 'shared/' + i.id
  state.pending.push({
    key,
    action: '创建共享版本工作区',
    detail: '原项目',
    shared: {
      iteration: i.id,
      version: i.version,
      name: i.version,
      repoId,
      root: x.root,
      before: [main.id],
    },
  })
  await x.newCore().repo.save(state, 'pending', key, 'RC3 已注册')
  x.restart()
  const other = registeredRow(x.root, false)
  other.displayName = 'R2'
  x.rows.push(other)
  const recover = { key, verified: true, absent: true, reason: '已独立核对未创建，另一版本已有单独凭据' }
  await assert.rejects(() => x.apply('recover', recover))
  await assert.rejects(() => x.apply('recover', { ...recover, otherWorkspaces: [main.id] }))
  await x.apply('recover', { ...recover, otherWorkspaces: [other.id] })
  const done = (await x.initialize()).state
  assert.equal(done.iterations[0].id, i.id)
  assert.equal(done.iterations[0].links?.[0].url, links[0].url)
  assert.equal(done.iterations[0].workspace, x.rows[2].id)
  assert.equal(x.calls('repo add').length, 0)
  assert.equal(x.calls('worktree create').length, 1)
  assert.equal(x.chats.length, 1)
})

test('RC4 代建 Run 被明确拒绝后不换身份，用户确认总管本人派工，跨入口重开只回读一次', async (t) => {
  const x = await fixture(t)
  await x.apply('bridge', { enabled: true })
  await x.initialize({ tasks })
  x.options.fenced = true
  const args = { ticket: 'REQ-1', stage: 'analysis' }
  const before = x.calls('agent send').length
  await assert.rejects(() => x.apply('dispatch', args), /交由需求总管派工/)
  assert.equal(x.calls('agent send').length, before)
  assert.equal((await x.read()).pending.length, 0)
  const sent = await x.apply('dispatch', { ...args, viaManager: true }, 'mcp')
  const pending = sent.state.pending[0]
  assert.equal(pending.job?.ticket, 'REQ-1')
  assert.equal(sent.state.assignments.length, 0)
  assert.equal(x.options.sentTo, sent.state.management['REQ-1'].manager)
  await x.legacy()
  await assert.rejects(() =>
    x.apply('recover', { key: pending.key, absent: true, verified: true, reason: '不能直接解除已投递操作' }),
  )
  x.restart()
  await assert.rejects(() => x.apply('dispatch', args), /禁止重复/)
  await assert.rejects(() => x.apply('dispatch', { ...args, viaManager: true }), '重复提交')
  x.options.scopeMismatch = true
  await assert.rejects(() => x.apply('collect', args))
  x.options.scopeMismatch = false
  const spec = x.options.taskSpec
  x.options.taskSpec += '被修改'
  await assert.rejects(() => x.apply('collect', args))
  x.options.taskSpec = spec
  const done = (await x.apply('collect', args)).state
  assert.equal(done.assignments[0].receipt.state, 'done')
  assert.equal(done.assignments[0].receipt.retained, true)
  assert.equal(done.management['REQ-1'].run, 'run_demo')
  assert.equal(done.pending.length, 0)
  await assert.rejects(() => x.apply('collect', args))
  assert.equal(x.calls('orchestration run-create').length, 1)
  assert.equal(x.calls('orchestration worker-start').length, 0)
  assert.equal(x.calls('agent send').length, before + 1)
})

test('RC4 空目录注册已成功、主项回查失败时保留原项目、资料并原地继续', async (t) => {
  const x = await fixture(t, false)
  const main = registeredRow(x.root)
  x.rows.push({ ...main, projectId: 'repo:unrelated' })
  await assert.rejects(() => x.initialize({ links }))
  const saved = await x.read()
  assert.equal(saved.projects[0].orcaProject, repoId)
  assert.equal(saved.iterations[0].workspace, '')
  assert.equal(saved.iterations[0].links?.[0].url, links[0].url)
  assert.equal(x.calls('worktree create').length, 0)
  x.rows[0] = main
  x.restart()
  const recovered = (await x.initialize()).state
  assert.equal(recovered.iterations[0].id, saved.iterations[0].id)
  assert.equal(recovered.iterations[0].links?.[0].url, links[0].url)
  assert.equal(x.calls('repo add').length, 1)
  assert.equal(x.calls('worktree create').length, 1)
  assert.equal(x.chats.length, 1)
})
