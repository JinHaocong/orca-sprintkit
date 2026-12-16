import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, writeFile, realpath, readdir, rm } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run, deactivate } from '../plugin/src/worker.ts'
import { Native } from '../plugin/src/native.ts'
import { Bridge } from '../plugin/src/bridge.ts'
import { encode, migrate } from '../plugin/src/store.ts'
import type { Answer, Command } from '../plugin/src/state.ts'
import type { Args } from '../plugin/src/domain.ts'

const tasks = {
  source: 'board',
  snapshot: true,
  pages: [
    {
      page: 1,
      totalPages: 1,
      items: [
        {
          externalId: '0009007199254740993142',
          requirementId: 'A',
          requirementTitle: '商品预览',
          title: '预览页面',
          owner: '甲',
          scope: 'frontend',
          description: '仅查看已获准的商品',
        },
        {
          externalId: '02',
          requirementId: 'A',
          requirementTitle: '商品预览',
          title: '预览接口',
          owner: '乙',
          scope: 'backend',
        },
        { externalId: '03', title: '筛选条件', owner: '丙', scope: 'frontend' },
        { externalId: '04', title: '订单对账', owner: '丁', scope: 'backend' },
      ],
    },
  ],
}
const prd = { kind: 'prd', url: 'https://example.invalid/spec/a' }
const links = [{ kind: 'galaxia', url: 'https://example.invalid/personal' }]
const version = 'R12',
  ticket = 'REQ-1',
  stage = 'analysis'
const bot = { name: '演练管家', id: 'local-bot', specialty: '仅核实版本入口' }
const which = (args: string[], key: string) => args[args.indexOf(key) + 1]
const session = (id: string) => 'orca_session_id:' + id

function assignmentPage(items: Args[]) {
  return { source: 'board', snapshot: false, pages: [{ page: 1, totalPages: 1, items }] }
}

type Line = {
  phase: string
  caller: string
  command: string
  target: string
  message: string
  length: number
}
async function sandbox(t: TestContext) {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'sk7-')))
  t.after(async () => {
    deactivate()
    await rm(home, { recursive: true, force: true })
  })
  const root = join(home, 'example')
  await mkdir(root)
  const id = 'folder:test',
    workspace = { id, name: version, projectId: 'demo', path: root, kind: 'folder', hostId: 'local' }
  const chats: Args[] = [],
    records: Line[] = []
  let phase = '登记',
    sender = '插件'
  const store = new Map<string, unknown>()
  const options = {
    lost: false,
    wrong: false,
    done: false,
    failed: false,
    botPaused: false,
    badLaunch: 0,
    proofChanged: false,
  }
  const trail = join(home, 'actions')
  const stub = join(home, 'orca-fixture.mjs')
  // 仅此匿名替身接收子进程请求。不给测试的 Skill 或 MCP 继承任何用户凭据或真实 CLI。
  await writeFile(
    stub,
    `#!/usr/bin/env node
import {readFileSync,appendFileSync} from 'node:fs'
const args=process.argv.slice(2),cmd=args.slice(0,2).join(' ')
if(!args.includes('--json')||!args.includes('--environment')||args.includes('--from'))process.exit(3)
const field=key=>args[args.indexOf(key)+1]
const body=args.includes('--spec-file')||args.includes('--body-file')?readFileSync(0,'utf8'):''
const trail=process.env.HOME+'/actions'
const previous=readFileSync(trail,'utf8').trim().split('\\n').filter(Boolean).map(JSON.parse)
const count=previous.filter(x=>x.body).length+1
appendFileSync(trail,JSON.stringify({cmd,body,actor:process.env.ORCA_AGENT_SESSION_ID,args,phase:process.env.PHASE})+'\\n')
const runId='run_demo'
let result
if(cmd==='bot list')result={bots:[{id:'local-bot',name:'演练管家',self:true}]}
else if(cmd==='orchestration run-create')result={runId}
else if(['orchestration worker-start','orchestration send'].includes(cmd)){
 if(field('--run')!==runId||(!body&&!args.includes('--retry-of')))process.exit(4)
 if(process.env.MODE==='fenced'){console.log(JSON.stringify({ok:false,error:{code:'consumer_fenced',effectsApplied:false}}));process.exit(1)}
 if(process.env.MODE==='lost')process.exit(5)
 result={runId,taskId:args.includes('--retry-of')?field('--task'):'task_'+count,dispatchId:'ctx_'+count,worktreeId:'folder:test',orcaSessionId:'orca_session_id:worker',state:'running',keepOpen:true}
}else process.exit(6)
console.log(JSON.stringify({ok:true,result}))
`,
    { mode: 0o700 },
  )
  await writeFile(trail, '')
  type Action = { cmd: string; body: string; actor: string; args: string[]; phase: string }
  const steps = (): Action[] =>
    readFileSync(trail, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((x) => JSON.parse(x))
  const log = (command: string, target: string, message = '', caller = sender, where = phase) =>
    records.push({ phase: where, caller, command, target, message, length: Array.from(message).length })
  let observed = 0
  function flush() {
    const data = steps()
    for (const x of data.slice(observed)) log(x.cmd, x.body ? '阶段执行者' : '本机', x.body, x.actor, x.phase)
    observed = data.length
  }
  const api = new Native(async (args) => {
    flush()
    const cmd = args.slice(0, 2).join(' ')
    assert.equal(which(args, '--environment'), 'local')
    assert.equal(args.at(-1), '--json')
    assert.ok(!args.includes('--from'))
    if (cmd === 'bot list') return { bots: [{ ...bot, paused: options.botPaused }] }
    if (cmd === 'orchestration send' && which(args, '--to') === 'bot:local-bot') {
      log(cmd, '管家', which(args, '--body'))
      return { messageId: 'delivery', botId: bot.id }
    }
    if (cmd === 'agent list') return { agents: chats }
    if (cmd === 'agent installed') return { agents: [{ id: 'codex', default: true }] }
    if (cmd === 'agent models') return { models: [{ id: 'model', efforts: ['high'] }] }
    if (cmd === 'agent launch') {
      const sessionId = 'chat' + chats.length,
        handle = session(sessionId)
      const prompt = which(args, '--prompt')
      log(cmd, sessionId, prompt)
      chats.push({ sessionId, kind: 'chat', orcaSessionId: handle, workspaceId: id })
      if (chats.length === options.badLaunch) throw { code: 'timeout' }
      return {
        launch: { outcome: { kind: 'structured', sessionId, handle }, prompt: { outcome: 'journaled' } },
      }
    }
    if (cmd === 'chat rename') {
      const row = chats.find((x) => x.sessionId === which(args, '--session'))!
      row.title = which(args, '--name')
      return { renamed: true }
    }
    if (cmd === 'agent show') {
      return {
        agents:
          args[2] === session('worker')
            ? [{ kind: 'chat', orcaSessionId: args[2], workspaceId: id }]
            : chats.filter((x) => x.orcaSessionId === args[2]),
      }
    }
    if (cmd === 'agent send') {
      log(cmd, args[2].split(':')[1], args[3])
      const requestId = 'message-' + records.length
      if (options.lost) {
        options.lost = false
        throw { requestId, code: 'timeout' }
      }
      return { accepted: true, requestId, orcaSessionId: args[2] }
    }
    if (cmd === 'agent wait') {
      const target = records.find((_, i) => 'message-' + (i + 1) === args[2])!.target
      log(cmd, target)
      return { status: 'done', outcome: 'success', orcaSessionId: session(target), requestId: args[2] }
    }
    const jobs = steps().filter((x) => x.body)
    if (cmd === 'orchestration task-list') {
      assert.equal(which(args, '--run'), 'run_demo')
      log(cmd, '原 Run')
      return {
        runId: 'run_demo',
        tasks: jobs.map((x, n) => ({
          run_id: 'run_demo',
          id: 'task_' + (n + 1),
          spec: x.body + (options.proofChanged ? '篡改' : ''),
        })),
      }
    }
    if (cmd === 'orchestration worker-list')
      return {
        workers: jobs.map((_, n) => ({
          taskId: 'task_' + (n + 1),
          dispatchId: 'ctx_' + (n + 1),
          runId: 'run_demo',
        })),
      }
    if (cmd === 'orchestration worker-show') {
      log(cmd, '原派工')
      const dispatch = which(args, '--dispatch')
      return {
        runId: 'run_demo',
        dispatchId: dispatch,
        taskId: options.wrong
          ? 'task_other'
          : steps().some((x) => x.args.includes('--retry-of'))
            ? 'task_1'
            : dispatch.replace('ctx_', 'task_'),
        worktreeId: id,
        state: options.failed ? 'failed' : options.done ? 'completed' : 'running',
        orcaSessionId: session('worker'),
        terminalResource: { releaseState: 'retained' },
      }
    }
    if (cmd === 'orchestration run-create') {
      log(cmd, '插件本人')
      return { runId: 'run_plugin' }
    }
    if (cmd === 'orchestration worker-start') {
      log(cmd, '直接阶段', which(args, '--spec'))
      return {
        runId: 'run_plugin',
        taskId: 'task_direct',
        dispatchId: 'ctx_direct',
        worktreeId: id,
        state: 'running',
      }
    }
    throw Error('未授权的命令 ' + cmd)
  })
  const handlers: Record<string, (c: Command, src: unknown) => Promise<Answer>> = {}
  const host = {
    storage: {
      get: async (k: string) => structuredClone(store.get(k)),
      set: async (k: string, v: unknown) => store.set(k, structuredClone(v)),
    },
    host: {
      call: async (method: string) =>
        method === 'workspace.list'
          ? { workspaces: [workspace], truncated: false }
          : method === 'project.list'
            ? { projects: [{ ...workspace, id: 'demo' }], truncated: false }
            : {},
    },
    commands: { register: () => {} },
    panels: {
      handle: (op: string, fn: (typeof handlers)[string]) => {
        handlers[op] = fn
      },
      post: () => {},
    },
    log: () => {},
  }
  const start = async () => {
    deactivate()
    await run(host as unknown as Parameters<typeof run>[0], new Bridge(join(home, '.sprintkit')), api)
  }
  await start()
  const panel = (cmd: Command) => handlers.sprintkit(cmd, { panel: { surface: 'panel' } })
  const state = () => migrate(store.get('current'))
  const apply = async (op: string, args: Args) => {
    const cmd = { op, args, revision: state().revision }
    const preview = await panel(cmd)
    assert.ok(!preview.error, op + ' · ' + preview.error)
    if (!preview.confirm) return preview
    assert.doesNotMatch(preview.preview!, /\{"|--from|--spec|orca_session_id:|[a-f0-9]{64}/)
    const result = await panel({ ...cmd, confirm: preview.confirm })
    assert.ok(!result.error, op + ' · ' + result.error)
    return result
  }
  await apply('project', { path: root, workspace: id, name: '匿名商城' })
  const project = state().selected
  await apply('setup', { action: 'entry', project, version })
  const iteration = state().current
  const base = { project, iteration, mode: 'existing', workspace: id, version }
  const bind = async () => {
    const proof = (await api.roster()).bots[0].proof
    await apply('setup', { action: 'finish', project, iteration, id: bot.id, verified: true, proof })
  }
  const child = async (actor: string, command: string[], isMcp = false, mode = '') => {
    const executable = isMcp ? 'mcp/server.mjs' : 'sprintkit/scripts/role.mjs'
    const env = {
      HOME: home,
      PATH: process.env.PATH,
      ORCA_CLI_COMMAND: stub,
      ORCA_AGENT_SESSION_ID: actor,
      MODE: mode,
      PHASE: phase,
    }

    sender = actor
    const result = await new Promise<string>((resolve) => {
      const proc = execFile(
        process.execPath,
        [executable, ...(isMcp ? [] : command)],
        { env, timeout: 8000 },
        (_, out, err) => resolve((out || err).trim()),
      )
      proc.stdin!.end(
        isMcp
          ? JSON.stringify({
              id: 1,
              jsonrpc: '2.0',
              method: 'tools/call',
              params: { name: 'sprintkit', arguments: JSON.parse(command[0]) },
            }) + '\n'
          : '',
      )
    })
    sender = '插件'
    flush()
    if (isMcp) return JSON.parse(JSON.parse(result).result.content[0].text)
    return result
  }
  return {
    home,
    root,
    base,
    store,
    state,
    steps,
    options,
    records,
    chats,
    bind,
    start,
    panel,
    apply,
    child,
    phase: (name: string) => {
      phase = name
    },
    mcp: (actor: string, args: Args) => child(actor, [JSON.stringify(args)], true),
    board: () =>
      handlers.boardCommand(
        { op: 'report', args: { project, iteration, kind: 'iteration' } },
        { panel: { surface: 'editor' } },
      ),
    boardCommand: (command: Command, contributionId = 'workbench') =>
      handlers.boardCommand(command, { panel: { surface: 'editor', contributionId } }),
    messages: () => records.filter((x) => x.message),
  }
}

test('工作台看板可切换到同项目的另一迭代，按修订确认，保留需求和执行记录', async (t) => {
  const x = await sandbox(t)
  await x.apply('initialize', { ...x.base, mode: 'record', tasks })
  await x.apply('initialize', { project: x.base.project, version: 'R13', mode: 'record' })
  const before = x.state()
  const old = before.iterations.find((i) => i.version === version)!
  const command = {
    op: 'select',
    args: { project: old.project, iteration: old.id },
    revision: before.revision,
  }
  await assert.rejects(x.boardCommand(command, 'other'), /核对操作和目标/)
  const invalid = await x.boardCommand({ ...command, args: { ...command.args, project: 'other' } })
  assert.match(invalid.error ?? '', /不匹配/)
  const legacy = await x.boardCommand(command, 'center')
  assert.ok(legacy.confirm, legacy.error)
  const preview = await x.boardCommand(command)
  assert.ok(preview.confirm, preview.error)
  assert.deepEqual(x.state(), before)
  assert.equal((await x.boardCommand({ ...command, confirm: preview.confirm })).error, undefined)
  const after = x.state()
  assert.equal(after.current, old.id)
  assert.deepEqual(after.ledger, before.ledger)
  assert.deepEqual(after.assignments, before.assignments)
})

test('迭代总管通过 MCP 核对六条需求、八项分工、资料和绑定', async (t) => {
  const x = await sandbox(t)
  const shared = [
    { kind: 'galaxia', url: 'https://example.invalid/me' },
    { kind: 'yuque', url: 'https://example.invalid/board' },
    { kind: 'prd', url: 'https://example.invalid/iteration' },
  ]
  const items = [
    ...tasks.pages[0].items,
    { externalId: '05', requirementId: '04', title: '对账界面', owner: '丁', scope: 'frontend' },
    { externalId: '06', title: '打印模板', owner: '甲', scope: 'frontend' },
    { externalId: '07', title: '批量编辑', owner: '乙', scope: 'frontend' },
    { externalId: '08', title: '生产单优化', owner: '丙', scope: 'frontend' },
  ]
  await x.apply('initialize', { ...x.base, links: shared, tasks: assignmentPage(items.slice(0, 6)) })
  await x.apply('initialize', {
    project: x.base.project,
    version,
    mode: 'record',
    tasks: assignmentPage(items.slice(6)),
  })
  for (const id of ['REQ-1', 'REQ-2', 'REQ-3'])
    await x.apply('references', {
      ticket: id,
      items: [{ kind: 'prd', name: id + ' 原型', url: 'https://example.invalid/spec/' + id }],
    })
  const row = x.state().ledger.tickets.find((row) => row.id === 'REQ-1')!
  await x.apply('accept', {
    ticket: row.id,
    id: 'PC-MOCK',
    owner: row.owner,
    result: 'Mock',
    baseline: 'PC-001',
    environment: 'PC Mock',
    expected: '打开商品预览',
    actual: '模拟响应打开预览',
    evidence: '专项测试记录',
    coverage: 'frontend',
    versions: Object.fromEntries(
      Object.entries(row.inputs).filter(([key]) => key !== 'galaxia' && key !== 'yuque'),
    ),
  })
  await x.apply('calibrateStage', {
    project: x.base.project,
    iteration: x.base.iteration,
    ticket,
    stage: 'frontend',
    state: '进行中',
    source: '版本旧记录',
    evidence: '模拟通过，真实接口待联调',
  })
  await x.apply('initialize', {
    project: x.base.project,
    version: 'R13',
    mode: 'record',
    tasks: assignmentPage([{ externalId: '90', title: '其他版本需求', owner: '戊', scope: 'frontend' }]),
  })
  await x.apply('authorizeRoles', { iteration: x.base.iteration, enabled: true })
  await x.apply('bridge', { enabled: true })
  const before = x.state()
  const oldChats = x.chats.length
  const oldMessages = x.messages().length
  const summary = await x.mcp('chat0', { op: 'context' })
  assert.equal(summary.data.role, '迭代总管')
  assert.equal(summary.data.version, version)
  assert.equal(summary.data.count, 6)

  const read = (section: string, args: Args = {}) =>
    x.mcp('chat0', { op: 'context', revision: summary.revision, args: { section, ...args } })
  const rows = (await read('assignments')).data
  assert.deepEqual(
    rows.map((r: Args) => [r.ticket, r.managerBound]),
    [
      ['REQ-1', true],
      ['REQ-2', true],
      ['REQ-3', true],
      ['REQ-4', true],
      ['REQ-5', false],
      ['REQ-6', false],
    ],
  )
  assert.equal(rows[0].managerSession, session('chat1'))
  assert.equal(rows[4].managerSession, undefined)
  assert.equal(rows[0].scope, '全栈')
  assert.equal(rows[0].progress, '进行中')
  assert.equal(rows[4].progress, '未开始')
  const work = []
  for (const { ticket } of rows) work.push(...(await read('work', { ticket })).data)
  assert.equal(work.length, 8)
  assert.deepEqual(work[0], {
    externalId: '0009007199254740993142',
    title: '预览页面',
    owner: '甲',
    scope: '仅前端',
    description: '仅查看已获准的商品',
  })
  assert.equal((await read('summary', { ticket })).data.managerBound, true)
  assert.equal((await read('summary', { ticket })).data.actions, undefined)
  assert.equal((await read('criteria', { ticket })).data[0].result, 'Mock')
  assert.equal((await read('criteria', { ticket })).data[0].coverage, 'frontend')
  const historical = (await read('stages', { ticket })).data.find((s: Args) => s.stage === 'frontend')
  assert.equal(historical.state, '历史进行中')
  assert.equal(historical.completed, false)
  assert.equal(historical.evidence, '模拟通过，真实接口待联调')
  const versionLinks = (await read('materials')).data
  const ticketLinks = []
  for (const { ticket } of rows) ticketLinks.push(...(await read('materials', { ticket })).data)
  assert.equal(versionLinks.length, 3)
  assert.equal(ticketLinks.length, 3)
  assert.ok([...versionLinks, ...ticketLinks].every((link) => link.url === undefined))
  assert.equal((await read('materials', { index: 0 })).data.url, shared[0].url)
  assert.equal((await read('materials', { ticket, index: 0 })).data.url, 'https://example.invalid/spec/REQ-1')
  assert.match((await read('materials', { ticket: 'REQ-6', index: 0 })).error, /资料.*范围/)

  const other = before.ledger.tickets.find((row) => row.externalId === '90')!
  assert.match((await read('summary', { ticket: other.id })).error, /不属于当前迭代/)
  assert.match((await read('work', { ticket, iteration: other.iteration })).error, /不匹配/)
  assert.match((await read('work', { ticket, project: 'elsewhere' })).error, /不匹配/)
  assert.match(
    (
      await x.mcp('chat0', {
        op: 'context',
        revision: summary.revision - 1,
        args: { section: 'work', ticket },
      })
    ).error,
    /修订/,
  )
  assert.match((await x.mcp('chat0', { op: 'accept', args: { ticket } })).error, /已绑定角色/)
  assert.match((await x.mcp('chat0', { op: 'act', args: { ticket, ref: '00000001' } })).error, /不匹配/)
  assert.match(
    (
      await x.mcp('chat1', {
        op: 'context',
        revision: summary.revision,
        args: { section: 'work', ticket: 'REQ-2' },
      })
    ).error,
    /不匹配/,
  )
  assert.deepEqual(x.state(), before)
  assert.equal(x.chats.length, oldChats)
  assert.equal(x.messages().length, oldMessages)
  assert.equal(x.steps().length, 0)
  assert.equal(before.assignments.length, 0)
  await x.apply('authorizeRoles', { iteration: x.base.iteration, enabled: false })
  assert.match((await read('work', { ticket })).error, /未授权|过期/)
})

test('RC7 R12 向导 → 管家 → 迭代总管 → 三个需求总管 → 本人派工，MCP 关闭与开启、增量及重启', async (t) => {
  const x = await sandbox(t)
  await x.bind()
  const args = { ...x.base, delegate: true, steward: true, tasks, links }
  x.phase('初始化')
  await x.apply('initialize', args)
  assert.equal(x.chats.length, 0)
  assert.equal(x.messages().length, 1)
  const offer = x.state().iterations[0].delegation!
  assert.equal(offer.kind, 'bot')
  assert.deepEqual(await readdir(x.root), [])
  assert.equal(existsSync(join(x.home, '.sprintkit', 'endpoint')), false)
  assert.match(await x.child('chat9', ['act', offer.ref]), /角色|授权/)
  x.phase('管家接手')
  assert.match(await x.child('bot-self', ['steward', offer.ref]), /等待迭代总管/)
  assert.equal(x.chats.length, 1)
  const role = x.state().iterations[0].delegation!
  assert.equal(role.kind, 'iteration')
  assert.equal(role.actor, session('chat0'))
  assert.equal(x.state().ledger.tickets.length, 3)
  assert.deepEqual(
    x.state().ledger.tickets.map((row) => row.scope),
    ['fullstack', 'frontend', 'backend'],
  )
  x.phase('补齐需求总管')
  assert.match(await x.child('chat0', ['act', role.ref]), /3 个需求/)
  assert.equal(x.chats.length, 4)
  assert.equal(x.messages().filter((m) => m.target === 'chat0').length, 1)
  assert.equal(x.steps().filter((step) => step.body).length, 0)
  assert.match(await x.child('chat0', ['act', role.ref]), /没有重复/)
  assert.equal(x.state().assignments.length, 0)
  x.phase('补 PRD')
  await x.apply('references', { ticket, items: [prd] })
  assert.deepEqual(
    x
      .messages()
      .slice(-2)
      .map((r) => r.target),
    ['chat1', 'chat0'],
  )
  assert.ok(
    x
      .messages()
      .slice(-2)
      .every((r) => r.message.includes('新增PRD')),
  )
  const count = x.messages().length
  x.phase('重开复用')
  await x.start()
  await x.apply('initialize', args)
  await x.apply('references', { ticket, items: [prd] })
  const link = x.state().ledger.tickets[0].links![0]
  await x.apply('references', { ticket, items: [{ id: link.id, read: true }] })
  assert.equal(x.messages().length, count)
  const summary = JSON.parse(await x.child('chat1', ['context']))
  assert.equal(summary.data.ticket, ticket)
  const part = JSON.parse(await x.child('chat1', ['context', 'materials', String(summary.revision), '0']))
  assert.equal(part.data.url, prd.url)
  assert.match(await x.child('chat2', ['context', 'materials', String(summary.revision), '0']), /范围/)
  assert.match(await x.child('chat1', ['context', 'assignments', String(summary.revision)]), /角色/)
  assert.ok((await x.mcp('chat1', { op: 'context' })).error)
  x.phase('本人派工')
  const dispatch = { ticket, stage, viaManager: true }
  await x.apply('dispatch', dispatch)
  const ref = x.state().pending[0].order!.ref
  assert.match(await x.child('chat2', ['act', ref]), /授权/)
  const submitted = await x.child('chat1', ['act', ref])
  assert.match(submitted, /已提交/)
  assert.match(await x.child('chat1', ['act', ref]), /勿重发/)
  assert.deepEqual(
    x.steps().map((x) => x.cmd),
    ['bot list', 'orchestration run-create', 'orchestration worker-start'],
  )
  const sent = x.steps().at(-1)!
  assert.deepEqual(
    x.records.filter((e) => e.phase === '本人派工').map((x) => x.command),
    ['agent send', 'orchestration run-create', 'orchestration task-list', 'orchestration worker-start'],
  )
  assert.equal(sent.actor, 'chat1')
  assert.equal(which(sent.args, '--run'), 'run_demo')
  assert.ok(sent.args.includes('--keep-open'))
  assert.match(sent.body, /只读/)
  assert.match(sent.body, /保护已有改动/)
  assert.doesNotMatch(sent.body, /筛选条件|订单对账|example.invalid|--from|"scope"|\/Users\//)
  x.phase('核对收据')
  x.options.proofChanged = true
  await assert.rejects(x.apply('collect', { ticket, stage }))
  x.options.proofChanged = false
  x.options.wrong = true
  await assert.rejects(x.apply('collect', { ticket, stage }))
  x.options.wrong = false
  await x.apply('collect', { ticket, stage })
  assert.equal(x.state().assignments[0].receipt.state, 'running')
  assert.equal(x.state().management[ticket].executor, 'manager')
  await x.apply('bridge', { enabled: true })
  const own = await x.mcp('worker', { op: 'context' })
  assert.equal(own.data.stage, 'analysis')
  const work = await x.mcp('worker', { op: 'context', revision: own.revision, args: { section: 'work' } })
  assert.equal(work.data.length, 2)
  assert.ok((await x.mcp('worker', { op: 'read' })).error)
  assert.ok(
    (await x.mcp('worker', { op: 'context', revision: own.revision, args: { ticket: 'REQ-2' } })).error,
  )
  assert.ok((await x.mcp('worker', { op: 'context', args: { section: 'work', actor: 'chat1' } })).error)
  const material = await x.mcp('worker', {
    op: 'context',
    revision: own.revision,
    args: { section: 'materials', index: 0 },
  })
  assert.equal(material.data.url, prd.url)
  x.phase('进度回读')
  x.options.done = true
  const report = await x.mcp('chat1', { op: 'progress' })
  assert.match(report.message, /1 次执行结束/)
  await x.mcp('chat1', { op: 'progress' })
  assert.equal(x.messages().filter((x) => x.phase === '进度回读').length, 1)
  assert.ok((await x.mcp('worker', { op: 'context' })).error)
  assert.ok(
    (await x.mcp('chat1', { op: 'context', revision: own.revision, args: { section: 'work' } })).error,
  )
  x.options.done = false
  x.phase('接续原会话')
  await x.apply('dispatch', { ...dispatch, follow: true, note: '补充异常分支' })
  const next = x.state().pending[0].order!.ref
  const answer = await x.mcp('chat1', { op: 'act', args: { ref: next } })
  assert.match(answer.message, /已提交/)
  assert.equal(which(x.steps().at(-1)!.args, '--to'), 'dispatch:ctx_1')
  x.phase('重启回收')
  await x.start()
  assert.equal(x.state().assignments.length, 2)
  assert.equal(x.state().pending.length, 0)
  assert.equal(x.steps().filter((s) => s.cmd.endsWith('worker-start')).length, 1)
  assert.equal(x.state().assignments[1].receipt.retained, true)
  assert.ok(
    x
      .messages()
      .every(
        (row) =>
          !/(--from|--agent|--spec|agent launch|orca_session_id:|ctx_|run_|task_|\{"|https?:|[a-f0-9]{20})/.test(
            row.message,
          ),
      ),
  )
  assert.deepEqual(await readdir(x.root), [])
  if (process.env.SPRINTKIT_TRACE_DIR) {
    const trace = {
      version,
      scope: '独立 Skill 与 MCP 进程、临时工作区、受控 CLI，长度按 Unicode 码点计，仅含 SprintKit 正文',
      baseline: {
        iteration: [2893, 3049, 3241],
        ticket: 1394,
        order: 2189,
        worker: 1143,
        nativePreambleApprox: 4083,
      },
      events: x.records.map((r) => ({
        ...r,
        executor:
          ['orchestration worker-start', 'orchestration run-create', 'bot list'].includes(r.command) ||
          r.target === '阶段执行者'
            ? '原会话 Skill / MCP'
            : 'Core',
      })),
      counts: Object.fromEntries(
        [...new Set([...x.records.map((r) => r.phase), '重开复用'])].map((phase) => [
          phase,
          x.messages().filter((x) => x.phase === phase).length,
        ]),
      ),
    }
    await writeFile(join(process.env.SPRINTKIT_TRACE_DIR, 'role-trace.json'), JSON.stringify(trace, null, 2))
  }
})

test('RC7 关闭 MCP 的插件代办、旧摘要迁移、单条授权、同址更新、资料改名与撤回', async (t) => {
  const x = await sandbox(t)
  const args = { ...x.base, tasks, links }
  await x.apply('initialize', args)
  assert.equal(x.chats.length, 4)
  assert.equal(x.messages().length, 4)
  assert.ok(!existsSync(join(x.home, '.sprintkit')))
  const old = x.state()
  for (const actor of [old.iterations[0], ...Object.values(old.management)]) {
    delete actor.delivered
    actor.handoff = 'old-digest'
  }
  x.store.set('current', encode(old))
  await x.start()
  await x.apply('initialize', args)
  assert.equal(x.messages().length, 4)
  await x.apply('references', { ticket, items: [prd] })
  const id = x.state().ledger.tickets[0].links![0].id
  assert.equal(x.messages().length, 6)
  const one = { ticket, id }
  await x.apply('material', one)
  await x.apply('material', one)
  assert.deepEqual(
    x
      .messages()
      .filter((m) => m.message.includes(prd.url))
      .map((m) => m.target),
    ['chat1'],
  )
  assert.equal(x.messages().length, 7)
  const same = { ticket, items: [{ id, updated: true }], eventId: 'update-v2' }
  await x.apply('references', same)
  await x.apply('references', same)
  assert.equal(x.messages().length, 9)
  assert.match(x.messages().at(-1)!.message, /第 2 版/)
  await x.apply('references', { ticket, items: [{ id, name: '规格稿' }] })
  assert.match(x.messages().at(-1)!.message, /更名为规格稿/)
  await x.apply('references', { ticket, items: [{ id, url: prd.url + '/changed' }] })
  assert.match(x.messages().at(-1)!.message, /第 3 版/)
  const remove = { ticket, items: [{ id, remove: true }] }
  await x.apply('references', remove)
  await x.apply('references', remove)
  assert.equal(x.messages().length, 15)
  assert.match(x.messages().at(-1)!.message, /撤回规格稿/)
  assert.equal(x.state().ledger.tickets[0].inputs.prd, undefined)
  await assert.rejects(x.apply('material', one))
  await x.apply('dispatch', { ticket, stage })
  assert.equal(x.state().management[ticket].executor, 'plugin')
  assert.equal(x.messages().at(-1)?.target, '直接阶段')
  assert.match(x.messages().at(-1)!.message, /仅查看已获准的商品/)
  assert.doesNotMatch(x.messages().at(-1)!.message, /https?:|\{"|--from/)
  assert.equal(x.steps().length, 0)
})

test('RC7 原消息只有恢复号时先回查原修订，后补新变更，不吞通知或波及其他需求', async (t) => {
  const x = await sandbox(t)
  await x.apply('initialize', { ...x.base, tasks })
  x.options.lost = true
  await assert.rejects(x.apply('references', { ticket, items: [prd] }))
  assert.ok(x.state().pending[0].requestId)
  await x.start()
  await x.apply('references', { ticket, items: [{ kind: 'design', url: 'https://example.invalid/design' }] })
  assert.equal(x.state().pending.length, 0)
  const sent = x.messages().slice(4)
  assert.deepEqual(
    sent.map((r) => r.target),
    ['chat1', 'chat1', 'chat0'],
  )
  assert.match(sent[0].message, /新增PRD/)
  assert.doesNotMatch(sent[1].message, /PRD/)
  assert.match(sent[1].message, /新增Figma/)
  assert.match(sent[2].message, /新增PRD.*新增Figma/)
  assert.equal(x.records.filter((r) => r.command === 'agent wait').length, 1)
  await x.apply('initialize', { ...x.base, tasks })
  assert.equal(x.messages().length, 7)
})

test('RC7 同名按编号独立，改派、快照移除与范围确认分开通知，单独建会话复用同一交接', async (t) => {
  const x = await sandbox(t)
  const source = structuredClone(tasks)
  source.pages[0].items[3].title = '筛选条件'
  source.pages[0].items[3].scope = 'frontend'
  const args = { ...x.base, tasks: source, createRequirements: false }
  await x.apply('initialize', args)
  assert.equal(x.chats.length, 1)
  await x.apply('manager', { ticket: 'REQ-2' })
  await x.apply('manager', { ticket: 'REQ-2' })
  assert.equal(x.messages().length, 2)
  await x.apply('initialize', { ...args, createRequirements: true })
  assert.equal(x.messages().length, 4)
  assert.equal(new Set(x.chats.map((x) => x.title)).size, 4)
  assert.ok(!x.messages().some((x) => /\{"|https?:|orca_session_id:/.test(x.message)))
  const old = x.state().management['REQ-2'].manager
  source.pages[0].items[2].owner = '甲'
  source.pages[0].items[2].scope = 'backend'
  source.pages[0].items.pop()
  await x.apply('initialize', args)
  assert.equal(x.messages().length, 7)
  assert.match(x.messages().at(-1)!.message, /改为甲.*范围待确认.*来源未再出现/)
  await assert.rejects(x.apply('dispatch', { ticket: 'REQ-3', stage }), /分工缺失/)
  await x.apply('scope', { ticket: 'REQ-2', scope: 'backend' })
  assert.match(x.messages().at(-1)!.message, /仅前端调整为仅后端/)
  assert.equal(x.state().management['REQ-2'].manager, old)
  const n = x.messages().length
  await x.apply('initialize', args)
  assert.equal(x.messages().length, n)
})

test('RC7 明确拒绝可撤销，结果未知只查原 Run；首次没有隐式 task-list、未授权不能领取', async (t) => {
  for (const mode of ['fenced', 'lost']) {
    const x = await sandbox(t)
    await x.apply('initialize', { ...x.base, tasks })
    const dispatch = { ticket, stage, viaManager: true }
    await x.apply('dispatch', dispatch)
    const item = x.state().pending[0],
      ref = item.order!.ref
    assert.equal(item.order!.phase, 'waiting')
    await assert.rejects(x.apply('collect', { ticket, stage }))
    assert.ok(!x.records.some((r) => r.command === 'orchestration task-list'))
    const answer = await x.child('chat1', ['act', ref], false, mode)
    assert.match(answer, mode === 'lost' ? /结果未知/ : /明确拒绝/)
    await x.start()
    await assert.rejects(x.apply('dispatch', dispatch))
    const recover = { key: item.key, reason: '核实原始请求', verified: true, absent: true, cancel: true }
    if (mode === 'lost') {
      await assert.rejects(x.apply('recover', recover))
      await x.apply('collect', { ticket, stage })
      assert.equal(x.state().assignments[0].receipt.dispatch, 'ctx_1')
    } else {
      await x.apply('recover', recover)
      assert.equal(x.state().assignments.length, 0)
    }
    assert.equal(x.steps().filter((x) => x.cmd.endsWith('worker-start')).length, 1)
  }
})

test('RC7 已授权迭代总管分批恢复，重放只补缺项，管家用途和确认后范围变化阻断', async (t) => {
  const x = await sandbox(t)
  await x.bind()
  x.options.botPaused = true
  await assert.rejects(x.apply('initialize', { ...x.base, tasks, steward: true }), /管家不可用/)
  x.options.botPaused = false
  await x.apply('initialize', { ...x.base, tasks, delegate: true })
  const order = x.state().iterations[0].delegation!
  x.options.badLaunch = 3
  assert.match(await x.child('chat0', ['act', order.ref]), /离线|无响应/)
  assert.equal(x.chats.length, 3)
  await x.start()
  assert.match(await x.child('chat0', ['act', order.ref]), /结果未知/)
  assert.equal(x.chats.length, 3)
  const pending = x.state().pending[0]
  await x.apply('recover', { key: pending.key, verified: true, reason: '找回原会话' })
  await x.apply('authorizeRoles', { iteration: x.base.iteration, enabled: false })
  await x.apply('initialize', { ...x.base, delegate: true, bindings: { 'REQ-2': session('chat2') } })
  const replacement = x.state().iterations[0].delegation!
  assert.match(await x.child('chat0', ['act', replacement.ref]), /已核对/)
  assert.equal(x.chats.length, 4)
  assert.equal(x.state().management['REQ-2'].manager, session('chat2'))
  await x.apply('dispatch', { ticket, stage, viaManager: true })
  await x.apply('references', { ticket, items: [prd] })
  assert.match(await x.child('chat1', ['act', x.state().pending[0].order!.ref]), /已变化/)
  assert.equal(x.steps().length, 0)
})

test('RC7 模板字段与证据保留，版本视图不暴露旧 JSON 事件、表格语法或截断片段', async (t) => {
  const x = await sandbox(t)
  await x.apply('initialize', { ...x.base, tasks })
  await x.apply('accept', {
    ticket,
    id: 'A1',
    owner: '甲',
    environment: '隔离',
    versions: {},
    expected: '能查看',
    actual: '已查看',
    result: '已验收',
    evidence: '记录 E1',
    baseline: 'B1',
  })
  const data = x.state()
  data.events.push({
    at: new Date().toISOString(),
    op: 'dispatch',
    target: ticket,
    detail: '派工 {"receipt":"ctx_hidden","fragment":"未完',
  })
  x.store.set('current', encode(data))
  const view = (await x.board()).data as { format: string; rows: { label: string; value: string }[] }
  assert.equal(view.format, 'table')
  const text = view.rows.map((x) => x.value).join('')
  assert.match(text, /记录 E1/)
  assert.doesNotMatch(text, /ctx_hidden|fragment|未完|\| --|\{"|###/)
  const content = (await x.panel({ op: 'report', args: { iteration: x.base.iteration } })).data as string
  assert.match(content, /\| 字段 \| 内容/)
  await x.apply('config', {
    level: 'iteration',
    iteration: x.base.iteration,
    fields: {
      'report.iteration': {
        style: '自定义摘要',
        format: 'markdown',
        fields: [{ key: 'progress', label: '交付进展', required: true }],
      },
    },
  })
  const custom = (await x.board()).data as typeof view
  assert.equal(custom.format, 'markdown')
  assert.deepEqual(
    custom.rows.map((x) => x.label),
    ['交付进展'],
  )
})

test('RC7 总管本人重试失败任务沿用显式 Run、Task 和原正文，不重建或借用其他身份', async (t) => {
  const x = await sandbox(t)
  await x.apply('initialize', { ...x.base, tasks })
  const args = { ticket, stage, viaManager: true }
  await x.apply('dispatch', args)
  const first = x.state().pending[0].order!
  assert.match(await x.child('chat1', ['act', first.ref]), /已提交/)
  x.options.failed = true
  await x.apply('collect', { ticket, stage })
  assert.equal(x.state().assignments[0].receipt.state, 'failed')
  await assert.rejects(x.apply('dispatch', { ticket, stage }), /原 Run/)
  x.options.failed = false
  await x.apply('dispatch', { ...args, follow: true })
  const retry = x.state().pending[0].order!
  assert.equal(retry.mode, '重试原任务')
  assert.match(await x.child('chat1', ['act', retry.ref]), /已提交/)
  const step = x.steps().at(-1)!
  assert.equal(step.actor, 'chat1')
  assert.equal(which(step.args, '--retry-of'), 'ctx_1')
  assert.equal(which(step.args, '--task'), 'task_1')
  assert.equal(which(step.args, '--run'), 'run_demo')
  assert.ok(!step.body)
  await x.apply('collect', { ticket, stage })
  assert.equal(x.state().assignments[1].receipt.dispatch, 'ctx_2')
})

test('RC7 已授权自动阶段由同一总管领取，重启不重复，没有授权时角色操作失败', async (t) => {
  const x = await sandbox(t)
  await x.apply('initialize', { ...x.base, delegate: true, tasks })
  const order = x.state().iterations[0].delegation!
  await x.child('chat0', ['act', order.ref])
  await x.apply('config', { level: 'ticket', ticket, fields: { 'role.analysis.auto': true } })
  await x.apply('automate', { ticket, enabled: true })
  await x.start()
  const pending = x.state().pending[0]
  assert.equal(pending.job?.manager, session('chat1'))
  assert.equal(pending.order?.phase, 'waiting')
  const n = x.messages().length
  await x.start()
  assert.equal(x.messages().length, n)
  assert.equal(x.steps().length, 0)
  await x.apply('authorizeRoles', { iteration: x.base.iteration, enabled: false })
  assert.match(await x.child('chat1', ['act', pending.order!.ref]), /通道/)
  assert.equal(x.steps().length, 0)
})

test('RC7 单独建立总管经分层交接只处理指定需求，MCP 管理目录不含原始状态', async (t) => {
  const x = await sandbox(t)
  await x.apply('initialize', { ...x.base, delegate: true, createRequirements: false, tasks, links })
  assert.equal(x.chats.length, 1)
  await x.apply('manager', { ticket })
  assert.equal(x.chats.length, 1)
  await x.apply('bridge', { enabled: true })
  const read = await x.mcp('operator', { op: 'read' })
  assert.ok(read.state.revision > 0)
  assert.doesNotMatch(
    JSON.stringify(read),
    /\.invalid|orca_session_id|\.sprintkit|assignments|pending|manager|\.spec/,
  )
  const order = x.state().iterations[0].delegation!
  assert.deepEqual(order.tickets, [ticket])
  assert.match((await x.mcp('chat0', { op: 'act', args: { ref: order.ref } })).message, /已核对/)
  assert.equal(x.chats.length, 2)
  assert.ok(!x.state().management['REQ-2'].manager)
  const detail = await x.mcp('operator', { op: 'inspectScope', args: { ticket } })
  assert.equal(detail.data.managerBound, true)
  assert.doesNotMatch(JSON.stringify(detail), /invalid|orca_session_id/)
  assert.ok((await x.mcp('chat1', { op: 'inspectScope', args: { ticket: 'REQ-2' } })).error)
  assert.ok((await x.mcp('chat1', { op: 'context', args: { project: 'other' } })).error)
})
