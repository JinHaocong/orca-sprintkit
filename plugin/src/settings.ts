import type { Args, RecordMap, ReportName, Scope, Template } from './domain.ts'
import { templates, validateTemplate } from './reports.ts'

export const names = {
  bot: '迭代管家',
  workspace: '{version}',
  manager: '{version} 迭代总管',
  frontend: 'f-{version} {title}',
  backend: 'b-{version} {title}',
  fullstack: '{version} {title}',
  worker: '{stage}',
}
export const nameLabels: RecordMap = {
  bot: '初始化管家',
  workspace: '版本工作区',
  manager: '迭代总管',
  frontend: '前端需求',
  backend: '后端需求',
  fullstack: '全栈需求',
  worker: '执行会话',
}
export const scopes: Record<Scope, string> = {
  frontend: '仅前端',
  backend: '仅后端',
  fullstack: '全栈',
  light: '轻量',
  bug: '缺陷',
}
export const reportLabels: Record<ReportName, string> = {
  boundary: '需求边界',
  risk: '风险分析',
  stage: '阶段回报',
  ticket: '需求进度',
  iteration: '迭代汇总',
}
export const stageLabels: RecordMap = {
  label: '角色名称',
  prompt: '职责和提示词',
  agent: 'Agent',
  model: '模型',
  effort: '推理强度',
  paths: '允许写入路径',
  skills: '技能',
  inputs: '必需资料',
  start: '启动条件',
  complete: '完成条件',
  output: '输出',
  deps: '前置阶段',
  retry: '重试上限',
  side: '执行范围',
  enabled: '启用',
  auto: '自动推进',
  independent: '独立 Worker 执行',
  keep: '完成保留',
  reuse: '复用会话',
  write: '可写入',
}
export interface Stage {
  independent?: boolean
  id: string
  label: string
  deps: string[]
  enabled: boolean
  auto: boolean
  keep: boolean
  reuse: boolean
  write: boolean
  prompt: string
  agent: string
  model: string
  effort: string
  side: 'all' | 'frontend' | 'backend' | 'both'
  skills: string[]
  paths: string[]
  inputs: string[]
  start: string
  complete: string
  output: string
  retry: number
}
export function stage(id: string, label: string, deps: string[] = []): Stage {
  return {
    id,
    label,
    deps,
    enabled: true,
    auto: false,
    keep: true,
    reuse: true,
    write: false,
    prompt: '仅处理' + label + '，记录依据、缺口和下一步。',
    agent: '',
    model: '',
    effort: '',
    side: 'all',
    paths: [],
    inputs: [],
    skills: [],
    start: '前置已完成',
    complete: '附可复查证据',
    output: label + '报告',
    retry: 1,
  }
}
const standard: Stage[] = [
  { ...stage('analysis', '需求分析'), prompt: '明确纳入、排除、兼容、待确认与验收条件，缺资料先列假设。' },
  {
    ...stage('risk', '风险分析', ['analysis']),
    prompt: '逐项核对触发条件、影响、证据、解决方案、验证方法和责任方。',
  },
  {
    ...stage('backend', '后端实现', ['risk']),
    side: 'backend',
    write: true,
    paths: ['.'],
    prompt: '由提供方维护唯一契约。先验证边界，再实现并记录测试。',
  },
  {
    ...stage('frontend', '前端实现', ['risk']),
    side: 'frontend',
    write: true,
    paths: ['.'],
    prompt: '按契约实现交互，区分模拟验证与真实结果。',
  },
  {
    ...stage('joint', '双端联调', ['frontend', 'backend']),
    side: 'both',
    inputs: ['contract'],
    prompt: '核对真实接口、错误处理和数据，标记模拟范围。',
  },
  {
    ...stage('verify', '测试验收', ['joint']),
    prompt: '逐编号给出预期、实际、输入修订、基线、环境、证据和责任人。',
  },
]
export const preferences: Record<string, readonly string[]> = {
  roleDuration: ['once', 'day', 'week', 'iteration', 'manual'],
  browser: ['跟随宿主', 'ego lite'],
  taskSource: ['galaxia', 'yuque', 'manual'],
  replyStyle: ['跟随宿主', '中文 · 简洁', '中文 · 详细'],
}
export const defaultFields = {
  roleDuration: 'day',
  autoBoard: false,
  browser: '跟随宿主',
  taskSource: 'galaxia',
  replyStyle: '跟随宿主',
  ...Object.fromEntries(Object.entries(names).map(([k, v]) => ['name.' + k, v])),
  ...Object.fromEntries(Object.entries(templates).map(([k, v]) => ['report.' + k, v])),
  'bot.purpose': '查重、创建或找回迭代入口并交接，不执行需求。',
  'bot.agent': '',
  'bot.model': '',
  'bot.effort': '',
  'bot.dedupe': '稳定 ID 和真实路径',
  'bot.handoff': '交给迭代总管',
  'bot.reuse': '优先复用',
  'bot.autoCreate': true,
  'bot.createRequirements': true,
  'bot.notifyManagers': true,
  stages: standard,
  workflow: 'auto',
  notifications: true,
  daily: false,
  weekly: false,
  hour: 17,
  external: false,
} as Args
export const presets: Record<string, Args> = {
  Standard: { stages: standard, workflow: 'Standard' },
  Lightweight: {
    stages: [
      standard[0],
      { ...stage('implement', '实现', ['analysis']), write: true, paths: ['.'] },
      stage('verify', '测试验收', ['implement']),
    ],
    workflow: 'Standard',
  },
  Fullstack: {
    stages: standard.map((s) =>
      s.side === 'frontend' || s.side === 'backend' ? { ...s, inputs: ['contract'] } : s,
    ),
    workflow: 'Standard',
  },
  'Fullstack + Matt': {
    browser: 'ego lite',
    replyStyle: '中文 · 简洁',
    taskSource: 'galaxia',
    workflow: 'Matt',
    stages: standard.map((s, i) => ({
      ...s,
      skills: [
        ['grill-with-docs', 'domain-modeling', 'to-spec', 'to-tickets'],
        ['code-review'],
        ['implement', 'tdd'],
        ['implement', 'tdd'],
        ['integration-acceptance'],
        ['integration-acceptance'],
      ][i],
    })),
  },
}
export type Layer = { label: string; values: Args }
export function ensure(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}
export function str(value: unknown, label: string): string {
  ensure(typeof value === 'string' && value.trim() && !value.includes('\0'), label + '不能为空且须为文本')
  return value.trim()
}
export function plain(input: unknown): asserts input is Args {
  ensure(input && typeof input === 'object' && !Array.isArray(input), '应为 JSON 对象')
}
export function safe(input: unknown, depth = 0): void {
  ensure(depth < 32, '数据嵌套过深')
  if (input && typeof input === 'object')
    for (const [k, v] of Object.entries(input)) {
      ensure(!['__proto__', 'prototype', 'constructor'].includes(k), '拒绝保留字段')
      safe(v, depth + 1)
    }
}
export function formatName(value: string, vars: RecordMap): string {
  const result = value.replace(/\{(version|title|stage|id)\}/g, (_, key) => vars[key] ?? '')
  ensure(!/[{}\n\r]/.test(result) && result.trim().length > 0, '命名变量仅支持 version、title、stage、id')
  return result.trim()
}
export function graph(stages: Stage[]): void {
  ensure(Array.isArray(stages) && stages.length > 0 && stages.length <= 50, '需要 1 至 50 个阶段')
  const ids = new Map(stages.map((s) => [s.id, s]))
  const visited = new Set<string>()
  ensure(ids.size === stages.length, '阶段 ID 重复')
  const visit = (s: Stage, stack: string[]) => {
    if (visited.has(s.id)) return
    ensure(!stack.includes(s.id), '循环依赖 ' + stack.concat(s.id).join(' → '))
    for (const id of s.deps) {
      const p = ids.get(id)
      ensure(p, '悬空引用 ' + id)
      ensure(!s.enabled || p.enabled, '前置阶段已停用 ' + id)
      visit(p, [...stack, s.id])
    }
    visited.add(s.id)
  }
  for (const s of stages) {
    ensure(/^[a-zA-Z][\w-]{0,47}$/.test(str(s.id, '阶段 ID')), '阶段 ID 须为字母开头的英文标识')
    ensure(s.independent === undefined || typeof s.independent === 'boolean', '无效的阶段执行模式')
    for (const [key, v] of Object.entries(stage('a', 'a'))) {
      const field = s[key as keyof Stage]
      ensure(
        Array.isArray(v)
          ? Array.isArray(field) && field.every((x) => typeof x === 'string' && x.trim())
          : typeof field === typeof v,
        '阶段字段错误 ' + key,
      )
    }
    ensure(
      Object.keys(s).every((k) => k === 'independent' || Object.hasOwn(stage('a', 'a'), k)),
      '未知阶段字段',
    )
    str(s.label, '名称')
    str(s.prompt, '角色职责')
    ensure(!s.effort || s.model, '推理强度需要指定模型')
    ensure(['frontend', 'backend', 'both', 'all'].includes(s.side), '执行范围错误')
    ensure(Number.isInteger(s.retry) && s.retry >= 0 && s.retry <= 10, '重试范围 0 至 10')
    ensure(!s.write || s.paths.length, '请指定允许写入路径')
    ensure(
      s.paths.every((p) => !/(^\/|:|\\|(^|\/)\.\.(\/|$)|[*?\[\]])/.test(p)),
      '路径须为仓内相对路径，不能使用通配符',
    )
  }
  for (const s of stages) visit(s, [])
}
export function validate(fields: Args) {
  plain(fields)
  safe(fields)
  for (const [key, value] of Object.entries(fields)) {
    if (key === 'stageOrder' || key === 'inheritedStages') {
      ensure(
        Array.isArray(value) &&
          value.length <= 50 &&
          new Set(value).size === value.length &&
          value.every((id) => typeof id === 'string' && /^[a-zA-Z][\w-]{0,47}$/.test(id)),
        '阶段顺序或继承标识无效',
      )
      if (key === 'inheritedStages')
        ensure(
          Array.isArray(fields.stages) &&
            value.every((id) => (fields.stages as Stage[]).some((x) => x.id === id)),
          '继承的阶段不在本层阶段列表内',
        )
      continue
    }
    if (/^role\.[a-zA-Z][\w-]*\.[a-zA-Z]+$/.test(key)) {
      const k = key.split('.')[2]
      ensure(Object.hasOwn(stageLabels, k), '未知角色字段 ' + key)
      continue
    }
    ensure(Object.hasOwn(defaultFields, key), '未知配置 ' + key)
    if (key === 'stages') graph(value as Stage[])
    else if (key.startsWith('report.')) validateTemplate(value as Template)
    else {
      ensure(typeof value === typeof defaultFields[key], '配置类型错误 ' + key)
      if (Object.hasOwn(preferences, key))
        ensure(preferences[key].includes(String(value)), '不支持的偏好值 ' + key)
      if (key.startsWith('name.'))
        formatName(str(value, key), { version: 'R12', title: '搜索', stage: '实现', id: 'S01' })
      if (key === 'hour')
        ensure(Number.isInteger(value) && Number(value) >= 0 && Number(value) < 24, '小时范围 0 至 23')
      if (key === 'workflow')
        ensure(['auto', 'Matt', 'Standard', 'Superpowers', 'custom'].includes(String(value)), '未知工作流')
    }
  }
}
export class MissingStage extends Error {
  id: string
  constructor(id: string) {
    super('阶段不存在，请先恢复角色覆盖 ' + id)
    this.id = id
  }
}

/** 排序只改变稳定 ID 的顺序。既有快照继续有效，显式恢复的阶段在每次解析时从上级读取。 */
export function clearStageFields(fields: Args) {
  for (const k of Object.keys(fields))
    if (k.startsWith('role.') || k === 'stageOrder' || k === 'inheritedStages') delete fields[k]
}
export function applyLayer(base: Args, patch: Args) {
  const local = { ...base }
  if (Object.hasOwn(patch, 'stages')) clearStageFields(local)
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete local[k]
    else local[k] = v
  }
  return local
}
export function resetStage(local: Args, id: string) {
  const patch: Args = Object.fromEntries(Object.keys(stageLabels).map((k) => ['role.' + id + '.' + k, null]))
  if (local.stages) patch.inheritedStages = [...new Set([...((local.inheritedStages as string[]) || []), id])]
  return patch
}
export function resolve(layers: Layer[]) {
  const values: Args = {},
    sources: RecordMap = {}
  for (const layer of [{ label: '内置默认', values: defaultFields }, ...layers]) {
    validate(layer.values)
    for (const [key, v] of Object.entries(layer.values)) {
      if (key.startsWith('role.') || key === 'stageOrder' || key === 'inheritedStages') continue
      sources[key] = layer.label
      if (key === 'stages') {
        const inherited = new Set(layer.values.inheritedStages as string[] | undefined)
        const parent = values.stages as Stage[] | undefined
        for (const k of Object.keys(sources))
          if (k.startsWith('role.') && !inherited.has(k.split('.')[1])) delete sources[k]
        values.stages = (v as Stage[]).map((row) => {
          if (inherited.has(row.id)) {
            const from = parent?.find((x) => x.id === row.id)
            if (!from) throw new MissingStage(row.id)
            return from
          }
          for (const k of Object.keys(stageLabels)) sources['role.' + row.id + '.' + k] = layer.label
          return row
        })
      } else values[key] = v
    }
    for (const [key, v] of Object.entries(layer.values)) {
      if (!key.startsWith('role.')) continue
      const [, id, k] = key.split('.')
      const stages = values.stages as Stage[]
      if (!stages.some((x) => x.id === id)) throw new MissingStage(id)
      values.stages = stages.map((x) => (x.id === id ? { ...x, [k]: v } : x))
      sources[key] = layer.label
    }
    if (layer.values.stageOrder) {
      const order = layer.values.stageOrder as string[]
      const positions = new Map(order.map((id, index) => [id, index]))
      // 上级移除的 ID 不再生效；新阶段按上级定义的顺序追加，绝不通过排序创建或删除阶段。
      values.stages = [...(values.stages as Stage[])].sort(
        (a, b) => (positions.get(a.id) ?? order.length) - (positions.get(b.id) ?? order.length),
      )
    }
  }
  graph(values.stages as Stage[])
  return { values, sources }
}
/** 裁剪后让依赖穿透被跳过的节点，保证单端验收仍要等待对应实现。 */
export function plan(stages: Stage[], scope: Scope) {
  graph(stages)
  const selected = stages.filter(
    (s) =>
      s.enabled &&
      (s.side === 'all' ||
        s.side === scope ||
        scope === 'fullstack' ||
        (['light', 'bug'].includes(scope) && s.side === 'frontend')) &&
      !(scope === 'light' && s.id === 'risk'),
  )
  const cache = new Map<string, string[]>()
  const deps = (id: string): string[] => {
    if (selected.some((s) => s.id === id)) return [id]
    if (!cache.has(id)) cache.set(id, [...new Set(stages.find((s) => s.id === id)!.deps.flatMap(deps))])
    return cache.get(id)!
  }
  const cropped = selected.map((s) => ({ ...s, deps: Array.from(new Set(s.deps.flatMap(deps))) }))
  const ancestors = new Map<string, Set<string>>()
  const above = (id: string): Set<string> => {
    if (!ancestors.has(id))
      ancestors.set(id, new Set(cropped.find((x) => x.id === id)!.deps.flatMap((k) => [k, ...above(k)])))
    return ancestors.get(id)!
  }
  return cropped.map((s) => {
    const generic = (scope === 'light' || scope === 'bug') && s.id === 'frontend' && s.label === '前端实现'
    const label = generic ? (scope === 'bug' ? '缺陷修复' : '轻量实现') : s.label
    const prompt =
      generic && s.prompt === standard[3].prompt
        ? '按当前需求的目标仓库复现并实现最小改动，保留回归证据。'
        : s.prompt
    return { ...s, label, prompt, deps: s.deps.filter((id) => !s.deps.some((k) => above(k).has(id))) }
  })
}

/** 原文保留在需求台账，聊天标签只取简短标题。 */
export function shortTitle(title: string) {
  const first = title.split(/[。！？\r\n]/, 1)[0].trim() || title.trim()
  const chars = Array.from(first)
  return chars.length > 28 ? chars.slice(0, 27).join('') + '…' : first
}
