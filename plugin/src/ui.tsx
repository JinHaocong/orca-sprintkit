import {
  atom,
  read,
  set,
  update,
  IconButton,
  Collapsible,
  type IconName,
  Input,
  Select,
  Textarea,
  Button,
  plugin,
  Switch,
  type PanelContext,
} from 'orca'
import type { Args, RecordMap } from './domain.ts'
import { empty, context, type Command, type Snapshot } from './state.ts'

export const pages = ['工作台', '项目管理', '迭代管理', '智能体与角色', '工作流编排', '输出模板', '偏好设置']
export const snapshot = atom<Snapshot>(empty()),
  tab = atom('view', '工作台', { persist: 'plugin' })
export const ticketOnly = atom(false)
export const ticket = atom(''),
  draft = atom<RecordMap>({}),
  error = atom(''),
  message = atom(''),
  loading = atom(false)
export const preview = atom<{ command: Command; text: string } | null>(null),
  results = atom<Args>({})
export const value = (k: string, initial = '') => read(draft)[k] ?? initial
export function put(k: string, v: string) {
  update(draft, (d) => (k === 'level' ? { level: v } : { ...d, [k]: v }))
  set(preview, null)
}
export const words = (s: string) =>
  s
    .split(/[,，\n]/)
    .map((x) => x.trim())
    .filter(Boolean)
export const field = (k: string, label: string, initial = '', hint = '', multi = false) =>
  multi ? (
    <Textarea
      label={label}
      value={value(k, initial)}
      placeholder={hint}
      rows={4}
      onChange={(v) => put(k, v)}
    />
  ) : (
    <Input label={label} value={value(k, initial)} placeholder={hint} onChange={(v) => put(k, v)} />
  )
export const toggle = (k: string, label: string, initial = false) => (
  <Switch label={label} checked={value(k, String(initial)) === 'true'} onChange={(v) => put(k, String(v))} />
)
export const opts = (items: RecordMap) => Object.entries(items).map(([value, label]) => ({ value, label }))
export const select = (k: string, label: string, items: RecordMap, initial = Object.keys(items)[0]) => (
  <Select label={label} value={value(k, initial)} options={opts(items)} onChange={(v) => put(k, v)} />
)
export const fail = (e: unknown) => set(error, e instanceof Error ? e.message : '请核对输入')
export function button(text: string, fn: () => unknown, primary = false, disabled = false) {
  return (
    <Button
      variant={primary ? 'solid' : 'ghost'}
      tone={primary ? 'accent' : 'neutral'}
      size="sm"
      disabled={disabled || read(loading)}
      onPress={async () => {
        set(error, '')
        set(message, '')
        try {
          await fn()
        } catch (e) {
          fail(e)
        }
      }}
    >
      {text}
    </Button>
  )
}
export function here() {
  const s = read(snapshot)
  const id = s.ledger.tickets.find((r) => r.id === read(ticket) && r.iteration === s.current)?.id
  return { s, ...context(s, id ? { ticket: id } : {}) }
}
export function navigate(name: string) {
  set(tab, name)
  set(draft, {})
  set(results, {})
  set(preview, null)
  set(error, '')
  set(message, '')
}
export async function request(op: string, args: Args = {}, pending?: Command) {
  const command = pending ?? { op, args, revision: read(snapshot).revision }
  set(loading, true)
  set(error, '')
  set(message, '')
  try {
    const answer = await plugin.request('sprintkit', command, { timeoutMs: 120000 })
    const old = read(snapshot)
    set(snapshot, answer.state)
    if (answer.error) {
      set(preview, null)
      set(error, answer.error)
      return
    }
    if (answer.confirm) {
      set(preview, {
        command: { ...command, confirm: answer.confirm },
        text: answer.preview || '请核对本次操作',
      })
      return
    }
    set(preview, null)
    if (answer.data !== undefined) update(results, (r) => ({ ...r, [op]: answer.data }))
    if (pending) {
      set(draft, {})
      if (old.selected !== answer.state.selected || old.current !== answer.state.current) {
        set(ticket, '')
        set(results, {})
      }
      if (op === 'iteration' || op === 'initialize') set(tab, '迭代管理')
      if (op === 'import' || op === 'file') set(tab, '工作台')
      set(message, typeof answer.data === 'string' ? answer.data : '已保存')
    } else if (op !== 'read') set(message, '已读取，详见下方结果')
  } catch (e) {
    fail(e)
  } finally {
    set(loading, false)
  }
}
export function setup(ctx: PanelContext) {
  ctx.subscriptions.push(
    plugin.on('changed', ({ revision }) => {
      if (revision !== read(snapshot).revision && !read(loading)) {
        const modified = Object.keys(read(draft)).length > 0
        if (modified) {
          set(error, '其他入口已更新。请刷新后对照修改。')
          set(preview, null)
        } else void request('read')
      }
    }),
  )
  void request('read')
}
export function layer() {
  const { p, i, t } = here()
  const choices = {
    personal: '个人偏好',
    ...(p ? { project: '项目 · ' + p.name } : {}),
    ...(i ? { iteration: '迭代 · ' + i.version } : {}),
    ...(t ? { ticket: '需求 · ' + t.title } : {}),
  }
  const level = value('level', p ? 'project' : 'personal')
  const scope =
    level === 'ticket' && t
      ? { ticket: t.id }
      : level === 'iteration' && i
        ? { iteration: i.id }
        : level === 'project' && p
          ? { project: p.id }
          : {}
  const selected = level === 'personal' ? { ...read(snapshot), current: '', selected: '' } : read(snapshot)
  return {
    level,
    scope,
    control: (
      <Collapsible
        title={
          '作用范围 · ' +
          ({ personal: '个人', project: '当前项目', iteration: '当前迭代', ticket: '当前需求' } as RecordMap)[
            level
          ]
        }
      >
        {select('level', '应用范围', choices, p ? 'project' : 'personal')}
      </Collapsible>
    ),
    ...context(selected, scope),
    save: (fields: Args) => request('config', { level, ...scope, fields }),
  }
}

export function icon(icon: IconName, label: string, action: () => unknown, disabled = false) {
  return (
    <IconButton
      label={label}
      icon={icon}
      size="sm"
      variant="ghost"
      disabled={disabled || read(loading)}
      onPress={async () => {
        try {
          await action()
        } catch (e) {
          fail(e)
        }
      }}
    />
  )
}
export function clip(text: string, max = 22) {
  const chars = Array.from(text)
  return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : text
}
export const entry = atom('')
export function jump(name: string, open = '') {
  navigate(name)
  set(entry, open)
}
