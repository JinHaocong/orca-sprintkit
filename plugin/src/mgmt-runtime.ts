import type { Command, Answer } from './state.ts'

export type Atom<T> = { value: T }
export type TreeItem = {
  key: string
  label: string
  description?: string
  icon?: string
  children?: TreeItem[]
}
export type Props = {
  key?: string
  label?: string
  icon?: string
  title?: string
  description?: string
  tooltip?: string
  placeholder?: string
  muted?: boolean
  labelHidden?: boolean
  checked?: boolean
  disabled?: boolean
  open?: boolean
  defaultOpen?: boolean
  variant?: string
  weight?: string
  tone?: string
  size?: string
  gap?: string
  justify?: string
  current?: boolean
  rows?: number
  level?: number
  code?: string
  value?: string | number
  wrap?: boolean
  border?: boolean
  options?: { value: string; label: string; disabled?: boolean }[]
  items?: TreeItem[]
  defaultExpanded?: string[]
  onPress?: () => unknown
  onChange?: (v: string | boolean) => unknown
  onSelect?: (v: { key: string }) => unknown
  onAction?: (v: { key: string }) => unknown
}
export type ElementNode = { type: string; props: Props; children: Child[] }
export type Child = ElementNode | string | number | boolean | undefined | null | Child[]
export type Host = ReturnType<typeof runtime>

function h(type: string | ((props: Props) => Child), properties: Props | null, ...children: Child[]): Child {
  const props = properties ?? {}
  if (typeof type === 'function') return type(props)
  return { type, props, children }
}

/** Every editor instance owns its cells. Only the Core snapshot is shared. */
export function runtime(
  redraw: () => void,
  api: {
    request: (cmd: Command) => Promise<Answer>
    onChanged: (cb: (value: { revision: number }) => void) => { dispose(): void }
    board: () => void
    external: (url: string) => Promise<{ opened: boolean }>
    saveAs: (options: { suggestedName: string; mimeType: string; data: string }) => Promise<unknown>
  },
) {
  function atom<T>(initial: T): Atom<T>
  function atom<T>(key: string, initial: T, options: unknown): Atom<T>
  function atom(...args: unknown[]) {
    return { value: args.length === 1 ? args[0] : args[1] }
  }
  const read = <T>(cell: Atom<T>) => cell.value
  function set<T>(cell: Atom<T>, next: T) {
    if (Object.is(cell.value, next)) return
    cell.value = next
    redraw()
  }
  const update = <T>(cell: Atom<T>, fn: (current: T) => T) => set(cell, fn(read(cell)))
  return {
    atom,
    read,
    set,
    update,
    h,
    shell: { openExternal: api.external },
    files: { saveAs: api.saveAs },
    plugin: {
      request(name: string, cmd: Command) {
        if (name === 'sprintkit') return api.request(cmd)
        if (name === 'board' && cmd?.op === 'launch') {
          api.board()
          return Promise.resolve({ message: '' })
        }
        throw Error('该入口仅用于工作台管理')
      },
      on(name: string, cb: (value: { revision: number }) => void) {
        if (name !== 'changed') throw Error('未知面板事件')
        return api.onChanged(cb)
      },
    },
  }
}
