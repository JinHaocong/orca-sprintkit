import type { BoardRequest, BoardView, Card, Target } from './board-model.ts'
import {
  actions,
  board,
  btn,
  calibrateStage,
  currentCard,
  editReleaseChecklist,
  esc,
  fail,
  form,
  icon,
  input,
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
  target,
  close,
} from './board-frame.ts'
import { scopes } from './settings.ts'
import { acceptancePercent } from './activity.ts'

/** 空文档跟随工作台选择。只有通过指纹加载过的文件才固定到原迭代。 */
export function boardRead(source: string, pinned?: Target): BoardRequest {
  return source.trim() && pinned ? { op: 'view', target: pinned } : { op: 'view', document: source }
}
export const changedBoardTarget = (old: Target, next: Target) =>
  old.project !== next.project || old.iteration !== next.iteration

export function mountBoard(container: HTMLElement, navigate: (name: string) => void) {
  const root = mount('workspace', container)
  const css = document.getElementById('sk-board-css') as HTMLStyleElement
  let visible = false,
    ready = false
  css.media = 'not all'
  const labels = ['未开始', '进行中', '已阻塞', '已验收']
  const lanes = ['未开始', '进行中', '阻塞', '已验收']
  const choices = Object.entries(scopes)
  let view: BoardView,
    pinned: Target | undefined,
    source = '',
    generation = 0
  let list = false,
    compact = false,
    search = '',
    scope = '',
    lane = '',
    owner = ''
  const date = (s: string) => s.slice(5, 7).replace(/^0/, '') + ' 月 ' + s.slice(8).replace(/^0/, '') + ' 日'

  function card(t: Card, c: number) {
    const selected = view.ticket === t.id
    const glyph =
      c === 2
        ? 60012
        : c === 3
          ? 60082
          : c === 0
            ? t.step === '待补设计稿'
              ? 60138
              : 60092
            : t.current === 'backend'
              ? 60240
              : t.current === 'frontend'
                ? 60100
                : 60023
    const dashes = t.stages
      .map(
        (s) => `<b class="${s.done ? 'done' : c === 1 && selected && s.id === t.current ? 'now' : ''}"></b>`,
      )
      .join('')
    return btn(
      'ticket',
      `<span class="issueTop">${tag(t)}</span><h3>${esc(t.title)}</h3>
 <span class="stepState">${icon(glyph, 15)}<span class="cut">${esc(t.step)}</span>${space}<span class="stepsNum">${t.done} / ${t.stages.length}</span></span><span class="dashes">${dashes}</span>`,
      'issue c' + c + (selected ? ' selected' : ''),
      [t.number, t.title, t.owner, t.step, '在 SprintKit 右栏查看详情'].join(' · '),
      t.id,
    )
  }
  function groups() {
    const found = view.tickets.filter(
      (t) =>
        (!scope || scope === t.scope) &&
        (!owner || owner === t.owner) &&
        (!lane || lane === t.state) &&
        [t.number, t.title, t.owner, t.step].some((s) =>
          s.toLowerCase().includes(search.trim().toLowerCase()),
        ),
    )
    if (!found.length)
      return `<div class="empty stack">${view.tickets.length ? '没有匹配的需求' + btn('clear', '清除搜索和筛选', 'action') : '本次迭代还没有需求' + btn('add', '新增需求', 'action')}</div>`
    return lanes
      .map((name, c) => {
        if (lane && lane !== name) return ''
        const items = found.filter((t) => t.state === name)
        return `<section class="group"><div class="colhead"><i class="st st${c}">${c === 2 ? '!' : c === 3 ? icon(60082, 12) : ''}</i><b>${labels[c]}</b><span class="count${items.length ? '' : ' zero'}">${items.length}</span>${space}${btn('add', '&#60000;', 'ci', '新增需求 · ' + labels[c])}</div>${items.map((t) => card(t, c)).join('')}</section>`
      })
      .join('')
  }
  function metrics(v: BoardView) {
    const count = v.tickets.length
    const percent = Number(acceptancePercent(v.accepted, count).toFixed(1))
    // 大迭代按比例合并分段，避免间隙把进度条撑出列宽。
    const parts = Math.min(40, count)
    const filled =
      v.accepted === count ? parts : Math.min(parts - 1, Math.round((v.accepted * parts) / count))
    const bars = Array.from({ length: parts }, (_, i) => `<b class="${i < filled ? 'done' : ''}"></b>`).join(
      '',
    )
    return `<div class="metrics"><div class="spacer"><div class="bartext"><strong>验收进度</strong><span>已验收 ${v.accepted} / ${count} 项需求</span>${space}<b>${percent}%</b></div><div class="bars">${bars}</div></div>
 <div class="vertical"></div><div class="metric">${icon(60209, 21)}<div><div class="num">${v.workers}</div><div class="legend">运行中的 Worker</div></div></div>
 <div class="vertical"></div><div class="metric last">${icon(60012, 20)}<div><div class="num">${v.blocked}</div><div class="legend">阻塞需求</div></div></div></div>`
  }
  function footer(v: BoardView) {
    const pending = v.tickets.filter((t) => t.question)
    if (!pending.length)
      return `<div class="bottomrow">${icon(60426, 19)}<strong>待我确认</strong><span>暂无待确认事项</span>${space}${btn('help', '查看帮助', 'row')}</div>`
    const t = pending[0]
    return `<div class="bottomrow">${icon(60426, 19)}<strong>待我确认</strong><span class="cut">${esc(t.title + ' · ' + t.question)}</span>${space}${btn('pending', (pending.length > 1 ? '共 ' + pending.length + ' 项 · ' : '') + '查看需求' + icon(60060), 'row')}</div>`
  }
  function versionControl(v: BoardView) {
    if (pinned) return '<span class="cut" title="此标签固定显示本版">固定入口</span>'
    if (v.versions.length > 1)
      return btn('versions', esc(v.version) + icon(60084, 14), '', '切换看板迭代')
    return ''
  }
  function render() {
    const v = view
    if (!v.iteration) {
      root.innerHTML = `<div class="stack"><h1>迭代看板</h1><div class="row">${v.versions.length ? btn('versions', '选择迭代', 'action main') : btn('startGuide', '开始使用', 'action main') + btn('iterations', '迭代管理', 'action')}${btn('retry', '刷新', 'action')}</div></div>`
      return
    }
    const status =
      v.accepted === v.tickets.length && v.accepted
        ? '已验收'
        : v.tickets.some((t) => t.state !== '未开始')
          ? '进行中'
          : '未开始'
    const filter = !!(lane || scope || owner)
    const cycle = v.period ? date(v.period.start) + ' – ' + date(v.period.end) : '设置周期'
    const focused = document.activeElement === root.querySelector('input')
    const field = root.querySelector('input')
    const control =
      document.activeElement instanceof HTMLButtonElement ? document.activeElement.dataset : undefined
    const cursor = field?.selectionStart
    const version = versionControl(v)
    root.innerHTML = `<header class="sTitle"><h1>${esc(v.version)} 迭代看板</h1><div class="pill">${status}</div>${space}<div class="topactions">${btn('report', icon(60432) + '生成汇总', 'action')}${btn('releaseChecklist', v.releaseChecklist?.receipt ? '提测回执' : '提测清单', 'action')}${btn('add', icon(60000, 17) + '新增需求', 'action main')}</div></header>
 <div class="strip">${icon(60035)}<span class="cut">${esc(v.projectName)}</span>${version ? '<span class="slash">/</span>' + version : ''}<span class="slash">/</span>${btn('period', icon(60080, 15) + esc(cycle))}<span class="slash">/</span>${btn('assignment', icon(60181, 15) + '任务分工' + icon(60180, 13))}</div>
 ${metrics(v)}
 <div class="filters"><div class="boardswitch">${btn('grid', icon(60208, 17) + '看板', 'switcher' + (!list ? ' on' : ''))}${btn('list', icon(60183, 17) + '列表', 'switcher' + (list ? ' on' : ''))}</div>${space}<label class="search">${icon(60013, 15)}<input type="search" aria-label="搜索需求" placeholder="搜索需求" value="${esc(search)}"></label>${v.ticket ? btn('calibrateStage', '校准阶段', 'row', '校准所选需求的阶段') : ''}${btn('filter', icon(60145) + (filter ? '已筛选' : '筛选'), 'row' + (filter ? ' on' : ''))}${btn('display', icon(60242, 17) + '显示', 'row' + (compact ? ' on' : ''))}</div>
 <div class="groups${list ? ' list' : ''}${compact ? ' compact' : ''}">${groups()}</div>${footer(v)}`
    root
      .querySelectorAll<HTMLButtonElement>('.issue,.switcher')
      .forEach((b) => b.setAttribute('aria-pressed', String(b.matches('.selected,.on'))))
    if (control)
      Array.from(root.querySelectorAll<HTMLButtonElement>('button'))
        .find((b) => b.dataset.action === control.action && b.dataset.value === control.value)
        ?.focus({ preventScroll: true })
    const input = root.querySelector('input')!
    if (focused) {
      input.focus()
      input.setSelectionRange(cursor ?? 0, cursor ?? 0)
    }
    input.oninput = () => {
      search = input.value
      root.querySelector('.groups')!.innerHTML = groups()
    }
  }
  async function refresh() {
    const epoch = ++generation
    const next = await board(boardRead(source, pinned))
    if (epoch !== generation) return
    if (source.trim() && next.iteration) pinned = target(next)
    if (
      view &&
      (changedBoardTarget(view, next) || (!next.iteration && view.currentProject !== next.currentProject))
    ) {
      scope = owner = lane = search = ''
      // 保留原表单的输入与旧修订，关闭无输入的旧菜单，防止选择旧链接或筛选项。
      if (!container.querySelector('dialog[open] form')) close()
    } else if (
      view &&
      view.revision !== next.revision &&
      container.querySelector('dialog[open] [data-action="resource"]')
    ) {
      close()
      notice('分工资料可能已更新，请重新打开任务分工。')
    }
    ready = true
    view = next
    render()
  }
  async function focusBoard() {
    if (!visible || !document.hasFocus() || !ready || !view?.iteration || container.querySelector('dialog[open]'))
      return
    const epoch = generation
    const result = await orca.plugin.request('board', {
      op: 'focus',
      target: target(view),
      revision: view.revision,
    })
    if (!visible || epoch !== generation) return
    if (result.error) throw Error(result.error)
    if (result.revision !== view.revision) await refresh()
  }
  function reset() {
    scope = owner = lane = search = ''
    render()
  }
  function switchVersion(v: BoardView) {
    if (pinned) return
    const choices = v.versions.filter((version) => version.iteration !== v.iteration)
    if (!choices.length) return
    form(
      '切换看板迭代',
      `<label>项目与迭代<select name="iteration">${options(choices.map((version) => [version.iteration, version.label]))}</select></label>`,
      '预览切换',
      ({ iteration }, confirm) => {
        const version = choices.find((row) => row.iteration === iteration)
        if (!version) throw Error('未找到所选迭代，请刷新后重试')
        return query(v, 'select', { project: version.project, iteration }, confirm)
      },
      async () => {
        await refresh()
        notice('已切换至 ' + view.projectName + ' · ' + view.version)
      },
    )
  }
  function add(v: BoardView) {
    form(
      '新增需求',
      `<p>${esc(v.projectName)} · ${esc(v.version)} · 仅登记需求，验收状态由证据决定。</p>${input('externalId', '稳定编号')}${input('title', '需求标题')}${input('owner', '负责人')}<label>端别<select name="scope">${options(choices, scope)}</select></label>`,
      '预览需求',
      (item, token) => {
        if (v.tickets.some((t) => t.number === item.externalId.trim()))
          throw Error('该编号已存在，请核对原需求。')
        return query(
          v,
          'import',
          {
            version: v.version,
            source: 'manual',
            snapshot: false,
            pages: [{ page: 1, totalPages: 1, items: [item] }],
          },
          token,
        )
      },
      async () => {
        await refresh()
        reset()
        notice('已登记需求')
      },
    )
  }
  function filter(v: BoardView) {
    const owners = Array.from(new Set(v.tickets.map((t) => t.owner))).map((o) => [o, o])
    const select = (k: string, label: string, items: string[][], value: string) =>
      `<label>${label}<select name="${k}">${options([['', '全部'], ...items], value)}</select></label>`
    popup(
      '筛选需求',
      select('side', '端别', choices, scope) +
        select(
          'lane',
          '状态',
          lanes.map((l, i) => [l, labels[i]]),
          lane,
        ) +
        select('owner', '负责人', owners, owner) +
        btn('apply', '应用筛选', 'action main') +
        btn('clear', '全部清除', 'action'),
    )
  }
  function assignment(v: BoardView) {
    if (v.assignments.length === 1) return link(v.assignments[0].url)
    if (v.assignments.length)
      return popup(
        '任务分工',
        v.assignments
          .map((item) => btn('resource', esc(item.name) + icon(60180), 'item', item.url, item.id))
          .join(''),
      )
    form(
      '登记任务分工',
      input('url', 'HTTP(S) 资料链接', '', 'url') + '<p>沿用迭代资料关联与输入复核规则。仅登记链接。</p>',
      '预览关联',
      ({ url }, token) =>
        query(v, 'references', { handoff: false, items: [{ kind: 'assignment', url }] }, token),
      async () => {
        await refresh()
        notice('资料已关联')
      },
    )
  }
  async function choose(id: string) {
    const epoch = ++generation
    const result = await pick(view, id)
    if (epoch === generation) {
      view = result
      render()
    }
  }
  actions(async (action, value) => {
    if (!visible) return
    const v = view
    switch (action) {
      case 'startGuide':
        return navigate('首次使用')
      case 'iterations':
        return navigate('迭代管理')
      case 'versions':
        return switchVersion(v)
      case 'retry':
        close()
        await refresh()
        return
      case 'grid':
      case 'list':
        list = action === 'list'
        render()
        return
      case 'filter':
        filter(v)
        return
      case 'clear':
        close()
        reset()
        return
      case 'apply': {
        const get = (k: string) =>
          container.querySelector<HTMLSelectElement>('dialog [name="' + k + '"]')!.value
        scope = get('side')
        lane = get('lane')
        owner = get('owner')
        close()
        render()
        return
      }
      case 'display':
        popup(
          '显示',
          btn('density', compact ? '恢复标准卡片' : '使用紧凑卡片', 'item') +
            btn('retry', '刷新看板', 'item') +
            btn('help', '右栏联动与打开方式', 'item'),
        )
        return
      case 'density':
        compact = !compact
        close()
        render()
        return
      case 'help':
        popup(
          '看板联动',
          '<p>点击需求后，可在看板校准阶段，也可在 SprintKit 右栏查看阶段、资料或处理验收。使用工作台的「配置中心 → 偏好设置」开启自动绑定，或在右栏「设置」手工绑定看板。</p>',
        )
        return
      case 'ticket':
        close()
        await choose(value)
        notice('在 SprintKit 右栏查看详情，或点「管理与验收」处理这项需求')
        return
      case 'calibrateStage': {
        const ticket = currentCard(v)
        if (ticket) calibrateStage(v, ticket, ticket.stages.find((s) => s.id === v.stage), refresh)
        return
      }
      case 'releaseChecklist':
        editReleaseChecklist(v, refresh)
        return
      case 'period':
        period(v, refresh)
        return
      case 'assignment':
        await assignment(v)
        return
      case 'resource': {
        const item = v.assignments.find((l) => l.id === value)
        if (!item) throw Error('分工链接已变化，请重新打开任务分工。')
        await link(item.url)
        return
      }
      case 'pending':
        popup(
          '待我确认',
          v.tickets
            .filter((t) => t.question)
            .map((t) => btn('ticket', esc(t.title + ' · ' + t.question) + icon(60060), 'item', '', t.id))
            .join(''),
        )
        return
      case 'add':
        add(v)
        return
      case 'report': {
        const result = await query(v, 'report', { kind: 'iteration' })
        const report = result.data as ReturnType<typeof import('./reports.ts').reportView>
        const lines = report.rows
          .map((row) =>
            report.format === 'table'
              ? '<tr><th scope="row">' + esc(row.label) + '</th><td>' + esc(row.value) + '</td></tr>'
              : '<p><strong>' + esc(row.label) + '</strong><br>' + esc(row.value) + '</p>',
          )
          .join('')
        popup(
          report.title,
          report.format === 'table'
            ? '<table class="summary"><tbody>' + lines + '</tbody></table>'
            : '<section class="summary">' + lines + '</section>',
        )
        return
      }
    }
  })
  async function start(doc: { value: string; onReplace: (cb: (s: string) => void) => void }) {
    async function load(text: string) {
      generation++
      ready = false
      pinned = undefined
      source = text
      search = scope = owner = lane = ''
      root.innerHTML = '<p class="info">正在读取迭代…</p>'
      close()
      if (visible) await refresh()
    }
    doc.onReplace((value) => void load(value).catch(fail))
    orca.plugin.on('changed', ({ revision }) => {
      if (visible && (!ready || revision > view.revision)) void refresh().catch(fail)
    })
    orca.plugin.on('selection', (e) => {
      if (visible && ready && !changedBoardTarget(view, e)) void refresh().catch(fail)
    })
    window.addEventListener('focus', () => {
      void focusBoard().catch(fail)
    })
    source = doc.value
  }
  return {
    start,
    current: () => (ready ? view : undefined),
    fixed: () => !!source.trim(),
    hide() {
      visible = false
      css.media = 'not all'
      generation++
      close()
    },
    async show() {
      visible = true
      css.media = 'all'
      if (!source.trim()) pinned = undefined
      try {
        await refresh()
        await focusBoard()
      } catch (err) {
        if (visible) fail(err)
      }
    },
  }
}
