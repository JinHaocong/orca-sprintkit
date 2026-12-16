import type { Args, Ticket } from './domain.ts'
import type { Snapshot, Assignment, Iteration } from './state.ts'
import { context, find, pipeline } from './state.ts'
import { ensure, plain, safe, str, scopes } from './settings.ts'
import { allLinks, address } from './links.ts'
import { hash } from './store.ts'
import { prepare, attach, active, stageLinks, executionScope } from './scheduler.ts'
import { continueRole } from './initialize.ts'
import { short, clean } from './words.ts'
import { resolveWorkspace, type Environment } from './versions.ts'
import { selector } from './projects.ts'
import { stageStatus, ticketProgress } from './activity.ts'
import { finishPermit, hasAccess, type RoleTarget } from './role-access.ts'

type Pending = Snapshot['pending'][number]
type Role = {
  i: Iteration
  t?: Ticket
  job?: Assignment
  name: '管家' | '迭代总管' | '需求总管' | '阶段执行者'
}
export function isBound(s: Snapshot, actor: string) {
  return (
    !!actor &&
    (s.pending.some((x) => x.order?.result?.session === actor) ||
      s.iterations.some((i) => i.manager === actor) ||
      Object.values(s.management).some((m) => m.manager === actor) ||
      s.assignments.some((j) => j.receipt.session === actor))
  )
}
function resolveRole(s: Snapshot, actor: string, ref?: unknown): Role {
  const matches: Role[] = []
  for (const i of s.iterations) {
    if (i.manager === actor) matches.push({ i, name: '迭代总管' })
    if (i.delegation?.kind === 'bot' && actor === 'bot:' + i.delegation.actor && i.delegation.ref === ref)
      matches.push({ i, name: '管家' })
    for (const t of s.ledger.tickets.filter((x) => x.iteration === i.id)) {
      if (s.management[t.id].manager === actor) matches.push({ i, t, name: '需求总管' })
      const jobs = s.assignments.filter((j) => j.ticket === t.id && j.receipt.session === actor)
      const job = jobs.at(-1)
      if (job && active(job) && job.receipt.state === 'running')
        matches.push({ i, t, job, name: '阶段执行者' })
    }
  }
  ensure(matches.length === 1, '尚未确认唯一的角色和范围，请在面板核对绑定或阶段回执')
  return matches[0]
}

function assignmentView(s: Snapshot, t: Ticket) {
  const { state, step, next } = ticketProgress(s, t)
  const { manager, managerName } = s.management[t.id]
  return {
    ticket: t.id,
    number: /^\d+$/.test(t.externalId) ? t.externalId : clean(t.externalId),
    title: clean(t.title),
    scope: scopes[t.scope],
    owner: clean(t.owner),
    progress: state,
    step: clean(step),
    next: clean(next),
    managerBound: !!manager,
    ...(/^orca_session_id:[\w.-]+$/.test(manager) ? { managerSession: manager } : {}),
    ...(manager && managerName ? { managerName: clean(managerName) } : {}),
  }
}

function dataFor(s: Snapshot, r: Role, a: Args) {
  const { i, job } = r
  const p = find(s.projects, i.project, '项目')
  const part = a.section || 'summary'
  const iterationManager = r.name === '迭代总管'
  let t = r.t
  if (iterationManager && a.ticket !== undefined) {
    ensure(a.revision === s.revision, '资料修订已变化，请重读本会话摘要')
    const ticket = str(a.ticket, '需求编号')
    t = s.ledger.tickets.find((row) => row.iteration === i.id && row.id === ticket)
    ensure(t, '需求不存在或不属于当前迭代')
  }
  if (job && t)
    ensure(
      job.scope === t.scope &&
        hash(t.inputs) === hash(job.versions) &&
        (!job.scopeProof || job.scopeProof === executionScope(t)),
      '执行范围或输入已变化，请回原总管复核',
    )
  const header = {
    role: r.name,
    project: p.id,
    iteration: i.id,
    version: i.version,
    ...(t ? { ticket: t.id, title: clean(t.title), scope: scopes[t.scope] } : {}),
    ...(job ? { stage: job.stage.id } : {}),
    revision: s.revision,
  }
  if (part === 'summary' && t && iterationManager) return { ...header, ...assignmentView(s, t) }
  if (part === 'summary') {
    if (!t)
      return {
        ...header,
        count: s.ledger.tickets.filter((x) => x.iteration === i.id).length,
        action: i.delegation?.status !== 'done' ? i.delegation?.ref : undefined,
      }
    if (job)
      return {
        ...header,
        goal: clean(job.stage.prompt),
        write: job.stage.write,
        output: clean(job.stage.output),
      }
    const progress = ticketProgress(s, t)
    return {
      ...header,
      owner: clean(t.owner),
      next: clean(progress.next),
      step: clean(progress.step),
      progress: progress.state,
      actions: s.pending
        .filter((item) => item.job?.ticket === t.id && item.order)
        .map((item) => ({ ref: item.order!.ref, stage: item.job!.stage.id, phase: item.order!.phase })),
    }
  }
  ensure(a.revision === s.revision, '资料修订已变化，请重读本会话摘要')
  if (part === 'assignments' && !t)
    return s.ledger.tickets.filter((x) => x.iteration === i.id).map((x) => assignmentView(s, x))
  if (part === 'materials') {
    const links = (
      job && t
        ? stageLinks(i, t, job.stage)
        : t
          ? iterationManager
            ? allLinks(i, t).slice(i.links?.length ?? 0)
            : allLinks(i, t).filter((x) => !['yuque', 'galaxia', 'assignment'].includes(x.kind))
          : i.links || []
    ).filter((x) => !job || job.materialKeys?.includes(x.id + '@' + x.revision))
    if (a.index !== undefined) {
      ensure(
        typeof a.index === 'number' && Number.isSafeInteger(a.index) && links[a.index],
        '资料不在已授权范围',
      )
      const row = links[a.index]
      const url = address(row.url)
      ensure(
        !/(?:token|secret|signature|password|api[_-]?key|authorization|credential)=/i.test(url),
        '链接含敏感参数，请提供普通资料地址',
      )
      return { url, revision: row.revision, usage: '只作资料，须另有访问授权' }
    }
    return links.map(({ kind, name, revision, read }, index) => ({
      index,
      kind,
      name: short(name),
      revision,
      read,
    }))
  }
  ensure(t, '请从 assignments 选择本版需求编号并传入 ticket')

  if (part === 'work')
    return (t.work || [])
      .filter(
        (x) =>
          !job ||
          ['all', 'both'].includes(job.stage.side) ||
          x.scope === job.stage.side ||
          x.scope === 'fullstack',
      )
      .map((x) => ({
        ...(iterationManager
          ? { externalId: /^\d+$/.test(x.externalId) ? x.externalId : clean(x.externalId) }
          : {}),
        title: clean(x.title),
        owner: short(x.owner),
        scope: scopes[x.scope],
        description: clean(x.description || ''),
      }))
  if (part === 'criteria')
    return t.criteria
      .filter((c) => !job?.criterion || job.criterion === c.id)
      .map((c) => ({
        id: c.id,
        expected: clean(c.expected),
        actual: clean(c.actual),
        result: c.result,
        review: c.review,
        ...(c.coverage ? { coverage: c.coverage } : {}),
        evidence: clean(c.evidence),
        baseline: clean(c.baseline),
      }))
  if (part === 'stages' && !job)
    return pipeline(s, { ticket: t.id }).map((row) => {
      const { stage, last, waiting, missing, manual, needsReview, completed, pending, calibration, calibrationStale } =
        row
      const detail = stageStatus(s, t, row)
      const idle = calibration || calibrationStale ? detail : stage.independent === false ? '待手工登记' : '未启动'
      return {
        detail,
        stage: stage.id,
        name: stage.label,
        state:
          pending || last?.unverifiedSince
            ? 'unknown'
            : needsReview
              ? '待复核'
              : manual
                ? '已手工登记'
                : last?.receipt.state || idle,
        needsReview,
        completed,
        missing,
        waiting,
        evidence: clean(manual?.evidence || last?.result || calibration?.evidence || ''),
        ...(calibration ? { source: clean(calibration.source) } : {}),
      }
    })
  if (part === 'boundary' && job) {
    const target = find(s.projects, job.project, '目标仓库')
    ensure(
      target.enabled && job.root === target.root && job.branch === target.report.branch,
      '目标源码或分支已变更',
    )
    return {
      instructions: job.instructions,
      root: job.root,
      paths: job.stage.write ? job.stage.paths : [],
      branch: job.branch,
      skills: job.stage.skills,
      inputs: Object.fromEntries(
        Object.entries(job.versions)
          .filter(([k, v]) => !k.startsWith('ref.') && !v.startsWith('ref:'))
          .map(([k, v]) => [k, clean(v)]),
      ),
    }
  }
  throw Error('该资料不属于当前角色或阶段')
}
export async function confirmOrder(s: Snapshot, item: Pending, env: Environment) {
  const { order, job } = item
  ensure(
    job && order && job.managerSpecHash && job.receipt.run && ['submitted', 'unknown'].includes(order.phase),
    '阶段尚未提交或未取得可核对的原 Run，勿重发',
  )
  const m = s.management[job.ticket]
  const i = find(s.iterations, job.iteration, '原版本')
  ensure(
    m.manager === job.manager && job.workspace === i.workspace && m.run === job.receipt.run,
    '原派工范围已变化',
  )
  await resolveWorkspace(s, find(s.projects, i.project, '原项目'), i, i.workspace, env)
  await env.native.show(job.manager, job.workspace)
  const previous = s.assignments.find((x) => x.id === job.previous)
  const receipt = await env.native.verifyOrder(
    job.receipt.run,
    order.result,
    job.workspace,
    job.managerSpecHash,
    previous?.receipt,
    order.mode === '重试原任务',
  )
  if (item.requestId) job.managerRequestId = item.requestId
  attach(s, job, receipt)
  s.assignments.push(job)
  s.pending = s.pending.filter((x) => x !== item)
  return job
}
async function authorizedStep(s: Snapshot, item: Pending, env: Environment, data: Args) {
  const { order, job } = item
  ensure(order && job, '阶段单失效')
  ensure(!order.revoked, '原阶段单授权已撤销，请核对历史回执，勿重发')
  const i = find(s.iterations, job.iteration, '原版本')
  const { start, mode } = order
  const m = s.management[job.ticket]
  const previous = s.assignments.find((x) => x.id === job.previous)
  const proof = data.envelope
  if (data.action === 'receipt') {
    plain(proof)
    if (order.keep === 'pending') {
      order.keep =
        proof.ok === true && (proof.result as Args | undefined)?.keepOpen !== false ? 'confirmed' : 'unknown'
      await env.repo.save(
        s,
        'retention',
        job.ticket,
        order.keep === 'confirmed' ? '已请求保留原会话' : '保留状态未确认',
      )
      return {
        message:
          order.keep === 'confirmed'
            ? '已提交并请求保留，等待回读。'
            : '已提交，保留状态待回查。请勿重复派工。',
      }
    }
    ensure(
      order.phase === 'creating' || (order.phase === 'submitted' && !order.result),
      '未领取或原回执已登记',
    )
    if (proof.ok !== true) {
      const error = proof.error as Args | undefined
      const context = error?.data as Args | undefined
      order.phase =
        error?.effectsApplied === false || context?.effectsApplied === false ? 'refused' : 'unknown'
      const request = context?.requestId ?? error?.requestId
      if (typeof request === 'string') order.request = request
      if (order.phase === 'refused') finishPermit(i, { kind: 'stage', id: job.id })
      await env.repo.save(s, order.phase, job.ticket, '原生请求未确认')
      return {
        message:
          order.phase === 'refused'
            ? '宿主明确拒绝，未执行。请在面板核实后解除占位。'
            : '请求结果未知，保留占位，请核对原回执，禁止重发。',
      }
    }
    plain(proof.result)
    if (order.phase === 'creating') {
      const run = env.native.runIdentity(proof.result)
      ensure(!m.run && !Object.values(s.management).some((x) => x.run === run), '原 Run 归属冲突')
      m.run = run
      m.executor = 'manager'
      start.run = job.receipt.run = run
      order.phase = 'ready'
      await env.repo.save(s, 'boundRun', job.ticket, '已登记总管新建的 Run，尚未启动阶段')
    } else {
      order.result = env.native.response(proof.result, job.receipt.run, job.workspace)
      await env.repo.save(s, 'submitted', job.ticket, '总管已提交，等待核实任务和派发')
      const sent = (proof.result.followUp || proof.result.followup || proof.result) as Args
      if (mode === '接续原会话' && start.keep && sent.keepOpen !== true && order.result.dispatch) {
        const checked = await env.native.verifyOrder(
          job.receipt.run,
          order.result,
          job.workspace,
          job.managerSpecHash!,
          previous?.receipt,
        )
        if (checked.retained !== true && checked.state === 'running') {
          order.keep = 'pending'
          await env.repo.save(s, 'retention', job.ticket, '已核实接续任务，等待保留回执')
          return {
            step: {
              argv: [
                'orchestration',
                'worker-keep-open',
                '--dispatch',
                checked.dispatch,
                '--environment',
                'local',
                '--full',
                '--json',
              ],
            },
          }
        }
      }
      return { message: '已提交。由 SprintKit 回查任务与派发归属，请勿重发。' }
    }
  }
  ensure(['waiting', 'ready'].includes(order.phase), '该请求已领取或结果未知，只可回查，勿重发')
  // 重新核验分支、污点、契约、依赖、并发和授权快照，不把自身占位算作第二个任务。
  const shadow = { ...s, pending: s.pending.filter((x) => x !== item) }
  const fresh = await prepare(shadow, order.args, env.native)
  ensure(
    hash({ ...fresh.start, spec: '', run: undefined }) === hash({ ...start, spec: '', run: undefined }) &&
      fresh.start.run === start.run &&
      fresh.job.scopeProof === job.scopeProof &&
      fresh.job.confirmedContract === job.confirmedContract &&
      (!job.parentResults || hash(fresh.job.parentResults) === hash(job.parentResults)) &&
      fresh.mode === mode &&
      fresh.job.previous === job.previous &&
      hash([
        fresh.job.versions,
        fresh.job.stage,
        fresh.job.instructions,
        fresh.job.materialKeys,
        fresh.job.scope,
        fresh.job.branch,
      ]) === hash([job.versions, job.stage, job.instructions, job.materialKeys, job.scope, job.branch]) &&
      (mode === '重试原任务' || start.spec === '阶段单 ' + order.ref + '\n' + fresh.start.spec),
    '已授权的版本、阶段或输入已变化，请在面板复核',
  )
  if (start.run) {
    ensure(m.run === start.run && m.executor !== 'plugin', '原 Run 不属于需求总管')
    const tasks = await env.native.runTasks(start.run)
    if (mode === '重试原任务')
      ensure(
        tasks.some(
          (t) =>
            t.id === previous?.receipt.task &&
            typeof t.spec === 'string' &&
            hash(t.spec.trimEnd()) === job.managerSpecHash,
        ),
        '没有核实原失败任务',
      )
    else
      ensure(
        !tasks.some((t) => typeof t.spec === 'string' && hash(t.spec.trimEnd()) === job.managerSpecHash),
        '此阶段已提交，请先回读',
      )
  }
  ensure(hasAccess(i, { kind: 'stage', id: job.id }), '原授权已过期，请先在面板核对')
  const step = env.native.managerStep(start, mode, previous?.receipt)
  order.phase = start.run ? 'submitted' : 'creating'
  await env.repo.save(
    s,
    'claim',
    job.ticket,
    start.run ? '总管本人领取阶段，等待原生派发回执' : '总管本人领取首次建 Run 授权',
  )
  return { step }
}
/** 单次授权不可跨阶段或借用同一总管的另一张单据。 */
export function progressPermit(
  s: Snapshot,
  i: Iteration,
  ticket: string,
  actor: string,
  ref?: unknown,
): RoleTarget {
  const mine = s.assignments.filter(
    (x) =>
      x.iteration === i.id &&
      x.ticket === ticket &&
      x.manager === actor &&
      hasAccess(i, { kind: 'stage', id: x.id }) &&
      (ref === undefined || (typeof ref === 'string' && !!ref && ref === x.ref)),
  )
  ensure(mine.length > 0, '未找到有效阶段单，请核对原 8 位短号和本版授权')
  ensure(
    mine.length === 1,
    '存在多张单次授权，请逐张使用 progress <阶段单的 8 位短号> 核对，MCP 请传 args.ref。不要重复派工。',
  )
  return { kind: 'stage', id: mine[0].id }
}
export async function roleAction(s: Snapshot, a: Args, env: Environment, transport: string) {
  plain(a)
  safe(a)
  ensure(
    Object.keys(a).every((k) =>
      [
        'action',
        'actor',
        'ref',
        'revision',
        'section',
        'index',
        'envelope',
        'project',
        'iteration',
        'ticket',
        'stage',
      ].includes(k),
    ),
    '角色接口参数无效',
  )
  const actor = str(a.actor, '原生调用会话')
  const r = resolveRole(s, actor, a.ref)
  const { i, t, job } = r
  const p = find(s.projects, i.project, '原项目')
  // 仅本次授权的边界是原交接单或原阶段单，不能借助 MCP、会话标题或另一个短号扩大。
  let target: RoleTarget | undefined
  if (job && a.action === 'context') target = { kind: 'stage', id: job.id }
  else if (!t && a.action === 'act' && i.delegation?.ref === a.ref && i.delegation)
    target = { kind: 'handoff', id: i.delegation.ref }
  else if (t && !job && (a.action === 'act' || a.action === 'receipt')) {
    const pending = s.pending.find(
      (x) => x.order && x.order.ref === a.ref && x.job?.ticket === t.id && x.job.manager === actor,
    )
    if (pending?.job) target = { kind: 'stage', id: pending.job.id }
  } else if (t && !job && a.action === 'progress' && i.roleMode === 'once') {
    target = progressPermit(s, i, t.id, actor, a.ref)
  }
  ensure(
    p.enabled && p.host === 'local' && (transport !== 'mcp' || s.bridge) && hasAccess(i, target),
    '本版本未授权或角色通道已过期，请在面板核对',
  )
  ensure(
    ((r.name === '迭代总管' && a.action === 'context') || a.ticket === undefined || a.ticket === t?.id) &&
      [
        ['project', p.id],
        ['iteration', i.id],
        ['stage', job?.stage.id],
      ].every(([k, v]) => a[k!] === undefined || a[k!] === v),
    '项目、版本、需求或阶段不匹配',
  )
  if (r.name === '管家') {
    ensure(a.action === 'act', '管家仅可处理已授权的版本入口')
    return { message: await continueRole(s, i, actor.slice(4), str(a.ref, '交接单'), env) }
  }
  const w = await resolveWorkspace(s, p, i, i.workspace, env)
  ensure(selector(w) === i.selector, '原工作区选择器已变化')
  await env.native.show(actor, i.workspace)
  ensure(hasAccess(i, target), '执行授权已撤销或过期，请先在面板核实')
  if (job && a.action === 'context') {
    const live = await env.native.check(job.receipt.dispatch, job.workspace)
    ensure(
      live.state === 'running' &&
        live.task === job.receipt.task &&
        live.run === job.receipt.run &&
        (!live.session || live.session === actor),
      '阶段已结束或无法确认当前归属，请回原总管核对',
    )
  }
  if (a.action === 'context' && a.revision !== undefined)
    ensure(a.revision === s.revision, '资料修订已变化，请重读本会话摘要')
  if (a.action === 'context') return { data: dataFor(s, r, a) }
  ensure(!job, '阶段执行者只能读取本阶段资料')
  if (!t) {
    ensure(a.action === 'act', '只允许接续已授权的分工')
    return { message: await continueRole(s, i, actor, str(a.ref, '交接单'), env) }
  }
  if (a.action === 'progress') {
    const manager = s.management[t.id]
    const rows = s.assignments.filter((x) => x.ticket === t.id && (!target || x.id === target.id))
    for (const row of rows.filter(active)) {
      if (env.reconcile) {
        ensure(await env.reconcile(s, row), '派发身份不符，请先核对')
        ensure(!row.unverifiedSince && row.receipt.state !== 'unknown', '阶段回执不完整，请在面板核对')
        continue
      }
      const result = await env.native.check(row.receipt.dispatch, row.workspace)
      ensure(
        result.task === row.receipt.task && result.run === row.receipt.run && result.state !== 'unknown',
        '阶段回执不完整，请在面板核对',
      )
      attach(s, row, { ...result, session: result.session || row.receipt.session })
    }
    const summary = ticketProgress(s, t)
    const manual = summary.rows.filter((x) => x.manual).length
    const report =
      t.id +
      ' ' +
      short(t.title) +
      ' · ' +
      summary.state +
      '，' +
      rows.filter((x) => x.receipt.state === 'done').length +
      ' 次执行结束，' +
      (!target && manual ? manual + ' 个阶段已手工登记，' : '') +
      t.criteria.filter((c) => !c.review && c.result === '已验收').length +
      ' 个验收项通过。下一步，' +
      clean(summary.next) +
      '。'
    if (
      i.manager &&
      context(s, { ticket: t.id }).values['bot.notifyManagers'] &&
      manager.progressDigest !== hash(report)
    ) {
      const key = 'progress/' + t.id
      ensure(!s.pending.some((x) => x.key === key), '原进度报告待核对')
      await env.native.show(i.manager, i.workspace)
      s.pending.push({ key, action: 'progress', detail: '进度报告待核对' })
      await env.repo.save(s, 'pending', t.id, '向迭代总管报告进度')
      manager.progressReceipt = await env.native.share(i.manager, report)
      manager.progressDigest = hash(report)
      s.pending = s.pending.filter((x) => x.key !== key)
    }
    if (target && rows.every((row) => !active(row))) finishPermit(i, target)
    await env.repo.save(s, 'progress', t.id, '需求总管核对进度')
    return {
      message: report,
      data: { status: summary.state, step: clean(summary.step), next: clean(summary.next) },
    }
  }
  ensure(a.action === 'act' || a.action === 'receipt', '未知的角色操作')
  const item = s.pending.find(
    (x) => x.order?.ref === a.ref && x.job?.ticket === t.id && x.job?.manager === actor,
  )
  ensure(item?.job?.workspace === i.workspace && item.job.iteration === i.id, '没有匹配的阶段授权，勿重发')
  return authorizedStep(s, item, env, a)
}
