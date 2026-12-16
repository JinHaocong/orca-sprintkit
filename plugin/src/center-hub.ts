import type { OrcaWorkerApi } from 'orca/worker'
import type { Snapshot, Answer, Command } from './state.ts'
import { context } from './state.ts'
import { ensure, plain, type Layer } from './settings.ts'
import {
  scopeArgs,
  type CenterView,
  type CenterRequest,
  type CenterReply,
  type Scope,
  type Side,
} from './center-model.ts'

/** 编辑器只得到配置和选择器，不向文档发送账本、访问凭据、会话地址或工作区路径。 */
export function projectCenter(s: Snapshot, wanted?: Scope): CenterView {
  const scope =
    wanted ||
    (s.current
      ? { level: 'iteration', project: s.selected, iteration: s.current }
      : s.selected
        ? { level: 'project', project: s.selected }
        : { level: 'personal' })
  const { p, i, t } = context(s, scope.level === 'personal' ? { personalOnly: true } : scopeArgs(scope))
  const layers: Layer[] = [{ label: '个人偏好', values: s.personal }]
  if (p) layers.push({ label: '项目', values: p.config })
  if (i) layers.push({ label: '迭代', values: i.config })
  if (t) layers.push({ label: '需求', values: s.management[t.id].config })
  return {
    revision: s.revision,
    scope,
    layers,
    saved: s.saved,
    choices: {
      personal: [{ id: '', title: '个人偏好' }],
      project: s.projects.map((x) => ({ id: x.id, title: x.name })),
      iteration: s.iterations.map((x) => ({ id: x.id, title: x.version, parent: x.project })),
      ticket: s.ledger.tickets.map((x) => ({ id: x.id, title: x.title, parent: x.iteration })),
    },
    access: i
      ? {
          mode: i.roleMode || 'day',
          until: i.roleUntil || 0,
          ended: !!i.rolesEnded,
          path: i.boardPath || '',
          ready: !!i.workspace,
          issue: !i.boardPath && s.events.some((e) => e.op === 'boardPending' && e.target === i.id),
        }
      : undefined,
  }
}
type Request = (command: Command) => Promise<Answer>
export async function answerCenter(request: Request, input: CenterRequest): Promise<CenterReply> {
  const { command, scope } = input
  if (!command) {
    const result = await request({ op: 'read' })
    if (result.error) throw Error(result.error)
    return { revision: result.state.revision, view: projectCenter(result.state, scope) }
  }
  const { op, args = {}, revision, confirm } = command
  if (op === 'bridge' || op === 'mcpStatus') {
    ensure(scope, '请先选择应用范围')
    scopeArgs(scope)
    plain(args)
    // 本机开关独立于各层配置，不允许夹带作用域或角色权限。
    if (op === 'bridge')
      ensure(Object.keys(args).length === 1 && typeof args.enabled === 'boolean', '不允许的 MCP 开关参数')
    else ensure(!Object.keys(args).length && !confirm, '不允许的 MCP 状态参数')
    const { state, ...rest } = await request({ op, args, revision, confirm })
    return { ...rest, revision: state.revision }
  }
  ensure(
    scope &&
      ['discover', 'export', 'savePreset', 'deletePreset', 'config', 'authorizeRoles', 'boardPath'].includes(
        op,
      ),
    '配置中心不支持该操作',
  )
  plain(args)
  ensure(
    !['level', 'ticket', 'iteration', 'project', 'once'].some((k) => Object.hasOwn(args, k)),
    '作用范围由当前选择决定',
  )
  const target = scopeArgs(scope)
  if (op === 'authorizeRoles' || op === 'boardPath') {
    ensure(scope.level === 'iteration', '请切换至当前迭代后操作')
    if (op === 'boardPath')
      ensure(args.auto === true && Object.keys(args).length === 1, '此处仅可创建本版专用入口')
  }
  const reply = await request({ op, args: { ...args, ...target }, revision, confirm })
  const { state, ...rest } = reply
  return { ...rest, revision: state.revision }
}
export function centerHub(orca: OrcaWorkerApi, request: Request) {
  let active: { id: string; panel: string; display: Side } | undefined
  let inspector = ''
  orca.panels.handle('center', async (input, { panel }) => {
    ensure(
      panel.surface === 'editor' && ['center', 'workbench'].includes(panel.contributionId),
      '仅限配置中心编辑器',
    )
    return JSON.parse(JSON.stringify(await answerCenter(request, input)))
  })
  orca.panels.handle('centerRelay', (x, { panel }) => {
    if (panel.surface === 'editor' && ['center', 'workbench'].includes(panel.contributionId)) {
      if ('display' in x) {
        ensure(JSON.stringify(x.display).length < 56000, '详情过长，请用编辑器内详情')
        active = { panel: panel.id, id: x.display.id, display: x.display }
        if (inspector) orca.panels.post('centerDisplay', x.display, { panel: inspector })
      } else if ('activate' in x && !x.activate && active?.panel === panel.id) {
        active = undefined
        if (inspector) orca.panels.post('centerDisplay', null, { panel: inspector })
      }
      return true
    }
    ensure(panel.surface === 'panel' && panel.contributionId === 'sprintkit', '仅限迭代协作面板')
    if ('activate' in x) {
      if (x.activate) {
        inspector = panel.id
        if (active) orca.panels.post('centerDisplay', active.display, { panel: inspector })
      } else if (panel.id === inspector) inspector = ''
      return true
    }
    if ('edit' in x && panel.id === inspector && active && active.id === x.edit.id) {
      orca.panels.post('centerEdit', x.edit, { panel: active.panel })
      return true
    }
    return false
  })
  return () => {
    active = undefined
    if (inspector) orca.panels.post('centerDisplay', null, { panel: inspector })
  }
}
