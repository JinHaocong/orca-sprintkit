import { esc, icon, options, btn } from './board-frame.ts'
import { Wizard, headings, steps } from './wizard.ts'
import { controls, type Control } from './wizard-content.ts'

const css = `
.welcome,.setup{gap:16px;line-height:1.5}
.welcome .badge,.setup .badge{font-size:12px;color:var(--teal);font-weight:600;letter-spacing:.06em}
.welcome h2,.setup h2{font-size:21px;letter-spacing:-.025em;line-height:1.35}
.welcome ol{list-style:none;padding:0;display:grid;gap:17px;margin:8px 0 12px}
.welcome li{display:grid;grid-template-columns:26px 1fr;column-gap:10px;align-items:start}
.welcome li>span{font-size:12px;font-weight:600;color:var(--teal);background:color-mix(in srgb,var(--teal) 10%,transparent);border-radius:50%;text-align:center;line-height:26px}
.welcome li p{margin-top:3px}
.welcome p,.setup p{font-size:13px;line-height:1.65;white-space:pre-wrap}
.setup .action,.welcome .action{min-height:38px;height:auto;white-space:normal;text-align:center;overflow-wrap:anywhere;padding:8px 12px}
.setup strong{font-size:15px;margin-top:4px}
.setup .intro,.setup .summary,.resume{background:color-mix(in srgb,var(--teal) 6%,transparent);border:1px solid color-mix(in srgb,var(--teal) 20%,transparent);border-radius:9px;padding:12px 14px;white-space:pre-wrap;color:var(--text)}
.resume{font-size:13px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;margin-bottom:18px}
.setup .warn{color:var(--orange);font-size:13px}
.setup .btnquiet{font-size:13px;font-weight:500;color:var(--secondary);text-align:center;padding:4px 0}
.setup .rail{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px}
.setup .rail span{border-top:3px solid var(--edge);padding-top:7px;font-size:12px;color:var(--secondary);text-align:center}
.setup .rail .reached{border-color:var(--teal);color:var(--teal)}
.setup .rail [aria-current]{font-weight:700}
.setup :is(input,select,textarea){font-size:14px;line-height:1.5}
.setup select{appearance:auto}
.setup label{gap:8px;font-size:13px}
.setup .confirm{flex-direction:row;align-items:flex-start;gap:8px}
.setup .confirm input{appearance:auto;width:16px;height:16px;accent-color:var(--teal);flex-shrink:0;margin:2px 0}
.setup textarea{resize:vertical}
.setup .btnquiet:hover{color:var(--teal)}
`
export function invitation(entry: string, settings = false) {
  if (settings)
    return '<div class="resume">项目与管家' + btn('guide', '打开首次使用向导', 'tinted') + '</div>'
  if (entry === '开始使用')
    return `<section class="stack welcome">
  <div class="badge">SPRINTKIT　/　首次使用</div>
  <h2>准备第一个迭代</h2>
  <p>接入一个项目，从现有版本继续，或直接登记新版本。</p>
  <ol><li><span>1</span><div>检测本机 Agent<p>一个模型就够，也可以跟随默认。</p></div></li>
  <li><span>2</span><div>选定项目与版本<p>复用已有工作区或新建空的聚合目录。</p></div></li>
  <li><span>3</span><div>核对管家与工作流<p>管家可选。保存设置不会启动任务。</p></div></li></ol>
  ${btn('guide', '开始使用 ' + icon(60060), 'action main')}
  <p>可随时跳过，稍后从「设置」重开。</p></section>`
  return entry ? '<div class="resume">管家与项目规则' + btn('guide', entry, 'tinted') + '</div>' : ''
}

function field(c: Control, busy: boolean) {
  const label = esc(c.label)
  const disabled = busy ? ' disabled' : ''
  switch (c.kind) {
    case 'input':
      return `<label>${label}<input data-field="${c.key}" value="${esc(c.value)}" placeholder="${esc(c.hint)}"${disabled}></label>`
    case 'select':
      return `<label>${label}<select data-field="${c.key}"${disabled}>${options(c.options!, c.value)}</select></label>`
    case 'bridge':
      return `<button type="button" data-step="bridge" data-id="${c.enabled ? 'off' : 'on'}" class="pref" role="switch" aria-checked="${c.enabled}"${disabled}>${label}<span class="toggle${c.enabled ? '' : ' off'}" aria-hidden="true"></span></button>`
    case 'check':
      return `<label class="confirm"><input data-field="${c.key}" type="checkbox" ${c.value === 'yes' ? 'checked' : ''}${disabled}>${label}</label>`
    case 'copy':
      return `<label>交接文案 · 全选复制<textarea readonly rows="6">${label}</textarea></label><button data-step="copy" class="action">选中交接文案</button>`
    case 'title':
      return '<strong>' + label + '</strong>'
    case 'action': {
      const secondary = [
        'skip',
        'back',
        'later',
        'cancel',
        'agents',
        'more',
        'versions',
        'inventory',
      ].includes(c.key)
      return `<button data-step="${c.key}" data-id="${esc(c.value)}" class="${c.primary ? 'action main' : secondary ? 'btnquiet' : 'action'}"${busy || c.disabled ? ' disabled' : ''}>${label}</button>`
    }
    default:
      return `<p class="${c.kind === 'warning' ? 'warn' : c.kind}">${label}</p>`
  }
}

export function wizardFrame(root: HTMLElement, leave: (enter: boolean, w: Wizard) => Promise<void>) {
  const style = document.createElement('style')
  style.textContent = css
  document.head.append(style)
  let active: Wizard | undefined
  let opening = false
  function draw() {
    const w = active
    if (!w) return
    const heading = w.pending ? '核对本次变更' : headings[w.step]
    const rail = steps
      .map(
        (name, k) =>
          `<span class="${k <= w.step ? 'reached' : ''}" ${k === w.step ? 'aria-current="step"' : ''}>${name}</span>`,
      )
      .join('')
    root.innerHTML = `<section class="stack setup" aria-busy="${w.busy}">
    <div class="line"><span class="badge">SPRINTKIT　/　首次使用</span><button data-step="close" class="btnquiet" ${w.busy ? 'disabled' : ''}>稍后再说</button></div>
    <div class="rail">${rail}</div><h2 tabindex="-1">${esc(heading)}</h2>
    ${w.error ? '<p class="warn" role="alert">' + esc(w.error) + '</p>' : ''}
    ${w.busy ? '<p role="status">正在核对…</p>' : ''}
    ${controls(w)
      .map((c) => field(c, w.busy))
      .join('')}</section>`
  }
  root.addEventListener('input', (e) => {
    const el = e.target
    if (el instanceof HTMLInputElement && el.type !== 'checkbox' && el.dataset.field)
      active?.change(el.dataset.field, el.value)
  })
  root.addEventListener('change', (e) => {
    const el = e.target
    if (
      !active ||
      !(el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && el.type === 'checkbox')) ||
      !el.dataset.field
    )
      return
    const key = el.dataset.field
    active.change(key, el instanceof HTMLSelectElement ? el.value : el.checked ? 'yes' : '')
    draw()
    root.querySelector<HTMLElement>('[data-field="' + key + '"]')?.focus({ preventScroll: true })
  })
  root.addEventListener('click', async (e) => {
    const button = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-step]')
    if (!active || !button || button.disabled) return
    if (button.dataset.step === 'copy') {
      root.querySelector('textarea')?.select()
      button.textContent = '已选中，按 ⌘C 或 Ctrl+C 复制'
      return
    }
    await active.run(button.dataset.step!, button.dataset.id)
    root.querySelector<HTMLElement>('.setup h2')?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  })
  return {
    draw,
    active: () => !!active,
    stale: (revision: number) => active?.stale(revision),
    open: async (project: string, iteration: string) => {
      if (opening || active) return
      opening = true
      try {
        const request = (cmd: import('./state.ts').Command) =>
          orca.plugin.request('sprintkit', cmd, { timeoutMs: 120000 })
        const answer = await request({ op: 'read' })
        if (answer.error) throw Error(answer.error)
        const w: Wizard = new Wizard(
          {
            request,
            draw,
            leave: async (enter) => {
              active = undefined
              await leave(enter, w)
            },
          },
          answer.state,
          project || answer.state.selected,
          iteration || answer.state.current,
        )
        active = w
        await w.run('start')
      } finally {
        opening = false
      }
    },
  }
}
