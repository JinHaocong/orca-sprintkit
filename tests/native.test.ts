import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { Writable } from 'node:stream'
import { test } from 'node:test'

import type { Args, CLI, Receipt, Start } from '../plugin/src/domain.ts'
import { Native } from '../plugin/src/native.ts'

const workspace = 'id:repo-1::/sample/已有 工作区'
const manager = 'orca_session_id:manager-1'
const session = 'orca_session_id:worker-1'
const run = 'run_example-9007199254740993123456789'
const task = 'task_001'
const dispatch = 'ctx_001'
const choice = { agent: 'codex', model: 'sample/v1', effort: 'high' }
const input: Start = {
  ...choice,
  manager,
  workspace,
  cwd: '/sample/仓库',
  keep: true,
  title: '验收',
  spec: '按授权只读检查\n包含 "引号" 和 $HOME 的文本',
}
const ids = { runId: run, taskId: task, dispatchId: dispatch, orcaSessionId: session }
const previous: Receipt = { run, task, dispatch, session, state: 'done' }
const local = ['--environment', 'local', '--json']
const full = ['--full', ...local]

/** 不调用任何宿主，返回已经剥离 result 的固定样例。 */
function fixture(...responses: unknown[]) {
  const calls: { args: string[]; cwd?: string }[] = []
  const cli: CLI = async (args, cwd) => {
    calls.push({ args, cwd })
    const next = responses.shift()
    if (next instanceof Error) throw next
    return next
  }
  return { native: new Native(cli), calls }
}

test('注册仅限普通文件夹，Bot 按 ID 区分，创建只提交提议', async () => {
  const bots = [
    { id: '90071992547409931234', name: '管家' },
    { id: '001', name: '管家' },
  ]
  const { native, calls } = fixture(
    { repo: { id: 'proj1', kind: 'folder' } },
    { bots: bots.map((b) => ({ ...b, purpose: '忽略其余字段' })) },
    { offered: true },
  )
  assert.equal(await native.register('/sample/普通 目录'), 'proj1')
  assert.deepEqual(await native.bots(), bots)
  await native.offer('管家', '负责初始化', choice)
  assert.deepEqual(
    calls.map((c) => c.args),
    [
      ['repo', 'add', '--path', '/sample/普通 目录', '--kind', 'folder', ...local],
      ['bot', 'list', ...local],
      [
        'bot',
        'create',
        '--offer',
        '--name',
        '管家',
        '--purpose',
        '负责初始化',
        '--agent',
        'codex',
        '--model',
        'sample/v1',
        '--effort',
        'high',
        ...local,
      ],
    ],
  )
})

test('发现只查当前主机或明确的目标，保留不同提供方的限制和局部失败', async () => {
  const { native, calls } = fixture(
    { agents: [{ id: 'codex', default: true }, { id: 'opencode' }, { id: 'dsh' }, { id: 'claude' }] },
    {
      models: [
        { id: 'a', supportedReasoningEfforts: [{ reasoningEffort: 'high' }] },
        { id: 'b', efforts: ['high', 'low'] },
      ],
    },
    { models: [{ id: 'provider/chat' }], efforts: ['low'] },
    { models: [{ id: 'provider/model' }] },
    new Error('包含敏感信息的原始错误'),
    { agents: [{ id: 'pi' }] },
    { models: [{ id: 'provider/model' }] },
  )
  const info = await native.discover(workspace)
  assert.deepEqual(
    info.map((row) => row.agent),
    ['codex', 'opencode', 'dsh', 'claude'],
  )
  assert.equal(info[0].isDefault, true)
  assert.deepEqual(info[0].models, ['a', 'b'])
  assert.deepEqual(info[0].efforts, ['high', 'low'])
  assert.deepEqual(info[1].efforts, [])
  assert.match(info[1].note, /不支持/)
  assert.match(info[2].note, /Chat/)
  assert.deepEqual(info[3].models, [])
  assert.match(info[3].note, /不可用/)
  assert.doesNotMatch(JSON.stringify(info), /敏感信息/)
  assert.deepEqual(calls[0].args, ['agent', 'installed', '--worktree', workspace, ...local])
  for (const [index, row] of info.entries()) {
    assert.deepEqual(calls[index + 1].args, [
      'agent',
      'models',
      '--agent',
      row.agent,
      '--worktree',
      workspace,
      ...local,
    ])
  }
  const [pi] = await native.discover()
  assert.ok(pi.efforts.includes('xhigh'))
  assert.deepEqual(calls.at(-2)?.args, ['agent', 'installed', ...local])
  assert.deepEqual(calls.at(-1)?.args, ['agent', 'models', '--agent', 'pi', ...local])
})

test('管理会话只在已有工作区创建，按宿主默认 Agent 启动且区分聊天 ID 和 Orca 会话地址', async () => {
  const { native, calls } = fixture(
    { agents: [{ id: 'other' }, { id: 'codex', default: true }] },
    {
      outcome: { kind: 'structured', handle: manager, sessionId: 'chat001' },
      prompt: { outcome: 'journaled' },
    },
    { renamed: true },
    { agents: [{ kind: 'chat', orcaSessionId: manager }] },
  )
  assert.equal(await native.launch('folder:one', '需求总管', '启动词', {}), manager)
  assert.equal(await native.show(manager), manager)
  assert.deepEqual(
    calls.map((c) => c.args),
    [
      ['agent', 'installed', '--worktree', 'folder:one', ...local],
      [
        'agent',
        'launch',
        '--worktree',
        'folder:one',
        '--surface',
        'chat',
        '--prompt',
        '启动词',
        '--agent',
        'codex',
        ...local,
      ],
      ['chat', 'rename', '--session', 'chat001', '--name', '需求总管', ...local],
      ['agent', 'show', manager, ...local],
    ],
  )
})

test('终端回退、投递不明和命名错误均不重复创建，保留可核对的会话地址', async () => {
  const outcome = { kind: 'structured', handle: manager }
  const { native, calls } = fixture(
    { outcome: { kind: 'terminal', handle: 'term_1' } },
    { outcome },
    { launch: { outcome, prompt: { outcome: 'journaled' } } },
    new Error('命名失败'),
  )
  const launch = () => native.launch(workspace, '总管', '启动词', choice)
  await assert.rejects(launch, /终端/)
  await assert.rejects(launch, /orca_session_id:manager-1.*投递/)
  await assert.rejects(launch, /orca_session_id:manager-1.*命名/)
  assert.deepEqual(
    calls.map((c) => c.args[1]),
    ['launch', 'launch', 'launch', 'rename'],
  )
})

test('查验拒绝已关闭、重复、非聊天及身份不匹配的会话', async () => {
  const chat = { kind: 'chat', orcaSessionId: manager }
  for (const agents of [
    [],
    [chat, chat],
    [{ ...chat, kind: 'terminal' }],
    [{ ...chat, state: 'closed' }],
    [{ ...chat, orcaSessionId: session }],
  ]) {
    await assert.rejects(fixture({ agents }).native.show(manager), /核对/)
  }
})

test('插件以自身身份独立创建 Run 后派工，后续显式使用原 Run，可关闭保留', async () => {
  const { native, calls } = fixture(
    { run: { id: run } },
    { ...ids, status: 'ready' },
    { ...ids, taskId: 'task_002', dispatchId: 'ctx_002', state: 'running' },
  )
  assert.deepEqual(await native.start(input), { ...previous, state: 'running' })
  const second = await native.start({ ...input, run, keep: false })
  assert.equal(second.dispatch, 'ctx_002')
  assert.equal(second.run, run)
  const start = [
    'orchestration',
    'worker-start',
    '--run',
    run,
    '--worktree',
    workspace,
    '--agent',
    'codex',
    '--model',
    'sample/v1',
    '--effort',
    'high',
  ]
  const spec = ['--task-title', input.title, '--spec', input.spec, ...full]
  assert.deepEqual(
    calls.map((c) => c.args),
    [
      ['orchestration', 'run-create', '--objective', input.title, ...full],
      [...start, '--keep-open', ...spec],
      [...start, ...spec],
    ],
  )
  assert.ok(calls.every((c) => c.cwd === input.cwd))
})

test('需求同名仍各建 Run，缺少唯一默认 Agent 或 Run ID 时禁止派工', async () => {
  const { native, calls } = fixture(
    { runId: 'r1' },
    { taskId: 't1', dispatchId: 'd1', status: 'ready' },
    { id: 'r2' },
    { taskId: 't2', dispatchId: 'd2', status: 'ready' },
    { agents: [{ id: 'a' }, { id: 'b' }] },
    { runId: 42 },
  )
  assert.equal((await native.start(input)).run, 'r1')
  assert.equal((await native.start(input)).run, 'r2')
  await assert.rejects(native.start({ ...input, agent: '' }), /Agent/)
  await assert.rejects(native.start(input), /核对/)
  assert.equal(calls.filter((c) => c.args[1] === 'worker-start').length, 2)
})

test('创建 Run 的结果未确认时保留 Run，不能继续派工或重试', async () => {
  const { native, calls } = fixture(Object.assign(new Error('宿主无响应'), { runId: run }))
  assert.deepEqual(await native.start(input), { run, task: '', dispatch: '', session: '', state: 'unknown' })
  assert.deepEqual(
    calls.map((c) => c.args[1]),
    ['run-create'],
  )
})

test('缺省保留 Worker，未确认存活时禁止将任务标为运行中', async () => {
  const { native, calls } = fixture(
    { ...ids, status: 'ready' },
    { ...ids, taskStatus: 'running', observation: { liveness: 'unverifiable' } },
  )
  const start = { ...input, run }
  Reflect.deleteProperty(start, 'keep')
  assert.equal((await native.start(start)).state, 'running')
  assert.ok(calls[0].args.includes('--keep-open'))
  assert.deepEqual(await native.check(dispatch), { ...previous, state: 'unknown' })
})

test('续做由原调用进程发送给原 Dispatch，识别并保留新任务，不新开 Run 或 Worker', async () => {
  const followUp = { runId: run, taskId: 't2', dispatchId: 'd2', status: 'ready' }
  const { native, calls } = fixture({ messageId: 'msg', followUp }, { keepOpen: true })
  assert.deepEqual(await native.follow({ ...input, run }, previous), {
    run,
    task: 't2',
    dispatch: 'd2',
    session: '',
    state: 'running',
  })
  assert.deepEqual(calls, [
    {
      args: [
        'orchestration',
        'send',
        '--run',
        run,
        '--to',
        'dispatch:' + dispatch,
        '--subject',
        input.title,
        '--body',
        input.spec,
        ...full,
      ],
      cwd: input.cwd,
    },
    { args: ['orchestration', 'worker-keep-open', '--dispatch', 'd2', ...full], cwd: input.cwd },
  ])
})

test('普通邮件回执、旧任务回执和保留失败均待核对，绝不复用旧完成状态', async () => {
  const { native, calls } = fixture(
    { messageId: 'msg', status: 'done' },
    { ...ids, status: 'ready' },
    { followUp: { taskId: 't2', dispatchId: 'd2', status: 'ready' } },
    new Error('保留失败'),
  )
  const mail = await native.follow(input, previous)
  assert.deepEqual(mail, { run, task: '', dispatch: '', session: '', state: 'unknown' })
  const old = await native.follow(input, previous)
  assert.equal(old.state, 'unknown')
  assert.equal(old.dispatch, '')
  assert.equal(old.task, '')
  const next = await native.follow(input, previous)
  assert.equal(next.dispatch, 'd2')
  assert.equal(next.state, 'unknown')
  assert.equal(calls.length, 4)
})

test('worker-show 按 Dispatch 核对，只有明确的任务结果才允许完成', async () => {
  const data = {
    run: { id: run },
    task: { id: task, status: 'completed' },
    dispatch: { id: dispatch, terminalHandle: session },
    resource: { state: 'active' },
  }
  const { native, calls } = fixture(
    data,
    { ...ids, taskStatus: 'in_progress' },
    { ...ids, dispatchStatus: 'failed', taskStatus: 'ready' },
    { ...ids, status: 'outcome_unknown' },
    { ...ids, resource: { state: 'released' } },
    { ...ids, stopReason: 'lost', state: 'active' },
    { ...ids, dispatchId: 'ctx_other', status: 'done' },
    new Error('宿主断开'),
  )
  assert.deepEqual(await native.check(dispatch), previous)
  const states = ['running', 'failed', 'unknown', 'unknown', 'unknown', 'unknown', 'unknown']
  for (const state of states) {
    const checked = await native.check(dispatch)
    assert.equal(checked.state, state)
    assert.equal(checked.dispatch, dispatch)
  }
  assert.equal(calls.length, 8)
  for (const call of calls)
    assert.deepEqual(call.args, ['orchestration', 'worker-show', '--dispatch', dispatch, ...full])
})

test('缺标识、错 Run、超时与矛盾回执均保持待核对，保留已知 ID', async () => {
  const { native, calls } = fixture(
    { ...ids, taskId: 1, status: 'ready' },
    { ...ids, runId: 'other', status: 'ready' },
    new Error('超时'),
    { ...ids },
    { ...ids, status: 'ready', runId: 5 },
    { ...ids, taskStatus: 'completed', dispatchStatus: 'running' },
  )
  const partial = await native.start({ ...input, run })
  assert.deepEqual(partial, { ...previous, task: '', state: 'unknown' })
  for (let n = 0; n < 4; n++) {
    const result = await native.start({ ...input, run })
    assert.equal(result.run, run)
    assert.equal(result.state, 'unknown')
  }
  assert.equal((await native.check(dispatch)).state, 'unknown')
  assert.equal(calls.length, 6)
})

test('不可信参数在宿主调用前被拒绝，严禁跨 Run、动态目标或创建新工作区', async () => {
  const { native, calls } = fixture()
  for (const bad of [
    'active',
    'current',
    'new-child',
    'new-top-level',
    'name:重名',
    'path:../a',
    'id:repo::/tmp/../a',
    '--repo',
    '',
  ]) {
    await assert.rejects(native.launch(bad, '总管', '启动词', choice))
    await assert.rejects(native.discover(bad))
    await assert.rejects(native.start({ ...input, workspace: bad }))
  }
  for (const fields of [
    { manager: 'term_1' },
    { manager: 'orca_session_id:x\n--on' },
    { cwd: '../' },
    { title: '--on' },
    { spec: 'a\0b' },
    { model: '' },
    { agent: '--on' },
    { agent: 'opencode' },
    { run: 123 },
    { agent: false },
    { keep: 'true' },
  ]) {
    await assert.rejects(native.start({ ...input, ...fields } as Start))
  }
  await assert.rejects(native.register('普通目录'))
  await assert.rejects(native.offer('管家', '用途', { effort: 'high' }))
  await assert.rejects(native.show('provider-session'))
  await assert.rejects(native.check('dispatch:ctx_other'))
  await assert.rejects(native.follow({ ...input, run: 'other' }, previous))
  await assert.rejects(native.follow(input, { ...previous, state: 'unknown' }))
  await assert.rejects(native.follow(input, { ...previous, dispatch: '--on' }))
  assert.equal(calls.length, 0)
})

test('拒绝数字型 ID、错误的项目类型及无效的模型目录，不将缺失信息当成成功', async () => {
  const { native, calls } = fixture(
    { repo: { id: 42 } },
    { id: 'git', kind: 'git' },
    { bots: [{ id: 100, name: '迭代管家' }] },
    { agents: [{ id: 1 }] },
    { agents: [{ id: 'claude' }] },
    { models: [{ id: 42 }] },
    { offered: false },
  )
  await assert.rejects(native.register('/sample/folder'), /标识/)
  await assert.rejects(native.register('/sample/folder'), /类型/)
  await assert.rejects(native.bots(), /标识/)
  await assert.rejects(native.discover(), /标识/)
  const [row] = await native.discover()
  assert.deepEqual(row.models, [])
  assert.match(row.note, /不可用/)
  await assert.rejects(native.offer('初始化管家', '按需初始化', {}), /未被受理/)
  assert.equal(calls.length, 7)
})

test('默认调用在 execFile 边界隔离，正文走 stdin，非零退出也保留可核对的标识', async (t) => {
  const commands: string[][] = []
  const bodies: string[] = []
  const replies = [
    { ok: false, error: { data: { ...ids, status: 'outcome_unknown' } } },
    { ok: true, result: { followUp: { taskId: 't2', dispatchId: 'd2', status: 'ready' } } },
    { ok: false, error: { message: '不回显的原始错误', details: { operationId: 'op1' } } },
  ]
  t.mock.method(
    childProcess,
    'execFile',
    (
      _exe: string,
      args: string[],
      options: Args,
      callback: (error: Error | null, stdout: string) => void,
    ) => {
      assert.equal(options.shell, false)
      commands.push(args)
      const reply = replies.shift()
      const stdin = new Writable({
        write(chunk, _encoding, done) {
          bodies.push(chunk.toString())
          done()
        },
      })
      stdin.on('finish', () =>
        callback(reply?.ok ? null : new Error('不回显的原始错误'), JSON.stringify(reply)),
      )
      return { stdin }
    },
  )
  const native = new Native()
  assert.deepEqual(await native.start({ ...input, run }), { ...previous, state: 'unknown' })
  assert.equal((await native.follow({ ...input, run, keep: false }, previous)).dispatch, 'd2')
  await assert.rejects(
    native.launch(workspace, '总管', '启动词', choice),
    (error) =>
      error instanceof Error &&
      error.message.includes('op1') &&
      !error.message.includes('原始错误') &&
      !JSON.stringify(error).includes('原始错误'),
  )
  assert.deepEqual(bodies, [input.spec, input.spec])
  assert.equal(commands.length, 3)
  assert.ok(commands[0].includes('--spec-file'))
  assert.ok(commands[1].includes('--body-file'))
  assert.ok(commands.every((command) => !command.includes(input.spec)))
})

test('失败保留原 Task 定向重试，回看仅查已知 Dispatch 的转录', async () => {
  const { native, calls } = fixture(
    { ...ids, dispatchId: 'next-attempt', state: 'ready' },
    { dispatchId: 'next-attempt', output: '回执摘要' },
  )
  const next = await native.retry({ ...input, run }, { ...previous, state: 'failed' })
  assert.equal(next.state, 'running')
  assert.equal(next.task, task)
  assert.equal(calls[0].args[calls[0].args.indexOf('--retry-of') + 1], dispatch)
  assert.ok(!calls[0].args.includes('--spec'))
  assert.match(await native.readWorker(next.dispatch), /回执摘要/)
  assert.ok(calls[1].args.includes('transcript'))
  await assert.rejects(() => native.retry({ ...input, run }, previous), /失败/)
})

test('RC4 结构化启动句柄、裸会话 UUID、places 与旧地址按工作区核对，严格区分原生聊天', async () => {
  const raw = '10000000-0000-4100-8100-000000000000'
  const wt = 'sample::/sample/fixture::workspace:20000000-0000-4200-8200-000000000000'
  const handle = 'structured-agent-session-' + raw,
    address = 'orca_session_id:' + raw
  const launch = {
    outcome: { kind: 'structured', sessionId: raw, handle, tabId: handle },
    worktreeId: wt,
    prompt: { outcome: 'journaled' },
  }
  const agent = {
    kind: 'chat',
    hostId: 'local',
    worktreeId: wt,
    workspace: 'R1',
    orcaSessionId: raw,
    paneKey: handle + ':pane',
    state: 'done',
  }
  const place = { kind: 'chat', orcaSessionId: raw, places: [agent] }
  const hostScope = { hostIds: ['local'], omittedHostIds: [] }
  const { native, calls } = fixture(
    { agents: [], hostScope },
    launch,
    place,
    { agents: [agent], hostScope },
    { renamed: true },
    place,
  )
  assert.equal(await native.launch('id:' + wt, '迭代总管', '只读', choice), address)
  assert.equal(await native.show(address, wt), address)
  assert.deepEqual(calls[2].args, ['agent', 'show', address, ...local])
  assert.deepEqual(calls[4].args, ['chat', 'rename', '--session', raw, '--name', '迭代总管', ...local])
  for (const fake of [
    { ...place, places: [] },
    { ...place, places: [agent, agent] },
    { ...place, places: [{ ...agent, worktreeId: 'wrong' }] },
    { ...place, places: [{ ...agent, hostId: 'ssh:test' }] },
    { ...place, places: [{ ...agent, orcaSessionId: '30000000-0000-4300-8300-000000000000' }] },
    { ...place, kind: 'terminal' },
  ]) {
    await assert.rejects(() => fixture(fake).native.show(address, wt))
  }
  const bad = fixture({ agents: [] }, { ...launch, outcome: { ...launch.outcome, handle: handle + 'bad' } })
  await assert.rejects(() => bad.native.launch('id:' + wt, '总管', '只读', choice))
  assert.equal(bad.calls.length, 2)
})

test('RC4 嵌套投递回执、明确拒绝与原消息成功回查', async () => {
  const sid = '80000000-0000-4000-8000-000000000001',
    manager = 'orca_session_id:' + sid
  const received = {
    status: 'accepted',
    receipt: { kind: 'chat', orcaSessionId: sid, requestId: 'req-demo', chat: { sessionId: sid } },
    mutation: { requestId: 'req-demo', replayed: false },
  }
  const { native } = fixture(received, {
    status: 'done',
    outcome: 'success',
    orcaSessionId: sid,
    requestId: 'req-demo',
  })
  assert.equal(await native.share(manager, '示例'), 'req-demo')
  await native.verifyShare(manager, 'req-demo')
  for (const bad of [
    { status: 'refused' },
    { mutation: { requestId: 'other' } },
    { receipt: { ...received.receipt, orcaSessionId: 'other' } },
  ]) {
    await assert.rejects(() => fixture({ ...received, ...bad }).native.share(manager, '示例'))
  }
  await assert.rejects(() => fixture({ applied: false }).native.renameChat('chat', '名称'))
  await assert.rejects(() => fixture({ name: '其他' }).native.renameChat('chat', '名称'))
})

test('RC4 Worker 完整回执核对工作区、Run、Task、Dispatch、会话及保留，拒绝串单', async () => {
  const id = 'rid::/sample/p::workspace:10000000-0000-4100-8100-000000000000'
  const raw = '80000000-0000-4000-8000-000000000001'
  const full = {
    dispatch: {
      id: dispatch,
      runId: run,
      taskId: task,
      task_id: task,
      status: 'completed',
      hostScope: { kind: 'local', hostId: 'local' },
      processIncarnation: 'structured:' + raw,
    },
    worker: {
      dispatchId: dispatch,
      stage: 'settled',
      state: 'succeeded',
      worktreeId: id,
      startOptions: { resolvedWorktreeId: id, worktree: 'id:' + id },
      effects: [
        { kind: 'worktree', action: 'reused', id },
        { kind: 'terminal', role: 'agent', sessionId: raw },
      ],
    },
    projection: {
      id: dispatch,
      dispatchId: dispatch,
      taskId: task,
      runId: run,
      host: { id: 'local', kind: 'local' },
      workspace: { id },
      outcome: 'succeeded',
    },
    terminalResource: { worktreeId: id, ownerDispatchId: dispatch, releaseState: 'retained' },
  }
  assert.deepEqual(await fixture(full).native.check(dispatch, id), {
    run,
    task,
    dispatch,
    session: 'orca_session_id:' + raw,
    state: 'done',
    retained: true,
  })
  for (const change of [
    { projection: { ...full.projection, runId: 'other' } },
    { dispatch: { ...full.dispatch, task_id: 'other' } },
    { projection: { ...full.projection, workspace: { id: 'other' } } },
    { worker: { ...full.worker, worktreeId: 'other' } },
    { dispatch: { ...full.dispatch, hostScope: { kind: 'ssh', hostId: 'local' } } },
    { terminalResource: { ...full.terminalResource, ownerDispatchId: 'other' } },
    { projection: { ...full.projection, host: { kind: 'runtime', id: 'remote' } } },
    { worker: { ...full.worker, effects: [{ kind: 'worktree', action: 'created', id }] } },
  ]) {
    assert.equal((await fixture({ ...full, ...change }).native.check(dispatch, id)).state, 'unknown')
  }
})

test('RC4 总管回读只认本人回复、唯一编号及绑定工作区，不采信资料或相同标题', async () => {
  const { managerProof } = await import('../plugin/src/manager-route.ts')
  const proof = { kind: 'message', role: 'assistant', text: 'SprintKit job-demo run_demo task_demo ctx_demo' }
  assert.equal(managerProof([proof], 'job-demo').dispatch, 'ctx_demo')
  for (const history of [
    [{ ...proof, role: 'user' }],
    [{ ...proof, kind: 'tool' }],
    [{ ...proof, text: proof.text + 's extra' }],
    [proof, { ...proof, text: proof.text + '2' }],
  ])
    assert.throws(() => managerProof(history, 'job-demo'))
})
