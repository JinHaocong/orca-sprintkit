import { ensure, graph, type Stage } from './settings.ts'
import { stageRemoval, trashPath } from './center-ui.ts'

type Point = { x: number; y: number }
const W = 166,
  H = 116,
  dx = 201,
  dy = 188
const frameWidth = 1022,
  frameHeight = 415

/** 同深度的阶段按配置顺序排列。即使列表顺序和执行先后不同，依赖仍然从左向右。 */
export function arrange(stages: Stage[]) {
  graph(stages)
  const rows = new Map(stages.map((s) => [s.id, s]))
  const depths = new Map<string, number>()
  function rank(id: string): number {
    if (!depths.has(id)) depths.set(id, Math.max(0, ...rows.get(id)!.deps.map((d) => rank(d) + 1)))
    return depths.get(id)!
  }
  const columns: Stage[][] = []
  for (const s of stages) (columns[rank(s.id)] ??= []).push(s)
  const width = Math.max(frameWidth, (columns.length - 1) * dx + W + 52)
  const height = Math.max(frameHeight, Math.max(...columns.map((c) => c.length)) * dy + 39)
  const positions = new Map<string, Point>()
  columns.forEach((column, i) =>
    column.forEach((s, j) =>
      positions.set(s.id, {
        x: Math.round((width - W + (2 * i - (columns.length - 1)) * dx) / 2),
        y: Math.round((height - H - 17 + (2 * j + 1 - column.length) * dy) / 2),
      }),
    ),
  )
  return { width, height, positions }
}

export function dependency(stages: Stage[], from: string, to: string, add: boolean) {
  const target = stages.find((s) => s.id === to)
  ensure(target && (!add || stages.some((s) => s.id === from)), '阶段不存在，请刷新后重试')
  ensure(!add || from !== to, '阶段不能依赖自己')
  ensure(target.deps.includes(from) !== add, add ? '已有这条依赖' : '该依赖已失效')
  const deps = add ? [...target.deps, from] : target.deps.filter((id) => id !== from)
  const result = stages.map((s) => (s === target ? { ...s, deps } : s))
  // 删除时允许逐条修复不完整草稿，最终保存由 Core 再校验整个流程。
  if (add) graph(result)
  return result
}

export function reorder(stages: Stage[], from: string, to: string) {
  const a = stages.findIndex((s) => s.id === from),
    b = stages.findIndex((s) => s.id === to)
  ensure(a >= 0 && b >= 0, '阶段不存在，请刷新后重试')
  const next = stages.slice()
  next.splice(b, 0, next.splice(a, 1)[0])
  return next
}

/** 相邻列共用折线中点，跨列和反向连接绕到节点外。 */
export function wire(a: Point, b: Point) {
  const x = a.x + W,
    y = a.y + H / 2,
    u = b.x,
    v = b.y + H / 2
  const start = 'M' + x + ' ' + y
  if (u - x < 24 || u - x > dx - W + 5) {
    const lane = Math.max(10, Math.min(a.y, b.y) - 23)
    return start + 'H' + (x + 14) + 'V' + lane + 'H' + (u - 14) + 'V' + v + 'L' + u + ' ' + v
  }
  if (y === v) return start + 'L' + u + ' ' + v
  const m = Math.floor((x + u) / 2),
    r = Math.min(11, Math.abs(v - y) / 2),
    d = r * Math.sign(v - y)
  return `${start}H${m - r}q${r} 0 ${r} ${d}V${v - d}q0 ${d} ${r} ${d}L${u} ${v}`
}

const effort = new Map(
  Object.entries({
    off: '关闭',
    minimal: '最低',
    low: '低',
    medium: '中',
    high: '高',
    xhigh: '极高',
    max: '最高',
  }),
)
const label = (s: Stage) => (s.agent.toLowerCase() === 'codex' ? 'Codex' : s.agent || '继承宿主')
const strength = (s: Stage) => effort.get(s.effort) || s.effort || '继承'
const art = {
  trash: trashPath,
  analysis: 'M5 2h10l5 5v15H5zM14 2v6h6M8 12h8m-8 4h6',
  risk: 'M12 2c3 2 6 3 9 3v6q0 7-9 11-9-4-9-11V5q4 0 9-3zM12 8v5m0 3v.2',
  backend: 'M3 6c0-5 18-5 18 0S3 11 3 6v12c0 5 18 5 18 0V6M3 12c0 5 18 5 18 0',
  frontend: 'M6 7l-5 5 5 5M18 7l5 5-5 5M15 3 9 21',
  joint: 'M21 4v6h-6m6 0a9 9 0 0 0-16-4M3 20v-6h6m-6 0a9 9 0 0 0 16 4',
  verify: 'M7 4H4v18h16V4h-3M8 2h8v5H8zM8 14l3 3 5-6',
  custom: 'M3 3h6v6H3z M15 15h6v6h-6z M6 9v6q0 3 3 3h6 M12 15l3 3-3 3',
  terminal: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M6 9l3 3-3 3m6 0h5',
  yes: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M7 12l3.5 3.5L17 9',
  minus: 'M4 12h16',
  plus: 'M4 12h16M12 4v16',
  fit: 'M4 9V4h5M15 4h5v5M9 20H4v-5m11 5h5v-5',
}
function icon(name: keyof typeof art, size = 15) {
  const span = el('span', 'skg-icon')
  const image = svg('svg', {
    'aria-hidden': 'true',
    width: String(size),
    height: String(size),
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'stroke-width': '1.65',
  })
  image.append(svg('path', { d: art[name] }))
  span.append(image)
  return span
}
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') {
  const node = document.createElement(tag)
  node.className = cls
  node.textContent = text
  return node
}
function button(title: string, cls: string, fn: () => void, text = '') {
  const b = el('button', cls, text)
  b.type = 'button'
  b.title = title
  b.setAttribute('aria-label', title)
  b.onclick = fn
  return b
}
type Change = (next: () => Stage[]) => void
type Remove = (id: string) => void

/** 限定到获得焦点的画布节点与依赖线。输入法、系统组合键和长按不触发删除。 */
export function canvasDelete(e: KeyboardEvent) {
  if (
    !['Delete', 'Backspace'].includes(e.key) ||
    e.defaultPrevented ||
    e.repeat ||
    e.isComposing ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    e.shiftKey
  )
    return false
  const target = e.currentTarget as Element | null
  if (
    !target ||
    target !== e.target ||
    !target.matches('button.skg-select:focus, .skg-links g[role="button"]:focus') ||
    target.closest('[contenteditable]:not([contenteditable="false"])')
  )
    return false
  e.preventDefault()
  e.stopPropagation()
  return true
}
function deleteButton(stages: Stage[], id: string, remove: Remove) {
  const { allowed, title } = stageRemoval(stages, id)
  const control = button(title, 'skg-remove', () => remove(id))
  control.disabled = !allowed
  control.append(icon('trash', 14), '删除阶段')
  return control
}
function renderRows(
  box: HTMLElement,
  stages: Stage[],
  selected: string,
  select: (id: string) => void,
  change: Change,
  remove?: Remove,
) {
  const list = el('div', 'skg-list')
  box.append(list)
  let drag = ''
  const byId = new Map(stages.map((s) => [s.id, s.label]))
  stages.forEach((s, index) => {
    const row = el('div', 'skg-row')
    row.classList.toggle('skg-chosen', s.id === selected)
    const stage = button(s.label, 'skg-name', () => select(s.id))
    stage.append(
      el('strong', 'skg-cut', index + 1 + ' · ' + s.label),
      el('small', 'skg-cut', s.enabled ? label(s) + ' · ' + strength(s) : '已停用'),
    )
    stage.draggable = true
    stage.ondragstart = (e) => {
      drag = s.id
      e.dataTransfer?.setData('text/plain', s.id)
    }
    stage.ondragend = () => {
      drag = ''
    }
    row.ondragover = (e) => {
      if (drag) e.preventDefault()
    }
    row.ondrop = (e) => {
      e.preventDefault()
      if (drag && drag !== s.id) change(() => reorder(stages, drag, s.id))
      drag = ''
    }
    const links = el('div', 'skg-deps')
    for (const id of s.deps) {
      const name = byId.get(id) ?? id
      links.append(
        button(
          '移除 ' + name + ' → ' + s.label,
          'skg-chip',
          () => change(() => dependency(stages, id, s.id, false)),
          name + ' ×',
        ),
      )
    }
    const add = el('select')
    add.setAttribute('aria-label', '为' + s.label + '添加前置阶段')
    add.append(new Option('＋ 前置阶段', ''))
    for (const p of stages) if (p !== s && !s.deps.includes(p.id)) add.append(new Option(p.label, p.id))
    add.disabled = add.length === 1
    add.onchange = () => {
      const id = add.value
      add.value = ''
      if (id) change(() => dependency(stages, id, s.id, true))
    }
    links.append(add)
    row.append(stage, links)
    for (const d of [-1, 1]) {
      const dest = stages[index + d]
      const move = button(
        (d < 0 ? '上移' : '下移') + s.label,
        'skg-arrow',
        () => change(() => reorder(stages, s.id, dest.id)),
        d < 0 ? '↑' : '↓',
      )
      move.disabled = !dest
      row.append(move)
    }
    if (remove) row.append(deleteButton(stages, s.id, remove))
    list.append(row)
  })
}

const css = `
.skg{
 --fg:var(--orca-foreground,#f0f0f0);--bg:var(--orca-background,#101010);--mid:var(--orca-muted-foreground,#acacac);--card:var(--orca-card,#171717);--main:var(--orca-primary,#e5e5e5);--input:var(--orca-input,#ffffff26);
 --ink:color-mix(in srgb,var(--fg) 82%,var(--bg));--pass:#65c6a4;
 position:relative;width:100%;height:100%;min-height:220px;isolation:isolate;overflow:hidden;
 background:radial-gradient(color-mix(in srgb,var(--fg) 12%,transparent) .9px,transparent 1.05px) 7px 7px/18px 18px,color-mix(in srgb,var(--card) 74%,var(--orca-secondary,#262626));
 color:var(--fg);line-height:normal;container-type:inline-size;
}
.light .skg{--pass:#137458}
.skg *{box-sizing:border-box}
.skg button{font:inherit;background:none;color:inherit;appearance:none;border:0;border-radius:0;padding:0;display:flex;align-items:center;justify-content:center;cursor:pointer;text-align:left;min-width:0;min-height:0;gap:0}
.skg button:disabled{opacity:.4;cursor:default}
.skg :focus-visible{outline:2px solid var(--main);outline-offset:2px}
.skg .skg-icon,.skg svg{display:block;flex:none}
.skg-scroll{position:absolute;inset:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
.skg-frame{position:relative;overflow:clip;margin:0 auto}
.skg-stage{position:relative;transform-origin:0 0;user-select:none}
.skg-links{position:absolute;inset:0;overflow:visible}
.skg-links g{stroke:var(--mid);stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;fill:none;pointer-events:none}
.skg-links g.skg-lit{stroke:var(--main)}
.skg-links .skg-hit{stroke:transparent;stroke-width:13;cursor:pointer;pointer-events:stroke}
.skg-links g:hover,.skg-links g:focus-visible,.skg-links g.skg-active{stroke:var(--orca-destructive,#e67770);stroke-width:3}
.skg-preview{stroke:var(--main);fill:none;stroke-width:2;stroke-dasharray:5 3;pointer-events:none}
.skg-node{position:absolute;width:166px;height:116px;border-radius:10px;background:var(--card);border:1px solid var(--input);box-shadow:0 2px 5px #0000000a}
.skg-node[data-disabled] .skg-select{opacity:.58}
.skg-node:hover{border-color:var(--mid);z-index:2}
.skg-node.skg-chosen{background:color-mix(in srgb,var(--main) 7%,var(--card));border-color:var(--main);box-shadow:0 0 0 3px color-mix(in srgb,var(--main) 11%,transparent)}
.skg .skg-select{display:block;align-content:start;padding:15px 14px 12px;height:100%;width:100%;border-radius:10px;cursor:grab;touch-action:none}
.skg .skg-select:active{cursor:grabbing}
.skg-title,.skg-agent,.skg-strength,.skg-tools,.skg-hint,.skg-deps{display:flex;align-items:center}
.skg-cut{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.skg-title{gap:9px;font-weight:600;color:var(--fg);font-size:16px}
.skg-title .skg-icon{padding:6px;border-radius:8px;color:#8fbbff;background:color-mix(in srgb,currentColor 11%,var(--card))}
.skg .skg-frontend .skg-icon{color:#85b8ff}
.skg .skg-backend .skg-icon{color:#b7a1fb}
.skg .skg-joint .skg-icon{color:#f3b77e}
.skg .skg-verify .skg-icon{color:#76d9a7}
.light .skg-title .skg-icon{color:#2a65ab}
.light .skg .skg-backend .skg-icon{color:#7853bd}
.light .skg .skg-joint .skg-icon{color:#ad6018}
.light .skg .skg-verify .skg-icon{color:#137458}
.skg .skg-risk .skg-icon{color:var(--pass);background:color-mix(in srgb,var(--pass) 15%,var(--card))}
.light .skg .skg-risk .skg-icon{background:color-mix(in srgb,#00994d 15%,var(--card))}
.skg-agent{margin-top:13px;font-size:13.5px;gap:7px;color:var(--ink)}
.skg-agent svg{color:var(--mid)}
.skg-strength{margin-top:8px;color:var(--mid);font-size:12.5px;gap:6px}
.skg-strength b{margin-left:auto;font-size:12.5px;color:var(--fg);font-weight:480;max-width:60px}
.skg .skg-port{position:absolute;top:50%;width:24px;height:24px;border-radius:50%;cursor:crosshair;touch-action:none;transform:translate(-50%,-50%);left:0}
.skg .skg-out{left:100%}
.skg .skg-port::before{box-sizing:border-box;content:'';width:9px;height:9px;border-radius:50%;border:1.6px solid var(--mid);background:var(--card)}
.skg .skg-chosen .skg-port::before,.skg .skg-port:hover::before,.skg .skg-port[aria-pressed=true]::before{background:var(--main);border-color:var(--bg)}
.skg-port[aria-pressed=true]::before,.skg-port:hover::before{box-shadow:0 0 0 4px var(--input)}
.skg-node:not(:hover):not(:focus-within) .skg-unlinked[aria-pressed=false]{opacity:0}
.skg .skg-linking .skg-node .skg-port{opacity:1}
.skg-linking .skg-node .skg-select{cursor:crosshair}
.skg-tools{position:absolute;bottom:15px;right:17px;gap:13px;border:1px solid var(--input);border-radius:7px;padding:7px 10px;color:var(--ink);font-size:13px;background:var(--card)}
.skg-tools i{width:1px;height:19px;background:color-mix(in srgb,var(--fg) 14%,var(--bg))}
.skg-tools button{padding:5px;margin:-5px}
.skg-tools button:hover,.skg-hint button:hover{color:var(--fg);background:var(--orca-accent);border-radius:5px}
.skg-hint{position:absolute;bottom:22px;left:18px;color:var(--mid);font-size:13px;gap:7px;max-width:calc(100% - 196px)}
.skg-hint svg{stroke:var(--pass)}
.skg-edge-tip{border-left:1px solid var(--input);padding-left:10px;margin-left:3px;white-space:nowrap}
.skg-hint.skg-prompt{border:1px solid var(--input);background:var(--card);padding:8px;border-radius:8px;bottom:14px;z-index:5;color:var(--fg)}
.skg-hint button{white-space:nowrap;flex:none}
.skg-list{background:var(--card);overflow:auto;height:100%;padding:6px 16px;color:var(--ink)}
.skg-row{display:grid;grid-template-columns:minmax(110px,27%) 1fr 32px 32px;align-items:center;gap:10px;min-height:64px;border-bottom:1px solid var(--orca-border);padding:8px;font-size:14px}
.skg-row.skg-chosen{background:color-mix(in srgb,var(--main) 8%,var(--card))}
.skg-row .skg-name{align-items:stretch;flex-direction:column;gap:4px}
.skg-name small{color:var(--mid)}
.skg-deps{gap:6px;flex-wrap:wrap;min-width:0}
.skg .skg-chip,.skg .skg-arrow,.skg-deps select{padding:5px 8px;border:1px solid var(--input);border-radius:6px;font-size:13px;color:var(--ink);background:var(--card);overflow-wrap:anywhere;max-width:100%}
.skg .skg-deps select{appearance:auto;width:auto;cursor:pointer}
.skg .skg-chip:hover,.skg .skg-arrow:hover{background:var(--orca-accent)}
.skg .skg-remove,.skg .skg-detach{color:color-mix(in srgb,var(--orca-destructive,var(--fg)) 70%,var(--fg));border-radius:6px;white-space:nowrap;font-weight:500;font-size:13px;gap:4px;padding:5px 7px}
.skg .skg-remove{background:var(--card);border:1px solid var(--input)}
.skg .skg-remove:hover:not(:disabled),.skg .skg-remove:focus-visible,.skg .skg-detach:hover{background:color-mix(in srgb,currentColor 9%,var(--card));border-color:currentColor}
.skg .skg-node .skg-remove{position:absolute;top:-12px;right:5px;height:24px;padding:0 6px;font-size:12px;opacity:0;pointer-events:none}
.skg .skg-node:is(.skg-chosen,:hover,:focus-within) .skg-remove{opacity:1;pointer-events:auto}
.skg-linking .skg-node .skg-remove{visibility:hidden}
.skg .skg-node .skg-remove:disabled{color:var(--mid)}
.skg .skg-row:has(.skg-remove){grid-template-columns:minmax(110px,25%) minmax(0,1fr) 32px 32px auto}
.skg-hint .skg-detach svg{stroke:currentColor}
@container (max-width:610px){.skg .skg-row:has(.skg-remove){grid-template-columns:1fr 32px 32px auto}.skg-row{grid-template-columns:1fr 32px 32px}.skg-deps{grid-row:2;grid-column:1/-1}.skg-hint{bottom:14px;left:10px}.skg-hint.skg-prompt{max-width:calc(100% - 20px);bottom:55px}.skg-tools{right:10px;bottom:8px}}
@container (max-width:465px){.skg-edge-tip{padding:0;margin:0;border:0}.skg-hint:has(.skg-edge-tip) .skg-check{display:none}}
@container (max-width:350px){.skg .skg-row:has(.skg-remove){grid-template-columns:1fr 32px 32px}.skg-row .skg-remove{grid-column:1/-1;justify-self:end}.skg-hint{max-width:calc(100% - 168px)}.skg-hint:has(.skg-edge-tip) svg{display:none}.skg-hint.skg-prompt{flex-wrap:wrap}}
`

type ViewState = { positions: Map<string, Point>; zoom?: number; left: number; top: number }
// 位置只属于当前编辑器的视图。变更依赖或列表顺序后按新拓扑重排，不污染阶段字段。
const scopes = new WeakMap<HTMLElement, Map<string, ViewState>>()
export function viewport(root: HTMLElement, stages: Stage[], positions: Map<string, Point>): ViewState {
  const key = root.dataset.graphKey
  // 有作用域时同一编辑器内重绘可复用视图。未指定范围的画布仅按容器对象隔离。
  const owner = (key && root.closest('main')) || root
  let views = scopes.get(owner)
  if (!views) scopes.set(owner, (views = new Map()))
  const id = JSON.stringify([key, stages.map((s) => [s.id, s.deps])])
  const old = views.get(id)
  // 复制坐标表，使旧帧的拖动、滚动事件无法污染已切换的实例。
  const state = { left: 0, top: 0, ...old, positions: new Map(old?.positions ?? positions) }
  views.delete(id)
  views.set(id, state)
  if (views.size > 12) views.delete(views.keys().next().value!)
  return state
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string> = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [key, v] of Object.entries(attrs)) node.setAttribute(key, v)
  return node
}

function card(s: Stage, selected: boolean) {
  const node = el('div', 'skg-node')
  node.dataset.stage = s.id
  node.classList.toggle('skg-chosen', selected)
  if (!s.enabled) node.dataset.disabled = ''
  const key = Object.hasOwn(art, s.id) ? (s.id as keyof typeof art) : 'custom'
  const title = el('span', 'skg-title skg-' + key)
  title.append(icon(key, 18), el('span', 'skg-cut', s.label))
  const agent = el('span', 'skg-agent')
  agent.append(icon('terminal'), el('span', 'skg-cut', label(s)))
  const pair = el('span', 'skg-strength', s.enabled ? '推理强度' : '已停用')
  pair.append(el('b', 'skg-cut', strength(s)))
  const main = el('button', 'skg-select')
  main.type = 'button'
  main.setAttribute('aria-pressed', String(selected))
  main.setAttribute('aria-label', '选择阶段 ' + s.label)
  main.title = [s.label, label(s), s.model || '继承模型', strength(s), '拖动调整布局，点端口编辑依赖'].join(
    ' · ',
  )
  main.append(title, agent, pair)
  node.append(main)
  return { node, main }
}

export function renderGraph(
  root: HTMLElement,
  stages: Stage[],
  selected: string,
  list: boolean,
  select: (id: string) => void,
  edit: (stages: Stage[]) => void,
  fail: (message: string) => void,
  remove?: Remove,
): void {
  const box = el('div', 'skg')
  root.replaceChildren(el('style', '', css), box)
  const key = root.dataset.graphKey
  const live = () => box.isConnected && root.contains(box) && key === root.dataset.graphKey
  const choose = (id: string) => {
    if (!live()) return
    const host = root.closest('main')
    const focused = !list && box.contains(document.activeElement)
    select(id)
    // 选中阶段会同步重建整个工作流。仅恢复原画布焦点，不抢占表单或弹窗。
    if (!focused || box.isConnected || !host?.isConnected || document.activeElement !== document.body) return
    const next = Array.from(host.querySelectorAll<HTMLElement>('.skg-node.skg-chosen')).filter(
      (node) => node.dataset.stage === id && node.closest('.skg')?.parentElement?.dataset.graphKey === key,
    )
    if (next.length === 1)
      next[0].querySelector<HTMLButtonElement>('.skg-select')?.focus({ preventScroll: true })
  }
  const change: Change = (make) => {
    if (!live()) return
    try {
      edit(make())
    } catch (e) {
      fail((e as Error).message)
    }
  }
  const removeStage = remove
    ? (id: string) => {
        if (!live()) return
        const { allowed, title } = stageRemoval(stages, id)
        if (!allowed) return fail(title)
        remove(id)
      }
    : undefined
  if (list) return renderRows(box, stages, selected, choose, change, removeStage)
  let layout: ReturnType<typeof arrange>
  try {
    layout = arrange(stages)
  } catch (e) {
    const message = el('p', '', (e as Error).message + '。请检查阶段设置或修正前置依赖。')
    message.setAttribute('role', 'alert')
    renderRows(box, stages, selected, choose, change, removeStage)
    box.querySelector('.skg-list')!.prepend(message)
    return
  }
  const state = viewport(root, stages, layout.positions)
  const { width, height } = layout
  const { positions } = state
  const scroll = el('div', 'skg-scroll')
  const frame = el('div', 'skg-frame')
  const plane = el('div', 'skg-stage')
  const links = svg('svg', { width: String(width), height: String(height), class: 'skg-links' })
  const preview = svg('path', { class: 'skg-preview' })
  const hint = el('div', 'skg-hint')
  hint.setAttribute('role', 'status')
  const controls = el('div', 'skg-tools')
  box.append(scroll, hint, controls)
  scroll.append(frame)
  frame.append(plane)
  plane.append(links)
  plane.style.width = width + 'px'
  plane.style.height = height + 'px'
  const fit = () =>
    Math.min((scroll.clientWidth || frameWidth) / width, (scroll.clientHeight || frameHeight) / height, 1)
  let zoom = state.zoom ?? Math.max(0.7, fit())
  function zoomTo(scale: number, reset = false) {
    const x = (scroll.scrollLeft + scroll.clientWidth / 2) / zoom
    const y = (scroll.scrollTop + scroll.clientHeight / 2) / zoom
    if (reset) {
      state.positions.clear()
      for (const [id, p] of layout.positions) state.positions.set(id, p)
    }
    zoom = scale
    state.zoom = scale
    frame.style.width = width * zoom + 'px'
    frame.style.height = height * zoom + 'px'
    plane.style.transform = 'scale(' + zoom + ')'
    scroll.scrollLeft = reset ? 0 : x * zoom - scroll.clientWidth / 2
    scroll.scrollTop = reset ? 0 : y * zoom - scroll.clientHeight / 2
    percent.textContent = Math.round(zoom * 100) + '%'
    minus.disabled = zoom <= Math.min(0.25, fit())
    plus.disabled = zoom >= 2
    if (reset) redraw()
  }
  const minus = button('缩小', '', () => zoomTo(Math.max(Math.min(0.25, fit()), zoom - 0.1)))
  const plus = button('放大', '', () => zoomTo(Math.min(2, zoom + 0.1)))
  const percent = button('恢复 100%', '', () => zoomTo(1))
  const auto = button('自动布局并适应画布', '', () => zoomTo(fit(), true))
  minus.append(icon('minus'))
  plus.append(icon('plus'))
  auto.append(icon('fit'))
  controls.append(minus, percent, plus, el('i'), auto)
  scroll.onscroll = () => {
    state.left = scroll.scrollLeft
    state.top = scroll.scrollTop
  }

  const names = new Map(stages.map((s) => [s.id, s.label]))
  const nodes = new Map<string, HTMLElement>()
  let armed: { id: string; out: boolean } | undefined
  function reset() {
    armed = undefined
    hint.title = ''
    plane.classList.remove('skg-linking')
    plane.querySelectorAll('.skg-active').forEach((n) => n.classList.remove('skg-active'))
    plane.querySelectorAll('.skg-port').forEach((n) => n.setAttribute('aria-pressed', 'false'))
    hint.classList.remove('skg-prompt')
    hint.replaceChildren(icon('yes', 16), el('span', 'skg-check', '依赖检查通过'))
    if (stages.some((s) => s.deps.length)) hint.append(el('span', 'skg-edge-tip', '点击连线可移除依赖'))
    preview.removeAttribute('d')
  }
  function prompt(label: string, remove?: () => void) {
    hint.classList.add('skg-prompt')
    hint.replaceChildren(el('span', 'skg-cut', label))
    hint.title = label
    if (remove) {
      const detach = button('移除这条依赖', 'skg-detach', remove)
      detach.append(icon('trash', 14), '移除依赖')
      hint.append(detach)
    }
    hint.append(button('取消', '', reset, '取消'))
  }
  function connect(id: string) {
    if (!armed) return choose(id)
    const source = armed.out ? armed.id : id,
      target = armed.out ? id : armed.id
    reset()
    change(() => dependency(stages, source, target, true))
  }
  function arm(id: string, out: boolean, port: HTMLElement) {
    if (armed) {
      if (armed.id === id) return reset()
      return connect(id)
    }
    reset()
    armed = { id, out }
    port.setAttribute('aria-pressed', 'true')
    plane.classList.add('skg-linking')
    prompt(names.get(id) + (out ? ' → 请选择后续阶段' : ' ← 请选择前置阶段'))
  }
  function showEdge(g: SVGGElement, from: string, to: string) {
    reset()
    g.classList.add('skg-active')
    prompt(names.get(from) + ' → ' + names.get(to), () => {
      reset()
      change(() => dependency(stages, from, to, false))
    })
    hint.querySelector('button')?.focus()
  }

  const edges = stages.flatMap((s) =>
    s.deps.map((from) => {
      const title = names.get(from) + ' → ' + s.label
      const g = svg('g', {
        tabindex: '0',
        role: 'button',
        'aria-label': '编辑依赖 ' + title,
        'aria-keyshortcuts': 'Delete Backspace',
      })
      const stroke = svg('path')
      const hit = svg('path', { class: 'skg-hit' })
      const arrow = svg('path')
      const tip = svg('title')
      tip.textContent = title + '，点击可移除依赖'
      g.classList.toggle('skg-lit', from === selected || s.id === selected)
      g.append(tip, stroke, arrow, hit)
      g.onclick = () => showEdge(g, from, s.id)
      g.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ' || canvasDelete(e)) {
          e.preventDefault()
          showEdge(g, from, s.id)
        }
      }
      links.append(g)
      return () => {
        const dest = positions.get(s.id)!
        const path = wire(positions.get(from)!, dest)
        stroke.setAttribute('d', path)
        hit.setAttribute('d', path)
        arrow.setAttribute('d', 'M' + (dest.x - 11) + ' ' + (dest.y + H / 2 - 4) + 'l5 4-5 4')
      }
    }),
  )
  links.append(preview)
  function redraw() {
    for (const [id, node] of nodes) {
      const p = positions.get(id)!
      node.style.left = p.x + 'px'
      node.style.top = p.y + 'px'
    }
    edges.forEach((draw) => draw())
  }
  function move(id: string, x: number, y: number) {
    positions.set(id, {
      x: Math.min(width - W - 12, Math.max(12, Math.round(x))),
      y: Math.min(height - H - 56, Math.max(12, Math.round(y))),
    })
    redraw()
  }

  for (const s of stages) {
    const { node, main } = card(s, s.id === selected)
    nodes.set(s.id, node)
    plane.append(node)
    main.onclick = () => connect(s.id)
    if (removeStage) {
      main.setAttribute('aria-keyshortcuts', 'Delete Backspace')
      node.append(
        deleteButton(stages, s.id, (id) => {
          reset()
          removeStage(id)
        }),
      )
    }
    main.onkeydown = (e) => {
      if (removeStage && canvasDelete(e)) {
        if (armed || cancelDrag) return
        reset()
        return removeStage(s.id)
      }
      if (!e.altKey || !e.key.startsWith('Arrow')) return
      e.preventDefault()
      const { x, y } = positions.get(s.id)!
      move(
        s.id,
        x + (e.key === 'ArrowLeft' ? -10 : e.key === 'ArrowRight' ? 10 : 0),
        y + (e.key === 'ArrowUp' ? -10 : e.key === 'ArrowDown' ? 10 : 0),
      )
    }
    for (const out of [false, true]) {
      const connected = out ? stages.some((other) => other.deps.includes(s.id)) : s.deps.length > 0
      const port = button(
        s.label + (out ? ' · 连接后续阶段' : ' · 连接前置阶段'),
        'skg-port ' + (out ? 'skg-out' : 'skg-in') + (connected ? '' : ' skg-unlinked'),
        () => arm(s.id, out, port),
      )
      node.append(port)
    }
  }

  let cancelDrag: (() => void) | undefined
  plane.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0 || !(e.target instanceof Element)) return
    const handle = e.target.closest<HTMLButtonElement>('button.skg-select,button.skg-port')
    const id = handle?.closest<HTMLElement>('[data-stage]')?.dataset.stage
    if (!handle || !id || armed) return
    const port = handle.classList.contains('skg-port')
    const out = handle.classList.contains('skg-out')
    const origin = positions.get(id)!
    const rect = plane.getBoundingClientRect()
    const scale = rect.width / width
    if (!scale || !live()) return
    const pointer = e.pointerId
    let dragged = false
    handle.setPointerCapture(pointer)
    function finish(cancel: boolean) {
      cancelDrag = undefined
      handle!.onpointermove = null
      handle!.onpointerup = null
      handle!.onpointercancel = null
      handle!.onlostpointercapture = null
      if (cancel && dragged && !port) {
        positions.set(id!, origin)
        redraw()
      }
      preview.removeAttribute('d')
      if (dragged) {
        const suppress = (event: MouseEvent) => {
          event.preventDefault()
          event.stopImmediatePropagation()
        }
        handle!.addEventListener('click', suppress, { once: true, capture: true })
        setTimeout(() => handle!.removeEventListener('click', suppress, true), 0)
      }
    }
    cancelDrag = () => finish(true)
    handle.onpointercancel = cancelDrag
    handle.onlostpointercapture = cancelDrag
    handle.onpointermove = (p) => {
      if (p.pointerId !== pointer) return
      const mx = p.clientX - e.clientX,
        my = p.clientY - e.clientY
      if (!dragged && Math.hypot(mx, my) < 4) return
      if (!dragged) reset()
      dragged = true
      if (port)
        preview.setAttribute(
          'd',
          `M${origin.x + (out ? W : 0)} ${origin.y + H / 2}L${(p.clientX - rect.left) / scale} ${(p.clientY - rect.top) / scale}`,
        )
      else move(id, origin.x + mx / scale, origin.y + my / scale)
    }
    handle.onpointerup = (p) => {
      if (p.pointerId !== pointer) return
      finish(false)
      if (!dragged || !port) return
      const target = document.elementFromPoint(p.clientX, p.clientY)?.closest<HTMLElement>('.skg-node')
      const dest = target?.dataset.stage
      if (!target || !dest || !plane.contains(target)) return
      change(() => dependency(stages, out ? id : dest, out ? dest : id, true))
    }
  }
  box.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      cancelDrag?.()
      reset()
    }
  }
  plane.onclick = (e) => {
    if (e.target === links || e.target === plane) reset()
  }
  reset()
  redraw()
  zoomTo(zoom)
  scroll.scrollLeft = state.left
  scroll.scrollTop = state.top
}
