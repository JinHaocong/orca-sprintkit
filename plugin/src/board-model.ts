import { status } from './activity.ts'
import { allLinks } from './links.ts'
import { ensure, scopes } from './settings.ts'
import { find, pipeline, type Snapshot, type Iteration } from './state.ts'
import { bookmark } from './board-file.ts'
import { progress } from './setup.ts'

export type Target = { project: string; iteration: string }
export type Selection = Target & { ticket: string; stage: string }
export type BoardRequest =
  | { op: 'view'; target?: Target; document?: string }
  | { op: 'choose'; selection: Selection; revision: number }
  | { op: 'focus'; target: Target }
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
      const state = status(s, t)
      const rows = pipeline(s, { ticket: t.id })
      const stages = rows.map(({ stage, last, missing, waiting, manual, completed }) => {
        const { id, label, agent, model, effort, keep, auto, start } = stage
        const pending = s.pending.some((r) => r.job?.ticket === t.id && r.job.stage.id === id)
        const receipt = pending ? 'unknown' : last?.receipt.state || ''
        const done = !pending && completed
        const detail = done
          ? manual
            ? '已手工登记'
            : '已完成'
          : receipt === 'running'
            ? '进行中'
            : receipt === 'failed'
              ? '执行失败'
              : receipt === 'unknown'
                ? '待核对'
                : receipt === 'done'
                  ? '待补证据'
                  : stage.independent === false
                    ? '待手工登记'
                    : '待开始'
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
          date: manual?.at || last?.at || '',
          job: pending ? '' : last?.id || '',
          session: receipt === 'unknown' ? '' : last?.receipt.session || '',
          retained: pending ? undefined : last?.receipt.retained,
        }
      })
      const next =
        stages.find((x) => x.detail === '进行中') ||
        stages.find((x) => !x.done && !x.waiting.length) ||
        stages.find((x) => !x.done) ||
        stages.at(-1)
      const block = Object.keys(t.blocks).find((x) => t.blocks[x] > 0)
      const issue = t.criteria.find((x) => x.result === '失败' || x.result === '阻塞')
      const reason = block || (issue && issue.id + ' · ' + issue.result) || ''
      const question =
        management.question || management.pause || Object.keys(t.blocks).find((x) => t.blocks[x] >= 2) || ''
      let step = next?.label || '待配置阶段'
      if (state === '已验收') step = state
      else if (state === '阻塞') step = reason || '待核对阻塞'
      else if (state === '未开始')
        step = next?.missing.includes('design') ? '待补设计稿' : next?.id === 'analysis' ? '待分析' : step
      else if (next?.done) step = '待验收'
      else if (next && !['进行中', '待开始'].includes(next.detail)) step = next.detail + ' · ' + next.label
      return {
        id: t.id,
        number: t.externalId,
        title: t.title,
        owner: t.owner,
        scope: t.scope,
        side: scopes[t.scope].replace(/^仅/, ''),
        state,
        step,
        question,
        explicitQuestion: management.question || '',
        current: next?.id || '',
        stages,
        done: stages.filter((x) => x.done).length,
        links:
          t.id === selected?.ticket
            ? allLinks(i, t).filter((x) => x.kind !== 'assignment' || t.links?.some((l) => l.id === x.id))
            : [],
        manager: !!management.manager,
        evidence:
          t.id === selected?.ticket
            ? t.criteria.map((c) =>
                [c.id, c.result, c.review ? '待复核' : '', c.evidence].filter(Boolean).join(' · '),
              )
            : [],
      }
    })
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
    workspace: !!i?.workspace,
    path: i?.boardPath || '',
    bookmark: i ? bookmark(i) : '',
    current: s.current,
    versions: s.iterations.map((row) => ({
      project: row.project,
      iteration: row.id,
      label: find(s.projects, row.project, '项目').name + ' · ' + row.version,
    })),
    ticket: ticket?.id || '',
    stage,
    tickets,
    assignments: i?.links?.filter((l) => l.kind === 'assignment') || [],
    workers: s.assignments.filter((j) => j.iteration === i?.id && j.receipt.state === 'running').length,
    accepted: tickets.filter((t) => t.state === '已验收').length,
    blocked: tickets.filter((t) => t.state === '阻塞').length,
  }
}
export type BoardView = ReturnType<typeof boardView>
export type Card = BoardView['tickets'][number]
export type Step = Card['stages'][number]
