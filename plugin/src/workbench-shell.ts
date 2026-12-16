import { mountBoard } from './board.ts'
import { mountCenter } from './center.ts'
import { mountManagement } from './management-frame.ts'
import { svg, esc } from './center-ui.ts'
import type { Scope } from './center-model.ts'

const pages = ['看板', '项目管理', '迭代管理', '配置中心', '管理与验收', '首次使用'] as const
type Page = (typeof pages)[number]
const css = `
body{margin:0;background:var(--orca-background,Canvas);color:var(--orca-foreground,CanvasText);font-family:var(--orca-font-sans,-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif)}
html.light{color-scheme:light}html.dark{color-scheme:dark}
#sk-shell{display:flex;flex-direction:column;height:100dvh;min-width:0;overflow:hidden}
#sk-shell [hidden]{display:none!important}
#sk-shell>nav{display:flex;flex:none;align-items:center;gap:6px;padding:0 26px;height:53px;box-sizing:border-box;background:var(--orca-card,Canvas);color:var(--orca-card-foreground,CanvasText);border-bottom:1px solid var(--orca-border,GrayText);font:14px var(--orca-font-sans,-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif);overflow-x:auto;scrollbar-width:thin;white-space:nowrap}
#sk-shell>nav button,#sk-question button{display:inline-flex;align-items:center;justify-content:center;flex:none;gap:6px;cursor:pointer;border-radius:7px;color:var(--orca-muted-foreground,GrayText);font:inherit;padding:7px 12px;border:1px solid transparent;background:none}
#sk-shell>nav button:hover,#sk-shell>nav button[aria-current],#sk-question button:hover{color:var(--orca-accent-foreground,CanvasText);background:var(--orca-accent,ButtonFace)}
#sk-shell>nav button[aria-current]{font-weight:600}
#sk-shell>nav button[data-page="管理与验收"]{margin-left:auto;border-color:var(--orca-input,GrayText);color:inherit}
#sk-shell>nav button:focus-visible,#sk-question button:focus-visible{outline:2px solid var(--orca-ring,Highlight)}
#sk-shell>section{min-height:0;flex:1;overflow:auto;scrollbar-width:thin}
#sk-shell .workspace,#sk-shell .cfg{min-height:100%;padding-top:20px}
#sk-shell .workspace .groups{min-height:250px}
@media(min-width:760px) and (max-height:970px){
 #sk-shell .workspace .strip{margin-bottom:16px}
 #sk-shell .workspace .metrics{margin-bottom:14px;height:82px}
 #sk-shell .workspace .bottomrow{margin-top:7px;padding-top:10px}
 #sk-shell .cfg .ctabs{height:55px}
 #sk-shell .cfg .graph{margin-top:14px}
 #sk-shell .cfg .prefhead{margin:16px 0 9px}
 #sk-shell .cfg,#sk-shell .workspace{padding-bottom:15px}
}
#sk-shell #sk-question{z-index:100;position:fixed;top:15%;padding:20px;width:min(90vw,420px);box-sizing:border-box;border-radius:12px;border:1px solid var(--orca-border,GrayText);color:var(--orca-popover-foreground,CanvasText);background:var(--orca-popover,Canvas);font-size:14px}
#sk-question::backdrop{background:#0007}
#sk-question p{white-space:pre-wrap;line-height:1.65;margin:0 0 18px}
#sk-question div{display:flex;justify-content:flex-end;gap:8px}
#sk-question button:last-child{color:var(--orca-primary-foreground,Canvas);background:var(--orca-primary,CanvasText)}
@media(max-width:740px){#sk-shell>nav{padding:0 10px;gap:2px}#sk-shell>nav button{padding:6px 9px}}
@media(max-width:530px){#sk-shell>nav{height:auto;min-height:47px;flex-wrap:wrap;padding:6px 8px}#sk-shell>nav button{font-size:13px;padding:6px}}
`

export async function boot(initial: '看板' | '配置中心') {
  const shell = document.createElement('div')
  shell.id = 'sk-shell'
  shell.innerHTML =
    '<nav aria-label="SprintKit 主导航">' +
    pages
      .slice(0, 5)
      .map(
        (p) =>
          '<button type="button" data-page="' +
          p +
          '">' +
          (p === '管理与验收' ? svg('checkfile', 16) : '') +
          p +
          '</button>',
      )
      .join('') +
    '</nav><section id="sk-board" hidden></section><section id="sk-center" hidden></section><section id="sk-management" hidden></section><dialog id="sk-question"></dialog>'
  document.body.replaceChildren(shell)
  const nav = shell.querySelector('nav')!
  const boardRoot = document.getElementById('sk-board')!,
    centerRoot = document.getElementById('sk-center')!,
    managementRoot = document.getElementById('sk-management')!
  const question = shell.querySelector('dialog')!
  const desk = mountBoard(boardRoot, (name) => void route(name))
  const center = mountCenter(centerRoot)
  const management = mountManagement(managementRoot, (name) => {
    // Only the visible management page may reflect an internal navigation.
    if (!managementRoot.hidden) void route(name, true)
  })
  const style = document.createElement('style')
  style.textContent = css
  document.head.append(style)
  let current: Page | undefined,
    navigating = false
  function highlight() {
    for (const item of Array.from(nav.querySelectorAll<HTMLButtonElement>('button'))) {
      const selected = item.dataset.page === (current === '首次使用' ? '看板' : current)
      if (selected) item.setAttribute('aria-current', 'page')
      else item.removeAttribute('aria-current')
    }
  }
  function prompt(message: string, accept?: string): Promise<boolean> {
    question.innerHTML =
      '<p>' +
      esc(message) +
      '</p><div><button type="button">' +
      (accept ? '取消' : '知道了') +
      '</button>' +
      (accept ? '<button type="button">' + esc(accept) + '</button>' : '') +
      '</div>'
    return new Promise((resolve) => {
      question.returnValue = ''
      question.onclose = () => resolve(question.returnValue === 'ok')
      question.querySelector('button')!.onclick = () => question.close('cancel')
      if (accept) question.querySelectorAll('button')[1].onclick = () => question.close('ok')
      question.showModal()
    })
  }
  async function route(name: string, internal = false) {
    if (navigating || !pages.includes(name as Page)) return
    const to = name as Page
    if (current === to && !(to === '管理与验收' && management.advanced() && !internal)) {
      highlight()
      return
    }
    navigating = true
    try {
      const managed = to !== '配置中心' && to !== '看板'
      if (!internal && !managementRoot.hidden) {
        if (management.busy()) return
        if (
          management.dirty() &&
          !(await prompt(
            '当前表单尚未提交。离开将放弃未保存的输入和预览，已经确认的内容会保留。',
            '放弃并切换',
          ))
        )
          return
      }
      if (current === '配置中心' && center.busy()) return
      if (
        current === '配置中心' &&
        center.dirty() &&
        !(await prompt('配置中心还有待处理的更改。切换后保留草稿，返回时请核对作用范围。', '保留草稿并切换'))
      )
        return
      const v = current === '看板' ? desk.current() : undefined
      if (managed && v?.iteration && v.current !== v.iteration) {
        if (!desk.fixed()) {
          await desk.show()
          throw Error('当前迭代已变化，看板已刷新。请核对新版本后重试。')
        }
        const args = { project: v.project, iteration: v.iteration }
        const command = { op: 'select', revision: v.revision, args }
        const plan = await orca.plugin.request('management', command)
        if (plan.error || !plan.confirm) throw Error(plan.error || '请核对当前迭代')
        if (!(await prompt('固定看板与当前管理版本不同。' + plan.preview, '切换并继续'))) return
        const saved = await orca.plugin.request('management', { ...command, confirm: plan.confirm })
        if (saved.error) throw Error(saved.error)
      }
      if (current === '配置中心') center.hide()
      if (current === '看板') desk.hide()
      if (!internal && !managementRoot.hidden && !managed && management.dirty()) management.discard()
      current = to
      boardRoot.hidden = to !== '看板'
      centerRoot.hidden = to !== '配置中心'
      managementRoot.hidden = !managed
      highlight()
      if (to === '看板') {
        await desk.show()
      } else if (to === '配置中心') {
        const scope: Scope | undefined = v?.iteration
          ? { level: 'iteration', iteration: v.iteration, project: v.project }
          : undefined
        await center.show(scope)
      } else if (!internal) management.show(to, to === '管理与验收' ? v?.ticket || '' : undefined)
    } catch (e) {
      await prompt(e instanceof Error ? e.message : '请重新打开工作台')
    } finally {
      navigating = false
    }
  }
  nav.addEventListener('click', (e) => {
    const page = (e.target as Element).closest<HTMLButtonElement>('button[data-page]')?.dataset.page
    if (page) void route(page)
  })
  window.addEventListener('pagehide', () => management.dispose(), { once: true })
  try {
    const session = await orca.document!.session()
    // Saved config files are navigation shortcuts, never configuration imports.
    await desk.start(initial === '配置中心' ? { value: '', onReplace: () => {} } : session)
    await route(initial)
    const currentBoard = desk.current()
    if (
      initial === '看板' &&
      !session.value.trim() &&
      !currentBoard?.iteration &&
      currentBoard?.guide === '开始使用'
    )
      await route('首次使用')
  } catch (e) {
    await prompt(e instanceof Error ? e.message : '工作台加载失败')
  }
}
