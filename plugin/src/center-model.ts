import type { Args, Catalog } from './domain.ts'
import type { Stage, Layer } from './settings.ts'
import type { Command } from './state.ts'

export const durations = {
  once: '仅本次操作',
  day: '24 小时',
  week: '7 天',
  iteration: '至迭代结束',
  manual: '长期有效，手动撤销',
}
export const levels = { personal: '个人偏好', project: '项目', iteration: '当前迭代', ticket: '需求' }
export type Level = keyof typeof levels
export type Scope = { level: Level; project?: string; iteration?: string; ticket?: string }
export type Choice = { id: string; title: string; parent?: string }
export interface CenterView {
  revision: number
  layers: Layer[]
  scope: Scope
  choices: Record<Level, Choice[]>
  saved: Record<string, Args>
  access?: { mode: string; until: number; ended: boolean; path: string; ready: boolean; issue: boolean }
}
export interface CenterReply {
  view?: CenterView
  revision: number
  data?: unknown
  error?: string
  confirm?: string
  preview?: string
}
export type CenterRequest = { scope?: Scope; command?: Command }
export interface Side {
  id: string
  revision: number
  scope: Scope
  title: string
  hierarchy: string[]
  stage?: Stage
  labels: { id: string; label: string }[]
  catalog: Catalog[]
  duration: string
  customized: boolean
}
export interface Edit {
  id: string
  stage?: string
  action: 'patch' | 'reset' | 'discover' | 'access' | 'close' | 'remove' | 'rules' | 'template' | 'seen'
  fields?: Args
}
export type Relay = { display: Side } | { edit: Edit } | { activate: boolean }
export function scopeArgs(x: Scope): Args {
  const { level, project, iteration, ticket } = x
  if (level === 'personal') return { level }
  if (!project) throw Error('请选择项目')
  if (level === 'project') return { level, project }
  if (!iteration) throw Error('请选择迭代')
  if (level === 'iteration') return { level, project, iteration }
  if (level !== 'ticket' || !ticket) throw Error('请选择需求')
  return { level, project, iteration, ticket }
}
export function patchLayer(layers: Layer[], fields: Args): Layer[] {
  const parent = layers.slice(0, -1)
  const last = layers.at(-1)!
  const values = { ...last.values }
  if ('stages' in fields) for (const key in values) if (key.startsWith('role.')) delete values[key]
  for (const [k, v] of Object.entries(fields)) {
    if (v === null) delete values[k]
    else values[k] = v
  }
  return [...parent, { label: last.label, values }]
}
