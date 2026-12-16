import { boardHub } from './board-hub.ts'
import { centerHub } from './center-hub.ts'
import type { OrcaWorkerApi, JsonValue } from 'orca/worker'
import { Core } from './core.ts'
import type { Native } from './native.ts'
import { Bridge } from './bridge.ts'
import { McpService } from './mcp-service.ts'
import { ensureLauncher } from './mcp-runtime.ts'
import type { McpMonitor } from './mcp-status.ts'
import { status } from './activity.ts'
import type { Command, Snapshot, Answer } from './state.ts'

let release: (() => void) | undefined
export default async function activate(orca: OrcaWorkerApi) {
  const bridge = new Bridge()
  try {
    await ensureLauncher(bridge.location)
  } catch {
    orca.log('SprintKit：无法准备本机 MCP 引导文件，请核对安装来源和私有目录权限。看板仍可用。')
  }
  return run(orca, bridge)
}
export async function run(orca: OrcaWorkerApi, bridge: Bridge, native?: Native, monitor?: McpMonitor) {
  const roles = bridge.roles()
  const enableRoles = (): Promise<void> =>
    roles.open(async (cmd) => {
      if (cmd.op !== 'role' || !cmd.args) return { error: '仅限已授权角色操作' }
      const response = await core.role(cmd.args)
      await sync(await core.repo.load())
      return response
    })
  const core = new Core(
    { get: (key) => orca.storage.get(key), set: (key, value) => orca.storage.set(key, value as JsonValue) },
    {
      enableRoles,
      mcpStatus: (refresh) => mcp.status(refresh),
      inventory: async () => {
        const [p, w] = await Promise.all([orca.host.call('project.list'), orca.host.call('workspace.list')])
        return {
          projects: p.projects,
          workspaces: w.workspaces,
          truncated: p.truncated !== false || w.truncated !== false,
        }
      },
      open: async (workspaceId, session) => {
        await orca.host.call('workspace.open', { workspaceId })
        if (!session) return '已打开工作区'
        const { agents } = await orca.host.call('agents.list', { workspaceId })
        const match = agents.filter(
          (x: { sessionId?: string | null }) =>
            x.sessionId === session || 'orca_session_id:' + x.sessionId === session,
        )
        if (match.length === 1 && match[0].terminalId) {
          const result = await orca.host.call('terminal.focus', { terminalId: match[0].terminalId })
          if (result.focused) return '已定位终端'
        }
        return '已打开工作区。宿主不能直接定位结构化聊天，请在此工作区核对原会话。'
      },
      notify: (body) => orca.host.call('notifications.show', { title: 'SprintKit', body }),
      rename: async (workspaceId, name) =>
        (await orca.host.call('workspace.rename', { workspaceId, name })).name,
    },
    native,
  )
  const mcp: McpService = new McpService(
    bridge,
    async (cmd) => {
      const { caller, ...command } = cmd as Command & { caller?: string }
      const result =
        cmd.op === 'role' && cmd.args
          ? await core.role(cmd.args, 'mcp')
          : await core.client(command, caller || '')
      await sync(await core.repo.load())
      return result
    },
    monitor,
  )
  const dismissCenter = centerHub(orca, request)
  const updateBoard = boardHub(orca, core, dismissCenter)
  let revision = -1
  async function sync(s: Snapshot) {
    if (s.revision < revision) return
    await mcp.sync(s.bridge, s.revision)
    if (s.iterations.some((i) => Number(i.roleUntil) > Date.now())) await enableRoles()
    else roles.close()
    if (s.revision <= revision) return
    updateBoard(s)
    const previous = revision
    revision = s.revision
    if (previous >= 0) orca.panels.post('changed', { revision })
    const rows = s.ledger.tickets.filter((t) => t.iteration === s.current)
    const states = rows.map((t) => status(s, t))
    const accepted = states.filter((state) => state === '已验收').length
    const blocked = states.filter((state) => state === '阻塞').length
    const version = s.iterations.find((i) => i.id === s.current)?.version || 'SprintKit'
    await orca.host
      .call('statusBar.update', {
        id: 'progress',
        text: s.current
          ? version.slice(0, 18) + '  ' + accepted + '/' + rows.length + (blocked ? '  ⚠ ' + blocked : '')
          : 'SprintKit',
        tooltip:
          'SprintKit · ' +
          version.slice(0, 30) +
          ' · 已验收 ' +
          accepted +
          '/' +
          rows.length +
          ' · 阻塞 ' +
          blocked +
          ' · 打开看板',
      })
      .catch(() => {})
  }
  async function request(cmd: Command, source = 'panel') {
    if (cmd.op === 'mcpStatus') {
      const state = await core.repo.load()
      await mcp.sync(state.bridge, state.revision)
      return { state, data: await mcp.status(true) } as Answer
    }
    const answer = await core.request(cmd, source)
    // CLI 超时前可能已持久化创建意图。让另一入口也能立刻看到待核对记录。
    if (answer.error && cmd.confirm)
      await core.repo
        .load()
        .then(sync)
        .catch(() => {})
    if (!answer.error) {
      try {
        await sync(answer.state)
      } catch (e) {
        answer.error = '已保存，本机桥接未连接。' + (e as Error).message
      }
    }
    return JSON.parse(JSON.stringify(answer)) as typeof answer
  }
  orca.panels.handle('sprintkit', (cmd, { panel }) => {
    if (panel.surface === 'editor') throw Error('编辑器请使用看板接口')
    return request(cmd)
  })
  // No document contents are interpreted as management commands. Limit this interface
  // to the shipped workbench, its compatibility entry and the SprintKit sidebar. Core enforces confirmation.
  orca.panels.handle('management', (cmd, { panel }) => {
    const editor = panel.surface === 'editor' && ['workbench', 'center'].includes(panel.contributionId)
    const inspector = panel.surface === 'panel' && panel.contributionId === 'sprintkit'
    if (!editor && !inspector) throw Error('仅限 SprintKit 工作台和协作面板')
    return request(cmd)
  })
  orca.panels.handle('boardCommand', async (cmd, { panel }) => {
    // 文档输入不构成变更指令。看板只接受用户发起的限定操作，复用 Core 的预览和修订令牌。
    const allowed = ['period', 'report', 'import', 'references', 'calibrateStage', 'releaseChecklist']
    if (panel.surface === 'panel')
      allowed.push('open', 'config', 'question', 'select', 'discover', 'boardPath')
    if (panel.surface === 'editor' && ['workbench', 'center'].includes(panel.contributionId))
      allowed.push('select')
    if (
      !allowed.includes(cmd.op) ||
      !cmd.args?.project ||
      !cmd.args.iteration ||
      (cmd.op === 'references' && cmd.args.handoff !== false) ||
      (cmd.op === 'import' && (cmd.args.source !== 'manual' || cmd.args.snapshot !== false)) ||
      (cmd.op === 'config' && (cmd.args.level !== 'ticket' || !cmd.args.ticket))
    ) {
      throw Error('请在工作台的「管理与验收」面板核对操作和目标')
    }
    if (cmd.op === 'report') cmd = { ...cmd, args: { ...cmd.args, display: true } }
    if (cmd.op === 'import') cmd = { ...cmd, args: { ...cmd.args, handoff: false } }
    const { state, ...answer } = await request(cmd)
    return { ...answer, revision: state.revision }
  })
  const schedule = async () => {
    try {
      await sync(await core.schedule(new Date()))
    } catch {
      orca.log('SprintKit：请检查存储、桥接权限或恢复备份')
    }
  }
  await schedule()
  const timer = setInterval(schedule, 60000)
  timer.unref?.()
  release = () => {
    clearInterval(timer)
    roles.close()
    mcp.close()
  }
}
export function deactivate() {
  release?.()
  release = undefined
}
