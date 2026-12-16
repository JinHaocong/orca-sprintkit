import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, realpath, mkdir, writeFile, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Core } from '../plugin/src/core.ts'
import { Native } from '../plugin/src/native.ts'
import type { Inventory } from '../plugin/src/projects.ts'
import type { Args } from '../plugin/src/domain.ts'
import { iterationFacts, status } from '../plugin/src/activity.ts'
import { context } from '../plugin/src/state.ts'
import { handoffLinks } from '../plugin/src/links.ts'
import { planManagerBatch } from '../plugin/src/initialize.ts'

const original =
  'https://example.invalid/tasks?owner=000234&n=99999999999999999999999&filter=%2F%2Ba&x=1&x=2#section-004'
const resources = [
  { kind: 'galaxia', url: original },
  { kind: 'yuque', url: 'http://example.invalid/boards?item=12000000000000999#Q' },
  { kind: 'assignment', name: '分工', url: original + 'a' },
]
const tasks = {
  source: 'manual',
  pages: [
    {
      page: 1,
      totalPages: 1,
      items: [
        {
          externalId: 'A01',
          owner: '成员甲',
          title: '搜索 UI',
          scope: 'frontend',
          requirementId: 'S01',
          requirementTitle: '搜索',
          links: [{ kind: 'prd', url: original + 'prd' }],
        },
        {
          externalId: 'A02',
          owner: '成员甲',
          title: '搜索接口',
          scope: 'backend',
          requirementId: 'S01',
          requirementTitle: '搜索',
        },
        {
          externalId: 'B01',
          owner: '成员乙',
          title: '搜索',
          scope: 'frontend',
          requirementId: 'S02',
          separate: true,
        },
      ],
    },
  ],
}
async function fixture(t: TestContext) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'rc2-')))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = new Map<string, unknown>()
  const storage = {
    get: async (k: string) => structuredClone(store.get(k)),
    set: async (k: string, v: unknown) => store.set(k, structuredClone(v)),
  }
  const inventory: Inventory = { workspaces: [], projects: [], truncated: false }
  const controls = {
    publish: true,
    badLaunch: 0,
    badRename: '',
    issued: 0,
    mcp: { registered: true, enabled: false, ready: false },
  }
  const host = {
    inventory: async () => structuredClone(inventory),
    open: async (id: string) => id,
    notify: async () => {},
    mcpStatus: async () => ({ ...controls.mcp }),
  }
  const calls: string[][] = []
  const sessions: {
    sessionId: string
    kind: string
    title: string
    orcaSessionId: string
    workspaceId: string
    state: string
  }[] = []
  let workers = 0,
    runs = 0
  const receipts = new Map<string, Args>()
  const native = new Native(async (args) => {
    calls.push(args)
    const flag = (name: string) => args[args.indexOf(name) + 1]
    const name = args.slice(0, 2).join(' ')
    if (name === 'repo add') {
      assert.equal(flag('--kind'), 'folder')
      const path = flag('--path'),
        id = 'proj' + inventory.projects.length
      const row = { path, id, kind: 'folder', name: path.split('/').at(-1)!, hostId: 'local' }
      inventory.projects.push(row)
      if (controls.publish) inventory.workspaces.push({ ...row, id: 'folder:' + id, projectId: id })
      return { repo: row }
    }
    if (name === 'agent list') return { agents: sessions.filter((x) => x.workspaceId === flag('--worktree')) }
    if (name === 'agent installed') return { agents: [{ id: 'codex', default: true }] }
    if (name === 'agent models') return { models: [{ id: 'sample-model', efforts: ['high', 'xhigh'] }] }
    if (name === 'skills installed') return { skills: [{ name: 'code-review' }] }
    if (name === 'agent launch') {
      const sessionId = 'chat' + ++controls.issued
      const session = {
        sessionId,
        orcaSessionId: 'orca_session_id:' + sessionId,
        title: '未命名',
        state: 'done',
        kind: 'chat',
        workspaceId: flag('--worktree'),
      }
      sessions.push(session)
      if (controls.badLaunch === controls.issued) throw Error('投递中断')
      return {
        outcome: { kind: 'structured', handle: session.orcaSessionId, sessionId },
        prompt: { outcome: 'journaled' },
      }
    }
    if (name === 'chat rename') {
      if (controls.badRename === flag('--session')) throw Error('改名未确认')
      sessions.find((x) => x.sessionId === flag('--session'))!.title = flag('--name')
      return { renamed: true }
    }
    if (name === 'agent show') return { agents: sessions.filter((x) => x.orcaSessionId === args[2]) }
    if (name === 'agent send') return { requestId: 'receipt-' + calls.length, accepted: true }
    if (name === 'orchestration run-create') return { runId: 'run-' + ++runs }
    if (['orchestration worker-start', 'orchestration send'].includes(name)) {
      ++workers
      const out = {
        dispatchId: 'd' + workers,
        taskId: 't' + workers,
        runId: flag('--run'),
        state: 'ready',
        keepOpen: true,
      }
      receipts.set(out.dispatchId, out)
      return out
    }
    if (name === 'orchestration worker-show') return { ...receipts.get(flag('--dispatch')), state: 'done' }
    throw Error('意外调用 ' + name)
  })
  let core = new Core(storage, host, native)
  const apply = async (op: string, args: Args = {}, origin = 'panel') => {
    const start = await core.repo.load()
    const input = { op, args, revision: start.revision }
    const preview = await core.request(input, origin)
    assert.ok(!preview.error, op + ' 预览 ' + preview.error)
    if (!preview.confirm) return preview
    const result = await core.request({ ...input, confirm: preview.confirm }, origin)
    assert.ok(!result.error, op + ' 确认 ' + result.error)
    return result
  }
  await apply('project', { path: dir, name: '示例伞仓' })
  const initial = await core.repo.load()
  return {
    apply,
    dir,
    inventory,
    sessions,
    controls,
    calls,
    id: initial.selected,
    read: () => core.repo.load(),
    batch: async (args: Args) => {
      const state = await core.repo.load()
      return planManagerBatch(state, state.iterations[0], args, {
        repo: core.repo,
        native,
        inventory: host.inventory,
      })
    },
    request: (cmd: Parameters<Core['request']>[0]) => core.request(cmd),
    tick: () => core.schedule(new Date(2026, 11, 18, 19)),
    restart: () => {
      core = new Core(storage, host, native)
    },
  }
}

test('RC2 仅凭版本与原始链接登记，重开、修改、多条资料与无账号零调用', async (t) => {
  const x = await fixture(t)
  const request = { project: x.id, version: 'R-demo', links: resources }
  const one = await x.apply('initialize', request)
  x.restart()
  await x.apply('initialize', request)
  const s = await x.read()
  assert.equal(s.iterations.length, 1)
  assert.equal(s.iterations[0].links?.length, 3)
  assert.equal(s.iterations[0].links?.[0].url, original)
  assert.equal(s.ledger.tickets.length, 0)
  assert.equal(one.state.current, s.current)
  const id = s.iterations[0].links![0].id
  await x.apply('bridge', { enabled: true })
  const next = await x.apply(
    'references',
    {
      iteration: s.current,
      items: [
        { id, url: original + '-new' },
        { kind: 'document', name: '技术说明', url: original + '-doc' },
      ],
    },
    'mcp',
  )
  assert.equal(next.state.iterations[0].links![0].url, original + '-new')
  assert.equal(next.state.iterations[0].links![0].read, false)
  assert.deepEqual(x.calls, [])
  for (const url of [
    'file:///etc/example',
    'https://user:pass@example.invalid',
    'javascript:noop',
    'data:text/plain,hello',
  ])
    await assert.rejects(() => x.apply('references', { items: [{ url }] }))
  assert.ok(!JSON.stringify((await x.apply('export')).data).includes('example.invalid'))
})

test('RC2 完整故事：独立版本目录、总管交接、分组、按需派工、失败复验、重开和再初始化', async (t) => {
  const x = await fixture(t)
  const args = {
    project: x.id,
    version: 'test1.2.3',
    mode: 'folder',
    dedicated: true,
    links: resources,
    tasks,
  }
  await x.apply('bridge', { enabled: true })
  await x.apply('config', {
    level: 'project',
    project: x.id,
    fields: {
      'name.bot': '示例管家',
      'bot.handoff': '只交接本版',
      'name.workspace': '发布-{version}',
      daily: true,
    },
  })
  const boot = await x.apply('initialize', args, 'mcp')
  const s = boot.state,
    i = s.iterations[0],
    ticket = s.ledger.tickets[0].id
  assert.equal(x.inventory.projects.length, 2)
  assert.equal(i.workspace, 'folder:proj1')
  assert.equal(i.versionPath, join(x.dir, '发布-test1.2.3'))
  assert.equal(s.ledger.tickets.length, 2)
  assert.deepEqual(s.ledger.tickets[0].members, ['A01', 'A02'])
  assert.equal(s.ledger.tickets[0].scope, 'fullstack')
  assert.equal(x.sessions.length, 3)
  assert.equal(new Set(x.sessions.map((x) => x.title)).size, 3)
  assert.equal(s.assignments.length, 0)
  const prompts = x.calls.filter((c) => c[1] === 'launch').map((c) => c[c.indexOf('--prompt') + 1])
  assert.match(prompts[0], /只交接本版/)
  assert.ok(!prompts[1].includes(original + 'prd'))
  assert.equal(s.ledger.tickets[0].links?.[0].url, original + 'prd')
  assert.ok(!prompts[2].includes(original + 'prd'))
  const count = () =>
    x.calls.filter((c) => ['add', 'send', 'launch', 'run-create', 'worker-start'].includes(c[1])).length
  const before = count()
  x.restart()
  await x.apply('initialize', args)
  assert.equal(count(), before)
  const link = await x.apply('references', {
    ticket,
    items: [{ kind: 'contract', name: '接口契约', url: original + 'contract' }],
  })
  assert.equal(link.state.ledger.tickets[0].links?.length, 2)
  assert.equal(x.calls.filter((c) => c[0] === 'agent' && c[1] === 'send').length, 2)
  const finish = async (stage: string, route?: string) => {
    const dispatched = await x.apply('dispatch', {
      ticket,
      stage,
      ...(route === 'refresh' ? { follow: true } : route ? { follow: true, criterion: 'A03', route } : {}),
    })
    const job = dispatched.state.assignments.at(-1)!
    assert.equal(job.manager, s.management[ticket].manager)
    assert.equal(job.workspace, i.workspace)
    await x.apply('check', { ticket, job: job.id, result: '样例执行证据' })
  }
  for (const step of ['analysis', 'risk', 'backend', 'frontend', 'joint', 'verify']) await finish(step)
  const first = x.calls.find((c) => c[1] === 'worker-start')!
  assert.ok(first.includes('--keep-open'))
  assert.match(first[first.indexOf('--spec') + 1], /接口契约/)
  assert.ok(!first[first.indexOf('--spec') + 1].includes(original))
  const evidence = {
    ticket,
    id: 'A03',
    expected: '重置',
    actual: '失败复现',
    owner: '验收甲',
    evidence: 'E03',
    baseline: 'B1',
    environment: '隔离环境',
    versions: { ...(await x.read()).ledger.tickets[0].inputs },
  }
  await x.apply('accept', { ...evidence, result: '失败' })
  await finish('frontend', 'implement')
  await x.apply('link', { ticket, key: 'code', value: 'B2' })
  await assert.rejects(() => finish('verify', 'verify'), /joint/)
  await finish('joint', 'refresh')
  await finish('verify', 'verify')
  await x.apply('accept', {
    ...evidence,
    baseline: 'B2',
    actual: '已复验',
    versions: { ...evidence.versions, code: 'B2' },
    result: '已验收',
    coverage: 'fullstack',
  })
  assert.deepEqual(
    x.calls.filter((c) => c[0] === 'orchestration' && c[1] === 'send').map((c) => c[c.indexOf('--to') + 1]),
    ['dispatch:d4', 'dispatch:d5', 'dispatch:d6'],
  )
  const done = await x.tick()
  assert.equal(x.calls.filter((c) => c[1] === 'run-create').length, 1)
  assert.equal(status(done, done.ledger.tickets[0]), '已验收')
  assert.match(iterationFacts(done, i.id).progress, /已验收 1/)
  assert.equal(done.reports.at(-1)?.kind, 'iteration')
  x.restart()
  const previous = await x.read()
  assert.deepEqual(previous.assignments, done.assignments)
  assert.equal(previous.iterations[0].manager, i.manager)
  assert.equal(
    x.calls.some((c) => c[0] === 'worktree' || c.includes('new-child') || c.includes('new-top-level')),
    false,
  )
})
test('RC2 注册与版本绑定是两步，列表缺失时等待，歧义和 Git 路径拒绝自动创建', async (t) => {
  const x = await fixture(t)
  x.controls.publish = false
  const args = { project: x.id, version: 'R12', mode: 'folder' }
  const result = await x.apply('initialize', args)
  assert.match(String(result.data), /工作区/)
  assert.equal(x.sessions.length, 0)
  assert.equal(result.state.iterations[0].workspace, '')
  const folder = x.inventory.projects[0]
  for (const id of ['folder:first', 'folder:other'])
    x.inventory.workspaces.push({ ...folder, kind: 'folder', id, projectId: folder.id })
  await assert.rejects(() => x.apply('initialize', args), /不唯一/)
  const resumed = await x.apply('initialize', { ...args, workspace: 'folder:other' })
  assert.equal(resumed.state.iterations[0].workspace, 'folder:other')
  assert.equal(x.inventory.projects.length, 1)
  const repo = join(x.dir, 'repo')
  await mkdir(join(repo, '.git/objects'), { recursive: true })
  await mkdir(join(repo, '.git/refs'))
  await writeFile(join(repo, '.git/HEAD'), 'ref: refs/heads/main\n')
  const known = await x.apply('project', { path: repo })
  await assert.rejects(
    () => x.apply('initialize', { project: known.state.selected, version: 'R', mode: 'folder' }),
    /Git/,
  )
  assert.equal(x.inventory.projects.length, 1)
})
test('RC2 部分创建后丢失回执，保留已完成项，核对原 ID 后只补余项', async (t) => {
  const x = await fixture(t)
  x.controls.badLaunch = 2
  const args = { project: x.id, version: 'partial', mode: 'folder', tasks }
  await assert.rejects(() => x.apply('initialize', args))
  const failed = await x.read()
  assert.ok(failed.iterations[0].manager)
  assert.equal(failed.pending.length, 1)
  x.restart()
  await assert.rejects(() => x.apply('initialize', args), /结果未知/)
  assert.equal(x.controls.issued, 2)
  await x.apply('recover', { key: failed.pending[0].key, verified: true, reason: '已核对原会话 ID' })
  const resumed = await x.apply('initialize', { ...args, bindings: { 'REQ-1': x.sessions[1].orcaSessionId } })
  assert.equal(resumed.state.management['REQ-1'].manager, x.sessions[1].orcaSessionId)
  assert.equal(x.controls.issued, 3)
})
test('RC2 资料同址更新只重验有依赖项，旧链接保留首次关联且可编辑', async (t) => {
  const x = await fixture(t)
  await x.apply('initialize', { version: 'R1', tasks })
  const ticket = 'REQ-1'
  const s = await x.read()
  const link = s.ledger.tickets[0].links![0]
  const input = 'ref.' + link.id
  const evidence = {
    ticket,
    expected: '预期',
    actual: '已核验',
    owner: '甲',
    evidence: '记录',
    baseline: 'B1',
    environment: '测试环境',
    result: '已验收',
  }
  await x.apply('accept', {
    ...evidence,
    id: 'A01',
    versions: { [input]: s.ledger.tickets[0].inputs[input] },
  })
  await x.apply('accept', { ...evidence, id: 'A02', versions: {} })
  const changed = await x.apply('references', { ticket, items: [{ id: link.id, updated: true }] })
  assert.deepEqual(
    changed.state.ledger.tickets[0].criteria.map((x) => x.review),
    [true, false],
  )
  await x.apply('link', { ticket, key: 'design', value: original })
  const state = await x.read()
  assert.ok(handoffLinks(state.iterations[0], state.ledger.tickets[0]).some((x) => x.id === 'legacy-design'))
  const edited = await x.apply('references', {
    ticket,
    items: [{ id: 'legacy-design', url: original + 'revision' }],
  })
  assert.equal(edited.state.ledger.tickets[0].links!.at(-1)?.url, original + 'revision')
})

test('RC2 projects.json 仅选中范围、技能来源、批量配置与跨仓唯一契约', async (t) => {
  const x = await fixture(t)
  const path = join(x.dir, 'projects.json')
  const contents = await readFile('examples/projects.json', 'utf8')
  await writeFile(path, contents)
  const root = join(x.dir, 'shop')
  await mkdir(join(root, 'web/.agents/skills/implement'), { recursive: true })
  await writeFile(join(root, 'web/.agents/skills/implement/SKILL.md'), '# implement')
  await mkdir(join(root, 'api'))
  const dirs = (await x.apply('directories', { path: root })).data as { dirs: { name: string }[] }
  assert.deepEqual(dirs.dirs.map((d) => d.name).sort(), ['api', 'web'])
  const info = (await x.apply('manifest', { path })).data as { digest: string }
  const input = { path, digest: info.digest, selected: ['api', 'web'] }
  await writeFile(path, contents + ' ')
  await assert.rejects(() => x.apply('importManifest', input), /清单已变更/)
  await writeFile(path, contents)
  const { state } = await x.apply('importManifest', input)
  const web = state.projects.find((x) => x.sourceKey === 'web')!,
    api = state.projects.find((x) => x.sourceKey === 'api')!
  assert.equal(web.enabled, true)
  assert.equal(web.trusted, false)
  assert.equal(web.mattSetupPending, true)
  assert.equal(web.role, 'frontend')
  assert.equal(api.role, 'backend')
  assert.equal(web.config.workflow, 'Matt')
  assert.equal(web.test, 'npm test')
  assert.equal(web.parent, state.selected)
  assert.equal(
    state.projects.some((x) => x.sourceKey === 'archive'),
    false,
  )
  assert.deepEqual((await x.apply('skillDirectory', { path: web.skillsPath })).data, {
    root: web.skillsPath,
    names: ['implement'],
    source: '已发现本机技能文件，未执行',
  })
  assert.deepEqual((await x.apply('installedSkills')).data, ['code-review'])
  const changed = await x.apply('batch', {
    projects: [web.id, api.id],
    fields: { workflow: 'Standard', mattSetupPending: false, serial: true },
  })
  assert.equal(changed.state.projects.filter((p) => p.serial).length, 2)
  const { state: loaded } = await x.apply('initialize', {
    project: state.selected,
    version: 'R-new',
    file: join(process.cwd(), 'examples/assignments.json'),
  })
  assert.equal(loaded.ledger.tickets.length, 2)
  assert.deepEqual(loaded.management['REQ-1'].targets, { frontend: web.id, backend: api.id })
  assert.equal(loaded.management['REQ-1'].provider, api.id)
  assert.equal(context(loaded, { project: web.id }).values.workflow, 'Standard')
  assert.equal(
    x.calls.some((c) => c.includes('npm test')),
    false,
  )
})
test('RC2 管家开关影响创建和交接，按原生 ID 批量改名，重名拒绝', async (t) => {
  const x = await fixture(t)
  const args = { project: x.id, version: 'R20', mode: 'folder', tasks }
  await x.apply('config', { fields: { 'bot.autoCreate': false } })
  await x.apply('initialize', args)
  assert.equal(x.sessions.length, 0)
  await x.apply('config', { fields: { 'bot.autoCreate': true, 'bot.createRequirements': false } })
  await x.apply('initialize', args)
  assert.equal(x.sessions.length, 1)
  await x.apply('config', { fields: { 'bot.createRequirements': true } })
  const { state } = await x.apply('initialize', args)
  assert.equal(x.sessions.length, 3)
  const ids = x.sessions.map((x) => x.orcaSessionId)
  await x.apply('config', {
    fields: { 'name.manager': '总管 {version}', 'name.frontend': '处理 {id}', 'name.fullstack': '处理 {id}' },
  })
  await x.apply('renameHistory', { iteration: state.current })
  assert.deepEqual(
    x.sessions.map((x) => x.title),
    ['总管 R20', '处理 S01', '处理 S02::frontend'],
  )
  assert.deepEqual(
    x.sessions.map((x) => x.orcaSessionId),
    ids,
  )
  await x.apply('config', { fields: { 'name.frontend': '同名', 'name.fullstack': '同名' } })
  await assert.rejects(() => x.apply('renameHistory', { iteration: state.current }), /冲突/)
  await x.apply('config', { fields: { 'bot.notifyManagers': false } })
  const count = x.calls.length
  await x.apply('references', { iteration: state.current, items: resources })
  assert.equal(x.calls.length, count)
})
test('RC2 已有同名聊天不凭标题认领，显式绑定才交接', async (t) => {
  const x = await fixture(t)
  const args = { project: x.id, version: 'R1', mode: 'folder' }
  x.sessions.push({
    sessionId: 'prior',
    kind: 'chat',
    title: 'R1 迭代总管',
    orcaSessionId: 'orca_session_id:prior',
    workspaceId: 'folder:proj0',
    state: 'done',
  })
  await assert.rejects(() => x.apply('initialize', args), /同名管理会话/)
  assert.equal(x.controls.issued, 0)
  const { state } = await x.apply('initialize', {
    ...args,
    bindings: { iteration: x.sessions[0].orcaSessionId },
  })
  assert.equal(state.iterations[0].manager, x.sessions[0].orcaSessionId)
  assert.equal(x.controls.issued, 0)
})

test('迭代总管创建与复用分别预览 MCP、角色和会话可读性，仍可仅交接摘要', async (t) => {
  const x = await fixture(t)
  const start = await x.read()
  const init = { project: x.id, version: 'R-check', mode: 'folder' }
  const initial = await x.request({ op: 'initialize', args: init, revision: start.revision })
  assert.match(initial.preview!, /本机 MCP 桥接 · 已关闭/)
  assert.equal(x.controls.issued, 0)
  await x.apply('initialize', { ...init, createManagers: false })
  const { current: iteration, revision } = await x.read()
  const cmd = { op: 'manager', args: { iteration }, revision }
  const planned = await x.request(cmd)
  assert.match(planned.preview!, /Orca MCP 服务 · 已注册/)
  assert.match(planned.preview!, /本机 MCP 桥接 · 已关闭/)
  assert.match(planned.preview!, /本版角色读取 · 未授权/)
  assert.match(planned.preview!, /仍可继续交接摘要/)
  assert.equal(x.controls.issued, 0)
  assert.equal((await x.read()).revision, revision)
  const created = await x.request({ ...cmd, confirm: planned.confirm })
  assert.equal(created.error, undefined)
  const original = created.state.iterations[0].manager
  assert.ok(original)
  assert.equal(x.controls.issued, 1)
  await x.apply('bridge', { enabled: true })
  await x.apply('authorizeRoles', { iteration, enabled: true })
  x.controls.mcp.enabled = true
  x.controls.mcp.ready = true
  const reuse = { ...cmd, revision: (await x.read()).revision, args: { iteration, session: original } }
  const reusePlan = await x.request(reuse)
  assert.match(reusePlan.preview!, /核验并复用/)
  assert.match(reusePlan.preview!, /本机 MCP 桥接 · 已开启并就绪/)
  assert.match(reusePlan.preview!, /本版角色读取 · 已授权/)
  assert.match(reusePlan.preview!, /在绑定的总管会话发起 SprintKit 只读查询/)
  x.controls.mcp.ready = false
  const changed = await x.request({ ...reuse, confirm: reusePlan.confirm })
  assert.match(changed.error!, /预览内容已变化/)
  const latest = await x.request(reuse)
  assert.match(latest.preview!, /本机 MCP 桥接 · 已开启，尚未就绪/)
  const result = await x.request({ ...reuse, confirm: latest.confirm })
  assert.equal(result.error, undefined)
  assert.equal(result.state.iterations[0].manager, original)
  assert.equal(x.controls.issued, 1)
  assert.equal(result.state.assignments.length, 0)
  assert.ok(!x.calls.some((args) => args[0] === 'orchestration'))
})

test('RC2 默认四预设与 Matt 全流程，静态技能不等于已获调用权', async (t) => {
  const x = await fixture(t)
  for (const name of ['Standard', 'Lightweight', 'Fullstack', 'Fullstack + Matt']) {
    const { state } = await x.apply('config', { preset: name })
    assert.equal((context(state).values.stages as unknown[]).length, name === 'Lightweight' ? 3 : 6)
  }
  const needed = [
    'grill-with-docs',
    'domain-modeling',
    'to-spec',
    'to-tickets',
    'implement',
    'tdd',
    'code-review',
    'integration-acceptance',
  ]
  for (const name of needed) {
    const local = join(x.dir, '.agents/skills', name)
    await mkdir(local, { recursive: true })
    await writeFile(join(local, 'SKILL.md'), '# ' + name)
  }
  await x.apply('initialize', { version: 'DEMO', mode: 'folder', tasks })
  const ticket = 'REQ-1'
  await assert.rejects(() => x.apply('dispatch', { ticket, stage: 'analysis' }), /尚未核实/)
  await x.apply('edit', { fields: { skills: needed } })
  await x.apply('references', { ticket, items: [{ kind: 'contract', url: original }] })
  for (const stage of ['analysis', 'risk', 'backend', 'frontend', 'joint', 'verify']) {
    await x.apply('config', { fields: { ['role.' + stage + '.model']: 'sample-model' } })
    const { state } = await x.apply('dispatch', { ticket, stage })
    await x.apply('check', { ticket, job: state.assignments.at(-1)!.id })
  }
  const workers = x.calls.filter((c) => c[1] === 'worker-start')
  assert.deepEqual(
    workers.map((c) => c[c.indexOf('--effort') + 1]),
    ['xhigh', 'xhigh', 'xhigh', 'xhigh', 'high', 'high'],
  )
  for (const name of needed) assert.ok(workers.some((c) => c[c.indexOf('--spec') + 1].includes(name)))
})

test('RC2 同组不同责任方的分工进入会话，子仓角色模型和变更保护共同生效', async (t) => {
  const x = await fixture(t)
  const work = structuredClone(tasks)
  work.pages[0].items[1].owner = '成员乙'
  await mkdir(join(x.dir, 'api'))
  await mkdir(join(x.dir, 'web'))
  const api = (await x.apply('project', { path: join(x.dir, 'api'), parent: x.id })).state.selected
  const web = (await x.apply('project', { path: join(x.dir, 'web'), parent: x.id })).state.selected
  await x.apply('config', { project: api, fields: { 'role.backend.model': 'sample-model' } })
  const { state } = await x.apply('initialize', {
    project: x.id,
    version: '跨仓',
    tasks: work,
    mode: 'folder',
  })
  assert.deepEqual(state.management['REQ-1'].targets, { frontend: web, backend: api })
  assert.equal(state.ledger.tickets[0].work![1].owner, '成员乙')
  assert.ok(
    x.calls.some(
      (row) =>
        row[1] === 'launch' && row.some((value) => !value.includes('搜索接口') && value.includes('成员乙')),
    ),
  )
  for (const stage of ['analysis', 'risk', 'backend']) {
    const { state } = await x.apply('dispatch', { ticket: 'REQ-1', stage })
    const job = state.assignments.at(-1)!
    if (stage === 'backend') assert.equal(job.stage.model, 'sample-model')
    await x.apply('check', { job: job.id })
  }
  const second = (
    await x.apply('initialize', { project: x.id, version: '跨仓', tasks: work, mode: 'folder' })
  ).state
  assert.equal(second.assignments.length, 3)
  assert.equal(x.controls.issued, 3)
})

test('旧版增量接入按来源任务 ID 合并，保留另一端、资料和证据', async (t) => {
  const x = await fixture(t)
  const initial = tasks.pages[0].items
  const frontend = {
    ...initial[0],
    externalId: '00099999999999999999999',
    description: '已有分工说明',
  }
  const intake = (source: string, items: unknown[], snapshot = false, owner?: string) =>
    x.apply('initialize', {
      version: '接入',
      tasks: { source, snapshot, owner, pages: [{ page: 1, totalPages: 1, items }] },
    })
  await intake('personal', [frontend, { ...initial[1], owner: '成员乙' }, initial[2]])
  const ticket = (await x.read()).ledger.tickets[0]
  await x.apply('accept', {
    ticket: ticket.id,
    id: '现有 Mock',
    expected: '可打开',
    actual: '可打开',
    owner: '成员甲',
    evidence: '原 Mock 记录',
    baseline: '旧前端分支',
    environment: 'Mock',
    result: 'Mock',
    versions: {},
  })
  await intake('board', [{ ...frontend, description: undefined, links: undefined, title: '搜索 UI 补充' }])
  const after = (await x.read()).ledger.tickets[0]
  assert.equal(after.id, ticket.id)
  assert.equal(after.scope, 'fullstack')
  assert.equal(after.title, '搜索')
  assert.equal(after.owner, '成员乙、成员甲')
  assert.deepEqual(after.members, [frontend.externalId, initial[1].externalId])
  assert.equal(after.work?.[0].description, frontend.description)
  assert.equal(after.work?.[1].scope, 'backend')
  assert.equal(after.links?.length, 1)
  assert.equal(after.criteria[0].evidence, '原 Mock 记录')
  assert.ok(!Object.keys(after.blocks).some((key) => key.startsWith('范围待确认')))
  await intake('personal', [frontend], true, '成员甲')
  assert.equal((await x.read()).ledger.tickets[0].work?.length, 2)
  const moved = await intake('board', [
    { ...frontend, requirementId: '另一分组', requirementTitle: '重分组待核对' },
  ])
  assert.equal(moved.state.ledger.tickets.length, 2)
  assert.equal(moved.state.ledger.tickets[0].work?.length, 2)
  assert.ok(moved.state.ledger.tickets[0].blocks['来源分组待核对'])
  assert.equal(moved.state.ledger.tickets[0].criteria[0].id, '现有 Mock')
  assert.equal(x.calls.some((call) => call[0] === 'orchestration'), false)
})

test('完整快照才能核对范围减少和缺失', async (t) => {
  const x = await fixture(t)
  const source = structuredClone(tasks)
  source.source = 'board'
  await x.apply('initialize', { project: x.id, version: '原版本', tasks: source, mode: 'folder' })
  const frontend = source.pages[0].items[0]
  const increment = { ...source, pages: [{ page: 1, totalPages: 1, items: [frontend] }] }
  const { state: partial } = await x.apply('initialize', {
    project: x.id,
    version: '原版本',
    tasks: { ...increment, snapshot: false },
  })
  assert.equal(partial.ledger.tickets[0].work?.length, 2)
  assert.ok(!partial.ledger.tickets[1].blocks['来源未再出现，待核对'])
  const { state: full } = await x.apply('initialize', {
    project: x.id,
    version: '原版本',
    tasks: { ...increment, snapshot: true },
  })
  assert.equal(full.ledger.tickets[0].work?.length, 1)
  assert.equal(full.ledger.tickets[0].scope, 'fullstack')
  assert.ok(full.ledger.tickets[0].blocks['范围待确认 frontend'])
  assert.ok(full.ledger.tickets[1].blocks['来源未再出现，待核对'])
})

test('20 张卡按点名只开两个需求总管，重复确认无需重开和派工', async (t) => {
  const x = await fixture(t)
  const items = Array.from({ length: 20 }, (_, index) => ({
    externalId: 'TASK-' + (index + 1),
    title: '需求 ' + (index + 1),
    owner: '成员甲',
    scope: 'frontend',
  }))
  const { state } = await x.apply('initialize', {
    project: x.id,
    version: 'R20',
    mode: 'folder',
    createRequirements: false,
    tasks: { source: 'board', pages: [{ page: 1, totalPages: 1, items }] },
  })
  assert.equal(state.ledger.tickets.length, 20)
  assert.equal(x.sessions.length, 1)
  const tickets = ['REQ-3', 'REQ-18']
  const batch = await x.batch({ tickets })
  assert.deepEqual(batch.items.map((row) => row.action), ['create', 'create'])
  assert.equal(x.sessions.length, 1)
  assert.ok((await batch.run()).items.every((row) => row.outcome === 'ready'))
  const after = await x.read()
  assert.deepEqual(Object.keys(after.management).filter((id) => after.management[id].manager), tickets)
  assert.equal(x.sessions.length, 3)
  const repeat = await x.batch({ tickets })
  assert.deepEqual(repeat.items.map((row) => row.action), ['bound', 'bound'])
  const writes = x.calls.length
  await repeat.run()
  assert.ok(!x.calls.slice(writes).some((call) => ['launch', 'send'].includes(call[1])))
  assert.ok(!x.calls.some((call) => call[0] === 'orchestration'))
  assert.equal(after.assignments.length, 0)
})

test('批次丢失原生回执时保留已开的需求，会话按精确 ID 恢复后只补剩余项', async (t) => {
  const x = await fixture(t)
  await x.apply('initialize', {
    project: x.id,
    version: '批次恢复',
    mode: 'folder',
    createRequirements: false,
    tasks,
  })
  const args = { tickets: ['REQ-1', 'REQ-2'] }
  x.controls.badLaunch = 3
  const batch = await x.batch(args)
  assert.deepEqual((await batch.run()).items.map((row) => row.outcome), ['ready', 'pending'])
  x.restart()
  const persisted = await x.read()
  assert.equal(persisted.management['REQ-1'].manager, x.sessions[1].orcaSessionId)
  assert.equal(persisted.management['REQ-2'].manager, '')
  assert.equal(persisted.pending[0].key, 'manager/REQ-2')
  assert.deepEqual((await x.batch(args)).items.map((row) => row.action), ['bound', 'review'])
  await x.apply('recover', { key: 'manager/REQ-2', verified: true, reason: '实机已核对原会话 ID' })
  const resumed = await x.batch({ ...args, bindings: { 'REQ-2': x.sessions[2].orcaSessionId } })
  assert.deepEqual(resumed.items.map((row) => row.action), ['bound', 'reuse'])
  assert.ok((await resumed.run()).items.every((row) => row.outcome === 'ready'))
  assert.equal((await x.read()).management['REQ-2'].manager, x.sessions[2].orcaSessionId)
  assert.equal(x.sessions.length, 3)
})

test('已核实的新会话改名超时仍保留原 ID，续做不会再创建', async (t) => {
  const x = await fixture(t)
  await x.apply('initialize', {
    project: x.id,
    version: '批次命名',
    mode: 'folder',
    createRequirements: false,
    tasks,
  })
  x.controls.badRename = 'chat2'
  const args = { tickets: ['REQ-1', 'REQ-2'] }
  const result = await (await x.batch(args)).run()
  assert.deepEqual(result.items.map(({ outcome }) => outcome), ['ready', 'ready'])
  assert.match(result.items[0].reason ?? '', /显示名称待核对/)
  x.restart()
  const state = await x.read()
  assert.equal(state.management['REQ-1'].manager, x.sessions[1].orcaSessionId)
  assert.equal(state.management['REQ-1'].managerName, undefined)
  assert.ok(!state.pending.length)
  assert.deepEqual((await x.batch(args)).items.map((row) => row.action), ['bound', 'bound'])
  assert.equal(x.sessions.length, 3)
})

test('Bot 访问按本机 Bot ID 和原始开放会话精确核对', async () => {
  const args: string[][] = []
  const result: Args = { bot: '管家', chats: [{ id: 's1', closed: false }, { id: 's2', closed: true }] }
  const native = new Native(async (call) => {
    args.push(call)
    return result
  })
  assert.equal(await native.verifyBotChat('b1', 'orca_session_id:s1'), 'orca_session_id:s1')
  assert.deepEqual(args[0], ['bot', 'chats', '--bot', 'b1', '--all', '--environment', 'local', '--json'])
  await assert.rejects(() => native.verifyBotChat('b1', 'orca_session_id:s2'), /已关闭/)
  await assert.rejects(() => native.verifyBotChat('b1', 'orca_session_id:s3'), /无法核实/)
  result.partial = true
  await assert.rejects(() => native.verifyBotChat('b1', 'orca_session_id:s1'), /归属无法核实/)
})
