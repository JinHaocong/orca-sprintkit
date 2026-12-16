import type { BoardView, BoardRequest, Target, Card, Step } from './board-model.ts'
import type { Args } from './domain.ts'
import { style } from './board-style.ts'

export const esc = (value: unknown) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
export const icon = (code: number, size = 16) =>
  `<i aria-hidden="true" class="ci" style="font-size:${size}px">&#${code};</i>`
export const space = '<b class="spacer"></b>'
export const btn = (action: string, text: string, cls = '', title = '', value = '') =>
  `<button type="button" data-action="${esc(action)}" data-value="${esc(value)}" class="${cls}" ${title ? `title="${esc(title)}" aria-label="${esc(title)}"` : ''}>${text}</button>`
export const options = (items: string[][], selected = '') =>
  items
    .map(
      ([id, label]) =>
        `<option value="${esc(id)}" ${id === selected ? 'selected' : ''}>${esc(label)}</option>`,
    )
    .join('')
export const tag = (t: Card) =>
  `<span class="number" title="${esc(t.number)}">${esc(t.number)}</span><span class="scope t${t.scope === 'frontend' ? 1 : t.scope === 'backend' ? 2 : 0}">${esc(t.side)}</span>`
export const target = (v: BoardView): Target => ({ project: v.project, iteration: v.iteration })
export const currentCard = (v: BoardView) => v.tickets.find((x) => x.id === v.ticket)
export const mount = (className: string, container: HTMLElement = document.body) => {
  const css = document.createElement('style')
  css.textContent = style
  document.head.append(css)
  css.id = 'sk-board-css'
  container.innerHTML = `<main class="${className}"><p class="info">正在读取迭代…</p></main><dialog class="board-dialog"></dialog><output class="board-notice" role="status"></output>`
  return container.querySelector('main')!
}
let timer = 0
export function notice(text: string) {
  const out = document.querySelector<HTMLOutputElement>('.board-notice')!
  out.textContent = text
  clearTimeout(timer)
  timer = window.setTimeout(() => (out.textContent = ''), 4800)
}
export function close() {
  document.querySelector<HTMLDialogElement>('.board-dialog')?.close()
}
export function popup(title: string, body: string) {
  const d = document.querySelector<HTMLDialogElement>('.board-dialog')!
  d.innerHTML = `<section class="stack"><div class="row"><h2>${esc(title)}</h2>${btn('close', icon(60022), '', '关闭')}</div>${body}<p role="alert" class="error"></p></section>`
  if (!d.open) d.showModal()
  return d
}
export function fail(error: unknown) {
  const msg = error instanceof Error ? error.message : String(error)
  const area = document.querySelector('.board-dialog[open] .error')
  if (area) area.textContent = msg
  else popup('操作未完成', `<p>${esc(msg)}</p>${btn('retry', '重新读取', 'action')}`)
}
export function actions(onClick: (action: string, value: string) => unknown) {
  document.addEventListener('click', async (event) => {
    const b = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]')
    if (!b || b.disabled) return
    try {
      const action = b.dataset.action!
      if (action === 'close') return close()
      const promise = onClick(action, b.dataset.value || '')
      if (promise instanceof Promise) {
        b.disabled = true
        await promise
      }
    } catch (e) {
      fail(e)
    } finally {
      b.disabled = false
    }
  })
}
export async function board(input: BoardRequest) {
  const reply = await orca.plugin.request('board', input)
  if (reply.error || !reply.view) throw Error(reply.error || '未收到看板数据')
  return reply.view
}
export async function launch(v: BoardView) {
  const result = await orca.plugin.request('board', { op: 'launch', target: target(v), revision: v.revision })
  if (result.error) throw Error(result.error + '。可先用标签栏「＋ → SprintKit」。')
  popup('打开看板', `<p>${esc(result.message)}</p>${btn('settings', '固定入口设置', 'action')}`)
}
export async function link(url: string) {
  if (!/^https?:\/\//i.test(url) || !orca.shell) throw Error('请在 Orca 桌面端确认并打开 HTTP(S) 资料链接。')
  const result = await orca.shell.openExternal(url)
  if (!result.opened) throw Error('链接未打开，请核对授权或取消状态')
  notice('已请求在浏览器打开资料')
}
export async function query(v: BoardView, op: string, args: Args = {}, confirm?: string) {
  const answer = await orca.plugin.request(
    'boardCommand',
    { op, args: { ...target(v), ...args }, revision: v.revision, ...(confirm ? { confirm } : {}) },
    { timeoutMs: 120000 },
  )
  if (answer.error) throw Error(answer.error)
  return answer
}

/** 保留表单草稿直到用户确认成功。预览后改任一字段，都需要重新获取令牌。 */
export function form(
  title: string,
  body: string,
  submit: string,
  save: (data: Record<string, string>, token?: string) => ReturnType<typeof query>,
  done: (result: string) => void | Promise<void>,
) {
  const d = popup(
    title,
    `<form class="stack">${body}<pre hidden></pre><button class="action main">${esc(submit)}</button></form>`,
  )
  const f = d.querySelector('form')!,
    button = f.querySelector<HTMLButtonElement>('button:not([type])')!,
    preview = f.querySelector('pre')!
  let token: string | undefined
  function reset() {
    token = undefined
    button.textContent = submit
    preview.hidden = true
  }
  f.oninput = reset
  f.onsubmit = async (ev) => {
    ev.preventDefault()
    if (button.disabled) return
    button.disabled = true
    const data: Record<string, string> = {}
    new FormData(f).forEach((v, k) => (data[k] = String(v)))
    const original = JSON.stringify(data)
    const changed = () => {
      const values: Record<string, string> = {}
      new FormData(f).forEach((v, k) => (values[k] = String(v)))
      return JSON.stringify(values) !== original
    }
    try {
      d.querySelector('.error')!.textContent = ''
      const answer = await save(data, token)
      if (!f.isConnected || !d.open) return
      if (answer.confirm) {
        if (changed()) return
        token = answer.confirm
        preview.textContent = answer.preview || '请核对操作'
        preview.hidden = false
        button.textContent = '确认应用'
        return
      }
      close()
      await done(typeof answer.data === 'string' ? answer.data : '已保存')
    } catch (e) {
      reset()
      fail(e)
    } finally {
      button.disabled = false
    }
  }
  return f
}
export const input = (name: string, label: string, value = '', type = 'text', required = true) =>
  `<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" ${required ? 'required' : ''}></label>`
export function period(v: BoardView, done: () => Promise<void>) {
  form(
    '迭代周期',
    input('start', '开始日期', v.period?.start, 'date') + input('end', '结束日期', v.period?.end, 'date'),
    '预览周期',
    (data, token) => query(v, 'period', data, token),
    async () => {
      await done()
      notice('迭代周期已更新')
    },
  )
}
export function calibrateStage(v: BoardView, ticket: Card, stage: Step | undefined, done: () => Promise<void>) {
  const steps = ticket.stages
  if (!steps.length) throw Error('此需求没有可校准的阶段')
  const initial = stage || steps.find((s) => s.id === ticket.current) || steps[0]
  const state = initial.calibration?.state || '待核对'
  const f = form(
    '校准需求阶段',
    `<p>${esc([v.projectName, v.version, ticket.number, ticket.title].join(' · '))}</p>
    <label>阶段<select name="stage">${options(steps.map((s) => [s.id, s.label]), initial.id)}</select></label>
    <label>状态<select name="state">${options(
      ['未开始', '进行中', '待核对', '已核实完成'].map((label) => [label, label]),
      state,
    )}</select></label>
    ${input('source', '来源', initial.calibration?.source)}
    <label>依据<textarea name="evidence" required>${esc(initial.calibration?.evidence)}</textarea></label>
    <p>执行回执优先。校准只记录阶段事实，不派工或登记正式验收。</p>`,
    '预览阶段校准',
    (fields, token) => query(v, 'calibrateStage', { ...fields, ticket: ticket.id }, token),
    async (message) => {
      await done()
      notice(message)
    },
  )
  f.querySelector<HTMLSelectElement>('select[name="stage"]')!.onchange = (e) => {
    const row = steps.find((s) => s.id === (e.target as HTMLSelectElement).value)
    f.querySelector<HTMLSelectElement>('select[name="state"]')!.value = row?.calibration?.state || '待核对'
    f.querySelector<HTMLInputElement>('input[name="source"]')!.value = row?.calibration?.source || ''
    f.querySelector<HTMLTextAreaElement>('textarea[name="evidence"]')!.value = row?.calibration?.evidence || ''
  }
}
export function editReleaseChecklist(v: BoardView, done: () => Promise<void>) {
  if (!v.tickets.length) throw Error('请先登记本迭代的需求')
  const previous = v.releaseChecklist
  const include = new Set(previous?.tickets)
  const tickets = v.tickets
    .map(
      (t, index) =>
        `<label><input type="checkbox" name="ticket-${index}"${include.has(t.id) ? ' checked' : ''}><span>${esc(t.number + ' ' + t.title)}</span></label>`,
    )
    .join('')
  form(
    '迭代提测清单',
    `<p>${esc(v.projectName + ' · ' + v.version)} · ${previous?.receipt ? '已登记提测回执' : '回执待登记'}</p>
    <fieldset class="qa-scope"><legend>本次纳入需求</legend>${tickets}</fieldset>
    ${input('branch', '分支（与构建至少填写一项）', previous?.branch, 'text', false)}
    ${input('build', '构建或提交', previous?.build, 'text', false)}
    ${input('environment', '提测环境', previous?.environment)}
    <label>验证证据<textarea name="evidence" required>${esc(previous?.evidence)}</textarea></label>
    <label>已知遗留（无则填「无」）<textarea name="outstanding" required>${esc(previous?.outstanding)}</textarea></label>
    ${input('receipt', '外部提测回执（留空保存草稿）', previous?.receipt, 'text', false)}
    <p>请在外部系统完成提测后登记回执。</p>`,
    '预览提测清单',
    (data, token) => {
      const { branch, build, environment, evidence, outstanding, receipt } = data
      const tickets = v.tickets.filter((_, index) => data['ticket-' + index] === 'on').map((t) => t.id)
      return query(v, 'releaseChecklist', { tickets, branch, build, environment, evidence, outstanding, receipt }, token)
    },
    async (message) => {
      await done()
      notice(message)
    },
  )
}
export function pick(v: BoardView, ticket: string, stage = '') {
  return board({ op: 'choose', revision: v.revision, selection: { ...target(v), ticket, stage } })
}
