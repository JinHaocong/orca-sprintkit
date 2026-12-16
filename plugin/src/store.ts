import { migratedBrief } from './handoff.ts'
import { auditEvidence } from './delivery.ts'
import { short } from './words.ts'
import type { Args } from './domain.ts'
import { clearGrant } from './role-access.ts'
import { createHash } from 'node:crypto'
import { empty, context, find, targetSettings, validateState, type Snapshot } from './state.ts'
import { ensure, MissingStage, plan, plain, safe, validate, type Stage } from './settings.ts'
import { registrationId } from './identity.ts'
export const hash = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex')
export interface Store {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<unknown>
}
export function migrate(raw: unknown): Snapshot {
  if (raw == null) return empty()
  plain(raw)
  safe(raw)
  if (raw.schema === 1) {
    // v1 文档用户可先导入个人偏好 JSON。路径与会话均需重新确认。
    validate(raw.preferences as Record<string, unknown>)
    return { ...empty(), personal: raw.preferences as Record<string, unknown> }
  }
  ensure(raw.schema === 2 && raw.state && raw.checksum === hash(raw.state), '存储校验失败，请恢复备份')
  const s = structuredClone(raw.state) as Snapshot
  // RC5 仅保存全局 Bot。只有一个项目时，先固定原归属，之后添加的项目不会继承它。
  if (s.projects?.length === 1 && !s.bot?.project && (s.bot?.id || s.bot?.status === '待确认')) {
    s.bot.project = s.projects[0].id
    s.bot.root = s.projects[0].root
  }
  if (Array.isArray(s.projects)) for (const p of s.projects) p.orcaProject = registrationId(p.orcaProject)
  if (Array.isArray(s.iterations))
    for (const i of s.iterations) {
      if (i.versionProject) i.versionProject = registrationId(i.versionProject)
    }
  // 早期 RC3 占位只有迭代 ID。先验证旧校验和，再从同一快照还原版本，不采信当前选择。
  if (Array.isArray(s.pending) && Array.isArray(s.iterations)) {
    for (const { shared } of s.pending) {
      if (!shared || shared.version !== undefined) continue
      const original = s.iterations.find((i) => i.id === shared.iteration)
      ensure(original?.version, '原始版本缺失，请恢复备份')
      shared.version = original.version
    }
  }
  validateState(s)
  for (const ticket of s.ledger.tickets) auditEvidence(ticket)
  migratedBrief(s)
  return s
}
export function encode(state: Snapshot) {
  validateState(state)
  return { schema: 2, state, checksum: hash(state) }
}
/** 配置变更可能让下级某项覆盖找不到原阶段，指出要切换的范围。 */
function checkScope(s: Snapshot, args: Args, scope: string, running?: { id: string; reason: string }) {
  try {
    return context(s, args)
  } catch (error) {
    if (!(error instanceof MissingStage)) throw error
    if (running?.id === error.id) throw Error(running.reason)
    throw Error(
      scope + ' 仍单独配置了阶段「' + short(error.id) + '」。请先在该范围选中此阶段，点「恢复继承」并保存。',
    )
  }
}

/** 只保护原来仍可见的派工。按稳定阶段 ID 和需求实际继承链比较，旧版本的缺项不阻断其他修改。 */
function protectWorkflows(before: Snapshot, after: Snapshot, layer?: Args) {
  const jobs = before.assignments.filter(
    (j) => !!j.unverifiedSince || j.receipt.state === 'running' || j.receipt.state === 'unknown',
  )
  for (const item of before.pending) if (item.job) jobs.push(item.job)
  for (const job of jobs) {
    if (!before.ledger.tickets.some((row) => row.id === job.ticket && row.iteration === job.iteration))
      continue
    const { p, i, t, values } = context(before, { ticket: job.ticket })
    if (!p || !i || !t) continue
    const m = before.management[t.id]
    const child = before.projects.find((row) => row.id === job.project && row !== p)
    if (layer && ![before.personal, p.config, i.config, m.config, child?.config].includes(layer)) continue
    const message =
      '阶段「' +
      short(job.stage.label) +
      '」仍在执行或待核对，请先核对「' +
      short(t.title) +
      '」的派工回执再修改流程'
    const updated = checkScope(after, { ticket: t.id }, '需求「' + short(t.title) + '」', {
      id: job.stage.id,
      reason: message,
    })
    const visible = (fields: Args, scope: typeof t.scope) =>
      plan(fields.stages as Stage[], scope).some((row) => row.id === job.stage.id)
    ensure(!visible(values, t.scope) || visible(updated.values, updated.t!.scope), message)
    // 派往子仓的 Worker 还要保留实际目标仓库上的角色。调度时由主流程裁剪范围。
    if (child) {
      const enabled = (fields: Args) =>
        (fields.stages as Stage[]).some((row) => row.id === job.stage.id && row.enabled)
      if (enabled(targetSettings(before, p, i, m, child))) {
        const target = find(after.projects, child.id, '派工目标仓库')
        ensure(
          enabled(targetSettings(after, updated.p!, updated.i!, after.management[t.id], target)),
          message,
        )
      }
    }
  }
}

/** 正常保存和备份恢复使用同一套验证。恢复时还要检查备份之后新建的需求与实际子仓。 */
export function checkConfiguration(before: Snapshot | undefined, next: Snapshot, layer?: Args) {
  if (before) protectWorkflows(before, next, layer)
  checkScope(next, { personalOnly: true }, '个人偏好')
  for (const project of next.projects)
    checkScope(next, { project: project.id }, '项目「' + short(project.name) + '」')
  for (const iteration of next.iterations)
    checkScope(next, { iteration: iteration.id }, '迭代「' + short(iteration.version) + '」')
  for (const ticket of next.ledger.tickets) {
    const label = '需求「' + short(ticket.title) + '」'
    const { p, i } = checkScope(next, { ticket: ticket.id }, label)
    const m = next.management[ticket.id]
    for (const id of new Set(Object.values(m.targets))) {
      const target = find(next.projects, id, '目标仓库')
      if (target === p) continue
      try {
        targetSettings(next, p!, i!, m, target)
      } catch (error) {
        throw Error(label + ' · 子仓「' + short(target.name) + '」' + (error as Error).message)
      }
    }
  }
}

export class Repository {
  private storage: Store
  constructor(storage: Store) {
    this.storage = storage
  }
  async load(key = 'current') {
    return migrate(await this.storage.get(key))
  }
  async save(s: Snapshot, op: string, target: string, detail: string) {
    const prev = await this.storage.get('current')
    ensure(migrate(prev).revision === s.revision, '修订冲突，请刷新并比对变更')
    // Orca 存储仅接受 JSON，省略未绑定 Run 等可选字段。
    const next = JSON.parse(JSON.stringify(s)) as Snapshot
    next.events.push({ at: new Date().toISOString(), op, target, detail })
    next.revision++
    const data = encode(next)
    if (prev != null) await this.storage.set('previous', prev)
    await this.storage.set('current', data)
    s.events = next.events
    s.revision = next.revision
  }
  private async recovery(key: 'backup' | 'previous') {
    const saved = await this.storage.get(key)
    ensure(saved, '暂无备份')
    const chosen = migrate(saved)
    let prev: Snapshot | undefined
    const current = await this.storage.get('current')
    try {
      if (current != null) prev = migrate(current)
    } catch {
      /* 损坏时只允许显式恢复有效快照 */
    }
    ensure(!prev?.pending.length && !chosen.pending.length, '请先核对待确认的宿主动作')
    const proof = hash([key, saved, current])
    if (prev) {
      // 回滚配置不能丢失已经发出的派工、会话和验收证据。
      const next = structuredClone(prev)
      next.personal = chosen.personal
      next.saved = chosen.saved
      for (const key of ['projects', 'iterations'] as const) {
        const savedFields = new Map(chosen[key].map((row) => [row.id, row.config]))
        for (const item of next[key]) item.config = savedFields.get(item.id) ?? item.config
      }
      for (const [id, entry] of Object.entries(next.management))
        if (chosen.management[id]) entry.config = chosen.management[id].config
      checkConfiguration(prev, next)
      validateState(next)
      return { proof, next, configOnly: true }
    }
    chosen.revision++
    chosen.bridge = false
    for (const i of chosen.iterations) {
      clearGrant(i)
      delete i.delegation
      i.layered = false
    }
    for (const entry of Object.values(chosen.management)) entry.automation = ''
    checkConfiguration(chosen, chosen)
    validateState(chosen)
    return { proof, next: chosen, configOnly: false }
  }
  async previewRestore(key: 'backup' | 'previous') {
    return (await this.recovery(key)).proof
  }
  async restore(key: 'backup' | 'previous', expected?: string) {
    const { proof, next, configOnly } = await this.recovery(key)
    ensure(expected === undefined || proof === expected, '备份或当前记录已变化，请重新预览')
    if (configOnly) await this.save(next, 'restore', key, '恢复配置，保留派工和交付历史')
    else await this.storage.set('current', encode(next))
    return next
  }
  async backup() {
    const s = await this.load()
    await this.storage.set('backup', encode(s))
  }
}
