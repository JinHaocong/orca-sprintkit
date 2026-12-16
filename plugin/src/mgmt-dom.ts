import type { Child, ElementNode, Props, TreeItem } from './mgmt-runtime.ts'

// Patch matching controls in place, so an echoed atom update does not disrupt the caret or IME.
function element<K extends keyof HTMLElementTagNameMap>(
  parent: HTMLElement,
  index: number,
  tag: K,
  id: string,
  cls: string,
) {
  let node = parent.childNodes[index]
  if (!(node instanceof HTMLElement) || node.localName !== tag || node.dataset.node !== id) {
    const created = parent.ownerDocument.createElement(tag)
    created.dataset.node = id
    if (node) node.replaceWith(created)
    else parent.append(created)
    node = created
  }
  const result = node as HTMLElementTagNameMap[K]
  result.className = cls
  return result
}
function trim(node: HTMLElement, n: number) {
  while (node.childNodes.length > n) node.lastChild!.remove()
}
function text(node: HTMLElement, value: string) {
  if (node.textContent !== value) node.textContent = value
}
function putText(parent: HTMLElement, index: number, value: string) {
  const old = parent.childNodes[index]
  if (old?.nodeType === 3) {
    if (old.nodeValue !== value) old.nodeValue = value
  } else {
    const child = parent.ownerDocument.createTextNode(value)
    if (old) old.replaceWith(child)
    else parent.append(child)
  }
}
const glyphs: Record<string, string> = {
  check: '✓',
  warning: '!',
  activity: '◉',
  pause: '○',
  refresh: '↻',
  collapse: '‹',
  next: '›',
  remove: '−',
  add: '＋',
  upload: '↑',
  expand: '›',
  'open-external': '↗',
  folder: '▱',
  branch: '⑂',
  layers: '▤',
  calendar: '▦',
  'file-text': '≣',
  bot: '◎',
  terminal: '›_',
}
function symbol(label: string | undefined) {
  return label && Object.hasOwn(glyphs, label) ? glyphs[label] + ' ' : ''
}

export function managementRenderer(redraw: () => void, invoke: (fn: () => unknown) => void) {
  const expanded = new Map<string, boolean>()
  function button(node: HTMLButtonElement, p: Props, run?: () => unknown) {
    node.type = 'button'
    node.disabled = !!p.disabled
    node.title = p.tooltip || p.label || ''
    node.onclick = run ? () => invoke(run) : null
  }
  function control(node: HTMLElement, type: string, p: Props) {
    const label = p.label || ''
    const tick = type === 'Checkbox' || type === 'Switch'
    const caption = element(node, tick ? 1 : 0, 'span', 'caption', 'caption')
    caption.hidden = !!p.labelHidden
    text(caption, label)
    const tag = type === 'Select' ? 'select' : type === 'Textarea' ? 'textarea' : 'input'
    const input = element(node, tick ? 0 : 1, tag, 'control', tick ? 'tick' : 'input')
    input.setAttribute('aria-label', label)
    input.disabled = !!p.disabled
    if (tick && input instanceof HTMLInputElement) {
      input.type = 'checkbox'
      input.checked = !!p.checked
      if (type === 'Switch') input.setAttribute('role', 'switch')
      input.onchange = () => invoke(() => p.onChange?.(input.checked))
    } else {
      if (input instanceof HTMLSelectElement) {
        const options = p.options || []
        options.forEach((row, n) => {
          const opt = element(input, n, 'option', 'o', '')
          text(opt, row.label)
          opt.value = row.value
          opt.disabled = !!row.disabled
        })
        trim(input, options.length)
        input.onchange = () => invoke(() => p.onChange?.(input.value))
      } else {
        input.placeholder = p.placeholder || ''
        input.readOnly = !p.onChange
        if (input instanceof HTMLTextAreaElement) input.rows = p.rows || 4
        input.oninput = () => invoke(() => p.onChange?.(input.value))
      }
      const v = String(p.value ?? '')
      if (input.value !== v) input.value = v
    }
    if (p.description) text(element(node, 2, 'small', 'desc', 'desc'), p.description)
    trim(node, p.description ? 3 : 2)
  }
  function open(key: string, initial?: boolean) {
    return expanded.get(key) ?? !!initial
  }
  function tree(parent: HTMLElement, items: TreeItem[], p: Props, path: string) {
    items.forEach((item, n) => {
      const id = path + '|' + item.key
      const row = element(parent, n, 'div', id, 'treeitem')
      const line = element(row, 0, 'div', 'line', 'tree-line')
      const children = item.children || []
      const visible = open(id, p.defaultExpanded?.includes(item.key))
      const twist = element(line, 0, 'button', 'twist', 'twist')
      const expand = (on: boolean) => {
        expanded.set(id, on)
        redraw()
      }
      button(twist, { label: (visible ? '收起' : '展开') + item.label }, () => expand(!visible))
      twist.setAttribute('aria-label', twist.title)
      twist.setAttribute('aria-expanded', String(visible))
      twist.hidden = !children.length
      text(twist, visible ? '⌄' : '›')
      const entry = element(line, 1, 'button', 'entry', 'tree-select')
      button(entry, { label: item.label }, () => p.onSelect?.({ key: item.key }))
      text(element(entry, 0, 'span', 'name', ''), symbol(item.icon) + item.label)
      text(element(entry, 1, 'small', 'state', 'desc'), item.description || '')
      entry.onkeydown = (event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          invoke(() => p.onAction?.({ key: item.key }))
        } else if (children.length && ['ArrowRight', 'ArrowLeft'].includes(event.key)) {
          event.preventDefault()
          expand(event.key === 'ArrowRight')
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault()
          const all = Array.from(parent.closest('.Tree')!.querySelectorAll<HTMLButtonElement>('.tree-select'))
          all[all.indexOf(entry) + (event.key === 'ArrowUp' ? -1 : 1)]?.focus()
        }
      }
      if (visible && children.length) tree(element(row, 1, 'div', 'branch', 'branch'), children, p, id)
      else trim(row, 1)
    })
    trim(parent, items.length)
  }
  function block(parent: HTMLElement, n: number, node: ElementNode, path: string) {
    const { type, props: p, children } = node
    const id = type + '|' + (p.key ?? '')
    const cls = [
      type,
      p.muted ? 'muted' : '',
      p.size,
      p.tone,
      p.weight,
      p.variant,
      p.gap ? 'gap-' + p.gap : '',
      p.justify,
      p.wrap ? 'wrap' : '',
      p.current ? 'current' : '',
    ]
      .filter(Boolean)
      .join(' ')
    if (['Input', 'Textarea', 'Checkbox', 'Select', 'Switch'].includes(type))
      return control(element(parent, n, 'label', id, cls), type, p)
    if (type === 'Button' || type === 'IconButton' || (type === 'ListItem' && p.onPress)) {
      const b = element(parent, n, 'button', id, cls)
      button(b, p, p.onPress)
      if (type === 'IconButton') {
        b.setAttribute('aria-label', p.label || '')
        text(b, symbol(p.icon) + (p.label || ''))
      } else if (type === 'ListItem') {
        b.setAttribute('aria-current', String(!!p.current))
        const label = element(b, 0, 'span', 'title', 'list-title')
        text(label, symbol(p.icon) + (p.title || ''))
        text(element(b, 1, 'small', 'desc', 'desc'), p.description || '')
        draw(b, children, path, 2)
      } else draw(b, [symbol(p.icon) || null, children], path)
      return
    }
    if (type === 'Collapsible') {
      const box = element(parent, n, 'section', id, cls)
      const visible = p.open ?? open(path, p.defaultOpen)
      const header = element(box, 0, 'button', 'header', 'disclosure')
      button(header, p, () => {
        if (p.onChange) return p.onChange(!visible)
        expanded.set(path, !visible)
        redraw()
      })
      header.setAttribute('aria-expanded', String(visible))
      header.setAttribute('aria-label', p.title || '')
      text(element(header, 0, 'span', 'title', 'list-title'), p.title || '')
      text(element(header, 1, 'small', 'desc', 'desc'), p.description || '')
      if (visible) draw(element(box, 1, 'div', 'body', 'body'), children, path)
      else trim(box, 1)
      return
    }
    if (type === 'Separator') {
      element(parent, n, 'hr', id, cls)
      return
    }
    if (type === 'CodeView') {
      text(element(parent, n, 'pre', id, cls), p.code || '')
      return
    }
    if (type === 'Progress') {
      const bar = element(parent, n, 'progress', id, cls)
      bar.setAttribute('aria-label', p.label || '')
      bar.max = 100
      bar.value = Number(p.value || 0)
      return
    }
    const tag =
      type === 'Heading'
        ? p.level === 2
          ? 'h3'
          : 'h2'
        : type === 'Text' || type === 'Badge'
          ? 'span'
          : 'div'
    const d = element(parent, n, tag, id, cls)
    if (type === 'Tree') {
      d.setAttribute('role', 'group')
      d.setAttribute('aria-label', p.label || '')
      return tree(d, p.items || [], p, path)
    }
    if (type === 'Spinner') {
      d.setAttribute('role', 'status')
      text(d, p.label || '正在读取…')
      return
    }
    if (type === 'Callout') d.setAttribute('role', 'alert')
    if (type === 'List') {
      d.setAttribute('role', 'group')
      d.setAttribute('aria-label', p.label || '')
    }
    let count = 0
    if (p.title) text(element(d, count++, 'strong', 'title', ''), p.title)
    if (p.description) text(element(d, count++, 'small', 'description', 'desc'), p.description)
    draw(d, children, path, count)
  }
  function draw(parent: HTMLElement, nodes: Child[], path: string, start = 0) {
    let cursor = start
    function paint(x: Child, key: string) {
      if (x == null || typeof x === 'boolean') return
      if (Array.isArray(x)) return x.forEach((c, i) => paint(c, key + '/' + i))
      if (typeof x === 'string' || typeof x === 'number') return putText(parent, cursor++, String(x))
      // The native panel's top tabs are replaced by the workbench navigation.
      if (x.type === 'Tabs' || x.type === 'Tab') return
      block(parent, cursor++, x, key + ':' + x.type + '|' + (x.props.key ?? ''))
    }
    paint(nodes, path)
    trim(parent, cursor)
  }
  return { draw, reset: () => expanded.clear() }
}
