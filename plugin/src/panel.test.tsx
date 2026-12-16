import { test, assert, mockHost, mount, mountWorker, type TestPanel } from 'orca/testing'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as panel from './panel'
import * as main from './test-worker.ts'
import type { Answer } from './state.ts'

async function openPage(view: TestPanel, name: string) {
  const settings: Record<string, string> = { 输出模板: '模板', 智能体与角色: '角色', 偏好设置: '偏好' }
  if (name === '项目管理') return view.press({ label: '切换项目' })
  await view.select({ label: '功能导航' }, settings[name] ? '偏好设置' : name)
  if (settings[name]) await view.press({ text: settings[name] })
}
test('面板与同一 Worker 完成接入、建版、导入、定位和配置写回', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sprint-'))
  const host = mockHost()
  const worker = await mountWorker(main, { host })
  const view = await mount(panel, { host })
  try {
    const press = (text: string) => view.press({ text })
    const type = (label: string, text: string) => view.type({ label }, text, { replace: true })
    await type('磁盘目录', root)
    await type('名称（可选）', '示例商城')
    await press('接入项目')
    await press('确认应用')
    await view.select({ label: '功能导航' }, '迭代管理')
    await type('版本号', 'R12')
    await press('创建或找回')
    await press('确认应用')
    await view.toggle({ label: '手工登记' })
    await type('稳定编号', '99999999999999999999')
    await type('需求标题', '订单导出')
    await type('负责人', '示例')
    await press('登记需求')
    await press('确认应用')
    await view.selectItem({ label: '需求与执行记录' }, 'REQ-1')
    assert.ok(view.find({ text: /订单导出/ }))
    await openPage(view, '输出模板')
    await view.toggle({ label: '标题与展示格式' })
    await type('标题风格', '定制风险分析')
    await press('应用模板')
    await press('确认应用')
    const read = (await worker.request('sprintkit', { op: 'effective' })) as Answer
    assert.equal((read.data as any).values['report.risk'].style, '定制风险分析')
    for (const label of ['工作流编排', '智能体与角色', '偏好设置', '项目管理', '工作台'])
      await openPage(view, label)
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.refusals, [])
    assert.deepEqual(view.warnings, [])
  } finally {
    await view.unmount()
    await worker.deactivate()
    await rm(root, { recursive: true, force: true })
  }
})

test('RC3 原生选择已有文件夹，面板与独立 MCP 共享初始化、仅链接交接和版本 ID，RC7 总管委托不凭聊天认领', async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'v3-')))
  const project = { id: 'local-demo', path: home, kind: 'folder', hostId: 'local', name: '聚合项目' }
  const host = mockHost({
    results: {
      'project.list': { projects: [project], truncated: false },
      'workspace.list': { workspaces: [], truncated: false },
    },
  })
  const rows: Args[] = [],
    agents: Args[] = [],
    calls: string[][] = []
  let assigned = '',
    sender = '',
    specText = ''
  const native = new Native(async (args) => {
    calls.push(args)
    const worktreeId = args[args.indexOf('--worktree') + 1].slice(3)
    const name = args[args.indexOf('--name') + 1]
    switch (args.slice(0, 2).join(' ')) {
      case 'repo show':
        return { repo: project }
      case 'worktree list':
        return { worktrees: rows, truncated: false }
      case 'worktree create': {
        const worktree = {
          path: home,
          branch: '',
          displayName: name,
          id: project.id + '::' + home + '::workspace:' + randomUUID(),
          parentWorktreeId: null,
          isMainWorktree: false,
        }
        rows.push(worktree)
        return { worktree }
      }
      case 'agent list':
        return { agents: agents.filter((a) => a.worktreeId === worktreeId) }
      case 'agent installed':
        return { agents: [{ id: 'codex', default: true }] }
      case 'agent models':
        return { models: [] }
      case 'agent send': {
        if (args[3].includes('阶段单 ')) {
          sender = args[2]
          assigned = args[3].match(/阶段单 (\w+)/)![1]
          assert.ok(!args[3].includes('核对搜索结果'))
        }
        return {
          status: 'accepted',
          receipt: { requestId: 'msg-demo', kind: 'chat', orcaSessionId: args[2] },
        }
      }
      case 'agent wait':
        return { requestId: args[2], orcaSessionId: sender, status: 'done', outcome: 'success' }
      case 'agent read':
        return {
          kind: 'chat',
          orcaSessionId: sender,
          entries: [
            {
              role: 'assistant',
              kind: 'message',
              text: 'SprintKit ' + assigned + ' run_demo task_demo ctx_demo',
            },
          ],
        }
      case 'orchestration task-list':
        return { runId: 'run_demo', tasks: [{ id: 'task_demo', run_id: 'run_demo', spec: specText }] }
      case 'orchestration worker-show':
        return {
          dispatch: { id: 'ctx_demo', runId: 'run_demo', taskId: 'task_demo', status: 'completed' },
          worker: { dispatchId: 'ctx_demo', worktreeId: rows[1].id, state: 'succeeded' },
          terminalResource: { releaseState: 'retained' },
        }
      case 'agent launch': {
        const sessionId = 'chat' + agents.length
        const handle = 'orca_session_id:' + sessionId
        agents.push({ kind: 'chat', orcaSessionId: handle, sessionId, worktreeId, title: '新会话' })
        return {
          launch: { outcome: { kind: 'structured', handle, sessionId }, prompt: { outcome: 'journaled' } },
        }
      }
      case 'agent show':
        return { agents: agents.filter((a) => a.orcaSessionId === args[2]) }
      case 'chat rename':
        return { renamed: true }
      default:
        throw Error('意外操作')
    }
  })
  const adapter = {
    default: (api: Parameters<typeof main.run>[0]) =>
      main.run(api, new Bridge(join(home, '.sprintkit')), native),
    deactivate: main.deactivate,
  }
  const worker = await mountWorker(adapter, { host })
  const view = await mount(panel, { host })
  const { ask, child } = mcpClient(home)
  const press = (text: string) => view.press({ text })
  try {
    await view.select({ label: '来源' }, 'host')
    await press('读取 Orca 项目与工作区')
    await view.select({ label: '选择已有项目' }, project.id)
    await press('接入项目')
    await press('确认应用')
    await openPage(view, '迭代管理')
    await view.type({ label: '版本号' }, 'R1')
    await view.select({ label: '工作区与交接' }, 'shared')
    await view.type({ label: '语雀看板链接（可选）' }, 'https://example.invalid/board#0001')
    await press('核对文件夹版本')
    await press('创建或找回')
    assert.equal(rows.length, 0)
    await press('确认应用')
    assert.equal(rows.length, 1)
    assert.equal(agents.length, 1)
    assert.equal(agents[0].worktreeId, rows[0].id)
    await openPage(view, '偏好设置')
    await view.toggle({ label: '本机集成与恢复' })
    await press('开启本机 MCP')
    await press('确认应用')
    const before = (await ask({ op: 'read' })).state
    assert.equal(before.iterations[0].version, 'R1')
    assert.equal(before.iterations[0].workspace, undefined)
    assert.equal(before.ledger.tickets.length, 0)
    const spec = { project: before.selected, mode: 'shared', version: 'R1' }
    const cmd = { op: 'initialize', args: spec, revision: before.revision }
    const again = await ask({ ...cmd, confirm: (await ask(cmd)).confirm })
    assert.equal(agents.length, 1)
    const next = { ...cmd, revision: again.revision, args: { ...spec, version: 'R2', createManagers: false } }
    const done = await ask({ ...next, confirm: (await ask(next)).confirm })
    assert.equal(rows.length, 2)
    assert.equal(agents.length, 1)
    const listed = await ask({ op: 'versions', args: { project: spec.project } })
    assert.deepEqual(
      listed.data.map((r: Args) => r.id),
      rows.map((r) => r.id),
    )
    await view.post('changed', { revision: done.revision })
    await openPage(view, '迭代管理')
    assert.ok(view.find({ text: 'R2' }))
    const assign = {
      ...next,
      revision: done.revision,
      args: {
        ...next.args,
        createManagers: true,
        tasks: {
          source: 'manual',
          pages: [
            {
              page: 1,
              totalPages: 1,
              items: [
                {
                  externalId: '001',
                  owner: '甲',
                  title: '搜索。正文不进入会话名',
                  scope: 'frontend',
                  description: '核对搜索结果',
                },
              ],
            },
          ],
        },
      },
    }
    const active = await ask({ ...assign, confirm: (await ask(assign)).confirm })
    await view.post('changed', { revision: active.revision })
    await openPage(view, '工作台')
    await view.selectItem({ label: '需求与执行记录' }, 'REQ-1')
    await view.toggle({ label: '阶段与会话' })
    await view.toggle({ label: '需求分析' })
    await press('交由需求总管派工')
    assert.equal(assigned, '')
    await press('确认应用')
    const sent = ((await worker.request('sprintkit', { op: 'read' })) as Answer).state
    assert.ok(sent.pending[0])
    assert.equal(assigned, sent.pending[0].order?.ref)
    assert.equal(sender, sent.management['REQ-1'].manager)
    assert.ok(!sent.pending[0].order!.start.spec.includes('核对搜索结果'))
    assert.ok(view.find({ text: '核对总管回执' }))
    assert.ok(
      calls
        .filter((row) => row[1] === 'rename')
        .every((row) => !row.at(row.indexOf('--name') + 1)?.includes('正文')),
    )
    const receive = { op: 'collect', revision: sent.revision, args: { ticket: 'REQ-1', stage: 'analysis' } }
    assert.ok(((await worker.request('sprintkit', receive)) as Answer).error)
    assert.equal((await ask({ op: 'read' })).state.pending, undefined)
    assert.equal(calls.filter((row) => row[1] === 'send' && row[3].includes('阶段单 ')).length, 1)
    assert.deepEqual(host.callsOf('workspace.create'), [])
    assert.deepEqual(host.callsOf('workspace.rename'), [])
    assert.deepEqual(host.callsOf('shell.openExternal'), [])
    assert.equal(
      calls.some((row) => row.includes('worker-start') || row.includes('add')),
      false,
    )
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.warnings, [])
    assert.deepEqual(worker.refusals, [])
  } finally {
    child.stdin.end()
    await view.unmount()
    await worker.deactivate()
    await rm(home, { recursive: true, force: true })
  }
})

import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import { Bridge } from './bridge'
import { Native } from './native'
import type { Args } from './domain'

function mcpClient(home: string) {
  const executable = fileURLToPath(new URL('../../mcp/server.mjs', import.meta.url))
  const child = spawn(process.execPath, [executable], { env: { HOME: home }, stdio: 'pipe' })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let seq = 0
  const ask = async (args: Args) => {
    child.stdin.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: ++seq,
        method: 'tools/call',
        params: { name: 'sprintkit', arguments: args },
      }) + '\n',
    )
    const line = await lines.next()
    assert.ok(line.value)
    const response = JSON.parse(line.value!).result
    const payload = JSON.parse(response.content[0].text)
    assert.ok(!response.isError, payload.error)
    return payload
  }
  return { ask, child }
}

test('独立 MCP 进程与明暗面板双向修改同一项目的模型和模板，重开后隔离', async () => {
  const home = await mkdtemp(join(tmpdir(), 'sk-'))
  const adapter = {
    default: (api: Parameters<typeof main.run>[0]) => main.run(api, new Bridge(join(home, '.sprintkit'))),
    deactivate: main.deactivate,
  }
  const host = mockHost()
  let worker = await mountWorker(adapter, { host })
  let view = await mount(panel, { host, theme: 'light' })
  const { ask, child } = mcpClient(home)
  const press = (text: string) => view.press({ text })
  const page = (name: string) => openPage(view, name)
  const type = (label: string | RegExp, text: string) => view.type({ label }, text, { replace: true })
  try {
    await type('磁盘目录', home)
    await press('接入项目')
    await press('确认应用')
    await page('偏好设置')
    await view.toggle({ label: '本机集成与恢复' })
    await press('开启本机 MCP')
    await press('确认应用')
    const before = await ask({ op: 'read' })
    const project = before.state.selected
    const fields = (await ask({ op: 'effective', args: { project } })).data.values
    const edit = {
      op: 'config',
      revision: before.state.revision,
      args: {
        level: 'project',
        project,
        fields: {
          'role.risk.model': 'sample-large',
          'report.risk': { ...fields['report.risk'], style: '来自对话' },
        },
      },
    }
    const proposal = await ask(edit)
    const saved = await ask({ ...edit, confirm: proposal.confirm })
    const post = worker.posts.at(-1)!
    assert.equal(post.event, 'changed')
    // 在 stand-in host 上重放后台实际发布的修订通知。
    await view.post('changed', post.payload as { revision: number })
    await page('输出模板')
    await view.toggle({ label: '标题与展示格式' })
    assert.equal(view.valueOf({ label: '标题风格' }), '来自对话')
    await type('标题风格', '来自面板')
    await press('应用模板')
    await press('确认应用')
    await page('工作流编排')
    await view.press({ testId: 'stage-risk' })
    assert.equal(view.valueOf({ label: /^模型 ·/ }), 'sample-large')
    await type(/^模型 ·/, 'sample-small')
    await press('保存阶段')
    await press('确认应用')
    const reverse = await ask({ op: 'effective', args: { project } })
    assert.equal(reverse.revision, saved.revision + 2)
    assert.equal(reverse.data.values['report.risk'].style, '来自面板')
    assert.equal(reverse.data.values.stages[1].model, 'sample-small')
    const ref = 'https://example.invalid/team/000000000000000001?q=00001&role=owner#item'
    const init = {
      op: 'initialize',
      revision: reverse.revision,
      args: { project, version: 'R-link', mode: 'record', links: [{ kind: 'assignment', url: ref }] },
    }
    const initialized = await ask({ ...init, confirm: (await ask(init)).confirm })
    assert.equal(initialized.revision, reverse.revision + 1)
    await view.post('changed', { revision: initialized.revision })
    await page('迭代管理')
    await view.toggle({ label: '资料链接 · 1' })
    await view.toggle({ label: '查看与编辑' })
    assert.equal(view.valueOf({ label: '完整链接' }), ref)
    await type('完整链接', ref + '-2')
    await press('保存链接')
    await press('确认应用')
    const linked = await ask({ op: 'read' })
    assert.equal(linked.state.iterations[0].links, undefined)
    assert.equal(
      ((await worker.request('sprintkit', { op: 'read' })) as Answer).state.iterations[0].links![0].url,
      ref + '-2',
    )
    assert.deepEqual(view.errors, [])
    await view.unmount()
    await worker.deactivate()
    worker = await mountWorker(adapter, { host })
    view = await mount(panel, { host, theme: 'dark' })
    await page('输出模板')
    await view.toggle({ label: '标题与展示格式' })
    assert.equal(view.valueOf({ label: '标题风格' }), '来自面板')
    const newProject = {
      op: 'project',
      revision: linked.state.revision,
      args: { path: join(home, 'second'), create: true },
    }
    await ask({ ...newProject, confirm: (await ask(newProject)).confirm })
    const second = await ask({ op: 'effective' })
    assert.equal(second.data.values.stages[1].model, '')
    assert.notEqual(second.data.values['report.risk'].style, '来自面板')
    assert.deepEqual(view.errors, [])
    assert.deepEqual(worker.refusals, [])
  } finally {
    child.stdin.end()
    await view.unmount()
    await worker.deactivate()
    await rm(home, { recursive: true, force: true })
  }
})

import { fixture } from './fixture'
import type { Template } from './domain'

for (const theme of ['light', 'dark'] as const)
  test('原生进度百分比、中文依赖图与模板字段编辑 · ' + theme, async () => {
    const host = mockHost({ storage: fixture() }),
      worker = await mountWorker(main, { host })
    const view = await mount(panel, { host, theme })
    try {
      assert.equal(view.find({ type: 'Progress' })?.props.value, 100 / 3)
      await view.select({ label: '功能导航' }, '工作流编排')
      assert.ok(view.find({ text: /范围互斥时可并行/ }))
      assert.ok(view.find({ text: /等待 前端实现、后端实现/ }))
      assert.ok(view.find({ text: /前置全部完成后汇合/ }))
      assert.equal(view.find({ text: /frontend|backend|joint/ }), null)
      await openPage(view, '输出模板')
      assert.equal(view.find({ label: '字段定义' }), null)
      await view.press({ testId: 'field-risk' })
      await view.press({ text: '下移字段' })
      await view.type({ label: '字段名称' }, '风险明细', { replace: true })
      await view.toggle({ label: '设为必填' })
      await view.type({ label: '字段内容' }, '交付依赖')
      await view.press({ text: '应用模板' })
      await view.press({ text: '确认应用' })
      const answer = (await worker.request('sprintkit', { op: 'effective' })) as Answer
      const risk = (answer.data as { values: Record<string, Template> }).values['report.risk']
      assert.deepEqual(risk.fields[1], { key: 'risk', label: '风险明细', required: false })
      assert.deepEqual(view.errors, [])
      assert.deepEqual(view.warnings, [])
    } finally {
      await view.unmount()
      await worker.deactivate()
    }
  })

for (const theme of ['light', 'dark'] as const)
  test('窄栏长中文、图标名称、需求树展开与键盘激活 · ' + theme, async () => {
    const host = mockHost({ storage: fixture(true) })
    const worker = await mountWorker(main, { host })
    const view = await mount(panel, { host, theme })
    try {
      assert.ok(view.find({ type: 'Tabs', label: '功能导航' }))
      assert.equal(view.find({ type: 'Select', label: '当前项目' }), null)
      assert.equal(view.find({ text: /修订 \d/ }), null)
      assert.ok(view.find({ label: '刷新数据' }))
      assert.ok(view.find({ text: '处理阻塞' }))
      assert.ok(view.find({ text: /结算平台.*…/ }))
      for (const control of view.findAll({ type: 'IconButton' })) assert.ok(control.label?.trim())
      const tree = { label: '需求与执行记录' }
      assert.ok(view.expandedOf(tree).includes('REQ-2'))
      await view.collapse(tree, 'REQ-2')
      await view.expand(tree, 'REQ-2')
      await view.activateItem(tree, 'demo-job-1')
      assert.ok(view.find({ text: /T02 · 跨区域订单汇总/ }))
      await view.press({ text: '概览', type: 'Button' })
      await view.press({ text: '处理阻塞' })
      assert.ok(view.find({ text: /等待接口契约/ }))
      await openPage(view, '项目管理')
      assert.ok(view.find({ label: '已接入的项目' }))
      assert.equal(view.find({ label: '磁盘目录' }), null)
      await view.toggle({ label: '添加项目' })
      assert.ok(view.find({ label: '磁盘目录' }))
      await openPage(view, '工作流编排')
      assert.equal(view.find({ label: /^模型 ·/ }), null)
      await view.press({ testId: 'stage-analysis' })
      assert.ok(view.find({ label: /^模型 ·/ }))
      assert.deepEqual(view.errors, [])
      assert.deepEqual(view.warnings, [])
      assert.deepEqual(view.refusals, [])
    } finally {
      await view.unmount()
      await worker.deactivate()
    }
  })

test('RC2 原生向导只填版本和链接，重开与修改后仅主动点击调用打开接口', async () => {
  const root = await mkdtemp(join(tmpdir(), 'link-check-'))
  const url =
    'https://example.invalid/tasks?owner=00011&task=999999999999999999999999&q=%2B+a&v=1&v=2#part-300'
  const other = 'http://example.invalid/board#folder'
  const host = mockHost({ results: { 'shell.openExternal': { opened: true } } })
  let worker = await mountWorker(main, { host })
  let view = await mount(panel, { host })
  try {
    const press = (text: string) => view.press({ text })
    const type = (label: string, text: string) => view.type({ label }, text, { replace: true })
    await type('磁盘目录', root)
    await press('接入项目')
    await press('确认应用')
    await openPage(view, '迭代管理')
    await type('版本号', 'demo-v2')
    await type('Galaxia 个人任务链接（可选）', url)
    await type('语雀看板链接（可选）', other)
    await press('创建或找回')
    await press('确认应用')
    assert.deepEqual(host.callsOf('shell.openExternal'), [])
    await view.unmount()
    await worker.deactivate()
    worker = await mountWorker(main, { host })
    view = await mount(panel, { host })
    await openPage(view, '迭代管理')
    await view.toggle({ label: '资料链接 · 2' })
    const controls = view.findAll({ label: '查看与编辑' })
    await view.toggle(controls[0])
    assert.equal(view.valueOf({ label: '完整链接' }), url)
    await type('完整链接', url + '-updated')
    await press('保存链接')
    await press('确认应用')
    const result = (await worker.request('sprintkit', { op: 'read' })) as Answer
    assert.equal(result.state.ledger.tickets.length, 0)
    assert.equal(result.state.iterations[0].links?.[1].url, other)
    assert.equal(result.state.iterations[0].links?.[0].url, url + '-updated')
    assert.deepEqual(host.callsOf('shell.openExternal'), [])
    if (!view.find({ text: 'Galaxia 个人任务' })) await view.toggle({ label: '资料链接 · 2' })
    await press('Galaxia 个人任务')
    assert.deepEqual(host.callsOf('shell.openExternal'), [{ url: url + '-updated' }])
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.refusals, [])
  } finally {
    await view.unmount()
    await worker.deactivate()
    await rm(root, { recursive: true, force: true })
  }
})

import { migrate, encode, hash } from './store.ts'
import type { JsonValue } from 'orca/worker'

test('RC4 旧委托重开后在原生面板核对同一消息、正文、工作区和已保留派发', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'legacy4-')))
  const state = migrate(fixture().current)
  const id = 'folder:example',
    manager = 'orca_session_id:prior',
    ticket = 'REQ-3'
  const i = state.iterations[0]
  state.projects[0].root = root
  i.workspace = i.selector = id
  state.management[ticket].manager = manager
  const spec = '[SprintKit old]\n旧稿'
  const job = {
    ...state.assignments[0],
    ticket,
    manager,
    id: 'old',
    workspace: id,
    receipt: { run: '', dispatch: '', task: '', session: '', state: 'unknown' },
    managerSpecHash: hash(spec),
  }
  state.pending.push({
    viaManager: true,
    job,
    requestId: 'delivery',
    key: 'dispatch/' + ticket + '/analysis',
    action: 'dispatch',
    detail: '核对原记录',
  })
  const host = mockHost({
    storage: { current: encode(state) as unknown as JsonValue },
    results: {
      'workspace.list': {
        truncated: false,
        workspaces: [
          {
            id,
            path: root,
            kind: 'folder',
            projectId: 'demo',
            name: '原版本',
            hostId: 'local',
            branch: null,
          },
        ],
      },
      'project.list': { truncated: false, projects: [] },
    },
  })
  const cli = new Native(async (args) => {
    const op = args.slice(0, 2).join(' ')
    if (op === 'agent wait')
      return { requestId: 'delivery', orcaSessionId: manager, status: 'done', outcome: 'success' }
    if (op === 'agent show') return { agents: [{ kind: 'chat', orcaSessionId: manager, workspaceId: id }] }
    if (op === 'agent read')
      return {
        kind: 'chat',
        orcaSessionId: manager,
        entries: [
          { kind: 'message', role: 'assistant', text: 'SprintKit old run_legacy task_legacy ctx_legacy' },
        ],
      }
    if (op === 'orchestration task-list')
      return { runId: 'run_legacy', tasks: [{ runId: 'run_legacy', id: 'task_legacy', spec }] }
    if (op === 'orchestration worker-show')
      return {
        runId: 'run_legacy',
        taskId: 'task_legacy',
        dispatchId: 'ctx_legacy',
        worktreeId: id,
        state: 'done',
        terminalResource: { releaseState: 'retained' },
      }
    throw Error('禁止启动')
  })
  const worker = await mountWorker(
    {
      default: (api: Parameters<typeof main.run>[0]) =>
        main.run(api, new Bridge(join(root, '.sprintkit')), cli),
      deactivate: main.deactivate,
    },
    { host },
  )
  const view = await mount(panel, { host })
  try {
    await view.press({ text: '核对总管回执' })
    assert.ok(view.find({ text: '确认应用' }))
    await view.press({ text: '确认应用' })
    const result = ((await worker.request('sprintkit', { op: 'read' })) as Answer).state
    assert.equal(result.pending.length, 0)
    assert.equal(result.assignments.at(-1)?.receipt.retained, true)
    assert.equal(result.assignments.at(-1)?.receipt.dispatch, 'ctx_legacy')
    assert.deepEqual(view.errors, [])
  } finally {
    await view.unmount()
    await worker.deactivate()
    await rm(root, { recursive: true, force: true })
  }
})

test('RC7 原生交接选择与汇总按可见字段显示，预览不包含内部配置或消息凭据', async () => {
  const host = mockHost({ storage: fixture() })
  const worker = await mountWorker(main, { host })
  const view = await mount(panel, { host })
  try {
    await view.toggle({ label: '迭代汇总' })
    assert.ok(view.find({ text: '验收证据' }))
    assert.ok(view.find({ text: /验收记录/ }))
    assert.ok(!/\| 字段 \| 内容|### 版本汇总/.test(JSON.stringify(view.tree())))
    await openPage(view, '迭代管理')
    await view.toggle({ label: '初始化或继续交接' })
    await view.select({ label: '工作区与交接' }, 'existing')
    await view.select({ label: '交接方式' }, 'iteration')
    assert.ok(view.find({ text: /24 小时本机角色通道/ }))
    await view.press({ text: '授权角色读取一天' })
    assert.ok(view.find({ text: /不自动派工/ }))
    await view.press({ text: '取消' })
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.warnings, [])
  } finally {
    await view.unmount()
    await worker.deactivate()
  }
})
