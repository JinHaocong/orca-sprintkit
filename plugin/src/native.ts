import childProcess from 'node:child_process'
import { FolderCli, sameName } from './folder-cli.ts'
import { isAbsolute } from 'node:path'

import type { AgentChoice, Args, Catalog, CLI, Receipt, Start, Roster } from './domain.ts'
import { ensure } from './settings.ts'
import { localScope, verifyOwner } from './identity.ts'
import { clean } from './words.ts'
import { managerProof } from './manager-route.ts'
import { hash } from './store.ts'

const executable =
  process.env.ORCA_CLI_COMMAND ||
  (process.env.ORCA_DEV_REPO_ROOT
    ? 'orca-dev'
    : process.platform === 'linux' && !process.env.ORCA_TERMINAL_HANDLE
      ? 'orca-ide'
      : 'orca')

function record(value: unknown): Args {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Args) : {}
}

function valid(value: unknown, pattern = /^[a-zA-Z0-9_][\w.-]*$/): value is string {
  return typeof value === 'string' && pattern.test(value)
}

const sessionPattern = /^orca_session_id:[a-zA-Z0-9_][\w.-]*$/
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i
const structured = 'structured-agent-session-'

/** agent list/show 返回裸 UUID，编排和 agent send 使用带前缀的稳定地址。 */
function sessionAddress(id: unknown) {
  if (valid(id, sessionPattern)) return id
  return valid(id, uuid) ? 'orca_session_id:' + id : ''
}
function chatId(row: Args) {
  if (valid(row.sessionId)) return row.sessionId
  const id = row.orcaSessionId
  return valid(id, uuid) && typeof row.paneKey === 'string' && row.paneKey.startsWith(structured + id + ':')
    ? id
    : ''
}
function launchAddress(outcome: Args, launch: Args) {
  const nativeId = outcome.sessionId ?? launch.sessionId
  const handle = outcome.handle
  const id =
    valid(nativeId, uuid) && handle === structured + nativeId
      ? sessionAddress(nativeId)
      : sessionAddress(handle ?? outcome.orcaSessionId ?? launch.orcaSessionId)
  if (
    ![outcome.orcaSessionId, launch.orcaSessionId].every((v) => v === undefined || sessionAddress(v) === id)
  )
    return ''
  return id
}
const modelPattern = /^[\w@][\w@.:/+~-]*$/

function identifier(value: unknown, label: string, pattern?: RegExp): string {
  if (!valid(value, pattern)) throw new Error(label + ' 必须是有效的字符串标识')
  return value
}

function text(value: unknown, label: string, multiline = false): string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.startsWith('-') ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value) ||
    (!multiline && /[\r\n\t]/.test(value))
  ) {
    throw new Error(label + ' 为空或含非法字符')
  }
  return value
}

function directory(value: string): string {
  if (!isAbsolute(text(value, '目录')) || /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(value)) {
    throw new Error('请使用已核实的绝对目录')
  }
  return value
}

function target(value: string): string {
  text(value, '工作区')
  if (/^folder:[\w][\w.-]*$/.test(value) || /^identity:[^\s-].*$/.test(value)) return value
  if (value.startsWith('path:')) directory(value.slice(5))
  else if (/^id:[\w][\w.-]*::/.test(value)) directory(value.slice(value.indexOf('::') + 2))
  else throw new Error('需要已有工作区的精确选择器')
  return value
}

function flags(choice: AgentChoice): string[] {
  if (!choice || typeof choice !== 'object' || Array.isArray(choice)) throw new Error('Agent 配置须为对象')
  const { agent, model, effort } = choice
  const args: string[] = []
  if (agent !== undefined && agent !== '') args.push('--agent', identifier(agent, 'Agent'))
  if (model !== undefined && model !== '') {
    args.push('--model', identifier(model, '模型', modelPattern))
    if (agent === 'pi' && !/^[^/]+\/.+/.test(model)) throw new Error('Pi 模型须为 provider/id')
  }
  if (effort !== undefined && effort !== '') {
    if (!model) throw new Error('推理强度需要指定模型')
    if (agent === 'opencode' || agent === 'opencode2') throw new Error('OpenCode 不支持推理强度')
    args.push('--effort', identifier(effort, '推理强度'))
  }
  return args
}

class HostError extends Error {
  #data: Args
  constructor(data: Args) {
    const recovery = data.operationId ?? data.requestId
    super(
      (/sign_in|signed_out|unauthenticated|not_logged_in|login_required/.test(String(data.code))
        ? 'Orca 未登录，请登录后刷新'
        : /offline|unavailable|timeout/.test(String(data.code))
          ? 'Orca 离线或无响应，请恢复连接后刷新'
          : 'Orca 回执异常，请核对宿主后再操作') + (valid(recovery) ? '（恢复 ID ' + recovery + '）' : ''),
    )
    this.#data = data
  }
  get data() {
    return this.#data
  }
  get requestId() {
    return valid(this.#data.requestId) ? this.#data.requestId : undefined
  }
}
export class ManagerRequired extends Error {}
export class ManagerRenameUnconfirmed extends Error {
  readonly session: string
  constructor(session: string) {
    super('管理会话 ' + session + ' 已启动，命名未确认，请核对并复用')
    this.session = session
  }
}

/** 仅此处接触子进程。正文走标准输入，异常不回显 argv、stderr 或宿主原文。 */
const execute: CLI = (args, cwd) =>
  new Promise((resolve, reject) => {
    const argv = [...args]
    const index = argv.findIndex((arg) => arg === '--spec' || arg === '--body')
    let body: string | undefined
    if (index !== -1) {
      body = argv[index + 1]
      argv.splice(index, 2, argv[index] + '-file', '-')
    }
    const child = childProcess.execFile(
      executable,
      argv,
      {
        cwd,
        shell: false,
        encoding: 'utf8',
        timeout: 120_000,
        maxBuffer: 4 * 1024 * 1024,
      },
      (error, stdout) => {
        let envelope: Args
        try {
          envelope = record(JSON.parse(stdout))
        } catch {
          return reject(new HostError({}))
        }
        if (
          error ||
          envelope.ok === false ||
          !Object.hasOwn(envelope, 'result') ||
          ((['repo', 'worktree'].includes(args[0]) ||
            ['bot list', 'agent installed', 'agent models'].includes(args.slice(0, 2).join(' '))) &&
            (envelope.ok !== true ||
              envelope.truncated ||
              envelope.nextCursor ||
              envelope.partial ||
              envelope.hasMore))
        ) {
          const failure = record(envelope.error)
          reject(
            new HostError({
              ...failure,
              ...record(failure.data),
              ...record(failure.details),
              ...record(envelope.result),
            }),
          )
        } else resolve(envelope.result)
      },
    )
    child.stdin?.on('error', () => reject(new HostError({})))
    child.stdin?.end(body)
  })

function rows(value: unknown, label: string): Args[] {
  if (!Array.isArray(value)) throw new Error('无法核对 Orca ' + label + ' 列表')
  return value.map(record)
}

function localResult(row: Args, count?: number) {
  localScope(row)
  for (const key of ['hostId', 'environment', 'environmentId']) {
    if (row[key] !== undefined) ensure(row[key] === 'local', '无法确认本机归属')
  }
  const host = record(row.host)
  ensure(
    (!row.host || row.host === 'local' || (host.kind ?? host.type ?? host.id) === 'local') &&
      !row.sshConnectionId &&
      !row.remoteHostId &&
      !row.addressUnavailable &&
      (!row.address || record(row.address).environment === 'local'),
    '目标不是可确认的本机工作区',
  )
  ensure(
    !row.truncated &&
      !row.nextCursor &&
      !row.hasMore &&
      (count === undefined || row.totalCount === undefined || row.totalCount === count),
    '宿主返回的结果不完整，停止操作',
  )
}

function catalog(agent: string, isDefault: boolean, data: Args): Catalog {
  const list = rows(data.models, '模型')
  const models = [...new Set(list.map((row) => identifier(row.id, '模型', modelPattern)))]
  const efforts = new Set<string>()
  const modelEfforts: Record<string, string[]> = Object.create(null)
  for (const row of [data, ...list]) {
    const levels =
      row.efforts ?? row.reasoningEfforts ?? row.supportedReasoningEfforts ?? row.supportedEfforts
    if (!Array.isArray(levels)) continue
    const local = new Set<string>()
    for (const item of levels) {
      const level =
        typeof item === 'string'
          ? item
          : (record(item).reasoningEffort ?? record(item).id ?? record(item).value)
      if (valid(level)) {
        efforts.add(level)
        local.add(level)
      }
    }
    if (row !== data) modelEfforts[identifier(row.id, '模型', modelPattern)] = [...local]
  }
  const notes: string[] = []
  if (!models.length) notes.push('宿主未列出模型')
  if (agent === 'opencode' || agent === 'opencode2' || data.supportsEffort === false) {
    efforts.clear()
    notes.push('不支持指定推理强度')
  } else {
    if (agent === 'pi' && !efforts.size) {
      for (const level of ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']) efforts.add(level)
    }
    notes.push(efforts.size ? '强度为候选并集，须匹配具体模型' : '宿主未提供强度目录')
  }
  if (agent === 'dsh') notes.push('模型和强度仅限 Chat 模式')
  if (agent === 'pi') notes.push('模型须为 provider/id')
  if (agent === 'zcode') notes.push('Worker 使用 Agent 自身配置的模型')
  return {
    agent,
    isDefault,
    models,
    efforts: [...efforts],
    modelEfforts: efforts.size ? modelEfforts : {},
    note: notes.join('。'),
  }
}

function validate(input: Start) {
  directory(input.cwd)
  target(input.workspace)
  identifier(input.manager, '需求总管会话', sessionPattern)
  if (input.run !== undefined && input.run !== '') identifier(input.run, 'Run')
  if (input.keep !== undefined && typeof input.keep !== 'boolean') throw new Error('保留选项须为布尔值')
  text(input.title, '任务标题')
  text(input.spec, '任务说明', true)
  flags(input)
}

/** 只采信同一实体的一致 ID，禁止将消息、终端或进程的状态当作任务结果。 */
function uniqueId(...values: unknown[]): string {
  const ids = values.filter((v) => v !== undefined && v !== null && v !== '')
  return valid(ids[0]) && ids.every((v) => v === ids[0]) ? ids[0] : ''
}

function entityId(value: unknown): unknown {
  return typeof value === 'object' ? record(value).id : value
}

function receipt(data: Args, expected: Partial<Receipt>, starting: boolean, workspace?: string): Receipt {
  const worker = record(data.worker)
  const dispatch = record(data.dispatch ?? worker.dispatch)
  const task = record(data.task ?? worker.task)
  const projection = record(data.projection),
    resource = record(data.terminalResource)
  const owned = record(projection.resource),
    options = record(worker.startOptions)
  const run = uniqueId(
    expected.run,
    data.runId,
    entityId(data.run),
    worker.runId,
    task.runId,
    task.run_id,
    dispatch.runId,
    projection.runId,
  )
  const attempt = uniqueId(
    data.dispatchId,
    worker.dispatchId,
    entityId(data.dispatch),
    entityId(worker.dispatch),
    projection.dispatchId,
    projection.id,
  )
  const taskId = uniqueId(
    data.taskId,
    worker.taskId,
    entityId(data.task),
    entityId(worker.task),
    dispatch.taskId,
    dispatch.task_id,
    projection.taskId,
  )
  const effects = Array.isArray(worker.effects) ? worker.effects.map(record) : []
  const sessions = [
    data.orcaSessionId,
    worker.orcaSessionId,
    dispatch.orcaSessionId,
    data.session,
    data.sessionId,
    data.terminalHandle,
    worker.terminalHandle,
    dispatch.terminalHandle,
    data.agentTerminalHandle,
    worker.agentTerminalHandle,
    dispatch.assignee,
    record(data.outcome).handle,
    ...effects.filter((e) => e.kind === 'terminal' && e.role === 'agent').map((e) => e.sessionId),
    ...[dispatch.processIncarnation, resource.endpointIncarnation].map((v) =>
      typeof v === 'string' && v.startsWith('structured:') ? v.slice('structured:'.length) : undefined,
    ),
  ]
    .map(sessionAddress)
    .filter(Boolean)
  const session = sessions[0] || ''
  const unknown = {
    run: expected.run || '',
    task: '',
    dispatch: expected.dispatch || '',
    session: '',
    state: 'unknown',
  }
  if ((expected.run && !run) || (expected.dispatch && attempt !== expected.dispatch)) return unknown
  if (
    new Set(sessions).size > 1 ||
    ![resource.ownerDispatchId, owned.ownerDispatchId].every((v) => v == null || v === attempt)
  )
    return unknown
  const actual = [
    worker.worktreeId,
    options.resolvedWorktreeId,
    data.worktreeId,
    resource.worktreeId,
    record(projection.workspace).id,
    ...effects.filter((e) => e.kind === 'worktree').map((e) => e.id),
  ].filter((v) => v != null)
  if (workspace?.includes('::workspace:')) {
    if (
      (!starting && !actual.length) ||
      actual.some((v) => v !== workspace) ||
      (options.worktree !== undefined && options.worktree !== 'id:' + workspace) ||
      effects.some((e) => e.kind === 'worktree' && e.action !== 'reused')
    )
      return unknown
  }
  if (
    workspace &&
    !workspace.includes('::workspace:') &&
    actual.some((x) => x !== workspace && 'folder:' + x !== workspace && x !== 'folder:' + workspace)
  )
    return unknown
  if (new Set(actual).size > 1 || data.truncated || data.nextCursor) return unknown
  const scope = record(dispatch.hostScope)
  if (
    (dispatch.hostScope !== undefined && (scope.kind !== 'local' || scope.hostId !== 'local')) ||
    [worker.hostId, resource.hostId, record(projection.host).id, record(projection.host).kind].some(
      (v) => v != null && v !== 'local',
    )
  )
    return unknown

  const result: Receipt = { run, task: taskId, dispatch: attempt, session: session || '', state: 'unknown' }
  const retained = [
    resource.releaseState,
    owned.releaseState,
    owned.terminalState,
    data.terminalState,
  ].filter((v) => v != null)
  if (retained.length) result.retained = retained.every((s) => s === 'retained')
  const statuses = [
    data.status,
    data.state,
    data.outcome,
    data.stage,
    worker.status,
    worker.state,
    dispatch.status,
    dispatch.state,
    dispatch.outcome,
    task.status,
    task.state,
    task.outcome,
    data.taskStatus,
    data.dispatchStatus,
    projection.outcome,
    record(projection.stage).worker,
    record(projection.stage).dispatch,
  ]
  const has = (...names: string[]) => names.some((name) => statuses.includes(name))
  if (
    !run ||
    !taskId ||
    !attempt ||
    has('outcome_unknown', 'stop_unknown', 'unknown') ||
    (dispatch.stopReason ?? data.stopReason) === 'lost'
  )
    return result
  const failed = has('failed', 'stopped', 'cancelled', 'canceled')
  const done = has('succeeded', 'completed', 'done')
  const running =
    has('running', 'in_progress', 'working', 'active') ||
    (starting && (data.status === 'ready' || data.stage === 'ready' || data.state === 'ready'))
  if ([failed, done, running].filter(Boolean).length !== 1) return result
  if (failed) result.state = 'failed'
  else if (done && !starting) result.state = 'done'
  else if (running && (data.liveness ?? record(data.observation).liveness) !== 'unverifiable')
    result.state = 'running'
  return result
}

export class Native {
  readonly folders = new FolderCli((args) => this.call(args))
  /** 仅查询已选工作区，名称只用于发现冲突，绑定必须再次核验 ID。 */
  async chats(workspace: string) {
    const data = await this.call(['agent', 'list', '--worktree', target(workspace)])
    const agents = rows(data.agents, '会话')
    localResult(data, agents.length)
    if (workspace.includes('::workspace:'))
      for (const agent of agents) {
        localResult(agent)
        verifyOwner(agent, workspace.slice(3, workspace.indexOf('::')))
        ensure(
          [agent.workspaceId, agent.worktreeId, record(agent.workspace).id].every(
            (id) => id === undefined || id === workspace.slice(3),
          ),
          '会话目录包含其他版本的记录，禁止自动操作',
        )
      }
    return agents
      .filter((x) => x.kind === 'chat')
      .map((x) => ({
        name: String(x.title ?? x.name ?? x.displayName ?? ''),
        session: sessionAddress(x.orcaSessionId),
        chat: chatId(x),
      }))
  }
  requestOf(error: unknown) {
    return error instanceof HostError ? error.requestId : undefined
  }
  denied(error: unknown) {
    return error instanceof HostError && error.data.effectsApplied === false
  }
  async verifyText(manager: string, workspace: string, summary: string) {
    const rows = await this.managerHistory(manager, workspace)
    ensure(
      rows.filter((r) => r.role === 'user' && r.kind === 'message' && r.text === summary).length === 1,
      '未找到唯一匹配的交接正文',
    )
  }
  async verifyBotChat(botId: string, session: string) {
    const id = identifier(botId, '本机 Bot ID')
    const address = identifier(session, 'Bot 会话地址', sessionPattern)
    const chat = address.slice('orca_session_id:'.length)
    const data = await this.call(['bot', 'chats', '--bot', id, '--all'])
    const list = rows(data.chats, 'Bot 会话')
    localResult(data, list.length)
    ensure(!data.partial && (data.botId === undefined || data.botId === id), 'Bot 会话目录归属无法核实')
    const matches = list.filter((row) => row.id === chat)
    ensure(matches.length === 1, '无法核实原 Bot 会话')
    const row = matches[0]
    localResult(row)
    ensure(
      row.closed === false && (row.botId === undefined || row.botId === id),
      '原 Bot 会话已关闭或归属无法核实',
    )
    return address
  }
  async openBotHome(botId: string) {
    const id = identifier(botId, '本机 Bot ID')
    const list = await this.call(['bot', 'chats', '--bot', id, '--all'])
    const chats = rows(list.chats, 'Bot 会话')
    localResult(list, chats.length)
    ensure(!list.partial && (list.botId === undefined || list.botId === id), 'Bot 会话目录归属无法核实')
    const homes = chats.filter((row) => row.home === true && row.homeOf === 'owner' && row.closed === false)
    ensure(homes.length === 1, '请在 Orca「Bots」打开管家的主聊天')
    const home = homes[0]
    localResult(home)
    ensure(home.botId === undefined || home.botId === id, '原管家主聊天归属已变化')
    const chat = identifier(home.id, '管家主聊天 ID')
    const result = await this.call(['bot', 'chats', 'open', chat, '--bot', id, '--focus'])
    localResult(result)
    ensure(result.chatId === chat && result.focused === true, 'Orca 未确认打开管家的主聊天')
  }
  async handoffBot(id: string, body: string) {
    const data = await this.call([
      'orchestration',
      'send',
      '--to',
      'bot:' + identifier(id, '管家'),
      '--type',
      'handoff',
      '--subject',
      'SprintKit 版本初始化',
      '--body',
      text(body, '交接', true),
    ])
    localResult(data)
    const row = record(data.message)
    const receipt = uniqueId(data.messageId, row.id, data.id)
    ensure(
      receipt && data.accepted !== false && [data.botId, row.botId].every((x) => x === undefined || x === id),
      '未取得管家交接回执',
    )
    return receipt
  }
  async share(session: string, body: string) {
    const data = await this.call([
      'agent',
      'send',
      identifier(session, '总管地址', sessionPattern),
      text(body, '交接内容', true),
    ])
    const receipt = record(data.receipt)
    const req = uniqueId(data.requestId, receipt.requestId, record(data.mutation).requestId)
    const chat = record(receipt.chat)
    localResult(data)
    localResult(receipt)
    ensure(
      req &&
        data.accepted !== false &&
        (data.status === undefined || data.status === 'accepted') &&
        (receipt.kind === undefined || receipt.kind === 'chat') &&
        [data.orcaSessionId, receipt.orcaSessionId, chat.sessionId].every(
          (v) => v === undefined || sessionAddress(v) === session,
        ),
      '交接未取得匹配的会话和投递编号，请核对原会话',
    )
    return req
  }
  async verifyShare(session: string, requestId: string) {
    const result = await this.call([
      'agent',
      'wait',
      identifier(requestId, '原消息请求 ID'),
      '--timeout',
      '1',
    ])
    localResult(result)
    ensure(
      result.requestId === requestId &&
        sessionAddress(result.orcaSessionId) === session &&
        result.status === 'done' &&
        result.outcome === 'success',
      '原投递尚未核实或不属于此总管',
    )
  }
  async renameChat(chat: string, name: string) {
    const data = await this.call([
      'chat',
      'rename',
      '--session',
      identifier(chat, '聊天 ID'),
      '--name',
      text(name, '展示名'),
    ])
    if (data.renamed === false || data.applied === false || (data.name !== undefined && data.name !== name))
      throw Error('宿主未确认改名')
  }
  async installedSkills() {
    const data = await this.call(['skills', 'installed'])
    if (data.truncated || data.nextCursor) throw Error('技能目录未读全')
    return [
      ...new Set(
        rows(data.skills ?? data.items, '已安装技能').map((row) => text(row.name ?? row.id, '技能名')),
      ),
    ]
  }
  private readonly cli: CLI
  constructor(cli: CLI = execute) {
    this.cli = cli
  }

  private async call(args: string[], cwd?: string): Promise<Args> {
    const full = args[0] === 'orchestration' ? ['--full'] : []
    try {
      const local = ['--environment', 'local']
      const argv =
        args[0] === 'worktree' || (args[1] === 'show' && args[0] === 'repo')
          ? [...args.slice(0, 2), ...local, ...args.slice(2), '--json']
          : [...args, ...full, ...local, '--json']
      const value: unknown = await this.cli(argv, cwd)
      return record(value)
    } catch (error) {
      throw error instanceof HostError ? error : new HostError(record(error))
    }
  }

  async register(path: string) {
    const data = await this.call(['repo', 'add', '--path', directory(path), '--kind', 'folder'])
    const repo = record(data.repo ?? data)
    localResult(data)
    localResult(repo)
    ensure(
      (repo.path === undefined || repo.path === path) &&
        (repo.id === undefined || data.repoId === undefined || repo.id === data.repoId),
      '注册回执的路径或项目 ID 冲突',
    )
    if (repo.kind !== undefined && repo.kind !== 'folder') throw new Error('宿主返回的项目类型不符，请核对')
    return identifier(repo.id ?? data.repoId, 'Orca 项目')
  }

  async roster(): Promise<Roster> {
    const data = await this.call(['bot', 'list'])
    const listed = rows(data.bots, 'Bot')
    localResult(data, listed.length)
    ensure(
      !data.partial && data.signedIn !== false && data.offline !== true,
      'Bot 列表不完整，请检查登录和连接',
    )
    const callers: string[] = []
    const seen = new Set<string>()
    const parse = (row: Args, client = '') => {
      const id = identifier(row.id ?? row.botId, 'Bot')
      ensure(row.id === undefined || row.botId === undefined || row.id === row.botId, 'Bot ID 冲突')
      const name = text(row.name, 'Bot 名称')
      const server = record(row.server)
      const remote =
        client ||
        row.server ||
        row.onClient ||
        row.on ||
        row.remote ||
        row.sshConnectionId ||
        row.remoteHostId ||
        [row.hostId, row.environment, row.environmentId, row.host, record(row.address).environment].some(
          (v) => v != null && v !== 'local',
        )
      const host = remote
        ? String(
            client ||
              server.name ||
              server.on ||
              row.onClient ||
              row.on ||
              row.hostId ||
              row.environment ||
              row.remoteHostId ||
              '未知远端',
          )
        : '本机'
      const local = !remote
      const key = JSON.stringify([local, host, server.on, id])
      ensure(!seen.has(key), 'Bot 列表中有重复身份，请刷新后核对')
      seen.add(key)
      if (local && row.self === true && !row.paused) callers.push(id)
      const description = row.specialty ?? row.purpose
      const purpose = typeof description === 'string' ? description.trim() : ''
      const info = {
        id,
        name,
        host,
        local,
        purpose,
        paused: !!(row.paused || row.disabled || row.deleted || row.offline),
      }
      return { ...info, proof: hash(info) }
    }
    const bots = listed.map((row) => parse(row))
    for (const client of rows(data.clients ?? [], '配对主机')) {
      const host = text(client.name ?? client.onClient, '配对主机')
      bots.push(...rows(client.bots, '配对 Bot').map((row) => parse(row, host)))
    }
    const unreachable = rows(data.unreachable ?? [], '离线主机').map((row) => String(row.name || '未知主机'))
    return { bots, caller: callers.length === 1 ? callers[0] : '', unreachable }
  }

  async bots(): Promise<{ id: string; name: string }[]> {
    return (await this.roster()).bots.filter((b) => b.local).map(({ id, name }) => ({ id, name }))
  }

  validateChoice(choice: AgentChoice) {
    flags(choice)
  }

  proposal(name: string, purpose: string, choice: AgentChoice) {
    return [
      'bot',
      'create',
      '--offer',
      '--name',
      text(name, 'Bot 名称'),
      '--purpose',
      text(purpose, 'Bot 用途'),
      ...flags(choice),
    ]
  }

  async offer(name: string, purpose: string, choice: AgentChoice) {
    const data = await this.call(this.proposal(name, purpose, choice))
    ensure(data.offered !== false, 'Bot 提议未被受理，请核对原生聊天')
    ensure(
      data.offered === true || (typeof data.message === 'string' && data.message.trim()),
      '未取得 Bot 提议回执，请核对原生聊天',
    )
  }

  async installed(workspace?: string) {
    const args = workspace === undefined ? [] : ['--worktree', target(workspace)]
    const data = await this.call(['agent', 'installed', ...args])
    const agents = rows(data.agents, 'Agent')
    if (!workspace) localResult(data, agents.length)
    ensure(
      !data.partial && data.offline !== true && data.signedIn !== false,
      'Agent 列表不完整，请检查登录和连接',
    )
    return agents.map((row) => ({
      agent: identifier(row.id, 'Agent'),
      isDefault: row.default === true,
    }))
  }

  async discover(workspace?: string, requestedAgent?: string): Promise<Catalog[]> {
    const installed = await this.installed(workspace)
    const results: Catalog[] = []
    for (const row of installed) {
      if (requestedAgent && row.agent !== requestedAgent) continue
      const args = workspace === undefined ? [] : ['--worktree', workspace]
      try {
        const data = await this.call(['agent', 'models', '--agent', row.agent, ...args])
        if (!workspace) localResult(data, rows(data.models, '模型').length)
        ensure(!data.partial && !data.offline && data.signedIn !== false, '模型列表不完整')
        results.push(catalog(row.agent, row.isDefault, data))
      } catch {
        results.push({
          ...row,
          unavailable: true,
          models: [],
          efforts: [],
          note: '模型与强度目录不可用，请核对宿主和提供方配置',
        })
      }
    }
    return results
  }

  private async selection(workspace: string, choice: AgentChoice) {
    const args = flags(choice)
    if (choice.agent) return args
    const defaults = (await this.installed(workspace)).filter((row) => row.isDefault)
    if (defaults.length !== 1) throw new Error('请明确选择一个已安装的 Agent')
    return flags({ ...choice, agent: defaults[0].agent })
  }

  async launch(
    workspace: string,
    name: string,
    prompt: string,
    choice: AgentChoice,
    verifiedWorkspace?: string,
  ): Promise<string> {
    text(name, '管理会话名称')
    const shared = workspace.includes('::workspace:')
    const exact = shared ? workspace.slice(3) : verifiedWorkspace
    const before = exact ? await this.chats(workspace) : undefined
    ensure(!before?.some((row) => sameName(row.name, name)), '已有同名管理会话，请按 ID 绑定')
    const data = await this.call([
      'agent',
      'launch',
      '--worktree',
      target(workspace),
      '--surface',
      'chat',
      '--prompt',
      text(prompt, '启动词', true),
      ...(await this.selection(workspace, choice)),
    ])
    const launch = record(data.launch ?? data)
    const outcome = record(launch.outcome)
    const session = launchAddress(outcome, launch)
    if (outcome.kind !== 'structured' || !valid(session, sessionPattern)) {
      throw new Error('未确认管理会话，可能已启动终端，请核对工作区，勿重复启动')
    }
    if (record(launch.prompt).outcome !== 'journaled') {
      throw new Error('请核对管理会话 ' + session + ' 的启动词投递，勿重复启动')
    }
    const chat = outcome.sessionId ?? launch.sessionId ?? session.slice('orca_session_id:'.length)
    if (before && exact) {
      for (const part of [data, launch, outcome]) {
        localResult(part)
        ensure(
          [part.workspaceId, part.worktreeId].every(
            (v) =>
              v === undefined ||
              v === exact ||
              (!shared && ('folder:' + v === exact || 'folder:' + exact === v)),
          ),
          '新会话回执不属于目标版本，禁止改名',
        )
      }
      ensure(
        !before.some((row) => row.session === session || row.chat === chat),
        '宿主返回了已存在的会话，禁止改名接管',
      )
      await this.show(session, exact)
      const matches = (await this.chats(workspace)).filter(
        (row) => row.session === session || row.chat === chat || sameName(row.name, name),
      )
      ensure(
        matches.length === 1 && matches[0].session === session && matches[0].chat === chat,
        '未确认新总管与聊天 ID 的归属，保留会话，停止改名',
      )
    }
    try {
      await this.renameChat(identifier(chat, '聊天会话'), name)
    } catch {
      throw new ManagerRenameUnconfirmed(session)
    }
    return session
  }

  async show(session: string, workspace?: string): Promise<string> {
    const data = await this.call(['agent', 'show', identifier(session, '管理会话', sessionPattern)])
    const found = rows(
      data.places ?? data.agents ?? data.locations ?? [typeof data.agent === 'object' ? data.agent : data],
      '管理会话',
    )
    const row = found[0]
    localResult(data, found.length)
    if (row) localResult(row)
    if (
      found.length !== 1 ||
      sessionAddress(row.orcaSessionId ?? data.orcaSessionId) !== session ||
      (data.orcaSessionId !== undefined && sessionAddress(data.orcaSessionId) !== session) ||
      (data.kind !== undefined && data.kind !== 'chat') ||
      row.kind !== 'chat' ||
      row.state === 'closed' ||
      data.state === 'closed'
    ) {
      throw new Error('无法确认唯一可复用的管理会话，请核对会话 ID 和位置')
    }
    if (workspace) {
      if (workspace.includes('::workspace:')) {
        for (const part of [row, data]) verifyOwner(part, workspace.slice(0, workspace.indexOf('::')))
        const ids = [
          row.workspaceId,
          row.worktreeId,
          record(row.workspace).id,
          record(row.worktree).id,
          data.workspaceId,
          data.worktreeId,
        ].filter((id) => id !== undefined)
        ensure(
          ids.every((id) => id === workspace),
          '管理会话与版本工作区 ID 不一致',
        )
      }
      const actual =
        row.workspaceId ??
        row.worktreeId ??
        record(row.workspace).id ??
        record(row.worktree).id ??
        row.workspace ??
        data.workspaceId ??
        data.worktreeId
      if (workspace.includes('::workspace:')) ensure(actual === workspace, '未确认管理会话的精确工作区 ID')
      if (
        typeof actual !== 'string' ||
        (actual !== workspace && 'folder:' + actual !== workspace && 'folder:' + workspace !== actual)
      )
        throw new Error('管理会话所在工作区与已绑定 ID 不一致或无法核对')
    }
    return session
  }

  private async dispatch(
    args: string[],
    expected: Partial<Receipt>,
    cwd?: string,
    workspace?: string,
  ): Promise<Receipt> {
    const starting = args[1] !== 'worker-show'
    try {
      return receipt(await this.call(args, cwd), expected, starting, workspace)
    } catch (error) {
      const partial = receipt(error instanceof HostError ? error.data : {}, expected, starting, workspace)
      if (starting && this.denied(error) && !partial.task && !partial.dispatch)
        throw new ManagerRequired('宿主明确拒绝，未启动阶段。保留已建 Run，请检查原调用者权限。')
      if (!starting || partial.state !== 'failed') partial.state = 'unknown'
      return partial
    }
  }

  async start(input: Start, onRun?: (run: string) => Promise<void>): Promise<Receipt> {
    validate(input)
    const { workspace, cwd, title, spec, keep, run: existing } = input
    const args = await this.selection(workspace, input)
    let run = existing
    if (!run) {
      let data: Args
      try {
        data = await this.call(['orchestration', 'run-create', '--objective', title], cwd)
      } catch (error) {
        const partial = error instanceof HostError ? error.data : {}
        const known = uniqueId(partial.runId, entityId(partial.run))
        if (!known && partial.code === 'consumer_fenced' && partial.effectsApplied === false)
          throw new ManagerRequired(
            '宿主拒绝代需求总管创建 Run，已确认没有执行。请选择「交由需求总管派工」并核对预览。',
          )
        if (!known) throw error
        return { run: known, task: '', dispatch: '', session: '', state: 'unknown' }
      }
      run = uniqueId(data.runId, entityId(data.run), data.id)
      if (!run) throw new Error('未确认新 Run 的 ID，请先核对，未执行派工')
      await onRun?.(run)
    }
    return this.dispatch(
      [
        'orchestration',
        'worker-start',
        '--run',
        run,
        '--worktree',
        workspace,
        ...args,
        ...(keep === false ? [] : ['--keep-open']),
        '--task-title',
        title,
        '--spec',
        spec,
      ],
      { run },
      cwd,
      workspace.replace(/^id:/, ''),
    )
  }

  /** 失败任务保留原 Task。已成功阶段才用 dispatch 地址创建后续 Task。 */
  async retry(input: Start, previous: Receipt): Promise<Receipt> {
    validate(input)
    const task = identifier(previous.task, '原 Task')
    const run = identifier(previous.run, '原 Run')
    const dispatch = identifier(previous.dispatch, '原 Dispatch')
    if (input.run !== run || previous.state !== 'failed') throw Error('只能重试同一 Run 已核实失败的派工')
    const flags = await this.selection(input.workspace, input)
    const next = await this.dispatch(
      [
        'orchestration',
        'worker-start',
        '--run',
        run,
        '--task',
        task,
        '--retry-of',
        dispatch,
        '--worktree',
        input.workspace,
        ...flags,
        ...(input.keep === false ? [] : ['--keep-open']),
      ],
      { run },
      input.cwd,
      input.workspace.replace(/^id:/, ''),
    )
    if (next.dispatch === dispatch || next.task !== task)
      return { run, task, dispatch: '', session: '', state: 'unknown' }
    return next
  }

  /** send 只给原 Dispatch 追加说明。模型与强度沿用原会话，不能转成新派工的启动参数。 */
  async follow(input: Start, previous: Receipt): Promise<Receipt> {
    validate(input)
    const run = identifier(previous.run, '原 Run')
    const dispatch = identifier(previous.dispatch, '原 Dispatch')
    identifier(previous.task, '原 Task')
    if (input.run && input.run !== run) throw new Error('续做的 Run 必须与原任务一致')
    if (!['done', 'failed'].includes(previous.state)) throw new Error('先核对原任务是否已结束')
    let sent: Args
    let uncertain = false
    try {
      sent = await this.call(
        [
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
        ],
        input.cwd,
      )
    } catch (error) {
      if (this.denied(error)) throw new ManagerRequired('宿主明确拒绝接续，未发送，请由原总管核对。')
      sent = error instanceof HostError ? error.data : {}
      uncertain = true
    }
    const follow = sent.followUp ?? sent.followup
    const data = follow && typeof follow === 'object' ? record(follow) : sent
    const next = receipt(data, { run }, true)
    if (uncertain || !uniqueId(run, sent.runId, entityId(sent.run))) next.state = 'unknown'
    if (next.dispatch === dispatch || next.task === previous.task) {
      // 前一条记录仍持有原 ID，本条仅保存新增 ID，防止回查旧任务导致误结案。
      if (next.dispatch === dispatch) next.dispatch = ''
      if (next.task === previous.task) next.task = ''
      next.state = 'unknown'
    }
    if (input.keep !== false && next.state === 'running' && data.keepOpen !== true) {
      try {
        const kept = await this.call(
          ['orchestration', 'worker-keep-open', '--dispatch', next.dispatch],
          input.cwd,
        )
        if (kept.keepOpen === false) next.state = 'unknown'
      } catch {
        next.state = 'unknown'
      }
    }
    return next
  }

  async check(dispatch: string, workspace?: string): Promise<Receipt> {
    identifier(dispatch, 'Dispatch')
    return this.dispatch(
      ['orchestration', 'worker-show', '--dispatch', dispatch],
      { dispatch },
      undefined,
      workspace,
    )
  }

  /** 只读核对总管自己的回复与宿主任务记录。绝不通过标题或终端状态认领任务。 */
  private async managerHistory(manager: string, workspace: string) {
    await this.show(manager, workspace)
    const history = await this.call(['agent', 'read', manager, '--limit', '40'])
    localResult(history)
    ensure(
      history.kind === 'chat' && sessionAddress(history.orcaSessionId) === manager,
      '原需求总管身份不匹配',
    )
    return rows(history.entries, '总管记录')
  }
  async verifyUnsent(manager: string, workspace: string, job: string) {
    const entries = await this.managerHistory(manager, workspace)
    const replies = entries.filter(
      (row) =>
        row.kind === 'message' &&
        row.role === 'assistant' &&
        typeof row.text === 'string' &&
        row.text.includes(job),
    )
    ensure(
      replies.length === 1 && String(replies[0].text).trim() === 'SprintKit ' + job + ' NOT_STARTED',
      '不能确认原总管未提交此编号，请回查原会话，勿重复派工',
    )
  }
  async managerReceipt(
    manager: string,
    workspace: string,
    job: string,
    originalRun: string,
    legacyDispatch?: string,
    specHash?: string,
  ) {
    const proof = managerProof(await this.managerHistory(manager, workspace), job, legacyDispatch)
    ensure(!originalRun || proof.run === originalRun, '总管返回了其他 Run')
    const current = await this.check(proof.dispatch, workspace)
    ensure(
      current.run === proof.run && current.task === proof.task && current.dispatch === proof.dispatch,
      '无法确认总管、工作区与原派发的归属',
    )
    const listed = await this.call(['orchestration', 'task-list', '--run', proof.run])
    const tasks = rows(listed.tasks, 'Run 任务')
    localResult(listed, tasks.length)
    const own = tasks.filter((t) => t.id === proof.task)
    ensure(
      listed.runId === proof.run &&
        own.length === 1 &&
        (listed.count === undefined || listed.count === tasks.length) &&
        uniqueId(own[0].run_id, own[0].runId) === proof.run &&
        (legacyDispatch === proof.dispatch ||
          (typeof own[0].spec === 'string' &&
            own[0].spec.startsWith('[SprintKit ' + job + ']\n') &&
            hash(own[0].spec.trimEnd()) === specHash)),
      'Run 下缺少唯一匹配的原任务，暂停接入',
    )
    return current
  }

  /** 编排写操作只由实际调用进程提交。首次先持久化明确的 Run，再查重。 */
  managerStep(start: Start, mode: string, previous?: Receipt) {
    validate(start)
    const run = start.run
    const common = ['--environment', 'local', '--full', '--json']
    if (!run) return { argv: ['orchestration', 'run-create', '--objective', start.title, ...common] }
    if (mode === '接续原会话') {
      ensure(previous?.run === run && previous.state === 'done', '缺少原阶段回执')
      return {
        argv: [
          'orchestration',
          'send',
          '--run',
          run,
          '--to',
          'dispatch:' + identifier(previous.dispatch, '原派发'),
          '--subject',
          start.title,
          '--body-file',
          '-',
          ...common,
        ],
        body: start.spec,
      }
    }
    const retry = mode === '重试原任务'
    if (retry) ensure(previous?.run === run && previous.state === 'failed', '缺少原失败任务')
    return {
      argv: [
        'orchestration',
        'worker-start',
        '--run',
        run,
        '--worktree',
        start.workspace,
        ...flags(start),
        ...(start.keep ? ['--keep-open'] : []),
        ...(retry
          ? [
              '--task',
              identifier(previous!.task, '原任务'),
              '--retry-of',
              identifier(previous!.dispatch, '原派发'),
            ]
          : ['--task-title', start.title, '--spec-file', '-']),
        ...common,
      ],
      ...(!retry ? { body: start.spec } : {}),
    }
  }
  runIdentity(data: Args) {
    return identifier(uniqueId(data.runId, entityId(data.run), data.id), '原 Run')
  }
  response(data: Args, run: string, workspace: string) {
    localResult(data)
    ensure(uniqueId(run, data.runId, entityId(data.run)) === run, '返回了其他 Run')
    return receipt(record(data.followUp ?? data.followup ?? data), { run }, true, workspace)
  }
  async runTasks(run: string) {
    const listed = await this.call(['orchestration', 'task-list', '--run', identifier(run, 'Run')])
    const tasks = rows(listed.tasks, '任务')
    localResult(listed, tasks.length)
    ensure(
      listed.runId === run &&
        (listed.count === undefined || listed.count === tasks.length) &&
        tasks.every((t) => uniqueId(t.run_id, t.runId) === run),
      '任务列表归属无法核对',
    )
    return tasks
  }
  async verifyOrder(
    run: string,
    result: Receipt | undefined,
    workspace: string,
    specHash: string,
    previous?: Receipt,
    retry = false,
  ) {
    const tasks = await this.runTasks(run)
    const matches = tasks.filter((t) => typeof t.spec === 'string' && hash(t.spec.trimEnd()) === specHash)
    ensure(matches.length === 1, '未找到唯一且正文一致的原任务，请先回查，勿重发')
    const task = identifier(matches[0].id, '原任务')
    let dispatch = result?.dispatch
    if (!dispatch) {
      const list = await this.call(['orchestration', 'worker-list', '--run', run])
      const items = rows(list.workers, '执行会话')
      localResult(list, items.length)
      const own = items.filter(
        (x) => x.taskId === task && x.runId === run && x.dispatchId !== previous?.dispatch,
      )
      ensure(own.length === 1, '未能唯一核实原派工')
      dispatch = identifier(own[0].dispatchId, '原派发')
    }
    ensure(
      !previous ||
        (dispatch !== previous.dispatch && (retry ? previous.task === task : previous.task !== task)),
      '不能把原派工当成新结果',
    )
    const actual = await this.check(dispatch, workspace)
    ensure(
      actual.run === run &&
        actual.task === task &&
        actual.dispatch === dispatch &&
        (!result?.task || result.task === task) &&
        (!result?.session || !actual.session || actual.session === result.session),
      '原任务与派发归属不符',
    )
    if (!actual.session && result?.session) actual.session = result.session
    return actual
  }
  async readWorker(dispatch: string) {
    const id = identifier(dispatch, 'Dispatch')
    const data = await this.call([
      'orchestration',
      'worker-read',
      '--dispatch',
      id,
      '--source',
      'transcript',
      '--limit',
      '30',
    ])
    if (data.dispatchId !== undefined && data.dispatchId !== id) throw Error('派发编号不一致')
    const content = data.output ?? data.text ?? data.entries ?? data.lines
    const lines = Array.isArray(content) ? content : [content]
    return (
      lines
        .flatMap((x) => {
          const row = record(x)
          if (row.role && row.role !== 'assistant') return []
          const text = typeof x === 'string' ? x : row.text
          return typeof text === 'string' && text.trim() && !/^\s*[{[]/.test(text) ? [clean(text)] : []
        })
        .join('\n') || '没有可展示的文字记录，请在原阶段会话核对。'
    )
  }
}
