import childProcess from 'node:child_process'

export type McpStatus = {
  enabled: boolean
  ready: boolean
  registered: boolean | null
  serverName: string
  clients: { name: string; count: number }[]
  issue: string
}

type Registration = Pick<McpStatus, 'registered' | 'serverName' | 'issue'>
type Probe = (kind: 'mcp' | 'plugin') => Promise<unknown>
type Row = Record<string, unknown>

const owners = new Set(['local.sprintkit', 'jinhaocong.sprintkit'])
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i
const missing: Registration = {
  registered: false,
  serverName: '',
  issue: 'Orca 未登记 SprintKit 服务，请在设置 → 插件核对启用与审批状态。',
}
const unknown: Registration = {
  registered: null,
  serverName: '',
  issue: '无法核实注册来源，请在 Orca 设置 → MCP 服务器 → 来自插件中核对。',
}
const ambiguous: Registration = {
  registered: null,
  serverName: '',
  issue: '检测到多份 SprintKit 来源，请只启用一个来源后刷新。',
}
const publicIssues = new Set([
  '本机桥接暂不可用，正在自动重连。',
  '检测到其他实例，请只启用一个 SprintKit。',
  'MCP 启动文件校验失败，请核对安装来源。',
])

// 只展示已知客户端的规范名称。clientInfo 由客户端自报，不作权限或会话身份凭证。
const names = new Map<string, string>([
  ['codex', 'Codex'],
  ['codexcli', 'Codex'],
  ['codexdesktop', 'Codex'],
  ['codexapp', 'Codex'],
  ['codexvscode', 'Codex'],
  ['codexmcpclient', 'Codex'],
  ['openaicodex', 'Codex'],
  ['claude', 'Claude'],
  ['claudecode', 'Claude'],
  ['claudeai', 'Claude'],
  ['claudedesktop', 'Claude'],
  ['orca', 'Orca'],
  ['orcadesktop', 'Orca'],
  ['orcamcpclient', 'Orca'],
  ['cursor', 'Cursor'],
  ['cursorvscode', 'Cursor'],
  ['vscode', 'VS Code'],
  ['visualstudiocode', 'VS Code'],
  ['gemini', 'Gemini'],
  ['geminicli', 'Gemini'],
  ['opencode', 'OpenCode'],
  ['copilot', 'Copilot'],
  ['githubcopilot', 'Copilot'],
  ['windsurf', 'Windsurf'],
  ['zed', 'Zed'],
  ['cline', 'Cline'],
  ['mcpinspector', 'MCP Inspector'],
])
function clientName(name: string) {
  const key =
    typeof name === 'string' && name.length <= 80 ? name.trim().toLowerCase().replace(/[-_ ]/g, '') : ''
  return names.get(key) || '其他客户端'
}

const executable =
  process.env.ORCA_CLI_COMMAND ||
  (process.env.ORCA_DEV_REPO_ROOT
    ? 'orca-dev'
    : process.platform === 'linux' && !process.env.ORCA_TERMINAL_HANDLE
      ? 'orca-ide'
      : 'orca')

/** 两个只读命令都限定本机。不要持久化、打印或向面板转发清单原文、命令行及错误详情。 */
const probe: Probe = (kind) =>
  new Promise((resolve, reject) => {
    childProcess.execFile(
      executable,
      [kind, 'list', '--environment', 'local', '--json'],
      { encoding: 'utf8', shell: false, timeout: 3000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => {
        if (error) return reject(Error('Orca 查询不可用'))
        try {
          resolve(JSON.parse(stdout))
        } catch {
          reject(Error('Orca 响应无效'))
        }
      },
    )
  })

function object(v: unknown): v is Row {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}
function rows(res: unknown, key: 'servers' | 'plugins'): Row[] {
  if (
    !object(res) ||
    res.ok !== true ||
    !object(res.result) ||
    res.result.truncated ||
    res.result.partial ||
    res.result.nextCursor
  )
    throw Error('清单不完整')
  const list = res.result[key]
  if (!Array.isArray(list) || !list.every(object)) throw Error('清单无效')
  return list
}

async function registration(run: Probe): Promise<Registration> {
  const list = rows(await run('mcp'), 'servers')
  if (
    list.some((x) => typeof x.name !== 'string' || (x.pluginKey !== null && typeof x.pluginKey !== 'string'))
  )
    return unknown
  const matching = list.filter((x) => typeof x.pluginKey === 'string' && owners.has(x.pluginKey))
  if (!matching.length) return missing
  if (matching.length !== 1) return ambiguous
  const row = matching[0]
  const alias = row.name
  // Orca 1.4.310 的 mcp list 只有分配后的名字和 pluginKey，重名追加 -2、-3…
  // 因此还要对照同一插件的唯一声明，不能仅凭名称或前缀认领别的服务。
  if (
    row.transport !== 'command' ||
    typeof alias !== 'string' ||
    !/^sprintkit(?:-(?:[2-9]|[1-9]\d+))?$/.test(alias) ||
    alias.length > 64
  )
    return unknown
  const plugins = rows(await run('plugin'), 'plugins').filter(
    (x) =>
      typeof x.pluginKey === 'string' &&
      owners.has(x.pluginKey) &&
      (x.status === 'running' || x.status === 'idle'),
  )
  if (plugins.length > 1) return ambiguous
  if (!plugins.length || plugins[0].pluginKey !== row.pluginKey) return unknown
  const plugin = plugins[0]
  const servers = plugin.mcpServers
  if (
    plugin.needsReconsent === true ||
    !Array.isArray(servers) ||
    servers.length !== 1 ||
    !object(servers[0]) ||
    typeof servers[0].name !== 'string'
  )
    return unknown
  if (servers[0].name !== 'sprintkit') return missing
  return { registered: true, serverName: alias, issue: '' }
}

export class McpMonitor {
  private readonly clients = new Map<string, { name: string; seen: number }>()
  private readonly probe: Probe
  private readonly now: () => number
  private readonly timeoutMs: number
  private cached?: { at: number; data: Promise<Registration> }

  constructor(run: Probe = probe, now: () => number = Date.now, timeoutMs = 5000) {
    this.probe = run
    this.now = now
    this.timeoutMs = timeoutMs
  }

  private prune(now: number) {
    for (const [id, c] of this.clients) if (now < c.seen || now - c.seen >= 30_000) this.clients.delete(id)
  }
  touch(id: string, name: string) {
    if (typeof id !== 'string' || !uuid.test(id)) return
    const seen = this.now()
    this.prune(seen)
    const key = id.toLowerCase()
    this.clients.delete(key)
    if (this.clients.size >= 128) this.clients.delete(this.clients.keys().next().value!)
    this.clients.set(key, { name: clientName(name), seen })
  }
  drop(id: string) {
    if (typeof id === 'string' && uuid.test(id)) this.clients.delete(id.toLowerCase())
  }
  clear() {
    this.clients.clear()
    this.cached = undefined
  }
  private async discover() {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        registration(this.probe),
        new Promise<Registration>((resolve) => {
          timer = setTimeout(() => resolve(unknown), this.timeoutMs)
        }),
      ])
    } catch {
      return unknown
    } finally {
      clearTimeout(timer)
    }
  }
  async status(enabled: boolean, ready: boolean, issue: string, refresh = false): Promise<McpStatus> {
    const now = this.now()
    if (refresh || !this.cached || now < this.cached.at || now - this.cached.at >= 6000)
      this.cached = { at: now, data: this.discover() }
    const source = await this.cached.data
    this.prune(this.now())
    const counts = new Map<string, number>()
    if (enabled && ready)
      for (const { name } of this.clients.values()) counts.set(name, (counts.get(name) ?? 0) + 1)
    return {
      ...source,
      enabled,
      ready: enabled && ready,
      clients: [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([name, count]) => ({ name, count })),
      issue: !issue
        ? source.issue
        : publicIssues.has(issue)
          ? issue
          : '本机 MCP 桥接异常，请检查本机权限并重新连接。',
    }
  }
}
