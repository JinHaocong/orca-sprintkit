import { clean, fieldsText, eventLabel } from './words.ts'
import { scopes } from './settings.ts'
import { progress } from './delivery.ts'
import type { RecordMap, Ticket } from './domain.ts'
import { context, type Snapshot } from './state.ts'
import { pipeline } from './state.ts'

function label(t: Ticket) {
  return /^[a-zA-Z0-9_.-]{1,14}$/.test(t.externalId) ? t.externalId : t.id
}
function eventName(e: Snapshot['events'][number], tickets: Ticket[]) {
  const t = tickets.find((x) => x.id === e.target)
  return (t ? label(t) + ' ' : '') + eventLabel(e.op)
}
export function status(s: Snapshot, t: Ticket) {
  const conclusion = progress(t)
  if (conclusion !== '未开始') return conclusion
  return s.assignments.some((row) => row.ticket === t.id) ||
    pipeline(s, { ticket: t.id }).some((x) => x.manual)
    ? '进行中'
    : conclusion
}
export function nextStep(s: Snapshot, t: Ticket) {
  if (s.pending.some((x) => x.job?.ticket === t.id)) return '核对原阶段委托'
  const pending = t.routes.find((r) => !r.done)
  if (Object.values(t.blocks).some((n) => n >= 2)) return '连续阻塞，需用户决定'
  if (pending) return (pending.to === 'implement' ? '回原实现修复 ' : '原验收复测 ') + pending.criterion
  if (progress(t) === '已验收') return '已验收，核对提测和部署'
  if (Object.keys(t.blocks).length) return Object.keys(t.blocks)[0]
  if (!s.management[t.id].manager) return '建立或绑定需求总管'
  const stages = pipeline(s, { ticket: t.id })
  const working = stages.find((x) => x.last?.receipt.state === 'unknown')
  if (working) return '核对 ' + working.stage.label + ' 回执'
  const ready = stages.find((x) => !x.completed && !x.waiting.length && !x.last && !x.missing.length)
  if (ready?.stage.independent === false) return '手动登记' + ready.stage.label + '证据'
  if (ready) return '启动' + ready.stage.label
  const missing = stages.find((x) => !x.waiting.length && x.missing.length)
  if (missing) return '补充 ' + missing.missing.join('、')
  return stages.some((x) => x.last?.receipt.state === 'running') ? '等待执行回执' : '核实验收条件与证据'
}
export function ticketFacts(s: Snapshot, t: Ticket): RecordMap {
  const stages = pipeline(s, { ticket: t.id })
  return {
    ticket: label(t) + ' ' + clean(t.title),
    owner: clean(t.owner),
    source: clean([t.source, ...t.aliases].join(' / ')),
    scope: scopes[t.scope],
    progress: status(s, t) + ' · ' + stages.filter((x) => x.completed).length + '/' + stages.length + ' 阶段',
    criteria:
      t.criteria.map((c) => c.id + ' ' + c.result + (c.review ? ' 待复核' : '')).join('、') || '未登记',
    inputs: fieldsText(t.inputs),
    changes: t.changes
      .filter((x) => !x.startsWith('ref.'))
      .slice(-4)
      .map((x) => clean(x.split(' → ref:')[0]))
      .join('、'),
    delivery: fieldsText(t.delivery),
    risks: Object.keys(t.blocks).map(clean).join('、'),
    decisions: Object.keys(t.blocks)
      .filter((k) => t.blocks[k] >= 2)
      .map(clean)
      .join('、'),
    evidence: t.criteria.map((c) => c.evidence).join('、'),
    next: clean(nextStep(s, t)),
  }
}
export function iterationFacts(s: Snapshot, id: string, now = new Date()): RecordMap {
  const tickets = s.ledger.tickets.filter((t) => t.iteration === id)
  const groups = ['已验收', '进行中', '阻塞', '未开始'].map(
    (k) => k + ' ' + tickets.filter((t) => status(s, t) === k).length,
  )
  const facts = tickets.map((t) => ticketFacts(s, t))
  const today = s.events.filter(
    (e) =>
      eventLabel(e.op) &&
      (e.target === id || tickets.some((t) => t.id === e.target)) &&
      new Date(e.at).toDateString() === now.toDateString(),
  )
  return {
    iteration: s.iterations.find((i) => i.id === id)?.version || '',
    progress: ['总数 ' + tickets.length, ...groups].join(' · '),
    tickets: tickets
      .map((t) => label(t) + ' ' + clean(t.title) + ' · ' + clean(t.owner) + ' · ' + scopes[t.scope])
      .join('\n'),
    delivery: tickets
      .filter((t) => Object.keys(t.delivery).length)
      .map((t) => label(t) + ' ' + fieldsText(t.delivery))
      .join('\n'),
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
      .flatMap((t) =>
        t.criteria.length
          ? t.criteria
              .filter((c) => c.review || !['已验收', '不适用'].includes(c.result))
              .map((c) => label(t) + ' ' + c.id + ' 待验证')
          : [label(t) + ' 未登记验收'],
      )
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
      .map((f) => f.risks)
      .filter(Boolean)
      .join('、'),
    decisions: facts
      .map((f) => f.decisions)
      .filter(Boolean)
      .join('、'),
    next:
      tickets
        .filter((t) => status(s, t) !== '已验收')
        .map((t) => label(t) + ' ' + clean(nextStep(s, t)))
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
