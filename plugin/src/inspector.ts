import type { BoardView, Card, Step } from './board-model.ts'
import { mountManagement } from './management-frame.ts'
import { connectDetail } from './center-detail.ts'
import type { Catalog, Args } from './domain.ts'
import { invitation, wizardFrame } from './wizard-frame.ts'
import {
  actions,
  board,
  btn,
  calibrateStage,
  close,
  currentCard,
  editReleaseChecklist,
  esc,
  fail,
  form,
  icon,
  input,
  launch,
  link,
  mount,
  notice,
  options,
  period,
  pick,
  popup,
  query,
  space,
  tag,
} from './board-frame.ts'

const root = mount('details')
const wizard = wizardFrame(root, async (enter, w) => {
  tab = '概览'
  if (enter && w.p && w.i) {
    const next = await board({ op: 'view', target: { project: w.p.id, iteration: w.i.id } })
    apply(await pick(next, ''))
  } else await refresh()
})
const tabs = ['概览', '迭代', '阶段', '设置']
const separator = '<div class="sep"></div>'
const more = btn('more', icon(60028, 18), '', '更多操作')
const openBoard = btn('launch', '打开看板 ↗', 'tinted')
const guide = '<p>标签栏「＋ → SprintKit」打开完整工作台，集中管理项目、迭代和工作流。</p>'
const labels: Record<string, string> = {
  codex: 'Codex',
  high: '高 · high',
  low: '低 · low',
  medium: '中 · medium',
  xhigh: '极高 · xhigh',
}
const display = (v: string) =>
  Object.hasOwn(labels, v)
    ? labels[v]
    : v.replace(
        /^gpt-(\d+(?:\.\d+)*)(-astra)?$/i,
        (_, number, suffix) => 'GPT-' + number + (suffix ? '-Astra' : ''),
      )
let tab = '概览',
  view: BoardView,
  generation = 0,
  queued = false,
  pendingSelection = false
let catalog: Catalog[] | undefined,
  discovery = 0,
  catalogIssue = ''
let draft: Partial<Pick<Step, 'agent' | 'model' | 'effort' | 'auto' | 'keep' | 'start'>> = {}
const dirty = () => Object.keys(draft).length > 0
function selected(t: Card) {
  return t.stages.find((st) => st.id === view.stage)
}
function timeline(t: Card) {
  return `<div class="sideLabel">执行阶段${space}<small>${t.done} / ${t.stages.length} 已完成</small></div><div class="execution">${
    t.stages
      .map((s) => {
        const waiting = ['待开始', '历史未开始'].includes(s.detail),
          running = ['进行中', '历史进行中'].includes(s.detail)
        const active = s.id === view.stage
        const cls =
          'stage' + (active ? ' running' : waiting ? ' wait' : !s.done && !running ? ' problem' : '')
        const mark = s.done ? icon(60082, 12) : running ? icon(60023) : waiting ? icon(60341) : icon(60012)
        const date = s.done && s.date && !s.detail.startsWith('历史') ? s.date.slice(5, 10).replace('-', '/') : s.detail
        return btn(
          'stage',
          `<span class="mark">${mark}</span><span class="cut">${esc(s.label)}</span>${space}<small>${esc(date)}</small>`,
          cls,
          [
            s.label,
            s.detail,
            s.unverifiedSince ? '自 ' + new Date(s.unverifiedSince).toLocaleString() + ' 起未能核实回执' : '',
            s.lastCheckedAt ? '最近确认 ' + new Date(s.lastCheckedAt).toLocaleString() : '',
            s.date ? '记录时间 ' + s.date : '',
            s.calibrationStale ? '原阶段校准依据已变化' : '',
            s.retained === true ? '宿主已保留会话' : s.retained === false ? '宿主未确认保留' : '',
            s.missing.length ? '缺少 ' + s.missing.join('、') : '',
          ]
            .filter(Boolean)
            .join(' · '),
          s.id,
        )
      })
      .join('') || '<p class="info">该需求没有启用阶段，请检查工作流。</p>'
  }</div>${t.stages.length ? btn('calibrateStage', '校准阶段', 'action') : ''}`
}
function field(k: string, label: string, value: string, choices: string[], auto = false) {
  const opts = auto
    ? [
        ['auto', '自动'],
        ['manual', '手动'],
        ['confirm', '需手动确认'],
      ]
    : [
        ['', '继承宿主'],
        ...Array.from(new Set([value, ...choices]))
          .filter(Boolean)
          .map((id) => [id, display(id)]),
      ]
  if (!auto) opts.push(['@discover', '刷新主机目录…'])
  const caption = opts.find((x) => x[0] === value)?.[1]
  return `<label class="control"><span>${label}</span><span class="field">${k === 'agent' ? icon(60037) : ''}<span class="cut">${esc(caption)}</span><select name="${k}" aria-label="${label}">${options(opts, value)}</select>${icon(60084, 15)}</span></label>`
}
function configuration(stage: Step) {
  const s = { ...stage, ...draft }
  const agents = catalog || []
  const info = agents.find((row) => (s.agent ? row.agent === s.agent : row.isDefault))
  const efforts = s.model ? (info?.modelEfforts?.[s.model] ?? info?.efforts ?? []) : []
  const mode = s.start === '需手动确认' ? 'confirm' : s.auto ? 'auto' : 'manual'
  return `<div class="sideLabel">阶段配置${space}${btn('discover', icon(60241), '', '刷新智能体和模型目录')}</div>
 ${field(
   'agent',
   '智能体',
   s.agent,
   agents.map((a) => a.agent),
 )}
 ${field('model', '模型', s.model, info?.models || [])}
 ${field('effort', '推理强度', s.effort, efforts)}
 ${field('mode', '启动方式', mode, [], true)}
 <button class="pref" role="switch" aria-checked="${s.keep}" data-action="keep">完成后保留会话<span class="toggle${s.keep ? '' : ' off'}"></span></button>
 ${catalogIssue ? `<p class="warn">${esc(catalogIssue)} ${btn('discover', '重试', 'tinted')}</p>` : ''}
 ${dirty() ? `<div class="stack modified"><p>${esc(view.version)} · ${esc(stage.label)} 有未保存设置。仅影响本需求后续执行，自动推进仍需单独授权。</p>${queued ? '<span class="warn">看板选择或数据已变化。当前编辑目标已锁定。</span>' : ''}<div class="row">${btn('save', '预览设置', 'action main')}${btn('discard', '放弃修改', 'action')}</div></div>` : ''}`
}
function detail(t: Card) {
  const s = selected(t)
  const links = t.links
    .map((l) =>
      btn(
        'resource',
        icon(l.kind === 'prd' ? 60510 : l.kind === 'contract' ? 60100 : 60181, 14) +
          esc(l.kind === 'design' && l.name === 'Figma 设计' ? 'Figma' : l.name),
        '',
        l.name + ' · ' + l.url,
        l.id,
      ),
    )
    .join('')
  const session = s?.session
    ? btn(
        'session',
        icon(60103, 17) + '打开' + (s.id === 'joint' ? '联调' : '阶段') + '会话' + icon(60060),
        'action primary',
      )
    : t.manager
      ? btn('manager', icon(60103, 17) + '打开需求总管' + icon(60060), 'action primary')
      : ''
  return `<div class="asideTitle">${tag(t)}<small class="cut" title="${esc(t.step + ' · ' + t.next)}">${esc(t.state)}</small>${space}${more}${btn('back', icon(60022, 17), '', '返回概览')}</div>
 <h2>${esc(t.title)}</h2>
 ${t.state === '阻塞' || t.step === '待复验' || t.step.startsWith('返工中') ? '<p class="warn">' + esc(t.step) + ' · ' + esc(t.next) + '</p>' : ''}
 <div class="tags">${links || btn('more', icon(60181, 14) + '登记资料')}</div>
 ${separator}${timeline(t)}${s ? separator + configuration(s) : ''}${btn('steps', '处理需求与验收' + icon(60060), 'action' + (session ? '' : ' primary'))}${session}`
}
function overview(v: BoardView) {
  return `<div class="stack"><div class="line"><strong class="cut">${esc(v.version)}</strong>${openBoard}</div><p>${esc(v.projectName)} · 已验收 ${v.accepted} / ${v.tickets.length} 项需求</p>
 ${v.tickets.map((t) => btn('ticket', `<span class="cut">${esc(t.number)}　${esc(t.title)}</span>${space}<small class="scope">${esc(t.state)}</small>`, 'item', t.title, t.id)).join('') || '<p>暂无需求，打开看板后可新增。</p>'}${guide}</div>`
}
function page(v: BoardView) {
  const t = currentCard(v)
  const scope = v.iteration
    ? `<div class="sideContext">${btn('tab', `<span class="cut">${esc(v.projectName)}</span><strong>${esc(v.version)}</strong>${icon(60084, 13)}`, '', `${v.projectName} · ${v.version} · 选择迭代`, '迭代')}</div>`
    : ''
  const header = `${scope}<nav class="sideTools">${tabs.map((name) => btn('tab', name, name === tab ? 'chosen' : '', '', name)).join('')}${space}${btn('refresh', icon(60215), '', '刷新数据')}</nav>`
  if (!v.iteration && !v.versions.length)
    return (
      header +
      invitation(v.guide, tab === '设置') +
      (v.guide === '开始使用' && tab !== '设置'
        ? ''
        : '<div class="stack"><h2>准备第一个迭代</h2>' + guide + '</div>')
    )
  const versions = v.versions
    .map((i) =>
      btn(
        'version',
        esc(i.label) + (i.iteration === v.iteration ? space + icon(60082) : ''),
        'item',
        i.iteration === v.iteration ? i.label + ' · 右栏当前迭代' : i.label,
        '' + i.iteration,
      ),
    )
    .join('')
  if (!v.iteration && tab === '设置') return header + invitation(v.guide, true) + guide
  if (tab === '迭代' || !v.iteration)
    return (
      header +
      invitation(v.guide) +
      `<div class="stack"><div class="line"><strong>项目与迭代</strong>${v.iteration ? openBoard : ''}</div>${versions}${v.iteration ? btn('period', '编辑周期', 'action') + btn('releaseChecklist', v.releaseChecklist?.receipt ? '提测回执' : '提测清单', 'action') : ''}${guide}</div>`
    )
  if (tab === '设置')
    return (
      header +
      invitation(v.guide, true) +
      `<div class="stack"><h2>看板入口</h2><p>${esc(v.projectName + ' · ' + v.version)}</p>
 <p>临时查看可点标签栏「＋ → SprintKit」，无需保存。打开现有标签可点卡片恢复联动。</p>
 <p>在配置中心开启自动绑定，或下方直接创建本迭代的入口。也可另存后手动绑定。仅保存版本指纹。</p>
 ${v.workspace && !v.path ? btn('autoBoard', '创建并绑定看板入口', 'action main') : ''}
 ${btn('export', '另存为入口文件', 'action')}${btn('bind', v.path ? '修改或取消绑定' : '绑定已有入口', 'action')}<p>${esc(v.path || '尚未绑定')}</p>
 ${openBoard}<p>命令面板 → SprintKit · 打开看板<br>默认快捷键 Mod + Alt + Shift + B</p>${guide}</div>`
    )
  if (tab === '阶段')
    return (
      header +
      `<div class="stack"><h2>${esc(t?.title || '执行流程')}</h2>${t ? timeline(t) : '<p>先从概览选择需求。工作台「配置中心 → 工作流编排 → 列表」可调整阶段顺序。</p>'}${guide}</div>`
    )
  return header + (t ? detail(t) : invitation(v.guide) + overview(v))
}
function draw() {
  if (wizard.active()) return
  const focused = document.activeElement instanceof HTMLSelectElement ? document.activeElement.name : ''
  root.innerHTML = page(view)
  root
    .querySelectorAll<HTMLButtonElement>('.stage,.sideTools [data-action=tab]')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.matches('.running,.chosen'))))
  if (focused)
    root.querySelector<HTMLSelectElement>('select[name="' + focused + '"]')?.focus({ preventScroll: true })
}
async function discover() {
  const key = view.iteration
  const requestId = ++discovery
  const v = view
  notice('正在读取主机目录…')
  try {
    const answer = await query(v, 'discover')
    if (requestId !== discovery) return
    if (view.iteration !== key || answer.revision !== view.revision) {
      notice('版本已更新，请重新刷新目录')
      return
    }
    catalog = answer.data as Catalog[]
    catalogIssue = catalog.length ? '' : '无可用智能体，保留已有配置。'
    notice('目录已刷新')
  } catch (e) {
    if (view.iteration !== key || requestId !== discovery) return
    catalogIssue = '无法读取智能体目录，保留已有配置。'
  }
  draw()
}
function apply(next: BoardView) {
  const changed =
    !view ||
    view.iteration !== next.iteration ||
    view.project !== next.project ||
    (!next.iteration && view.currentProject !== next.currentProject)
  // 普通菜单跟随当前选择。已打开的变更表单则保留原 ID、修订和用户输入。
  if (
    (changed || view.ticket !== next.ticket) &&
    document.querySelector('dialog[open] [data-action=question]')
  )
    close()
  if (changed) {
    catalog = undefined
    catalogIssue = ''
    discovery++
  }
  view = next
  draw()
  followSelection?.(next)
}
async function refresh(selection = false) {
  if (dirty()) {
    queued = true
    pendingSelection ||= selection
    draw()
    return
  }
  const epoch = ++generation
  const next = await board({ op: 'view' })
  if (epoch !== generation) return
  if (dirty()) {
    queued = true
    pendingSelection ||= selection
    draw()
    return
  }
  if (selection || pendingSelection) tab = '概览'
  queued = pendingSelection = false
  apply(next)
}
async function choose(ticket: string, stage = '') {
  const epoch = ++generation
  const changed = await pick(view, ticket, stage)
  if (epoch !== generation) return
  tab = '概览'
  apply(changed)
}
const reload = async (msg: string) => {
  draft = {}
  await refresh()
  notice(msg)
}
function save(v: BoardView, t: Card, s: Step) {
  const names: Record<string, string> = {
    agent: '智能体',
    model: '模型',
    effort: '推理强度',
    keep: '保留会话',
    start: '启动条件',
    auto: '自动推进',
  }
  const details = Object.entries(draft)
    .map(
      ([key, value]) =>
        esc(names[key]) +
        '　' +
        esc(typeof value === 'boolean' ? (value ? '是' : '否') : display(value) || '继承宿主'),
    )
    .join('<br>')
  const fields = Object.fromEntries(
    Object.entries(draft).map(([k, value]) => ['role.' + s.id + '.' + k, value]),
  )
  form(
    '阶段配置',
    `<p>${esc(v.projectName + ' · ' + v.version + ' · ' + t.title + ' · ' + s.label)}</p><div class="values">${details}</div><p>运行中的阶段沿用派工快照。改动不会启动任何任务。</p>`,
    '核对影响',
    (_, token) => query(v, 'config', { ticket: t.id, level: 'ticket', fields }, token),
    reload,
  )
}
function dialogAction(title: string, v: BoardView, op: string, args: Args) {
  form(
    title,
    `<p>${esc((op === 'select' ? '当前版本 · ' : '') + v.projectName + ' · ' + v.version)}</p>`,
    '预览操作',
    (_, token) => query(v, op, args, token),
    async (msg) => {
      await refresh()
      popup(title, `<p>${esc(msg)}</p>`)
    },
  )
}
function moreOptions(v: BoardView, t: Card) {
  popup(
    '需求详情',
    `<p>${esc([v.projectName, v.version, t.number, t.owner, t.step].join(' · '))}</p>${t.question ? `<p>待我确认　${esc(t.question)}</p>` : ''}${btn('question', '编辑待确认问题', 'item')}${btn('reference', '登记资料链接', 'item')}
 <p>${esc(t.evidence.join(' / ') || '暂无验收证据')}</p>${btn('steps', '处理需求与验收', 'item')}${openBoard}${guide}`,
  )
}
root.onchange = (event) => {
  if (wizard.active()) return
  const el = event.target
  if (!(el instanceof HTMLSelectElement)) return
  if (el.value === '@discover') {
    draw()
    void discover()
    return
  }
  const s = selected(currentCard(view)!)!
  if (el.name === 'agent') Object.assign(draft, { agent: el.value, model: '', effort: '' })
  if (el.name === 'model') Object.assign(draft, { model: el.value, effort: '' })
  if (el.name === 'effort') draft.effort = el.value
  if (el.name === 'mode') {
    draft.auto = el.value === 'auto'
    draft.start = el.value === 'confirm' ? '需手动确认' : s.start === '需手动确认' ? '前置已完成' : s.start
  }
  draw()
}
actions(async (action, value) => {
  if (action === 'retry' || action === 'refresh') {
    close()
    await refresh()
    notice(dirty() ? '请先处理未保存的设置' : '已刷新')
    return
  }
  const v = view,
    t = currentCard(v),
    s = t && selected(t)
  if (dirty() && !['save', 'keep', 'discard', 'discover'].includes(action)) {
    notice('请先预览保存或放弃当前阶段的修改')
    return
  }
  switch (action) {
    case 'guide':
      await wizard.open(v.project, v.iteration)
      return
    case 'launch':
      await launch(v)
      return
    case 'settings':
      close()
      tab = '设置'
      draw()
      return
    case 'tab':
      tab = value
      if (tab === '概览' && t) await choose('')
      else draw()
      return
    case 'ticket':
      await choose(value)
      return
    case 'back':
      await choose('')
      return
    case 'stage':
      await choose(t!.id, value)
      return
    case 'calibrateStage':
      if (t) calibrateStage(v, t, s, refresh)
      return
    case 'releaseChecklist':
      editReleaseChecklist(v, refresh)
      return
    case 'resource': {
      const resource = t?.links.find((x) => x.id === value)
      if (!resource) throw Error('资料已变化，请刷新后重新选择。')
      await link(resource.url)
      return
    }
    case 'discover':
      await discover()
      return
    case 'keep':
      draft.keep = !(draft.keep ?? s!.keep)
      draw()
      return
    case 'discard':
      draft = {}
      await refresh()
      return
    case 'save':
      save(v, t!, s!)
      return
    case 'steps':
      close()
      if (t) processTicket(v, t)
      return
    case 'more':
      moreOptions(v, t!)
      return
    case 'question':
      form(
        t!.number + ' · 待我确认',
        input('question', '问题内容，留空清除', t!.explicitQuestion, 'text', false),
        '预览问题',
        (data, token) => query(v, 'question', { ticket: t!.id, ...data }, token),
        reload,
      )
      return
    case 'reference':
      form(
        t!.number + ' · 需求资料',
        `<label>类型<select name="kind">${options([
          ['prd', 'PRD'],
          ['design', 'Figma'],
          ['contract', '接口契约'],
          ['other', '其他资料'],
        ])}</select></label>` + input('url', '链接', '', 'url'),
        '预览资料',
        (item, token) => query(v, 'references', { ticket: t!.id, items: [item], handoff: false }, token),
        reload,
      )
      return
    case 'session':
      if (s?.session) dialogAction('打开原会话', v, 'open', { ticket: t!.id, job: s.job })
      return
    case 'manager':
      dialogAction('打开需求总管', v, 'open', { ticket: t!.id })
      return
    case 'version': {
      const row = v.versions.find((x) => x.iteration === value)!
      if (row.iteration === v.current) {
        const next = await board({ op: 'view', target: row })
        const selected = await pick(next, next.ticket, next.stage)
        tab = '概览'
        apply(selected)
        return
      }
      dialogAction('切换至 ' + row.label, v, 'select', { project: row.project, iteration: row.iteration })
      return
    }
    case 'period':
      period(v, refresh)
      return
    case 'export': {
      if (!v.workspace)
        throw Error('请先在工作台「迭代管理」绑定本机版本工作区，或直接从「＋ → SprintKit」查看看板。')
      if (!orca.files) throw Error('请使用 Orca 桌面端隔离面板中的另存为')
      const result = await orca.files.saveAs({
        suggestedName: 'SprintKit-' + v.bookmark.slice(-10) + '.sprintkit-board',
        data: v.bookmark + '\n',
        mimeType: 'text/plain',
      })
      if (result.status === 'saved') notice('请绑定刚才保存的相对路径')
      else notice('已取消保存')
      return
    }
    case 'autoBoard':
      form(
        '创建并绑定看板入口',
        '<p>在本版本工作区根目录创建或复用专用文件，不覆盖已有文件。</p>',
        '检查并预览',
        (_data, token) => query(v, 'boardPath', { auto: true }, token),
        reload,
      )
      return
    case 'bind':
      form(
        '绑定已有入口',
        input('path', '工作区相对路径，留空取消绑定', v.path, 'text', false),
        '检查并预览',
        (data, token) => query(v, 'boardPath', data, token),
        reload,
      )
      return
  }
})
orca.plugin.on('changed', ({ revision }) => {
  wizard.stale(revision)
  if (!view || revision > view.revision) void refresh().catch(fail)
})
orca.plugin.on('selection', () => void refresh(true).catch(fail))
let releaseTicket: (() => boolean) | undefined
let followSelection: ((v: BoardView) => void) | undefined
function processTicket(v: BoardView, t: Card) {
  if (releaseTicket) return
  if (v.current !== v.iteration) {
    dialogAction('先切换至该需求的迭代', v, 'select', { project: v.project, iteration: v.iteration })
    return
  }
  const panel = document.createElement('section')
  const back = document.createElement('button')
  back.className = 'action'
  back.textContent = '← 返回需求详情'
  back.style.margin = '12px'
  back.type = 'button'
  const holder = document.createElement('div')
  panel.append(back, holder)
  root.hidden = true
  root.style.display = 'none'
  root.after(panel)
  const leave = () => {
    manager.dispose()
    panel.remove()
    root.hidden = false
    root.style.removeProperty('display')
    releaseTicket = undefined
    followSelection = undefined
    void refresh(true).catch(fail)
  }
  const manager = mountManagement(holder, () => {}, true)
  releaseTicket = () => {
    if (manager.dirty() || manager.busy()) return false
    leave()
    return true
  }
  followSelection = (next) => {
    if (next.ticket === t.id && next.iteration === v.iteration) {
      back.textContent = '← 返回需求详情'
      return
    }
    if (!manager.dirty() && !manager.busy()) return leave()
    back.textContent = '← 返回新选择 · 当前仍在编辑原需求'
  }
  back.onclick = () => {
    if (manager.busy()) return
    if (!manager.dirty()) return leave()
    const dialog = popup(
      '放弃未保存的输入？',
      '<p>已保存的记录不受影响。</p><button type="button" class="action" id="drop-edit">放弃并返回</button>',
    )
    dialog.querySelector<HTMLButtonElement>('#drop-edit')!.onclick = () => {
      close()
      leave()
    }
  }
  manager.show('管理与验收', t.id)
}
connectDetail(
  root,
  () =>
    !dirty() &&
    !wizard.active() &&
    !document.querySelector('dialog[open]') &&
    (!releaseTicket || releaseTicket()),
)
void refresh().catch(fail)
