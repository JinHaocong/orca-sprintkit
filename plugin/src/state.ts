import type { Args, Detection, Ledger, Receipt, Start, RecordMap, Ticket, ReferenceLink } from './domain.ts'
import { validateGrant, type RoleMode, type RolePermit } from './role-access.ts'
import { validateReleaseChecklist, type ReleaseChecklist } from './release-checklist.ts'
import { allLinks } from './links.ts'
import { ensure, plain, plan, resolve, safe, str, validate, type Layer, type Stage } from './settings.ts'

export interface Project {
  setup?: Setup
  role?: 'frontend' | 'backend' | 'fullstack' | 'shared'
  sourceKey?: string
  mattSetupPending?: boolean
  skillsPath?: string
  id: string
  name: string
  root: string
  enabled: boolean
  kind: string
  parent: string
  rules: string
  tracker: string
  test: string
  start: string
  dependencies: string[]
  contract: string
  branch: string
  serial: boolean
  report: Detection
  config: Args
  mapping: RecordMap
  trusted: boolean
  host: string
  orcaProject: string
  workspace: string
  selector: string
  skills: string[]
}
export interface BotBinding {
  id: string
  status: string
  project?: string
  root?: string
  proof?: string
  name?: string
}
export interface Setup {
  root: string
  status: 'active' | 'skipped' | 'done'
  bot?: BotBinding
  history?: BotBinding[]
  offer?: {
    phase: 'copy' | 'unknown' | 'waiting'
    name: string
    before: string[]
    handoff: string
    fields: RecordMap
    baseline?: RecordMap
    iteration: string
  }
}
export type Brief = {
  version: string
  materials: { id: string; name: string; kind: string; revision: number; fingerprint: string }[]
  rows: {
    id: string
    name: string
    owner: string
    scope: string
    hold: string
    work: string
    materials: Brief['materials']
    inputs: string
    targets: string
  }[]
}
export interface Handoff {
  handoffs?: { session: string; summary: string; receipt: string; at: string; version: string }[]
  sentMaterials?: RecordMap
  handoff?: string
  delivered?: { brief: Brief; session: string; receipt: string; summary: string; at: string }
}
export interface Delegation {
  plan?: string
  kind: 'bot' | 'iteration'
  ref: string
  actor: string
  scope: string
  args: Args
  tickets: string[]
  status: 'waiting' | 'started' | 'done'
  receipt?: string
}
export interface Iteration extends Handoff {
  releaseChecklist?: ReleaseChecklist
  stewardReceipt?: { actor: string; ref: string; message: string; receipt: string }
  roleUntil?: number
  roleMode?: RoleMode
  rolePermits?: RolePermit[]
  rolesEnded?: boolean
  delegation?: Delegation
  layered?: boolean
  removedLinks?: string[]
  period?: { start: string; end: string }
  boardPath?: string
  shared?: { repoId: string; root: string; name: string }
  links?: ReferenceLink[]
  versionPath?: string
  versionProject?: string
  handoff?: string
  managerName?: string
  id: string
  version: string
  project: string
  workspace: string
  selector: string
  manager: string
  config: Args
}
export interface SharedIntent {
  iteration: string
  version: string
  repoId: string
  root: string
  name: string
  before: string[]
  receiptId?: string
  requestId?: string
  invalid?: boolean
}
export interface Assignment {
  lastCheckedAt?: string
  unverifiedSince?: string
  confirmedContract?: string
  parentResults?: { stage: string; result: string }[]
  selection?: Pick<Stage, 'agent' | 'model' | 'effort'>
  scopeProof?: string
  criterion?: string
  ref?: string
  actor?: 'manager' | 'plugin'
  materialKeys?: string[]
  instructions?: string
  managerRequestId?: string
  managerSpecHash?: string
  id: string
  iteration: string
  ticket: string
  project: string
  host: string
  workspace: string
  manager: string
  stage: Stage
  config: Args
  versions: RecordMap
  branch: string
  root: string
  data: string
  environment: string
  receipt: Receipt
  previous: string
  result: string
  at: string
  scope: string
  externalId: string
  source: string
}
/** 总管会话内手工完成的凭证。与宿主派工回执分开保存。 */
export interface ManualStage {
  id: string
  stage: string
  label: string
  at: string
  evidence: string
  basis: string
}
export const calibrationStates = ['未开始', '进行中', '待核对', '已核实完成'] as const
export type CalibrationState = (typeof calibrationStates)[number]
/** 历史进度可以脱离执行会话录入。凭据与派工、手工执行和产品验收分开。 */
export interface StageCalibration {
  id: string
  stage: string
  label: string
  state: CalibrationState
  source: string
  evidence: string
  editor: string
  at: string
  revision: number
  basis: string
}
export interface Management extends Handoff {
  manual?: ManualStage[]
  calibrations?: StageCalibration[]
  progressDigest?: string
  progressReceipt?: string
  executor?: 'manager' | 'plugin'
  question?: string
  handoff?: string
  managerName?: string
  manager: string
  run: string
  config: Args
  targets: RecordMap
  provider?: string
  automation?: string
  pause?: string
}
export interface Snapshot {
  schema: 2
  revision: number
  personal: Args
  projects: Project[]
  iterations: Iteration[]
  selected: string
  current: string
  ledger: Ledger
  management: Record<string, Management>
  assignments: Assignment[]
  saved: Record<string, Args>
  events: { at: string; op: string; target: string; detail: string }[]
  bot: BotBinding
  welcomeSkipped?: boolean
  bridge: boolean
  reminders: RecordMap
  reports: { at: string; iteration: string; kind: string; facts: RecordMap }[]
  pending: {
    key: string
    action: string
    detail: string
    runOnly?: boolean
    job?: Assignment
    shared?: SharedIntent
    material?: { session: string; version: string; iteration: string; ticket?: string }
    delivery?: { session: string; brief: Brief; summary: string }
    order?: {
      revoked?: boolean
      ref: string
      start: Start
      args: Args
      mode: string
      phase: 'waiting' | 'creating' | 'ready' | 'submitted' | 'unknown' | 'refused'
      result?: Receipt
      request?: string
      keep?: 'pending' | 'confirmed' | 'unknown'
    }
    viaManager?: boolean
    requestId?: string
  }[]
  outbox: { id: string; iteration: string; destination: string; facts: RecordMap; receipt?: string }[]
}
export interface Command {
  op: string
  args?: Args
  revision?: number
  confirm?: string
}
export interface Answer {
  state: Snapshot
  data?: unknown
  preview?: string
  confirm?: string
  error?: string
}
export const empty = (): Snapshot => ({
  schema: 2,
  revision: 0,
  personal: {},
  projects: [],
  iterations: [],
  current: '',
  selected: '',
  ledger: { tickets: [], seen: [] },
  management: {},
  assignments: [],
  saved: {},
  events: [],
  bot: { id: '', status: '未绑定' },
  bridge: false,
  reminders: {},
  reports: [],
  pending: [],
  outbox: [],
})
export function find<T extends { id: string }>(rows: T[], id: unknown, label: string): T {
  const item = rows.find((row) => row.id === id)
  ensure(item, '找不到' + label)
  return item
}
export function context(s: Snapshot, args: Args = {}) {
  const t = args.ticket ? find(s.ledger.tickets, args.ticket, '需求') : undefined
  const id = args.personalOnly ? '' : t?.iteration || args.iteration || (!args.project ? s.current : '')
  const i = id ? find(s.iterations, id, '迭代') : undefined
  const p = args.personalOnly ? '' : i?.project || args.project || s.selected
  const project = p ? find(s.projects, p, '项目') : undefined
  if (args.project && i) ensure(args.project === i.project, '项目与迭代不匹配')
  if (args.iteration && t) ensure(args.iteration === t.iteration, '需求与迭代不匹配')
  const layers: Layer[] = [{ label: '个人偏好', values: s.personal }]
  if (project) layers.push({ label: '项目', values: project.config })
  if (i) layers.push({ label: '迭代', values: i.config })
  if (t) layers.push({ label: '需求', values: s.management[t.id].config })
  if (args.once) {
    plain(args.once)
    layers.push({ label: '本次指令', values: args.once })
  }
  return { p: project, i, t, ...resolve(layers) }
}
export function management(s: Snapshot, t: Ticket) {
  return (s.management[t.id] ??= { manager: '', run: '', config: {}, targets: {} })
}
export function validateState(s: Snapshot) {
  safe(s)
  ensure(s.schema === 2 && Number.isSafeInteger(s.revision) && s.revision >= 0, '无法识别存储版本')
  for (const key of [
    'projects',
    'iterations',
    'assignments',
    'events',
    'reports',
    'pending',
    'outbox',
  ] as const)
    ensure(Array.isArray(s[key]), '数据缺少 ' + key)
  for (const k of ['management', 'bot', 'saved', 'ledger', 'reminders'] as const) plain(s[k])
  ensure(Array.isArray(s.ledger.tickets) && Array.isArray(s.ledger.seen), '需求数据损坏')
  validate(s.personal)
  for (const item of Object.values(s.saved)) validate(item)
  for (const rows of [s.projects, s.iterations, s.ledger.tickets, s.assignments]) {
    const ids = new Set(rows.map((item) => str(item.id, '稳定 ID')))
    ensure(ids.size === rows.length, '重复的内部 ID')
  }
  for (const p of s.projects) {
    str(p.root, '项目目录')
    str(p.name, '项目名称')
    validate(p.config)
    if (p.setup) {
      const { root, status, bot, offer } = p.setup
      ensure(root === p.root && ['active', 'skipped', 'done'].includes(status), '引导记录与原项目目录不一致')
      if (bot)
        ensure(
          bot.project === p.id && bot.root === p.root && str(bot.id, 'Bot ID') === bot.id,
          '管家归属不一致',
        )
      if (offer) {
        ensure(
          (offer.iteration === '' ||
            find(s.iterations, offer.iteration, '管家申请所属迭代').project === p.id) &&
            ['copy', 'waiting', 'unknown'].includes(offer.phase) &&
            Array.isArray(offer.before) &&
            offer.before.every((id) => typeof id === 'string'),
          '管家申请归属不一致',
        )
        validate(offer.fields)
      }
    }
  }
  for (const i of s.iterations) {
    const p = find(s.projects, i.project, '所属项目')
    if (i.releaseChecklist !== undefined) {
      validateReleaseChecklist(i.releaseChecklist)
      ensure(
        i.releaseChecklist.revision <= s.revision &&
          i.releaseChecklist.tickets.every((id) =>
            s.ledger.tickets.some((ticket) => ticket.iteration === i.id && ticket.id === id),
          ),
        '提测清单含其他版本的需求或修订',
      )
    }
    if (i.shared) {
      ensure(
        i.shared.repoId === p.orcaProject &&
          i.shared.root === p.root &&
          i.workspace.startsWith(p.orcaProject + '::' + p.root + '::workspace:') &&
          i.selector === 'id:' + i.workspace &&
          !i.versionPath &&
          !i.versionProject &&
          !s.iterations.some((other) => other !== i && other.workspace === i.workspace),
        '共享版本工作区的身份或归属冲突',
      )
    }
    validate(i.config)
  }
  const tokens = new Set<string>()
  for (const i of s.iterations) {
    validateGrant(i)
    const d = i.delegation
    if (!d) continue
    ensure(
      ['bot', 'iteration'].includes(d.kind) &&
        ['waiting', 'started', 'done'].includes(d.status) &&
        /^[a-f0-9]{8}$/.test(d.ref) &&
        !tokens.has(d.ref),
      '交接单身份重复或状态异常',
    )
    tokens.add(d.ref)
    ensure(
      d.tickets.every((id) => s.ledger.tickets.some((t) => t.id === id && t.iteration === i.id)) &&
        new Set(d.tickets).size === d.tickets.length,
      '交接单含其他版本的需求',
    )
    if (d.kind === 'iteration') ensure(!d.actor || d.actor === i.manager, '迭代总管身份变化')
  }
  for (const item of s.pending) {
    if (item.order) {
      const { job, order } = item
      const owner = job && s.management[job.ticket]
      const original = job && s.iterations.find((i) => i.id === job.iteration)
      ensure(
        item.viaManager &&
          job &&
          owner &&
          original &&
          order.start.workspace === original.selector &&
          job.workspace === original.workspace &&
          order.start.manager === job.manager &&
          owner.manager === job.manager &&
          order.ref === job.ref &&
          /^[a-f0-9]{8}$/.test(order.ref) &&
          !tokens.has(order.ref) &&
          order.args.ticket === job.ticket &&
          order.args.stage === job.stage.id &&
          s.ledger.tickets.some((t) => t.iteration === job.iteration && t.id === job.ticket),
        '待核对阶段单的归属或身份不一致',
      )
      tokens.add(order.ref)
    }
    const intent = item.shared
    if (!intent) continue
    const i = find(s.iterations, intent.iteration, '待核对版本')
    const p = find(s.projects, i.project, '待核对项目')
    ensure(
      !i.workspace &&
        !i.selector &&
        item.key === 'shared/' + i.id &&
        i.version === intent.version &&
        p.orcaProject === intent.repoId &&
        p.root === intent.root &&
        Array.isArray(intent.before) &&
        intent.before.every((id) => typeof id === 'string') &&
        new Set(intent.before).size === intent.before.length &&
        s.pending.filter((x) => x.key === item.key).length === 1 &&
        (!intent.receiptId || !intent.before.includes(intent.receiptId)),
      '待核对版本的原始目标已变化',
    )
  }
  for (const t of s.ledger.tickets) {
    find(s.iterations, t.iteration, '所属迭代')
    ensure(s.management[t.id] && Array.isArray(t.criteria), '缺少需求资料')
    validate(s.management[t.id].config)
    const manual = s.management[t.id].manual
    if (manual !== undefined) {
      ensure(
        Array.isArray(manual) &&
          new Set(manual.map((x) => x.id)).size === manual.length &&
          manual.every(
            (x) =>
              [x.id, x.stage, x.label, x.at, x.evidence, x.basis].every(
                (v) => typeof v === 'string' && v.trim(),
              ) && Number.isFinite(Date.parse(x.at)),
          ),
        '手工阶段凭证不完整',
      )
    }
    const calibrations = s.management[t.id].calibrations
    if (calibrations !== undefined) {
      ensure(
        Array.isArray(calibrations) &&
          new Set(calibrations.map((x) => x.id)).size === calibrations.length &&
          calibrations.every(
            (x) =>
              [x.id, x.stage, x.label, x.source, x.evidence, x.editor, x.basis].every(
                (v) => typeof v === 'string' && v.trim(),
              ) &&
              calibrationStates.includes(x.state) &&
              Number.isSafeInteger(x.revision) &&
              x.revision >= 0 &&
              x.revision <= s.revision &&
              Number.isFinite(Date.parse(x.at)),
          ),
        '历史阶段凭证不完整',
      )
    }
  }
  const dispatches = new Set<string>()
  for (const job of s.assignments) {
    const t = find(s.ledger.tickets, job.ticket, '派工所属需求')
    ensure(job.iteration === t.iteration && job.manager === s.management[t.id].manager, '派工归属不一致')
    find(s.projects, job.project, '派工目标仓库')
    const r = job.receipt
    ensure(r && ['unknown', 'running', 'failed', 'done'].includes(r.state), '回执状态无效')
    ensure(
      [r.run, r.task, r.dispatch, r.session].every((id) => typeof id === 'string'),
      '回执标识须为文本',
    )
    ensure(r.state === 'unknown' || (r.run && r.task && r.dispatch), '派工标识缺失')
    ensure(!r.run || s.management[t.id].run === r.run, '需求 Run 不一致')
    if (r.dispatch) {
      ensure(!dispatches.has(r.dispatch), '重复派工标识')
      dispatches.add(r.dispatch)
    }
  }
  context(s)
}

export function targetSettings(
  s: Snapshot,
  p: Project,
  i: Iteration,
  m: Management,
  target: Project,
  once?: unknown,
) {
  return resolve([
    { label: '个人', values: s.personal },
    { label: '聚合', values: p.config },
    { label: '子仓', values: target.config },
    { label: '迭代', values: i.config },
    { label: '需求', values: m.config },
    { label: '本次', values: (once || {}) as Args },
  ]).values
}

// 分工页只提供任务入口。除非明确指定为阶段输入，更新分工链接不影响已登记的实施证据。
function evidenceInputs(inputs: RecordMap, refs: ReferenceLink[], stage: Stage) {
  const omit = new Set(['assignment', 'galaxia', 'yuque'].filter((k) => !stage.inputs.includes(k)))
  for (const ref of refs) if (omit.has(ref.kind)) omit.add('ref.' + ref.id)
  // 兼容旧版手工凭据：链接已撤回时，原版本号里仍保留对应的资料 ID。
  for (const kind of ['assignment', 'galaxia', 'yuque']) {
    const value = inputs[kind]
    if (omit.has(kind) && value?.startsWith('ref:')) omit.add('ref.' + value.slice(4).split('@')[0])
  }
  return Object.fromEntries(Object.entries(inputs).filter(([k]) => !omit.has(k) || stage.inputs.includes(k)))
}

function manualMatches(previous: ManualStage, basis: string, refs: ReferenceLink[], stage: Stage) {
  if (previous.basis === basis) return true
  try {
    const old = JSON.parse(previous.basis)
    // 旧数组中 t.inputs 位于成员和分工明细之后。
    if (!Array.isArray(old) || !old[9]) return false
    old[9] = evidenceInputs(old[9], refs, stage)
    return JSON.stringify(old) === basis
  } catch {
    return false
  }
}

/** 仅比较执行时实际绑定的资料及前置结论，不能把事后补充的可选资料当作历史依赖。 */
function outdated(
  job: Assignment,
  inputs: RecordMap,
  materials: Set<string>,
  parents: NonNullable<Assignment['parentResults']>,
) {
  if (
    job.parentResults &&
    (parents.length !== job.parentResults.length ||
      parents.some(
        (p) => !job.parentResults!.some((old) => old.stage === p.stage && old.result === p.result),
      ))
  )
    return true
  if (job.materialKeys?.some((key) => !materials.has(key))) return true
  const tracked = new Set([...job.stage.inputs, 'prd', 'document', 'contract'])
  if (job.stage.side !== 'backend') tracked.add('design')
  if (['joint', 'verify'].includes(job.stage.id)) tracked.add('code')
  for (const key of tracked) {
    if (!Object.hasOwn(job.versions, key)) continue
    if (!Object.hasOwn(inputs, key) && !job.parentResults && !job.materialKeys) continue
    if (job.versions[key] !== inputs[key]) return true
  }
  return false
}

function calibrationBasis(
  p: Project,
  target: Project,
  i: Iteration,
  t: Ticket,
  stage: Stage,
  refs: ReferenceLink[],
) {
  const work = t.work
    ?.filter(
      (row) =>
        !(stage.side === 'frontend' && row.scope === 'backend') &&
        !(stage.side === 'backend' && row.scope === 'frontend'),
    )
    .map((row) => [row.externalId, row.scope, row.title, row.description ?? ''])
    .sort()
  const keys = new Set([...stage.inputs, 'prd', 'document', 'contract'])
  if (stage.side !== 'backend') keys.add('design')
  if (stage.write || stage.id === 'joint' || stage.id === 'verify') keys.add('code')
  for (const ref of refs) if (keys.has(ref.kind)) keys.add('ref.' + ref.id)
  const inputs = Object.entries(t.inputs).filter(([key]) => keys.has(key)).sort()
  return JSON.stringify([
    [p.id, p.root, i.id, i.version],
    [t.id, t.scope, work],
    [target.id, target.root, target.branch, target.enabled],
    [stage.id, stage.side, stage.enabled, stage.write, [...stage.paths].sort(), [...stage.deps].sort()],
    inputs,
  ])
}

export function pipeline(s: Snapshot, args: Args) {
  const { p, i, t, values } = context(s, args)
  ensure(p && i && t, '请选择需求')
  const m = s.management[t.id]
  const refs = allLinks(i, t)
  const materials = new Set(refs.map((x) => x.id + '@' + x.revision))
  const calibrations = new Map(m.calibrations?.map((entry) => [entry.stage, entry]))
  const rows = plan(values.stages as Stage[], t.scope).map((stage) => {
    const child = s.projects.find((x) => x.id === m.targets[stage.id] && x.id !== p.id)
    const mapped = child
      ? (targetSettings(s, p, i, m, child).stages as Stage[]).find((row) => row.id === stage.id)
      : undefined
    if (mapped?.independent === false) stage.independent = false
    const jobs = s.assignments.filter((j) => j.ticket === t.id && j.stage.id === stage.id)
    const last = jobs.at(-1)
    const missing = stage.inputs.filter((k) => !t.inputs[k])
    const pending = s.pending.some((item) => item.job?.ticket === t.id && item.job.stage.id === stage.id)
    const completed =
      !pending &&
      !last?.unverifiedSince &&
      last?.receipt.state === 'done' &&
      (last.stage.complete !== '需登记证据' || !!last.result)
    return {
      stage,
      last,
      waiting: [] as string[],
      missing,
      jobs,
      completed,
      needsReview: false,
      parentResults: [] as NonNullable<Assignment['parentResults']>,
      manual: undefined as ManualStage | undefined,
      calibration: undefined as StageCalibration | undefined,
      calibrationStale: false,
      calibrationBasis:
        calibrations.has(stage.id) || args.stage === stage.id
          ? calibrationBasis(p, child ?? p, i, t, mapped ? { ...mapped, deps: stage.deps } : stage, refs)
          : '',
      basis: '',
      pending,
    }
  })
  // 编辑器允许调整列表顺序，因此按依赖求值，不能假设前置阶段一定排在列表前面。
  const seen = new Set<string>()
  const visit = (row: (typeof rows)[number]) => {
    const { stage, last, pending } = row
    if (seen.has(stage.id)) return
    seen.add(stage.id)
    const parents = rows.filter((x) => stage.deps.includes(x.stage.id))
    for (const parent of parents) visit(parent)
    row.waiting = parents.filter((x) => !x.completed || x.waiting.length).map((x) => x.stage.id)
    row.parentResults = parents
      .map((x) => ({
        stage: x.stage.id,
        result: x.manual?.id ?? x.last?.id ?? (x.completed ? x.calibration?.id : undefined) ?? '',
      }))
      .sort((a, b) => a.stage.localeCompare(b.stage))
    const calibration = calibrations.get(stage.id)
    // 只补没有该阶段执行凭据的历史，现有回执与手工阶段记录继续按原路径判定。
    if (calibration && !pending && !last && !m.manual?.some((entry) => entry.stage === stage.id)) {
      row.calibrationStale = calibration.basis !== row.calibrationBasis
      if (!row.calibrationStale) {
        row.calibration = calibration
        row.completed = calibration.state === '已核实完成' && !row.waiting.length
        return
      }
    }
    if (stage.independent !== false) {
      if (
        row.completed &&
        last &&
        (parents.some((x) => x.needsReview) || outdated(last, t.inputs, materials, row.parentResults))
      ) {
        row.needsReview = true
        row.completed = false
      }
      return
    }
    const target = find(s.projects, m.targets[stage.id] || p.id, '目标仓库')
    const previous = m.manual?.filter((x) => x.stage === stage.id).at(-1)
    // 只对当前版本、会话、源码范围、输入版本和相同的前置结论生效。旧记录继续保留供回看。
    const effective = target === p ? values : targetSettings(s, p, i, m, target)
    const override = target === p ? undefined : (effective.stages as Stage[]).find((x) => x.id === stage.id)
    row.basis = JSON.stringify([
      i.id,
      i.workspace,
      m.manager,
      t.id,
      t.scope,
      t.title,
      t.owner,
      t.members,
      t.work,
      evidenceInputs(t.inputs, refs, override || stage),
      m.provider,
      target.id,
      target.root,
      target.branch,
      target.enabled,
      override,
      stage,
      effective.workflow,
      last?.id,
      parents.map((x) => x.manual?.id ?? x.last?.id ?? (x.completed ? x.calibration?.id : undefined)),
    ])
    if (
      !pending &&
      !last?.unverifiedSince &&
      (!last || last.receipt.state === 'done') &&
      !row.waiting.length &&
      !row.missing.length &&
      previous &&
      manualMatches(previous, row.basis, refs, override || stage)
    )
      row.manual = previous
    row.completed = !!row.manual
    row.needsReview =
      !row.completed &&
      !!previous &&
      !pending &&
      !last?.unverifiedSince &&
      (!last || last.receipt.state === 'done')
  }
  rows.forEach(visit)
  return rows
}
