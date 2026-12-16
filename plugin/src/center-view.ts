import { durations, levels, type CenterView, type Level, type Scope } from './center-model.ts'
import { btn, combo, esc, gap, svg, toggle } from './center-ui.ts'
import { mcpCard } from './center-mcp.ts'
import { presets, preferences, type Stage } from './settings.ts'
import type { Args, RecordMap } from './domain.ts'

const tabs = {
  flow: ['flow', '工作流编排'],
  agents: ['people', '智能体与角色'],
  names: ['type', '命名规则'],
  templates: ['file', '输出模板'],
  prefs: ['sliders', '偏好设置'],
  presets: ['layers', '预设库'],
}
export type Tab = keyof typeof tabs
export const tabList = Object.keys(tabs) as Tab[]
const strings = (items: readonly string[]) => Object.fromEntries(items.map((x) => [x, x]))
const keyOf = (v: CenterView) => (v.scope.level === 'personal' ? '' : v.scope[v.scope.level])
export function hierarchy(v: CenterView) {
  const id = keyOf(v)
  const { choices, scope } = v
  const t = choices.ticket.find((t) => t.id === scope.ticket)
  const i = choices.iteration.find((i) => i.id === (scope.iteration || t?.parent))
  const p = choices.project.find((p) => p.id === (scope.project || i?.parent))
  const trail = [p, i, t].flatMap((x) => (x ? [x.title] : []))
  const label = choices[scope.level].find((x) => x.id === id)?.title || ''
  const title = scope.level === 'personal' ? '个人偏好' : levels[scope.level] + ' · ' + label
  return { title, trail }
}
export function scopeOptions(v: CenterView) {
  const options: RecordMap = {},
    scopes: Scope[] = []
  for (const level of Object.keys(levels) as Level[]) {
    for (const x of v.choices[level]) {
      const ticket = level === 'ticket' ? x.id : undefined
      const iteration = level === 'iteration' ? x.id : ticket ? x.parent : undefined
      const project =
        level === 'project'
          ? x.id
          : iteration
            ? v.choices.iteration.find((r) => r.id === iteration)?.parent
            : undefined
      const s: Scope = {
        level,
        ...(project ? { project } : {}),
        ...(iteration ? { iteration } : {}),
        ...(ticket ? { ticket } : {}),
      }
      const path = hierarchy({ ...v, scope: s }).trail
      options[String(scopes.length)] =
        level === 'personal'
          ? levels.personal
          : levels[level] +
            ' · ' +
            path.join(' / ') +
            (v.choices[level].filter((y) => y.title === x.title).length > 1 ? ' · ' + x.id : '')
      scopes.push(s)
    }
  }
  return {
    options,
    scopes,
    selected: String(
      scopes.findIndex(
        (s) => s.level === v.scope.level && (s.level === 'personal' || s[s.level] === keyOf(v)),
      ),
    ),
  }
}
export function header(v: CenterView, tab: Tab) {
  const { title, trail } = hierarchy(v)
  const key = v.scope.level
  const { options, selected } = scopeOptions(v)
  const pick = combo(
    'scope',
    '作用范围',
    options,
    selected,
    key === 'personal' ? 'user' : 'layers',
    'scope',
  ).replace('<span>' + esc(options[selected]) + '</span>', '<span>' + esc(title) + '</span>')
  const path =
    key === 'personal'
      ? [svg('user', 15) + '个人偏好', '所有项目的默认配置']
      : [
          ...trail.map((s, n) => svg(['folder', 'layers', 'file'][n], 15) + esc(s)),
          '继承' + ['', '个人偏好', '项目配置', '迭代配置'][trail.length],
        ]
  return (
    '<header class="lineup bar"><h1 style="margin:0" class="title">配置中心</h1>' +
    gap +
    '<span class="scopeLabel">作用范围</span>' +
    pick +
    '<div class="divider"></div>' +
    btn('saveAs', svg('copy', 16) + '另存为预设') +
    btn('save', svg('save', 16) + '保存更改', 'action main') +
    '</header>' +
    '<div class="strip">' +
    path.join('<span class="slash">/</span>') +
    gap +
    '<span id="changes"></span>' +
    btn('undo', '放弃修改', 'inln', '', 'hidden') +
    '</div>' +
    '<nav class="ctabs">' +
    tabList
      .map((k) =>
        btn(
          'tab-' + k,
          svg(tabs[k][0]) + tabs[k][1],
          'ctab ' + (k === tab ? 'now' : ''),
          '',
          'aria-pressed="' + String(k === tab) + '"',
        ),
      )
      .join('') +
    '</nav>'
  )
}
function row(icon: string, title: string, description: string, control: string) {
  return (
    '<div class="settingsrow"><div class="icob">' +
    svg(icon, 18) +
    '</div><div><strong>' +
    title +
    '</strong><p>' +
    esc(description) +
    '</p></div>' +
    gap +
    control +
    '</div>'
  )
}
const heading = (t: string, body = '') =>
  '<div class="lineup prefhead"><div class="stitle">' + t + '</div>' + gap + body + '</div>'
const link = (cmd: string, t: string) => btn(cmd, t + svg('right', 14), 'inln qlink')
export function shortcuts(v: CenterView, values: Args, open: boolean) {
  if (v.scope.level === 'ticket')
    return row('layers', '看板与授权', '本需求沿用所属迭代的设置。', link('parent', '前往所属迭代'))
  const current = values.roleDuration as keyof typeof durations
  const duration =
    btn(
      'duration',
      svg('clock', 16) + durations[current] + gap + svg(open ? 'up' : 'down', 15),
      'sfield' + (open ? ' picked' : ''),
      '角色授权有效期',
      'aria-expanded="' + open + '"',
    ) +
    (open
      ? '<div class="dropdown">' +
        Object.entries(durations)
          .map(([k, t]) =>
            btn(
              'duration-' + k,
              t + gap + (k === current ? svg('check', 16) : ''),
              'poprow ' + (k === current ? 'chosen' : ''),
            ),
          )
          .join('') +
        '</div>'
      : '')
  const a = v.access
  const info = a?.path
    ? '已绑定 ' + a.path + '。关闭自动绑定不会删除已有文件。'
    : a?.issue
      ? '入口未绑定，请检查目录权限或文件冲突后重试。'
      : '创建迭代时预览入口文件路径，确认后可直接使用快捷键打开。'
  return (
    row(
      'panels',
      '自动绑定看板入口',
      info,
      '<div class="inln">' +
        (a?.ready && !a.path && values.autoBoard ? btn('bind', '立即绑定', 'qlink') : '') +
        toggle('autoBoard', !!values.autoBoard, '自动绑定看板入口') +
        '</div>',
    ) + row('safe', '角色授权有效期', '仅限已绑定的管家、总管和阶段会话，执行操作仍需单独授权。', duration)
  )
}
export function workflow(v: CenterView, values: Args, list: boolean, open: boolean, reset = false) {
  const stages = values.stages as Stage[]
  const all = { ...presets, ...v.saved }
  const same = Object.entries(all).find(
    ([_, p]) => JSON.stringify(p.stages) === JSON.stringify(stages) && p.workflow === values.workflow,
  )
  const matt = presets['Fullstack + Matt'].stages as Stage[]
  const label =
    same?.[0] ||
    (values.workflow === 'Matt' &&
    stages.length === matt.length &&
    stages.every((s, j) => s.id === matt[j].id && s.deps.join() === matt[j].deps.join())
      ? 'Fullstack + Matt'
      : '自定义工作流')
  return (
    '<div class="graph"><div class="toolbar">' +
    combo('preset', '工作流预设', { '': label, ...strings(Object.keys(all)) }, '', 'layers', 'flat') +
    '<div class="divider"></div><span class="subt">' +
    stages.length +
    ' 个阶段</span>' +
    gap +
    (reset
      ? btn(
          'restoreFlow',
          v.scope.level === 'personal' ? '恢复默认流程' : '恢复上级流程',
          'action',
          '移除本层工作流和阶段覆盖',
        )
      : '') +
    btn('add', svg('add', 16) + '添加阶段') +
    '<div class="seg">' +
    btn('canvas', svg('flow', 15) + '画布', 'inln ' + (!list ? 'active' : '')) +
    btn('list', svg('list', 16) + '列表', 'inln ' + (list ? 'active' : '')) +
    '</div></div><div id="graph"></div></div>' +
    heading('快捷设置', link('prefs', '全部偏好')) +
    '<div class="sblock">' +
    shortcuts(v, values, open) +
    '</div>'
  )
}
export function prefsPage(v: CenterView, values: Args, open: boolean) {
  const stages = values.stages as Stage[]
  const drivers =
    row(
      'world',
      '默认浏览器',
      '智能体需要查看已授权的资料时，优先使用这个浏览器。',
      combo('browser', '默认浏览器', strings(preferences.browser), String(values.browser), 'world'),
    ) +
    (v.scope.level === 'ticket'
      ? ''
      : row(
          'link',
          '首选任务来源',
          '新迭代优先显示此分工入口，保存链接时不读取内容。',
          combo(
            'taskSource',
            '首选任务来源',
            { galaxia: 'Galaxia · 个人任务', yuque: '语雀 · 项目看板', manual: '手工分工' },
            String(values.taskSource),
          ),
        )) +
    row(
      'message',
      '回复风格',
      '用于总管交接、进度汇报和风险提醒。',
      combo('replyStyle', '回复风格', strings(preferences.replyStyle), String(values.replyStyle)),
    )
  return (
    heading('日常使用', link('defaults', '恢复继承')) +
    '<div class="sblock morebox">' +
    drivers +
    '</div>' +
    heading('看板与会话') +
    '<div class="sblock morebox">' +
    shortcuts(v, values, open) +
    row(
      'people',
      '阶段独立执行',
      stages.every((s) => s.independent !== false)
        ? '由需求总管按需创建 Worker，挂在对应需求下。'
        : '关闭的阶段由总管手动跟进，需在管理与验收中登记证据。',
      toggle(
        'independent',
        stages.every((s) => s.independent !== false),
        '阶段独立执行',
      ),
    ) +
    row(
      'message',
      '完成后保留会话',
      stages.some((s) => s.keep) && stages.some((s) => !s.keep)
        ? '部分阶段保留，开启后将应用到所有阶段。'
        : '保留执行记录，支持回看和继续处理。',
      toggle(
        'keepAll',
        stages.every((s) => s.keep),
        '完成后保留会话',
      ),
    ) +
    '</div>' +
    mcpCard() +
    '<div class="inln miniNote">' +
    svg('layers', 15) +
    '正在编辑' +
    esc(hierarchy(v).title) +
    '，下级设置可以单独覆盖。' +
    gap +
    link('sources', '查看配置来源') +
    '</div>'
  )
}
