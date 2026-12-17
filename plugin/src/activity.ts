import { clean, fieldsText, eventLabel } from './words.ts'
import { scopes } from './settings.ts'
import { progress, uncoveredAcceptance } from './delivery.ts'
import type { RecordMap, Ticket } from './domain.ts'
import { context, pipeline, type Snapshot } from './state.ts'
/** 最后一条需求尚未通过时，不能因界面取整得到 100%。 */
export function acceptancePercent(accepted: number, total: number) {
  if (total === 0) return 0
  return accepted === total ? 100 : Math.min(99.9, (accepted * 100) / total)
}
function awaitingOrder(item: Snapshot['pending'][number]) {
  return !item.order?.revoked && (item.order?.phase === 'waiting' || item.order?.phase === 'ready')
}

function label(t: Ticket) {
  return /^[a-zA-Z0-9_.-]{1,14}$/.test(t.externalId) ? t.externalId : t.id
}
function eventName(e: Snapshot['events'][number], tickets: Ticket[]) {
  const t = tickets.find((x) => x.id === e.target)
  return (t ? label(t) + ' ' : '') + eventLabel(e.op)
}
/** 历史完成可计入进度，调度仍使用 pipeline 的依赖判定。 */
export function completedForProgress(row: ReturnType<typeof pipeline>[number]) {
  return row.completed || row.calibration?.state === '已核实完成'
}
/** 每个入口共用同一阶段描述，未确认状态不展示为运行中。 */
export function stageStatus(s: Snapshot, t: Ticket, row: ReturnType<typeof pipeline>[number]) {
  const pending = s.pending.find((r) => r.job?.ticket === t.id && r.job.stage.id === row.stage.id)
  if (pending?.order?.revoked) return '待核对'
  if (pending)
    return pending.order?.phase === 'waiting'
      ? '待领取'
      : pending.order?.phase === 'ready'
        ? '待派发'
        : '待核对'
  if (row.last?.unverifiedSince || row.last?.receipt.state === 'unknown') return '待核对'
  if (row.needsReview) return '待复核'
  if (row.completed && !row.calibration) return row.manual ? '已手工登记' : '已完成'
  if (row.last?.receipt.state === 'running') return '进行中'
  if (row.last?.receipt.state === 'failed') return '执行失败'
  if (row.calibration?.state === '已核实完成')
    return row.completed ? '历史已核实完成' : '历史已核实完成 · 前置待核对'
  if (row.calibration) return '历史' + row.calibration.state
  if (row.calibrationStale) return '历史记录待复核'
  if (row.stage.independent === false) return '待手工登记'
  return row.last?.receipt.state === 'done' ? '待补证据' : '待开始'
}
type Lane = '未开始' | '进行中' | '阻塞' | '已验收'

/** 需求只占一列。保留并行中的执行和全部异常，验收只计算当前有效证据。 */
export function ticketProgress(s: Snapshot, t: Ticket) {
  const rows = pipeline(s, { ticket: t.id })
  const m = s.management[t.id]
  const orders = s.pending.filter((x) => x.job?.ticket === t.id)
  const queued = orders.find(awaitingOrder)
  const uncertain = orders.find((x) => !awaitingOrder(x))
  const active = rows.filter((x) => x.last?.receipt.state === 'running' && !x.last.unverifiedSince)
  const failed = rows.filter((x) => x.last?.receipt.state === 'failed' && !x.pending)
  const unknown = rows.filter((x) => x.last?.receipt.state === 'unknown' || x.last?.unverifiedSince)
  const stale = rows.filter((x) => x.needsReview)
  const historical =
    rows.find((x) => x.calibration?.state === '进行中') ??
    rows.find((x) => x.calibration?.state === '待核对' || x.calibrationStale)
  // 返工中下游旧结果会失效，只有可以着手的复核才抢占当前动作。
  const review = stale.find((x) => !x.waiting.length) ?? (!active.length && !queued ? stale[0] : undefined)
  const blocks = Object.keys(t.blocks).filter((k) => t.blocks[k] > 0)
  const decision = blocks.find((k) => t.blocks[k] >= 2)
  const risk = new Set(blocks)
  const pending = t.routes.find((r) => !r.done)
  const issue = t.criteria.find((x) => x.result === '失败' || x.result === '阻塞')
  if (issue && !blocks.length) risk.add(issue.id + ' · ' + issue.result)
  for (const x of failed) risk.add(x.stage.label + '失败')
  for (const x of unknown) risk.add(x.stage.label + '回执待核对')
  if (uncertain) risk.add(uncertain.job!.stage.label + '派工待核对')
  for (const x of stale) risk.add(x.stage.label + '待复核')
  if (t.pendingMaterials?.length) risk.add('新资料影响待确认')
  if (m.pause) risk.add(m.pause)
  const prompt = uncertain
    ? '核对原阶段委托'
    : unknown.length
      ? '核对 ' + unknown[0].stage.label + ' 回执'
      : failed.length
        ? failed[0].stage.label + '失败，请核对原因和重试条件'
        : t.pendingMaterials?.length
          ? '核对新增资料的影响'
          : review
            ? '复核 ' + review.stage.label
            : ''
  const question = m.question || decision || prompt || m.pause || ''
  const ready = rows.find(
    (x) => !x.completed && !x.waiting.length && !x.last && !x.pending && !x.missing.length,
  )
  const todo = rows.find((x) => !x.completed && !x.waiting.length) ?? rows.find((x) => !x.completed)
  const current =
    uncertain?.job?.stage.id ||
    unknown[0]?.stage.id ||
    failed[0]?.stage.id ||
    active[0]?.stage.id ||
    queued?.job?.stage.id ||
    review?.stage.id ||
    historical?.stage.id ||
    todo?.stage.id ||
    rows.at(-1)?.stage.id ||
    ''
  const conclusion = progress(t)
  const result = (state: Lane, step: string, next: string) => ({
    state,
    step,
    next,
    question,
    current,
    risks: [...risk],
    rows,
  })
  const route = pending
    ? (pending.to === 'implement' ? '回原实现修复 ' : '原验收复测 ') + pending.criterion
    : ''
  if (conclusion === '阻塞' || prompt) {
    const problem = blocks[0] || (issue && issue.id + ' · ' + issue.result) || [...risk][0] || '待核对阻塞'
    const step =
      active.some((x) => x.last?.criterion) && issue
        ? '返工中 · ' + problem
        : active.length
          ? '部分阻塞 · ' + problem
          : problem
    return result('阻塞', step, decision ? '连续阻塞，需用户决定' : prompt || route || problem)
  }
  if (queued)
    return result(
      '进行中',
      queued.order?.phase === 'ready'
        ? '待派发 · ' + queued.job!.stage.label
        : '待领取 · ' + queued.job!.stage.label,
      queued.order?.phase === 'waiting' ? '等待需求总管领取' : '核对原阶段委托',
    )
  if (active.length) {
    const working = active.map((x) => x.stage.label).join('、')
    const rework =
      conclusion === '已验收' ||
      active.some((x) => x.stage.write && t.criteria.some((c) => c.review)) ||
      active.some((x) => x.jobs.length > 1 || x.last?.criterion)
    return result(
      '进行中',
      (rework ? '返工中 · ' : '') + working,
      ready ? '启动' + ready.stage.label : '等待执行回执',
    )
  }
  if (conclusion === '已验收') return result('已验收', '已验收', '已验收，核对提测和部署')
  if (pending || t.criteria.some((c) => c.review)) return result('进行中', '待复验', route || '复核验收依据')
  if (historical)
    return result(
      '进行中',
      historical.stage.label + ' · ' + stageStatus(s, t, historical),
      '核对' + historical.stage.label + '的现有进度和依据',
    )
  const launched =
    s.assignments.some((j) => j.ticket === t.id) ||
    rows.some((x) => x.manual || x.calibration?.state === '已核实完成')
  const lane = launched || conclusion === '进行中' ? '进行中' : '未开始'
  // 补录的验证可能只覆盖部分交付范围，须核对对应的执行阶段。
  if (!launched && todo && t.criteria.length)
    return result(lane, '阶段进度待核对', '核对已完成阶段与剩余工作')
  const missing = rows.find((x) => !x.waiting.length && x.missing.length)
  const name = todo?.stage.label || '待配置阶段'
  const step = !rows.length
    ? '待配置阶段'
    : !todo
      ? '待验收'
      : todo.last?.receipt.state === 'done' && todo.stage.independent !== false
        ? '待补证据 · ' + name
        : todo.stage.independent === false
          ? '待手工登记 · ' + name
          : todo.missing.includes('design')
            ? '待补设计稿'
            : todo.missing.length
              ? '待补资料 · ' + name
              : todo.stage.id === 'analysis'
                ? '待分析'
                : name
  const next = !rows.length
    ? '配置执行阶段'
    : !todo
      ? '核实验收条件与证据'
      : !m.manager
        ? '建立或绑定需求总管'
        : ready
          ? ready.stage.independent === false
            ? '手动登记' + ready.stage.label + '证据'
            : '启动' + ready.stage.label
          : missing
            ? '补充 ' + missing.missing.join('、')
            : step
  return result(lane, step, next)
}
export function status(s: Snapshot, t: Ticket) {
  return ticketProgress(s, t).state
}
export function nextStep(s: Snapshot, t: Ticket) {
  return ticketProgress(s, t).next
}
export function ticketFacts(s: Snapshot, t: Ticket, view = ticketProgress(s, t)): RecordMap {
  const stages = view.rows
  const historical = stages
    .filter((row) => row.calibration || row.calibrationStale)
    .filter((row) => !view.step.startsWith(row.stage.label + ' · '))
    .map((row) => clean(row.stage.label) + ' ' + stageStatus(s, t, row))
  return {
    ticket: label(t) + ' ' + clean(t.title),
    owner: clean(t.owner),
    source: clean([t.source, ...t.aliases].join(' / ')),
    scope: scopes[t.scope],
    progress:
      view.state +
      ' · ' +
      stages.filter(completedForProgress).length +
      '/' +
      stages.length +
      ' 阶段 · ' +
      clean(view.step) +
      (historical.length ? ' · ' + historical.join('、') : ''),
    criteria:
      t.criteria
        .map((c) =>
          [
            c.id,
            c.result,
            c.coverage ? scopes[c.coverage] : t.scope === 'fullstack' && c.result === '已验收' ? '覆盖待确认' : '',
            c.review ? '待复核' : '',
          ].filter(Boolean).join(' '),
        )
        .join('、') || '未登记',
    inputs: fieldsText(t.inputs),
    changes: t.changes
      .filter((x) => !x.startsWith('ref.'))
      .slice(-4)
      .map((x) => clean(x.split(' → ref:')[0]))
      .join('、'),
    delivery: fieldsText(t.delivery),
    risks: view.risks.map(clean).join('、'),
    decisions: Object.keys(t.blocks)
      .filter((k) => t.blocks[k] >= 2)
      .map(clean)
      .join('、'),
    evidence: t.criteria.map((c) => c.evidence).join('、'),
    next: clean(view.next),
  }
}
export function iterationFacts(s: Snapshot, id: string, now = new Date()): RecordMap {
  const iteration = s.iterations.find((i) => i.id === id)
  const release = iteration?.releaseChecklist
  const tickets = s.ledger.tickets.filter((t) => t.iteration === id)
  const views = tickets.map((t) => ticketProgress(s, t))
  const groups = ['已验收', '进行中', '阻塞', '未开始'].map(
    (k) => k + ' ' + views.filter((v) => v.state === k).length,
  )
  const facts = tickets.map((t, n) => ticketFacts(s, t, views[n]))
  const today = s.events.filter(
    (e) =>
      eventLabel(e.op) &&
      (e.target === id || tickets.some((t) => t.id === e.target)) &&
      new Date(e.at).toDateString() === now.toDateString(),
  )
  const releaseLine = release
    ? [
        '提测清单',
        release.receipt ? '已登记外部回执' : '草稿',
        release.tickets.length + ' 项需求',
        clean(release.build || release.branch),
        clean(release.environment),
      ].join(' · ')
    : ''
  return {
    iteration: iteration?.version || '',
    progress: ['总数 ' + tickets.length, ...groups].join(' · '),
    tickets: tickets
      .map((t) => label(t) + ' ' + clean(t.title) + ' · ' + clean(t.owner) + ' · ' + scopes[t.scope])
      .join('\n'),
    delivery: [
      releaseLine,
      ...tickets.filter((t) => Object.keys(t.delivery).length).map((t) => label(t) + ' ' + fieldsText(t.delivery)),
    ].filter(Boolean).join('\n'),
    evidence: tickets
      .flatMap((t) =>
        t.criteria.map(
          (c) =>
            label(t) +
            ' ' +
            c.id +
            ' · ' +
            c.result +
            (c.review ? '（待复核）' : '') +
            ' · ' +
            c.baseline +
            ' · ' +
            c.environment +
            ' · ' +
            c.evidence,
        ),
      )
      .join('\n'),
    unverified: tickets
      .flatMap((t) => [
        ...(t.criteria.length
          ? t.criteria
              .filter((c) => c.review || !['已验收', '不适用'].includes(c.result))
              .map((c) => label(t) + ' ' + c.id + ' 待验证')
          : [label(t) + ' 未登记验收']),
        ...uncoveredAcceptance(t).map((side) =>
          label(t) + ' ' + (side === 'frontend' ? '前端' : '后端') + '正式验收待确认',
        ),
      ])
      .join('、'),
    changes:
      '今日 ' +
      today.length +
      ' 次更新\n' +
      today
        .slice(-4)
        .map((e) => eventName(e, tickets))
        .join('、'),
    risks: facts
      .map((f, n) => (f.risks ? label(tickets[n]) + ' ' + f.risks : ''))
      .filter(Boolean)
      .join('、'),
    decisions: facts
      .map((f) => f.decisions)
      .filter(Boolean)
      .join('、'),
    next:
      tickets
        .flatMap((t, n) => (views[n].state === '已验收' ? [] : [label(t) + ' ' + facts[n].next]))
        .join('、') || '核对交付记录',
  }
}
export function tick(s: Snapshot, now: Date) {
  const added: string[] = []
  for (const i of s.iterations) {
    const { values, p } = context(s, { iteration: i.id })
    if (!p?.enabled || now.getHours() < Number(values.hour)) continue
    for (const key of ['daily', 'weekly']) {
      if (values[key] !== true || (key === 'weekly' && now.getDay() !== 5)) continue
      const stamp = now.toDateString(),
        slot = i.id + '.' + key
      if (s.reminders[slot] === stamp) continue
      const facts = iterationFacts(s, i.id, now)
      if (key === 'weekly') {
        const tickets = s.ledger.tickets.filter((t) => t.iteration === i.id)
        const targets = tickets.map((t) => t.id)
        facts.changes =
          '本周 ' +
          s.events
            .filter(
              (e) =>
                eventLabel(e.op) &&
                [...targets, i.id].includes(e.target) &&
                now.getTime() - Date.parse(e.at) < 7 * 86400000,
            )
            .map((e) => eventName(e, tickets))
            .join('、')
      }
      s.reports.push({ kind: 'iteration', iteration: i.id, at: now.toISOString(), facts })
      s.reminders[slot] = stamp
      added.push(i.version + (key === 'weekly' ? ' 周报草稿' : ' 定时汇总'))
    }
  }
  return added
}
