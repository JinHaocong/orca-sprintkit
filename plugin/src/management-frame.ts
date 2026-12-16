import { createPanels } from './mgmt-panels.js'
import { runtime, type Child } from './mgmt-runtime.ts'
import { managementRenderer } from './mgmt-dom.ts'
import { managementStyle } from './mgmt-style.ts'

type Page = '项目管理' | '迭代管理' | '管理与验收' | '首次使用'
const destinations: Record<Page, string> = {
  项目管理: '项目管理',
  迭代管理: '迭代管理',
  管理与验收: '工作台',
  首次使用: '工作台',
}
const sectionNames: Record<string, string> = {
  工作台: '管理与验收',
  偏好设置: '偏好与恢复',
  智能体与角色: '角色与命名',
  输出模板: '模板与历史报告',
  工作流编排: '阶段与执行规则',
}

/** The frame never reads a document. Only explicit form events issue operations through the
 * management handler, which keeps the existing Core revision and confirmation protocol. */
export function mountManagement(root: HTMLElement, navigate: (page: string) => void, ticketOnly = false) {
  const scope = root.shadowRoot ?? root.attachShadow({ mode: 'open' })
  const doc = root.ownerDocument
  const style = doc.createElement('style')
  style.textContent = managementStyle
  const main = doc.createElement('main'),
    controls = doc.createElement('header'),
    body = doc.createElement('div')
  main.append(controls, body)
  scope.replaceChildren(style, main)
  const subscriptions: { dispose(): void }[] = []
  let disposed = false,
    started = false,
    queued = false,
    opening = false
  let page: Page = '管理与验收'
  let oldKey = '',
    location = '',
    syncing = false
  let pendingJump: (() => void) | undefined
  let queuedShow: { page: Page; ticket?: string } | undefined
  let notifyTarget = false
  let oldTicket = ''
  function schedule() {
    if (!disposed && !queued) {
      queued = true
      queueMicrotask(draw)
    }
  }
  const host = runtime(schedule, {
    request: async (cmd) => {
      if (disposed) throw Error('工作台已关闭')
      const answer = await orca.plugin.request('management', cmd, { timeoutMs: 120000 })
      if (cmd.confirm && !answer.error && ['project', 'select', 'iteration', 'initialize'].includes(cmd.op))
        notifyTarget = true
      return answer
    },
    onChanged: (fn) =>
      orca.plugin.on('changed', (x) => {
        if (!disposed) fn(x)
      }),
    board: () => navigate('看板'),
    external: (url) => {
      if (disposed || !orca.shell || !/^https?:\/\//i.test(url)) throw Error('请在 Orca 桌面端核对资料地址')
      return orca.shell.openExternal(url)
    },
    saveAs: (file) => {
      if (disposed || !orca.files) throw Error('请在 Orca 桌面端另存预设')
      return orca.files.saveAs(file)
    },
  })
  const { ui, wizardUi, panel } = createPanels(host)
  const { read, set } = host
  if (ticketOnly) set(ui.ticketOnly, true)
  function busy() {
    return read(ui.loading) || !!read(wizardUi.wizard)?.busy
  }
  function dirty() {
    if (disposed || !started) return false
    const w = read(wizardUi.wizard)
    return busy() || ui.edited() || !!pendingJump || (!!w && (w.step !== 5 || !!w.pending))
  }
  function invoke(fn: () => unknown) {
    if (disposed || busy() || pendingJump) return
    try {
      const result = fn()
      if (result instanceof Promise) void result.catch(ui.fail)
    } catch (err) {
      ui.fail(err)
    }
  }
  const renderer = managementRenderer(schedule, invoke)
  function button(label: string, run: () => void) {
    const b = doc.createElement('button')
    b.type = 'button'
    b.textContent = label
    b.disabled = busy()
    b.onclick = () => {
      if (!disposed && !busy()) run()
    }
    return b
  }
  function jump(fn: () => void) {
    if (!dirty()) return fn()
    pendingJump = fn
    schedule()
  }
  function toolbar(tab: string, wizard: boolean) {
    body.inert = !!pendingJump || busy()
    controls.replaceChildren()
    if (wizard || ticketOnly) return
    if (pendingJump) {
      const message = doc.createElement('span')
      message.textContent = '当前修改尚未保存。离开时将丢弃草稿和预览。'
      controls.className = 'guard'
      controls.append(
        message,
        button('继续编辑', () => {
          pendingJump = undefined
          schedule()
        }),
        button('放弃修改并继续', () => {
          const fn = pendingJump
          pendingJump = undefined
          fn?.()
          schedule()
        }),
      )
      return
    }
    controls.className = 'tools'
    const title = doc.createElement('h2')
    title.textContent = sectionNames[tab] || tab
    const menu = doc.createElement('details'),
      summary = doc.createElement('summary'),
      items = doc.createElement('div')
    summary.textContent = '高级管理'
    items.className = 'extra'
    // 这三个页面内已有互相切换的按钮，仅从其他页面显示对应入口。
    const settings = ['智能体与角色', '输出模板', '偏好设置']
    for (const [id, label] of Object.entries(sectionNames)) {
      if (id === tab || (settings.includes(tab) && settings.includes(id))) continue
      items.append(button(label, () => jump(() => ui.jump(id))))
    }
    items.append(
      button('本机集成与恢复', () => jump(() => ui.jump('偏好设置', 'recovery'))),
      button('首次使用向导', () =>
        jump(() => {
          ui.jump('工作台')
          opening = true
          schedule()
        }),
      ),
    )
    menu.append(summary, items)
    controls.append(title, menu)
  }
  function route() {
    if (read(wizardUi.wizard) || opening) return '首次使用'
    const tab = read(ui.tab)
    if (tab === '项目管理' || tab === '迭代管理') return tab
    return '管理与验收'
  }
  function draw() {
    queued = false
    if (disposed || !started) return
    if (queuedShow && !busy()) {
      const next = queuedShow
      queuedShow = undefined
      show(next.page, next.ticket)
    }
    if (opening && !busy()) {
      opening = false
      if (!read(ui.error)) void wizardUi.startWizard().catch(ui.fail)
    }
    const s = read(ui.snapshot),
      w = read(wizardUi.wizard),
      tab = read(ui.tab)
    const next = route()
    const key = JSON.stringify([tab, s.selected, s.current, read(ui.ticket), read(ui.entry), !!w, w?.step])
    const pos = key + '|' + String(!!read(ui.preview) || !!w?.pending || !!read(ui.leaving) || !!pendingJump)
    if (oldKey !== key) renderer.reset()
    toolbar(tab, !!w)
    try {
      const tree: Child = panel.Panel()
      renderer.draw(body, [tree], key)
    } catch (error) {
      body.replaceChildren()
      const msg = doc.createElement('p')
      msg.textContent = error instanceof Error ? error.message : '无法显示管理页面，请重新读取。'
      body.append(
        msg,
        button('重新读取', () => {
          ui.jump('工作台')
          void ui.request('read')
        }),
      )
    }
    if (location !== pos) {
      location = pos
      root.scrollTop = 0
      const holder = root.parentElement
      if (
        holder &&
        holder !== doc.body &&
        root.getClientRects().length &&
        holder.scrollHeight > holder.clientHeight
      )
        holder.scrollTop = 0
    }
    const moved = next !== page
    const changedTarget = !w && (notifyTarget || (!!oldKey && oldTicket !== read(ui.ticket)))
    notifyTarget = false
    oldTicket = read(ui.ticket)
    oldKey = key
    page = next
    if (moved || changedTarget) {
      syncing = true
      try {
        navigate(page)
      } finally {
        syncing = false
      }
    }
  }
  function show(next: Page, ticket?: string) {
    if (disposed || syncing || !Object.hasOwn(destinations, next)) return
    if (started && busy()) {
      // 后台重读与点击卡片可能同时发生。最后一次已确认导航在读取完毕后再执行。
      queuedShow = { page: next, ticket }
      return
    }
    if (
      started &&
      next === page &&
      (ticket === undefined || ticket === read(ui.ticket)) &&
      (next !== '管理与验收' || read(ui.tab) === destinations[next])
    )
      return
    const first = !started
    started = true
    page = next
    oldKey = ''
    pendingJump = undefined
    opening = next === '首次使用'
    set(wizardUi.wizard, null)
    ui.jump(destinations[next])
    set(ui.ticket, next === '管理与验收' && ticket ? ticket : '')
    if (first) panel.setup({ subscriptions })
    schedule()
  }
  function discard() {
    if (busy() || disposed || !started) return
    pendingJump = undefined
    queuedShow = undefined
    opening = false
    oldKey = ''
    set(wizardUi.wizard, null)
    ui.jump(destinations[page])
    set(ui.ticket, '')
    renderer.reset()
    schedule()
  }
  function dispose() {
    if (disposed) return
    disposed = true
    for (const d of subscriptions.splice(0)) d?.dispose?.()
    scope.replaceChildren()
    renderer.reset()
  }
  const advanced = () => page === '管理与验收' && read(ui.tab) !== destinations[page]
  return { show, dirty, busy, discard, dispose, advanced }
}
