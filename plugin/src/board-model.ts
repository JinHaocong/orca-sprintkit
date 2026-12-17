import { ticketProgress, stageStatus, completedForProgress } from './activity.ts'
import { allLinks, isAssignment } from './links.ts'
import { ensure, scopes } from './settings.ts'
import { find, context, type Snapshot, type Iteration } from './state.ts'
import { bookmark } from './board-file.ts'
import { progress } from './setup.ts'
import { releaseChecklist } from './release-checklist.ts'

export type Target = { project: string; iteration: string }
export type Selection = Target & { ticket: string; stage: string }
export type BoardRequest =
  | { op: 'view'; target?: Target; document?: string }
  | { op: 'choose'; selection: Selection; revision: number }
  | { op: 'focus'; target: Target; revision?: number }
  | { op: 'launch'; target?: Target; revision?: number }
export type BoardResult = { view?: BoardView; error?: string; message?: string; revision?: number }
export function version(s: Snapshot, target: Target) {
  const i = find(s.iterations, target.iteration, '迭代')
  ensure(i.project === target.project, '项目与迭代不匹配，请重新打开看板')
  return i
}

function cards(s: Snapshot, i: Iteration, selected?: Selection) {
  return s.ledger.tickets
    .filter((t) => t.iteration === i.id)
    .map((t) => {
      const management = s.management[t.id]
      const progressView = ticketProgress(s, t)
      const { state, rows } = progressView
      const stages = rows.map((row) => {
        const { stage, last, missing, waiting, manual, pending, calibration, calibrationStale } = row
        const { id, label, agent, model, effort, keep, auto, start } = stage
        const receipt = pending || last?.unverifiedSince ? 'unknown' : last?.receipt.state || ''
        const done = completedForProgress(row)
        const detail = stageStatus(s, t, row)
        return {
          id,
          label,
          agent,
          model,
          effort,
          keep,
          auto,
          start,
          done,
          detail,
          missing,
          waiting,
          date: manual?.at || last?.at || calibration?.at || '',
          calibration: t.id === selected?.ticket ? calibration : undefined,
          calibrationStale,
          lastCheckedAt: last?.lastCheckedAt || '',
          unverifiedSince: last?.unverifiedSince || '',
          job: pending ? '' : last?.id || '',
          session: receipt === 'unknown' ? '' : last?.receipt.session || '',
          retained: pending ? undefined : last?.receipt.retained,
        }
      })
      const { step, question } = progressView
      return {
        id: t.id,
        number: t.externalId,
        title: t.title,
        owner: t.owner,
        scope: t.scope,
        side: scopes[t.scope].replace(/^仅/, ''),
        state,
        step,
        next: progressView.next,
        question,
        explicitQuestion: management.question || '',
        current: progressView.current,
        stages,
        done: stages.filter((x) => x.done).length,
        links:
          t.id === selected?.ticket
            ? allLinks(i, t).filter((x) => !isAssignment(x.kind) || t.links?.some((l) => l.id === x.id))
            : [],
        manager: !!management.manager,
        evidence:
          t.id === selected?.ticket
            ? t.criteria.map((c) =>
                [
                  c.id,
                  c.result,
                  c.coverage ? scopes[c.coverage] : t.scope === 'fullstack' && c.result === '已验收' ? '覆盖待确认' : '',
                  c.review ? '待复核' : '',
                  c.evidence,
                ].filter(Boolean).join(' · '),
              )
            : [],
      }
    })
}
function assignmentLinks(s: Snapshot, i?: Iteration) {
  if (!i?.links) return []
  const pref = context(s, { iteration: i.id }).values.taskSource
  const preferred = pref === 'manual' ? 'assignment' : pref
  const weight = (k: string) => (k === preferred ? 0 : k === 'assignment' ? 1 : 2)
  const links = i.links
    .filter((x) => isAssignment(x.kind) && /^https?:\/\//i.test(x.url))
    .sort((a, b) => weight(a.kind) - weight(b.kind))
  return links.filter((x, n) => links.findIndex((y) => y.url === x.url) === n)
}
export function boardView(s: Snapshot, i: Iteration | undefined, selected?: Selection) {
  const p = i && find(s.projects, i.project, '项目')
  const tickets = i ? cards(s, i, selected) : []
  const ticket = tickets.find((t) => t.id === selected?.ticket)
  const stage = ticket?.stages.find((x) => x.id === selected?.stage)?.id || ticket?.current || ''
  return {
    revision: s.revision,
    guide: progress(s, p ?? s.projects.find((x) => x.id === s.selected), i).entry,
    project: p?.id || '',
    iteration: i?.id || '',
    projectName: p?.name || '',
    version: i?.version || '',
    period: i?.period,
    releaseChecklist: releaseChecklist(i),
    workspace: !!i?.workspace,
    path: i?.boardPath || '',
    bookmark: i ? bookmark(i) : '',
    current: s.current,
    currentProject: s.selected,
    versions: s.iterations.map((row) => ({
      project: row.project,
      iteration: row.id,
      label: find(s.projects, row.project, '项目').name + ' · ' + row.version,
    })),
    ticket: ticket?.id || '',
    stage,
    tickets,
    assignments: assignmentLinks(s, i),
    workers: s.assignments.filter(
      (j) => j.iteration === i?.id && j.receipt.state === 'running' && !j.unverifiedSince,
    ).length,
    accepted: tickets.filter((t) => t.state === '已验收').length,
    blocked: tickets.filter((t) => t.state === '阻塞').length,
  }
}
export type BoardView = ReturnType<typeof boardView>
export type Card = BoardView['tickets'][number]
export type Step = Card['stages'][number]
