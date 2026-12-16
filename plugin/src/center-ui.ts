export const trashPath = 'M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7'
const icons: Record<string, string> = {
  trash: trashPath,
  flow: 'M3 3h6v6H3z M15 15h6v6h-6z M6 9v6q0 3 3 3h6 M12 15l3 3-3 3',
  branch: 'M4 4h6v6H4zM3 17h6v5H3zM15 17h6v5h-6zM7 10v3h11v4M6 17v-4h1',
  layers: 'M12 3 2 8l10 5 10-5z M2 12l10 5 10-5M2 16l10 5 10-5',
  people:
    'M15 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M12 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M16 4a3.5 3.5 0 0 1 0 7m1 4c4 0 5 2 5 6',
  robot:
    'M12 7V3H9M5 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2M8.5 12v3M15.5 12v3M1 12v3M23 12v3',
  type: 'M3 7V4h18v3M12 4v16m-4 0h8',
  file: 'M5 2h10l5 5v15H5zM14 2v6h6M8 12h8m-8 4h6',
  checkfile: 'M7 4H4v18h16V4h-3M8 2h8v5H8zM8 14l3 3 5-6',
  sliders: 'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M9 4v4M15 10v4M9 16v4',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  save: 'M4 3h12l5 5v13H3V3zM7 3v6h9V3M7 21v-8h10v8',
  refresh: 'M3 4v6h6M3 10a9 9 0 1 1 .8 6',
  back: 'M3 12h17m-6-6 6 6-6 6',
  down: 'M6 9l6 6 6-6',
  right: 'M9 6l6 6-6 6',
  up: 'M6 15l6-6 6 6',
  check: 'M4 12l5 5L20 6',
  yes: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M7 12l3.5 3.5L17 9',
  add: 'M4 12h16M12 4v16',
  minus: 'M4 12h16',
  terminal: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M6 9l3 3-3 3m6 0h5',
  panels: 'M3 4h18v16H3zM3 9h18M9 9v11M15 9v11',
  shield: 'M12 2c3 2 6 3 9 3v6q0 7-9 11-9-4-9-11V5q4 0 9-3zM12 8v5m0 3v.2',
  safe: 'M12 2c3 2 6 3 9 3v6q0 7-9 11-9-4-9-11V5q4 0 9-3zM8 12l3 3 5-6',
  db: 'M3 6c0-5 18-5 18 0S3 11 3 6v12c0 5 18 5 18 0V6M3 12c0 5 18 5 18 0',
  code: 'M6 7l-5 5 5 5M18 7l5 5-5 5M15 3 9 21',
  sync: 'M21 4v6h-6m6 0a9 9 0 0 0-16-4M3 20v-6h6m-6 0a9 9 0 0 0 16 4',
  tool: 'M4 9V4h5M15 4h5v5M9 20H4v-5m11 5h5v-5',
  list: 'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  folder: 'M3 7V4h7l3 3h8v13H3zM3 9h18',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2',
  world: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12h20M12 2C6 7 6 17 12 22C18 17 18 7 12 2',
  message: 'M3 4h18v13H9l-6 5zM7 9h10m-10 4h6',
  link: 'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  edit: 'M14 5l5 5M3 21l5-1L21 7q2-2-2-5-1-1-3 0L4 15z',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-2q0-5 8-5t8 5v2',
  bell: 'M5 10a7 7 0 0 1 14 0q0 5 2 7H3q2-2 2-7M10 21h4',
  pin: 'M13 3l8 8-3 1-4 4-1 4-9-9 4-1 4-4zM8 16l-6 6',
  lines: 'M9 5H3v14h6M15 5h6v14h-6M9 12h6',
  dot: 'M4 12h.5m7.5 0h.5m7.5 0h.5',
  unlock: 'M5 10h14v11H5zM8 10V6a4 4 0 0 1 8 0M12 15v2',
  copy: 'M9 8h12v13H9zM5 16H3V3h12v2',
  eye: 'M2 12Q12 -3 22 12Q12 27 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  bolt: 'M13 2 4 14h7l-1 8 10-13h-8z',
}
export const esc = (text: unknown) =>
  String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
export const svg = (name: string, size = 17) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.65"><path d="${icons[name] || icons.grid}"/></svg>`
export const gap = '<div class="space"></div>'
/** 画布、列表、侧栏共用删除提示。显示名可以重复，始终按唯一 ID 定位。 */
export function stageRemoval(labels: readonly { id: string; label: string }[], id: string) {
  const matches = labels.filter((x) => x.id === id)
  const allowed = labels.length > 1 && matches.length === 1
  const title = allowed
    ? '删除阶段「' + matches[0].label + '」'
    : labels.length <= 1
      ? '至少保留一个阶段'
      : '无法确定阶段，请刷新后重试'
  return { allowed, title }
}
export const btn = (name: string, body: string, cls = 'action', title = '', extra = '') =>
  `<button type="button" class="${cls}" data-cmd="${esc(name)}" ${title ? 'aria-label="' + esc(title) + '" title="' + esc(title) + '"' : ''} ${extra}>${body}</button>`
export const toggle = (key: string, value: boolean, label: string, disabled = false) =>
  btn(
    key,
    '',
    'toggle' + (value ? '' : ' off'),
    label,
    'role="switch" aria-checked="' + value + '"' + (disabled ? ' disabled' : ''),
  )
export const opts = (choices: Record<string, string>, selected: string) =>
  Object.entries(choices)
    .map(([k, v]) => `<option value="${esc(k)}" ${k === selected ? 'selected' : ''}>${esc(v)}</option>`)
    .join('')
export const combo = (
  key: string,
  txt: string,
  choices: Record<string, string>,
  value: string,
  ic = '',
  cls = 'sfield',
) =>
  `<label class="picker ${cls}">${ic ? svg(ic, 15) : ''}<span>${esc(choices[value] || value)}</span>${svg('down', 15)}<select aria-label="${esc(txt)}" data-pick="${esc(key)}">${opts(choices, value)}</select></label>`
export function listen(root: HTMLElement, fn: (key: string, value?: string) => void) {
  root.addEventListener('click', (e) => {
    const b = (e.target as Element)?.closest<HTMLElement>('[data-cmd]')
    if (b && root.contains(b)) fn(b.dataset.cmd!)
  })
  root.addEventListener('change', (e) => {
    const el = e.target
    if (el instanceof HTMLSelectElement && el.dataset.pick) fn(el.dataset.pick, el.value)
  })
}
