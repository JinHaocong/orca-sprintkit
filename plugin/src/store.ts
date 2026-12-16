import { migratedBrief } from './handoff.ts'
import { clearGrant } from './role-access.ts'
import { createHash } from 'node:crypto'
import { empty, validateState, type Snapshot } from './state.ts'
import { ensure, plain, safe, validate } from './settings.ts'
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
  migratedBrief(s)
  return s
}
export function encode(state: Snapshot) {
  validateState(state)
  return { schema: 2, state, checksum: hash(state) }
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
  async restore(key: 'backup' | 'previous') {
    const saved = await this.storage.get(key)
    ensure(saved, '暂无备份')
    const chosen = migrate(saved)
    let prev: Snapshot | undefined
    const current = await this.storage.get('current')
    try {
      prev = migrate(current)
    } catch {
      /* 损坏时只允许显式恢复有效快照 */
    }
    ensure(!prev?.pending.length && !chosen.pending.length, '请先核对待确认的宿主动作')
    if (prev) {
      // 回滚配置不能丢失已经发出的派工、会话和验收证据。
      prev.personal = chosen.personal
      prev.saved = chosen.saved
      for (const group of [prev.projects, prev.iterations])
        for (const item of group) {
          const old = [...chosen.projects, ...chosen.iterations].find((r) => r.id === item.id)
          if (old) item.config = old.config
        }
      for (const [id, entry] of Object.entries(prev.management))
        if (chosen.management[id]) entry.config = chosen.management[id].config
      await this.save(prev, 'restore', key, '恢复配置，保留派工和交付历史')
      return prev
    }
    chosen.revision++
    chosen.bridge = false
    for (const i of chosen.iterations) {
      clearGrant(i)
      delete i.delegation
      i.layered = false
    }
    for (const entry of Object.values(chosen.management)) entry.automation = ''
    await this.storage.set('current', encode(chosen))
    return chosen
  }
  async backup() {
    const s = await this.load()
    await this.storage.set('backup', encode(s))
  }
}
