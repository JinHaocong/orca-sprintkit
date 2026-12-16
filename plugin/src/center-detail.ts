import { btn, combo, esc, gap, listen, stageRemoval, svg, toggle } from './center-ui.ts'
import { durations, levels, type Side, type Edit } from './center-model.ts'
import type { Args, RecordMap } from './domain.ts'
import { centerStyle } from './center-style.ts'

const sep = '<hr class="sep">'
const group = (label: string, more = '') => '<div class="sideLabel">' + label + gap + more + '</div>'
const names: RecordMap = {
  codex: 'Codex',
  high: '高 · high',
  xhigh: '极高 · xhigh',
  medium: '中 · medium',
  low: '低 · low',
}
function field(label: string, k: string, content: string, items: string[], ic = '') {
  const choices: RecordMap = { '': '继承宿主' }
  for (const x of items.concat(content)) if (x) choices[x] = Object.hasOwn(names, x) ? names[x] : x
  if (k !== 'effort' || items.length) choices['@find'] = '刷新模型目录…'
  return (
    '<div class="control"><span>' +
    label +
    '</span>' +
    combo(k, label, choices, content, ic, 'field') +
    '</div>'
  )
}
export const durationHelp = {
  once: '只允许这次确认的交接或派工，完成后失效，最长 24 小时。每次新任务都要重新确认。',
  day: '从确认交接或授权起 24 小时内有效，过期后可重新授权。',
  week: '从确认交接或授权起 7 天内有效，过期后可重新授权。',
  iteration: '在确认交接时生效。至计划截止日结束、手动结束本版协作或撤销授权时失效，以最早发生的为准。',
  manual: '此授权持续有效，直至手动撤销或结束本版协作。只在可信的本机账户上使用。',
}
const iconNames: RecordMap = {
  risk: 'shield',
  analysis: 'file',
  backend: 'db',
  frontend: 'code',
  joint: 'sync',
  verify: 'checkfile',
}
function detail(d: Side) {
  const s = d.stage
  const mode = d.duration as keyof typeof durations
  const title = (t: string, ic: string) =>
    '<div class="rtitle">' +
    svg(ic) +
    t +
    gap +
    btn('close', svg('dot', 19), 'inln', '返回迭代协作') +
    '</div>'
  const header = (label: string, ic: string, after = '') =>
    '<div class="lineup asidehead"><div class="glyph ' +
    (ic === 'shield' ? 'shield' : '') +
    '">' +
    svg(ic, 21) +
    '</div><h2 class="ellipsis" title="' +
    esc(label) +
    '">' +
    esc(label) +
    '</h2>' +
    gap +
    after +
    '</div>'
  if (!s) {
    const level = d.scope.level
    const chain = ['内置默认', '个人偏好', '项目', '迭代', '需求']
      .map(
        (n, j) =>
          '<div class="station ' +
          (j === Object.keys(levels).indexOf(level) + 1 ? 'on' : '') +
          '"><div class="icob">' +
          svg(['layers', 'user', 'folder', 'layers', 'file'][j], 15) +
          '</div>' +
          n +
          gap +
          '<span class="subt ellipsis" style="max-width:64%">' +
          esc(j === Object.keys(levels).indexOf(level) + 1 ? '正在编辑' : d.hierarchy[j] || '—') +
          '</span></div>',
      )
      .join('')
    return (
      title('配置继承', 'layers') +
      header(levels[level], level === 'personal' ? 'user' : 'layers') +
      '<div class="helptext" style="margin-top:13px">' +
      esc(d.title) +
      '。已单独修改的选项会保留原来的设置。</div>' +
      sep +
      group('生效顺序') +
      '<div class="route">' +
      chain +
      '</div><div class="helptext" style="margin-top:6px">下层设置优先，仅覆盖修改过的字段。</div>' +
      sep +
      group('授权说明') +
      '<div class="shieldcard"><strong class="inln">' +
      svg('safe', 18) +
      esc(durations[mode]) +
      '</strong><p class="helptext">' +
      esc(durationHelp[mode]) +
      '</p></div><div class="helptext" style="margin-top:16px">修改默认期限不会延长已有授权，也不会删除会话、关闭看板或取消已派任务。</div>' +
      sep +
      '<div class="inln helptext">' +
      svg('unlock', 15) +
      '仅适用于本机同一账户</div>' +
      btn('access', svg('safe') + '管理已有授权', 'action primary')
    )
  }
  const cat =
    d.catalog.find((x) => (s.agent ? x.agent === s.agent : x.isDefault)) ||
    (!s.agent && d.catalog.length === 1 ? d.catalog[0] : undefined)
  const display = Object.hasOwn(iconNames, s.id) ? iconNames[s.id] : 'flow'
  const index = d.labels.findIndex((x) => x.id === s.id)
  const remove = stageRemoval(d.labels, s.id)
  const deps = s.deps.map((id) => d.labels.find((x) => x.id === id)?.label).join('、') || '无'
  const more = (txt: string, v: string, ic: string, action = 'rules') =>
    '<div class="control"><span>' +
    txt +
    '</span>' +
    btn(
      action,
      (ic ? svg(ic, 15) : '') + '<span class="ellipsis">' + esc(v) + '</span>' + gap + svg('down', 14),
      'field',
      txt + ' · ' + v,
    ) +
    '</div>'
  return (
    title('阶段配置', 'sliders') +
    header(s.label, display, toggle('enabled', s.enabled, '启用此阶段')) +
    '<div class="inln helptext" style="margin-top:13px;font-size:13px">' +
    svg('layers', 15) +
    '<span class="ellipsis">' +
    esc(d.title) +
    '　/　第 ' +
    (index + 1) +
    ' 阶段</span></div>' +
    sep +
    group('智能体与模型', btn('discover', svg('sync', 15), 'inln', '查询可用模型与强度')) +
    field(
      '智能体',
      'agent',
      s.agent,
      d.catalog.map((x) => x.agent),
      'terminal',
    ) +
    field('模型', 'model', s.model, cat?.models || []) +
    field('推理强度', 'effort', s.effort, s.model ? cat?.modelEfforts?.[s.model] || cat?.efforts || [] : []) +
    sep +
    group('角色职责', btn('rules', svg('edit', 15), 'inln', '编辑阶段规则')) +
    btn('rules', esc(s.prompt), 'rbox', '编辑角色职责') +
    '<div class="inln wrap" style="margin-top:12px">' +
    s.skills.map((x) => btn('rules', svg('bolt', 14) + esc(x), 'chip')).join('') +
    btn('rules', svg('add', 14) + '添加技能', 'chip') +
    '</div>' +
    sep +
    group(
      '执行规则',
      btn(
        'remove',
        svg('trash', 15) + '删除阶段',
        'inln stage-delete',
        remove.title,
        remove.allowed ? '' : 'disabled',
      ),
    ) +
    more('前置阶段', deps, 'file') +
    '<div class="control"><span>启动方式</span>' +
    combo(
      'auto',
      '启动方式',
      { auto: '前置完成后自动启动', manual: '手动启动', confirm: '需手动确认' },
      s.start === '需手动确认' ? 'confirm' : s.auto ? 'auto' : 'manual',
      '',
      'field',
    ) +
    '</div>' +
    more('输出模板', s.output, 'file') +
    '<div class="pref" style="margin-top:7px">独立 Worker 执行' +
    toggle('independent', s.independent !== false, '独立 Worker 执行') +
    '</div>' +
    (s.independent === false
      ? '<p class="helptext">本阶段由需求总管手动跟进，在管理与验收中登记证据。</p>'
      : '<div class="pref">完成后保留会话' + toggle('keep', s.keep, '完成后保留会话') + '</div>') +
    sep +
    '<div class="inln helptext" style="margin-bottom:8px">' +
    svg('layers', 15) +
    (d.customized ? '已在本层设置' : '沿用上级设置') +
    '</div>' +
    btn('reset', svg('refresh', 16) + '恢复继承', 'action primary')
  )
}

export function showDetail(root: HTMLElement, d: Side, send: (change: Edit) => void) {
  const body = document.createElement('aside')
  body.className = 'details properties'
  body.innerHTML = detail(d)
  root.replaceChildren(body)
  listen(body, (key, v) => {
    const s = d.stage,
      fields: Args = {}
    const action = (action: Edit['action']) => send({ id: d.id, stage: s?.id, action })
    if (v === '@find') return action('discover')
    if (key === 'remove') {
      if (s && stageRemoval(d.labels, s.id).allowed && body.isConnected) action('remove')
      return
    }
    if (['close', 'access', 'rules', 'reset', 'discover'].includes(key)) return action(key as Edit['action'])
    if (!s) return
    if (key === 'keep' || key === 'enabled') fields[key] = !s[key]
    else if (key === 'independent') fields.independent = s.independent === false
    else if (key === 'auto') {
      fields.auto = v === 'auto'
      fields.start = v === 'confirm' ? '需手动确认' : s.start === '需手动确认' ? '前置已完成' : s.start
    } else if (['agent', 'model', 'effort'].includes(key) && v !== undefined) {
      if (key === 'agent') fields.model = ''
      if (key !== 'effort') fields.effort = ''
      fields[key] = v
    } else return
    send({ id: d.id, stage: s.id, action: 'patch', fields })
  })
}

/** 不替换看板侧栏中的草稿。编辑器退出或切回看板时恢复原页面。 */
export function connectDetail(root: HTMLElement, available: () => boolean) {
  const host = document.createElement('div')
  host.hidden = true
  root.after(host)
  const shadow = host.attachShadow({ mode: 'open' })
  const style = document.createElement('style'),
    content = document.createElement('div')
  style.textContent = centerStyle
  shadow.append(style, content)
  let sequence = 0
  function hide() {
    sequence++
    host.hidden = true
    if (!root.hidden) root.style.removeProperty('display')
  }
  orca.plugin.on('centerDisplay', (data) => {
    if (!data) return hide()
    if (!available()) return
    const token = ++sequence
    const send = (edit: Edit) => {
      if (edit.action === 'close') hide()
      void orca.plugin
        .request('centerRelay', { edit })
        .then((ok) => {
          if (!ok && token === sequence) hide()
        })
        .catch(() => {
          if (token === sequence) hide()
        })
    }
    showDetail(content, data, send)
    root.style.display = 'none'
    host.hidden = false
    send({ id: data.id, action: 'seen' })
  })
  orca.plugin.on('selection', hide)
  window.addEventListener('pagehide', () => {
    void orca.plugin.request('centerRelay', { activate: false }).catch(() => {})
  })
  void orca.plugin.request('centerRelay', { activate: true }).catch(() => {})
}
