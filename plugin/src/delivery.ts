import type { AcceptanceCoverage, Args, Evidence, Ledger, RecordMap, Result, Scope, Ticket } from './domain.ts'

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function object(value: unknown): asserts value is Args {
  check(value && typeof value === 'object' && !Array.isArray(value), '需要 JSON 对象')
  const proto = Object.getPrototypeOf(value)
  check(proto === null || proto === Object.prototype, '拒绝继承属性')
  for (const [key, field] of Object.entries(Object.getOwnPropertyDescriptors(value))) {
    check(
      !['constructor', 'prototype', '__proto__'].includes(key) && 'value' in field,
      '拒绝保留字段或访问器',
    )
  }
}

function list(value: unknown): asserts value is unknown[] {
  check(Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype, '需要 JSON 数组')
  for (let i = 0; i < value.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, i)
    check(descriptor && 'value' in descriptor, '拒绝缺项或数组访问器')
  }
}

function text(value: unknown, name: string, max = 16_384): string {
  check(
    typeof value === 'string' &&
      value.trim() &&
      value.length <= max &&
      !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value),
    name + '须为非空文本',
  )
  return value
}

function id(value: unknown, name: string): string {
  const s = text(value, name, 512)
  check(
    s === s.trim() && !/[\t\r\n]/.test(s) && !['__proto__', 'prototype', 'constructor'].includes(s),
    name + '无效',
  )
  return s
}

function scope(value: unknown): Scope {
  check(['frontend', 'backend', 'fullstack', 'light', 'bug'].includes(id(value, '范围')), '未知需求范围')
  return value as Scope
}

// 个人视图和项目看板共享编号空间。独立连接器使用各自的来源名。
export function namespace(source: string): string {
  if (['个人', '看板', 'personal', 'board'].includes(source)) return 'board'
  if (source === '手工') return 'manual'
  if (source === '文档') return 'document'
  if (source === '清单') return 'list'
  return source
}

type Item = Pick<Ticket, 'externalId' | 'title' | 'owner' | 'scope'> & { alias?: string }

function readPages(pages: unknown, iteration: string, version: string) {
  list(pages)
  check(pages.length > 0, '需要完整分页')
  const numbers = new Set<number>()
  const items = new Map<string, Item>()
  let duplicates = 0
  let filtered = 0
  for (const page of pages) {
    object(page)
    const n = page.page
    check(
      page.totalPages === pages.length &&
        typeof n === 'number' &&
        Number.isInteger(n) &&
        n >= 1 &&
        n <= pages.length &&
        !numbers.has(n),
      '分页缺失、重复或总页数不一致',
    )
    numbers.add(n)
    list(page.items)
    for (const raw of page.items) {
      object(raw)
      const item: Item = {
        externalId: id(raw.externalId, '来源编号'),
        title: text(raw.title, '标题', 1024),
        owner: id(raw.owner, '负责人'),
        scope: scope(raw.scope),
      }
      if (raw.alias !== undefined) item.alias = id(raw.alias, '别名')
      const itemVersion = raw.version === undefined ? version : id(raw.version, '版本')
      const itemIteration = raw.iteration === undefined ? iteration : id(raw.iteration, '迭代')
      if (itemVersion !== version || itemIteration !== iteration) {
        filtered++
        continue
      }
      const prev = items.get(item.externalId)
      if (prev) {
        check(JSON.stringify(prev) === JSON.stringify(item), '同一编号在本批数据中存在冲突')
        duplicates++
      } else items.set(item.externalId, item)
    }
  }
  return { items, pagesRead: pages.length, duplicates, filtered }
}

export const missing = '来源未再出现，待核对'
const proposed = '范围待确认 '

function reconcile(t: Ticket, row: Item, source: string, report: ReturnType<typeof importReport>) {
  if (row.alias && (namespace(t.source) !== namespace(source) || t.externalId !== row.externalId)) {
    t.changes.push(`转正式 ${t.source}/${t.externalId} → ${source}/${row.externalId}`)
    if (!t.aliases.includes(t.externalId)) t.aliases.push(t.externalId)
    t.source = source
    t.externalId = row.externalId
    report.promoted++
  }
  if (t.owner !== row.owner) {
    t.changes.push(`改派 ${t.owner} → ${row.owner}`)
    t.owner = row.owner
    report.reassigned++
  }
  if (t.title !== row.title) {
    t.changes.push(`改名 ${t.title} → ${row.title}`)
    t.title = row.title
    report.renamed++
  }
  if (t.blocks[missing]) {
    delete t.blocks[missing]
    t.changes.push('来源重新出现')
  }
  const pending = Object.keys(t.blocks).find((key) => key.startsWith(proposed))
  if (pending && pending !== proposed + row.scope) {
    delete t.blocks[pending]
    t.changes.push('来源已撤回原范围变更')
  }
  if (t.scope !== row.scope) {
    if (!t.blocks[proposed + row.scope]) t.changes.push(`${proposed}${t.scope} → ${row.scope}`)
    t.blocks[proposed + row.scope] = 1
    report.scopeChanges++
  }
}

function importReport(pages: number, duplicates: number, filtered: number) {
  return {
    pages,
    duplicates,
    filtered,
    added: 0,
    reassigned: 0,
    renamed: 0,
    promoted: 0,
    scopeChanges: 0,
    unchanged: 0,
    missing: [] as string[],
    ids: [] as string[],
  }
}

function importTickets(ledger: Ledger, iteration: string, args: Args) {
  const source = id(args.source, '来源')
  const group = namespace(source)
  const owner = args.owner === undefined ? undefined : id(args.owner, '筛选负责人')
  const version = args.version === undefined ? iteration : id(args.version, '筛选版本')
  check(args.snapshot === undefined || typeof args.snapshot === 'boolean', '快照标记须为布尔值')
  // 手工逐条补录、未限定负责人的个人视图不能推断整张看板的缺失项。
  const snapshot =
    args.snapshot ?? (group !== 'manual' && (!!owner || !['个人', 'personal'].includes(source)))
  const { items, pagesRead, duplicates, filtered } = readPages(args.pages, iteration, version)
  const report = importReport(pagesRead, duplicates, filtered)
  const current = ledger.tickets.filter((t) => t.iteration === iteration)
  const byNumber = new Map<string, Ticket>()
  const aliases = new Map<string, Ticket | null>()
  const promoted = new Set<string>()
  for (const t of current) {
    if (namespace(t.source) === group) byNumber.set(t.externalId, t)
    for (const alias of t.aliases) promoted.add(alias)
    for (const key of new Set([t.id, t.externalId, ...t.aliases])) {
      aliases.set(key, aliases.has(key) ? null : t)
    }
  }

  // 先消解整批身份和冲突，避免末页别名错误导致半批写入。
  const plan = new Map<Ticket, Item>()
  const added: Ticket[] = []
  const used = new Set(ledger.tickets.map((t) => t.id))
  let sequence = used.size
  for (const row of items.values()) {
    let t = byNumber.get(row.externalId)
    if (row.alias) {
      const target = aliases.get(row.alias)
      check(target && (!t || t === target), '别名未找到、存在歧义或与正式编号冲突')
      check(
        t === target || (namespace(target.source) === 'manual' && group !== 'manual'),
        '仅手工需求可转正式',
      )
      t = target
    }
    // 来源已改派出去的记录仍需更新。新负责人不匹配的新记录不纳入本轮。
    if (owner && owner !== row.owner && owner !== t?.owner) {
      report.filtered++
      continue
    }
    if (!t && group === 'manual' && promoted.has(row.externalId)) {
      report.duplicates++
      continue
    }
    if (!t) {
      let internal: string
      do {
        internal = 'REQ-' + ++sequence
      } while (used.has(internal))
      used.add(internal)
      t = {
        id: internal,
        iteration,
        source,
        externalId: row.externalId,
        aliases: [],
        title: row.title,
        owner: row.owner,
        scope: row.scope,
        inputs: {},
        criteria: [],
        delivery: {},
        blocks: {},
        changes: ['新增'],
        history: [],
        routes: [],
      }
      added.push(t)
      report.ids.push(t.id)
      continue
    }
    check(!plan.has(t), '同一需求不能绑定多个正式编号')
    plan.set(t, row)
    report.ids.push(t.id)
  }
  report.added = added.length
  for (const [t, row] of plan) {
    const before = t.changes.length
    reconcile(t, row, source, report)
    if (before === t.changes.length) report.unchanged++
  }
  for (const t of snapshot ? current : []) {
    if (namespace(t.source) !== group || (owner && owner !== t.owner) || plan.has(t)) continue
    if (!t.blocks[missing]) t.changes.push(missing)
    t.blocks[missing] = 1
    report.missing.push(t.id)
  }
  for (const t of added) ledger.tickets.push(t)
  return { ...report, source, version, owner: owner ?? '', total: items.size + duplicates + filtered }
}

const results: Result[] = ['Mock', '真实联调', '失败', '部分通过', '阻塞', '未测', '不适用', '已验收']
const criterionBlock = '验收项 '
const coverages: readonly AcceptanceCoverage[] = ['frontend', 'backend', 'fullstack']

function readEvidence(args: Args, ticket: Ticket): Evidence {
  object(args.versions)
  const versions: RecordMap = {}
  for (const key of Object.keys(args.versions).sort()) {
    versions[id(key, '资料名')] = text(args.versions[key], '资料版本')
  }
  const result = args.result as Result
  const environment = text(args.environment, '验收环境')
  const coverage = args.coverage as AcceptanceCoverage | undefined
  if (coverage !== undefined) {
    check(coverages.includes(coverage), '未知验收覆盖范围')
    if (ticket.scope === 'frontend' || ticket.scope === 'backend')
      check(coverage === ticket.scope, '验收覆盖范围与需求分端不一致')
  }
  check(results.includes(result) && !Object.hasOwn(args, 'review'), '验收结果无效或包含内部复核标记')
  if (result === '已验收' || result === '真实联调') {
    check(!/mock|模拟|simulated/i.test(environment), '模拟验证不能记为真实联调或已验收')
  }
  return {
    id: id(args.id, '验收编号'),
    expected: text(args.expected, '预期'),
    actual: text(args.actual, '实际结果'),
    evidence: text(args.evidence, '验收证据'),
    versions,
    baseline: text(args.baseline, '代码基线'),
    environment,
    owner: id(args.owner, '责任人'),
    result,
    review: false,
    ...(coverage === undefined ? {} : { coverage }),
  }
}

function route(t: Ticket, to: 'implement' | 'verify', criterion: string, reason: string) {
  if (!t.routes.some((r) => !r.done && r.to === to && r.criterion === criterion)) {
    t.routes.push({ to, criterion, reason, done: false })
  }
}

function markReview(t: Ticket, item: Evidence, reason: string) {
  if (!item.review) {
    t.history.push({ ...item, versions: { ...item.versions } })
    item.review = true
  }
  if ((t.blocks[criterionBlock + item.id] ?? 0) < 2) route(t, 'verify', item.id, reason)
}

export function reopenAfterWork(t: Ticket, label: string) {
  for (const item of t.criteria)
    if (item.result === '已验收' && !item.review) markReview(t, item, label + ' 已重新执行，请复核交付基线')
}

/** 已经保存的矛盾证据只能复核，不能据此推定之前的失败已修复。 */
export function auditEvidence(t: Ticket) {
  for (const item of t.criteria) {
    if (item.result === '已验收' && !item.review && conflictsWithBaseline(t, item))
      markReview(t, item, '历史验收与代码基线不一致')
  }
}
function conflictsWithBaseline(t: Ticket, item: Evidence) {
  return (
    (!!t.inputs.code && t.inputs.code !== item.baseline) ||
    (!!item.versions.code && item.versions.code !== item.baseline)
  )
}

/** 任务分工仅用于定位和对账。登记或刷新链接不会改变产品依赖。 */
export function linkInput(t: Ticket, key: string, value: string, category = key) {
  if (Object.hasOwn(t.inputs, key) && t.inputs[key] === value) return []
  const reason = `${key} ${Object.hasOwn(t.inputs, key) ? t.inputs[key] : '未关联'} → ${value}`
  t.inputs[key] = value
  t.changes.push(reason)
  if (category === 'contract') {
    delete t.confirmedContract
  }
  if (['galaxia', 'yuque', 'assignment'].includes(category)) return []
  const affected = []
  for (const item of t.criteria) {
    if (
      (Object.hasOwn(item.versions, key) && item.versions[key] !== value) ||
      (key === 'code' && item.baseline !== value)
    ) {
      markReview(t, item, reason)
      affected.push(item.id)
      if (key === 'code') {
        for (const r of t.routes) if (r.criterion === item.id && r.to === 'implement') r.done = true
      }
    }
  }
  return affected
}

function countBlock(t: Ticket, reason: string) {
  const count = (Object.hasOwn(t.blocks, reason) ? t.blocks[reason] : 0) + 1
  t.blocks[reason] = count
  if (count === 1) t.changes.push('阻塞 ' + reason)
  if (count === 2) t.changes.push('连续两轮阻塞，升级决策 ' + reason)
  return { reason, count, escalated: count >= 2 }
}

function accept(t: Ticket, next: Evidence, newRound: boolean, sourceKeys?: ReadonlySet<string>) {
  const index = t.criteria.findIndex((item) => item.id === next.id)
  const prev = t.criteria[index]
  // v2.2.0 表单曾把分工索引也放入依赖。忽略这些键，无需改写历史证据。
  if (sourceKeys) for (const key of sourceKeys) delete next.versions[key]
  const dependencies = new Set([
    ...Object.keys(next.versions),
    ...Object.keys(prev?.versions ?? {}).filter((k) => !sourceKeys?.has(k)),
  ])
  const stale =
    Object.entries(next.versions).some(
      ([key, v]) => !Object.hasOwn(t.inputs, key) && (key.startsWith('ref.') || v.startsWith('ref:')),
    ) ||
    [...dependencies].some(
      (k) =>
        Object.hasOwn(t.inputs, k) && (!Object.hasOwn(next.versions, k) || next.versions[k] !== t.inputs[k]),
    ) ||
    conflictsWithBaseline(t, next)
  // 迟到的旧基线只能补历史，不能覆盖当前结论或消除阻塞。
  if (stale) {
    next.review = true
    if (!t.history.some((item) => JSON.stringify(item) === JSON.stringify(next))) t.history.push(next)
    return { stale: true, criterion: next.id }
  }
  const defect = next.result === '失败' || next.result === '阻塞'
  if (prev && !(newRound && defect) && JSON.stringify(prev) === JSON.stringify(next)) {
    return { duplicate: true, criterion: next.id }
  }
  if (prev) {
    if (!prev.review) t.history.push(prev)
    t.criteria[index] = next
  } else t.criteria.push(next)
  t.changes.push(`验收 ${next.id} · ${next.result} · ${next.baseline}`)

  const reason = criterionBlock + next.id
  if (defect || next.result === '已验收' || next.result === '不适用') {
    for (const r of t.routes) if (r.criterion === next.id) r.done = true
  }
  if (defect) {
    const status = countBlock(t, reason)
    if (!status.escalated && next.result === '失败') {
      route(t, 'implement', next.id, next.actual)
      route(t, 'verify', next.id, '原实现修复后交原验收复测')
    }
    return { ...status, criterion: next.id }
  }
  if (next.result === '已验收' || next.result === '不适用') delete t.blocks[reason]
  return { criterion: next.id, result: next.result }
}

function changeScope(t: Ticket, value: Scope) {
  for (const key of Object.keys(t.blocks)) {
    if (key.startsWith(proposed)) {
      delete t.blocks[key]
      t.changes.push('范围已核对 ' + value)
    }
  }
  if (value === t.scope) return
  const reason = `范围 ${t.scope} → ${value}`
  t.scope = value
  t.changes.push(reason)
  for (const item of t.criteria) markReview(t, item, reason)
}

function update(t: Ticket, op: string, args: Args, sourceKeys?: ReadonlySet<string>): unknown {
  switch (op) {
    case 'link':
      return { affected: linkInput(t, id(args.key, '资料名'), text(args.value, '资料版本')) }
    case 'accept':
      return accept(t, readEvidence(args, t), args.eventId !== undefined, sourceKeys)
    case 'scope':
      changeScope(t, scope(args.scope))
      return { scope: t.scope }
    case 'release': {
      const key = id(args.key, '交付环节')
      check(!['accept', 'accepted', 'progress', '验收', '已验收'].includes(key), '验收结论只能来自证据')
      const value = text(args.value, '交付状态')
      if (t.delivery[key] !== value) {
        t.delivery[key] = value
        t.changes.push(`交付 ${key} · ${value}`)
      }
      return { ...t.delivery }
    }
    case 'block': {
      const reason = id(args.reason, '阻塞原因')
      check(
        reason !== missing && !reason.startsWith(proposed) && !reason.startsWith(criterionBlock),
        '内部阻塞需通过相应流程解除',
      )
      check(args.resolved === undefined || typeof args.resolved === 'boolean', '解除标记须为布尔值')
      if (!args.resolved) return countBlock(t, reason)
      if (Object.hasOwn(t.blocks, reason)) t.changes.push('解除阻塞 ' + reason)
      delete t.blocks[reason]
      return { reason, count: 0, escalated: false }
    }
    default:
      throw new Error('未知交付操作')
  }
}

/** 只修改指定迭代的台账。可选 eventId 用于跨重启重放去重。 */
export function deliver(
  ledger: Ledger,
  iteration: string,
  op: string,
  args: Args,
  sourceKeys?: ReadonlySet<string>,
): unknown {
  id(iteration, '迭代')
  object(args)
  check(args.iteration === undefined || args.iteration === iteration, '迭代不匹配')
  const target = op === 'import' ? id(args.source, '来源') : id(args.ticket, '内部需求编号')
  const event =
    args.eventId === undefined
      ? undefined
      : JSON.stringify([iteration, op, target, id(args.eventId, '事件编号')])
  if (event && ledger.seen.includes(event)) return { duplicate: true }
  let result: unknown
  if (op === 'import') result = importTickets(ledger, iteration, args)
  else {
    const t = ledger.tickets.find((row) => row.iteration === iteration && row.id === target)
    check(t, '当前迭代找不到该需求')
    result = update(t, op, args, sourceKeys)
  }
  if (event) ledger.seen.push(event)
  return result
}

function passed(ticket: Ticket, item: Evidence) {
  return item.result === '已验收' && !item.review && !conflictsWithBaseline(ticket, item)
}

/** 全栈历史记录保留可查，覆盖范围由明确的验收结论提供。 */
export function uncoveredAcceptance(ticket: Ticket): ('frontend' | 'backend')[] {
  if (ticket.scope !== 'fullstack') return []
  const valid = ticket.criteria.filter((item) => passed(ticket, item))
  return (['frontend', 'backend'] as const).filter(
    (side) => !valid.some((item) => item.coverage === side || item.coverage === 'fullstack'),
  )
}

export function progress(ticket: Ticket): string {
  if (
    Object.values(ticket.blocks).some((count) => count > 0) ||
    ticket.criteria.some((item) => item.result === '阻塞' || item.result === '失败')
  )
    return '阻塞'
  if (
    ticket.criteria.some((item) => passed(ticket, item)) &&
    !ticket.pendingMaterials?.length &&
    !uncoveredAcceptance(ticket).length &&
    ticket.criteria.every(
      (item) => (!item.review && item.result === '不适用') || passed(ticket, item),
    )
  )
    return '已验收'
  return ticket.criteria.length ? '进行中' : '未开始'
}

/** 即时从当前证据重算。所有汇总值均为文本，可原样保存作历史报告的事实快照。 */
export function summary(ledger: Ledger, iteration: string): RecordMap {
  id(iteration, '迭代')
  const tickets = ledger.tickets.filter((t) => t.iteration === iteration)
  const counts = { 已验收: 0, 进行中: 0, 阻塞: 0, 未开始: 0 }
  const lines: Record<string, string[]> = {
    tickets: [],
    changes: [],
    risks: [],
    decisions: [],
    delivery: [],
    evidence: [],
    unverified: [],
    next: [],
  }
  for (const t of tickets) {
    const state = progress(t)
    counts[state as keyof typeof counts]++
    const name = `${t.id}（${t.externalId}）`
    lines.tickets.push(`${name} ${t.title} · ${t.owner} · ${state}`)
    if (t.changes.length) lines.changes.push(name + ' ' + t.changes.at(-1))
    for (const [key, value] of Object.entries(t.delivery)) lines.delivery.push(`${name} ${key} · ${value}`)
    for (const [reason, count] of Object.entries(t.blocks)) {
      lines.risks.push(`${name} ${reason}（${count} 轮）`)
      if (count >= 2) lines.decisions.push(`${name} ${reason}，升级决策`)
      else if (reason === missing || reason.startsWith(proposed)) lines.decisions.push(name + ' ' + reason)
    }
    if (!t.criteria.length) lines.unverified.push(name + ' 尚无验收证据')
    else if (t.scope === 'fullstack')
      for (const side of uncoveredAcceptance(t))
        lines.unverified.push(name + ' ' + (side === 'frontend' ? '前端' : '后端') + '正式验收覆盖待确认')
    for (const item of t.criteria) {
      const status = `${name} ${item.id} · ${item.result}${item.review ? '（待复核）' : ''}`
      lines.evidence.push(
        `${status} · ${item.baseline} · ${item.environment} · ${item.owner} · ${item.evidence}`,
      )
      if (item.review || !['已验收', '不适用'].includes(item.result)) lines.unverified.push(status)
    }
    if (state !== '已验收') {
      const route = t.routes.find((r) => !r.done)
      const action = Object.values(t.blocks).some((count) => count >= 2)
        ? '升级决策'
        : route
          ? `${route.criterion} 交原${route.to === 'implement' ? '实现修复' : '验收复核'}`
          : state === '阻塞'
            ? '核对阻塞'
            : '补充验收证据'
      lines.next.push(name + ' ' + action)
    }
  }
  if (!lines.next.length) lines.next.push(tickets.length ? '核对提测和交付记录' : '导入需求')
  return {
    iteration,
    total: String(tickets.length),
    accepted: String(counts.已验收),
    blocked: String(counts.阻塞),
    inProgress: String(counts.进行中),
    pending: String(counts.未开始),
    progress:
      `共 ${tickets.length} 项，` +
      Object.entries(counts)
        .map(([key, count]) => key + ' ' + count)
        .join('，'),
    ...Object.fromEntries(Object.entries(lines).map(([key, rows]) => [key, rows.join('\n') || '无'])),
  }
}
