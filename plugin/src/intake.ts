import { short } from './words.ts'
import type { Args, Scope, Ticket } from './domain.ts'
import { deliver, missing, namespace } from './delivery.ts'
import { groupingReview } from './handoff.ts'
import { hash } from './store.ts'
import { loadSource } from './sources.ts'
import { management, type Snapshot, type Iteration } from './state.ts'
import { changeLinks, syncInputs } from './links.ts'
import { ensure, plain, safe, scopes, str } from './settings.ts'

interface Group {
  externalId: string
  owner: string
  scope: Scope
  title: string
  members: string[]
  work: NonNullable<Ticket['work']>
  links: Args[]
  titled?: boolean
  alias?: string
}
function scopeOf(value: unknown) {
  const key = str(value, '交付范围')
  ensure(Object.hasOwn(scopes, key), '范围须为 frontend、backend、fullstack、light 或 bug')
  return key as Scope
}
function merge(a: Scope, b: Scope): Scope {
  if (a === b) return a
  ensure(!['bug', 'light'].includes(a) && !['bug', 'light'].includes(b), '轻量或缺陷与实施任务请分开分组')
  return 'fullstack'
}
/** 只在来源提供稳定归组编号时合并。标题、链接和页次都不能用作身份。 */
export function groupTasks(payload: Args, iteration: Iteration) {
  const { pages } = payload
  safe(payload)
  ensure(Array.isArray(pages) && pages.length > 0, '需要完整分页')
  const source = str(payload.source, '来源')
  const owner = payload.owner === undefined ? '' : str(payload.owner, '负责人')
  if (payload.version !== undefined) ensure(payload.version === iteration.version, '来源版本与迭代不匹配')
  const seen = new Map<string, string>(),
    numbers = new Set<number>(),
    groups = new Map<string, Group>()
  let duplicates = 0,
    filtered = 0
  for (const page of pages) {
    plain(page)
    ensure(
      page.totalPages === pages.length &&
        typeof page.page === 'number' &&
        Number.isSafeInteger(page.page) &&
        page.page > 0 &&
        page.page <= pages.length &&
        !numbers.has(page.page) &&
        Array.isArray(page.items),
      '分页缺失、重复或总页数错误',
    )
    numbers.add(page.page)
    for (const item of page.items) {
      plain(item)
      if (
        (item.version !== undefined && item.version !== iteration.version) ||
        (item.iteration !== undefined && item.iteration !== iteration.id)
      ) {
        filtered++
        continue
      }
      const externalId = str(item.externalId, '任务编号')
      const title = str(item.title, '标题')
      const assignee = str(item.owner ?? payload.owner, '负责人')
      const scope = scopeOf(item.scope ?? 'fullstack')
      const group = str(item.requirementId ?? item.groupId ?? externalId, '需求分组编号')
      if (item.separate !== undefined) ensure(typeof item.separate === 'boolean', '独立交付标志无效')
      const key = item.separate ? group + '::' + scope : group
      if (seen.has(externalId)) {
        ensure(seen.get(externalId) === hash(item), '同一任务编号内容冲突')
        duplicates++
        continue
      }
      seen.set(externalId, hash(item))
      const current = groups.get(key)
      if (owner && current) ensure(current.owner === assignee, '按负责人筛选时，请对同组成员分批处理')
      ensure(
        !current?.titled || item.requirementTitle === undefined || item.requirementTitle === current.title,
        '同一分组的需求名不一致',
      )
      const record: Group = current ?? {
        externalId: key,
        title: str(item.requirementTitle ?? title, '需求名'),
        owner: assignee,
        scope,
        members: [],
        work: [],
        links: [],
      }
      if (item.requirementTitle !== undefined) {
        record.titled = true
        record.title = str(item.requirementTitle, '需求名')
      }
      record.scope = merge(record.scope, scope)
      if (item.alias !== undefined) {
        const alias = str(item.alias, '别名')
        ensure(!record.alias || alias === record.alias, '同组别名冲突')
        record.alias = alias
      }
      record.members.push(externalId)
      record.work.push({
        externalId,
        title,
        owner: assignee,
        scope,
        ...(item.description !== undefined ? { description: str(item.description, '任务说明') } : {}),
      })
      record.owner = [...new Set(record.work.map((row) => row.owner))].sort().join('、')
      if (item.links !== undefined) {
        ensure(Array.isArray(item.links), '任务资料应为数组')
        record.links.push(...item.links)
      }
      groups.set(key, record)
    }
  }
  return { source, owner, groups, filtered, duplicates, pages: pages.length }
}

function members(t: Ticket) {
  return [...new Set([...(t.members ?? []), ...(t.work ?? []).map((row) => row.externalId)])]
}

function belongs(t: Ticket, owner: string) {
  return t.owner === owner || t.work?.some((row) => row.owner === owner)
}

function combine(group: Group, previous: Ticket, snapshot: boolean, owner: string) {
  const old = new Map((previous.work ?? []).map((row) => [row.externalId, row]))
  const retained = (previous.work ?? []).filter((row) => !snapshot || (owner && row.owner !== owner))
  const byId = new Map(retained.map((row) => [row.externalId, row]))
  for (const row of group.work)
    byId.set(row.externalId, { ...(!snapshot && old.get(row.externalId)), ...row })
  const work = [...byId.values()]
  // 旧记录有时只保留成员编号。完整快照才能核对范围是否确实缩小。
  const unknown = !snapshot || owner ? (previous.members ?? []).filter((id) => !old.has(id)) : []
  const memberIds = [...new Set([...work.map((row) => row.externalId), ...unknown])]
  const keepPrevious = unknown.some((id) => !byId.has(id))
  const observed = work.reduce((value, row) => merge(value, row.scope), keepPrevious ? previous.scope : group.scope)
  const scope = (!snapshot || owner) &&
    previous.scope === 'fullstack' && ['frontend', 'backend'].includes(observed)
    ? 'fullstack'
    : observed
  const owners = new Set(work.map((row) => row.owner))
  if (keepPrevious) for (const assignee of previous.owner.split('、')) owners.add(assignee)
  return {
    ...group,
    title: group.titled || group.members.includes(group.externalId) ? group.title : previous.title,
    members: memberIds,
    work,
    scope,
    owner: [...owners].sort().join('、'),
  }
}

function review(t: Ticket, label: string) {
  if (!t.blocks[label]) t.changes.push(label)
  t.blocks[label] = 1
}

export async function intake(s: Snapshot, i: Iteration, a: Args) {
  ensure(!(a.tasks && a.file), '选择一种任务输入')
  const inherited = s.ledger.tickets.filter((t) => t.iteration === i.id)
  if (!a.tasks && !a.file) {
    for (const t of inherited) syncInputs(s, i, t)
    return { rows: inherited, detail: '沿用已有 ' + inherited.length + ' 个需求，链接不会生成任务' }
  }
  const file = a.file ? await loadSource(a.file) : undefined
  const data = file?.payload ?? a.tasks
  plain(data)
  ensure(data.snapshot === undefined || typeof data.snapshot === 'boolean', '快照标记须为布尔值')
  const result = groupTasks(data, i)
  const complete = data.snapshot === true && result.filtered === 0
  const source = namespace(result.source)
  const prior = inherited.filter((t) => namespace(t.source) === source)
  const byGroup = new Map(prior.map((t) => [t.externalId, t]))
  const byTask = new Map<string, Ticket[]>()
  for (const t of prior) {
    const ids = members(t)
    for (const id of ids.length ? ids : [t.externalId]) {
      const seen = byTask.get(id) ?? []
      seen.push(t)
      byTask.set(id, seen)
    }
  }
  const groups = new Map<string, Group>()
  const conflicts = new Set<Ticket>()
  let omitted = 0
  for (const group of result.groups.values()) {
    const previous = byGroup.get(group.externalId)
    const existing = new Set(group.members.flatMap((id) => byTask.get(id) ?? []))
    if (
      result.owner &&
      result.owner !== group.owner &&
      ![...existing, ...(previous ? [previous] : [])].some((t) => belongs(t, result.owner))
    ) {
      omitted += group.members.length
      continue
    }
    if ([...existing].some((t) => t !== previous)) {
      // 原任务已属于另一需求，保留现有分组，等待按编号核对。
      for (const t of existing) conflicts.add(t)
      if (previous) conflicts.add(previous)
      continue
    }
    groups.set(group.externalId, previous ? combine(group, previous, complete, result.owner) : group)
  }
  for (const t of conflicts) groups.delete(t.externalId)
  const report = deliver(s.ledger, i.id, 'import', {
    source: result.source,
    snapshot: false,
    version: i.version,
    pages: [{ page: 1, totalPages: 1, items: [...groups.values()] }],
  }) as { ids: string[] }
  const imported = new Set(report.ids)
  const missingIds: string[] = []
  if (complete) {
    for (const t of prior) {
      if (conflicts.has(t) || imported.has(t.id) || (result.owner && !belongs(t, result.owner))) continue
      review(t, missing)
      missingIds.push(t.id)
    }
  }
  for (const t of conflicts) review(t, groupingReview)
  const rows: Ticket[] = []
  for (const t of s.ledger.tickets.filter((t) => t.iteration === i.id)) {
    const m = management(s, t)
    syncInputs(s, i, t)
    if (!imported.has(t.id)) continue
    const group = groups.get(t.externalId)!
    if (t.members && hash(t.members.slice().sort()) !== hash(group.members.slice().sort()))
      t.changes.push('分工范围变化，核对任务清单')
    t.members = group.members
    t.work = group.work
    if (group.links.length) changeLinks(s, i, t, group.links)
    syncInputs(s, i, t)
    if (result.owner && !belongs(t, result.owner)) continue
    if (!m.manager && !Object.keys(m.targets).length) {
      const children = s.projects.filter((p) => p.parent === i.project && p.enabled)
      for (const side of ['frontend', 'backend']) {
        const candidates = children.filter((p) => p.role === side)
        if (candidates.length === 1) m.targets[side] = candidates[0].id
      }
      if (m.targets.backend) m.provider = m.targets.backend
    }
    rows.push(t)
  }
  return {
    rows,
    proof: file?.digest ?? hash(data),
    detail: [
      short(result.source) +
        ' · ' +
        result.pages +
        ' 页，归组 ' +
        rows.length +
        ' 个需求，重复 ' +
        result.duplicates +
        ' 条，过滤 ' +
        (result.filtered + omitted) +
        ' 条。',
      ...rows.map(
        (t) =>
          t.id +
          ' · ' +
          short(t.title) +
          ' · ' +
          short(t.owner) +
          ' · ' +
          (t.members?.length || 1) +
          ' 条分工',
      ),
      missingIds.length ? '来源缺失待核对 ' + missingIds.join('、') : '',
      conflicts.size ? groupingReview + ' ' + [...conflicts].map((t) => t.id).join('、') : '',
    ]
      .filter(Boolean)
      .join('\n'),
  }
}
