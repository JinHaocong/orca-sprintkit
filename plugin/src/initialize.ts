import { randomUUID } from 'node:crypto'
import { boardOffer, autoBoard } from './board-file.ts'
import {
  authorize,
  checkGrant,
  duration,
  finishPermit,
  hasAccess,
  managerReadiness,
  permitLabel,
  transfer as transferPermit,
} from './role-access.ts'
import { brief, delivered, transfer, hold } from './handoff.ts'
import { clean, short } from './words.ts'
import type { Handoff, Delegation } from './state.ts'
import { sameName } from './folder-cli.ts'
import { lstat, mkdir, realpath } from 'node:fs/promises'
import { join, basename } from 'node:path'
import type { Args, Ticket, AgentChoice } from './domain.ts'
import { intake } from './intake.ts'
import { changeLinks } from './links.ts'
import { ensure, formatName, shortTitle, str, plain, safe } from './settings.ts'
import { context, find, management, type Iteration, type Snapshot, type Project } from './state.ts'
import { hash } from './store.ts'
import { selector, type Inventory } from './projects.ts'
import { attachVersion, resolveWorkspace, sharedId, type Environment } from './versions.ts'
import { planShared } from './shared.ts'
import { folderIdentity } from './folder-cli.ts'
import { projectBot } from './setup.ts'
import { ManagerRenameUnconfirmed } from './native.ts'

interface Target extends Handoff {
  manager: string
  managerName?: string
  handoff?: string
}
function one<T>(rows: T[], label: string) {
  ensure(rows.length <= 1, label + '不唯一，请先按 ID 绑定')
  return rows[0] as T | undefined
}
function folder(inv: Inventory, path: string, known?: string) {
  ensure(!inv.truncated, '宿主项目或工作区列表未读全，停止自动创建')
  const row = one(
    inv.projects.filter((x) => x.path === path || (!!known && x.id === known)),
    '同路径项目',
  )
  ensure(
    !row || (row.kind === 'folder' && row.hostId === 'local' && row.path === path),
    '同路径不是已确认的本机文件夹项目，请选择现有工作区',
  )
  ensure(!known || row?.id === known, '已登记的文件夹项目尚不可见或 ID 已变化，请勿重复注册')
  return row
}
function chooseFolder(inv: Inventory, path: string, projectId: string, display: string, onlyId: boolean) {
  const candidates = inv.workspaces.filter(
    (w) =>
      (!w.hostId || w.hostId === 'local') &&
      w.path === path &&
      w.kind === 'folder' &&
      !sharedId(w.id) &&
      (!w.projectId || w.projectId === projectId),
  )
  const named = candidates.filter((w) => w.name === display)
  if (onlyId) return
  return one(named.length ? named : candidates, '文件夹工作区')
}
async function journal(
  s: Snapshot,
  env: Environment,
  key: string,
  detail: string,
  execute: () => Promise<void>,
) {
  ensure(!s.pending.some((x) => x.key === key), '上次操作结果未知，请先在偏好中核对 ' + detail)
  s.pending.push({ key, action: 'initialize', detail })
  await env.repo.save(s, 'pending', key, detail)
  await execute()
  s.pending = s.pending.filter((x) => x.key !== key)
  await env.repo.save(s, 'handoff', key, '已核对 ' + detail)
}
async function bindVersion(
  s: Snapshot,
  p: Project,
  i: Iteration,
  a: Args,
  name: string,
  mode: string,
  env: Environment,
  commit: boolean,
) {
  const selected =
    strOrEmpty(a.workspace) ||
    i.workspace ||
    (mode === 'existing' && !sharedId(p.workspace) ? p.workspace : '')
  if (selected) {
    const w = await resolveWorkspace(s, p, i, selected, env)
    ensure(!i.workspace || i.workspace === w.id, '该版本已绑定其他工作区')
    ensure(!i.selector || i.selector === selector(w), '工作区选择器变化，请核对原绑定')
    if (commit && sharedId(w.id)) attachVersion(s, p, i, w)
    else if (commit) {
      i.workspace = w.id
      i.selector = selector(w)
    }
    return { detail: '复用 ' + w.name + ' · ' + w.id, workspace: w }
  }
  const inv = await env.inventory()
  ensure(mode === 'folder', '请明确选择已有工作区或文件夹注册模式')
  await folderIdentity(p, inv)
  const own = folder(inv, p.root, p.orcaProject)
  const byId = context(s, { iteration: i.id }).values['bot.dedupe'] === '仅稳定 ID'
  const dedicated = a.dedicated === true || !!i.versionPath
  const parentCandidate = !dedicated && own ? chooseFolder(inv, p.root, own.id, name, byId) : undefined
  ensure(
    !dedicated || (!/[\\/:\r\n]/.test(name) && !['.', '..'].includes(name) && basename(name) === name),
    '版本名不可作为目录名',
  )
  const path = dedicated ? i.versionPath || join(p.root, name) : p.root
  const registered = dedicated ? folder(inv, path, i.versionProject) : own
  if (dedicated) {
    const meta = await lstat(path).catch((e) => {
      if (e.code !== 'ENOENT') throw e
    })
    ensure(!meta || (meta.isDirectory() && (await realpath(path)) === path), '版本目录不是普通目录')
    ensure(!meta || i.versionPath === path, '同名目录已经存在，请在 Orca 核实后显式选择')
    ensure(!registered || (meta && i.versionPath === path), '同名目录已注册，请核实原工作区')
    if (meta)
      ensure(
        !(await lstat(join(path, '.git')).catch((e) => {
          if (e.code !== 'ENOENT') throw e
        })),
        '版本目录含 Git 标记，拒绝注册',
      )
  }
  const candidate = dedicated
    ? registered && chooseFolder(inv, path, registered.id, name, byId)
    : parentCandidate
  const detail =
    (own ? '复用' : '注册') +
    '文件夹项目 ' +
    p.root +
    '。' +
    (dedicated ? '独立版本目录 ' + path + '，仅按 folder 注册。' : '') +
    (candidate ? '绑定 ' + candidate.id : '重新列举并绑定唯一文件夹工作区，未出现则等待手工接续')
  if (!commit) return { detail, workspace: candidate }
  if (own) p.orcaProject = own.id
  else
    await journal(s, env, 'register/' + p.id, '注册文件夹项目 ' + p.name, async () => {
      p.orcaProject = await env.native.register(p.root)
    })
  const current = await env.inventory()
  folder(current, p.root, p.orcaProject)
  if (dedicated) {
    if (!registered && !i.versionPath) {
      await journal(s, env, 'directory/' + i.id, '创建版本目录 ' + path, async () => {
        await mkdir(path, { mode: 0o700 })
        i.versionPath = path
      })
    }
    i.versionPath = path
    const known = folder(current, path, i.versionProject)
    if (known) i.versionProject = known.id
    else
      await journal(s, env, 'version/' + i.id, '注册版本文件夹 ' + path, async () => {
        ensure((await realpath(path)) === path, '目录发生变化')
        i.versionProject = await env.native.register(path)
      })
  }
  const latest = await env.inventory()
  const real = folder(latest, path, dedicated ? i.versionProject : p.orcaProject)
  ensure(real, '项目已注册，等待宿主同步')
  const w = chooseFolder(latest, path, real.id, name, byId)
  if (w) {
    if (candidate) ensure(candidate.id === w.id, '工作区发生变化，请重新预览')
    i.workspace = w.id
    i.selector = selector(w)
  }
  return { detail, workspace: w }
}
const strOrEmpty = (v: unknown) => (v === undefined ? '' : str(v, '标识'))
function managerName(i: Iteration, t: Ticket | undefined, fields: Args) {
  const key = t ? (['frontend', 'backend'].includes(t.scope) ? t.scope : 'fullstack') : 'manager'
  return formatName(String(fields['name.' + key]), {
    version: i.version,
    title: shortTitle(t?.title || ''),
    stage: '',
    id: t?.externalId || i.id,
  })
}
function assignable(s: Snapshot, i: Iteration, t: Ticket | undefined, session: string) {
  ensure(
    !s.assignments.some((j) => j.receipt.session === session) &&
      !s.iterations.some((x) => x.manager === session && (x !== i || !!t)) &&
      !Object.entries(s.management).some(([id, m]) => m.manager === session && id !== t?.id),
    '管理会话已绑定其他范围',
  )
}
export async function ensureManager(
  s: Snapshot,
  i: Iteration,
  t: Ticket | undefined,
  name: string,
  env: Environment,
  create: boolean,
  known?: string,
  retainConfirmed = false,
) {
  const entry: Target = t ? management(s, t) : i
  const { values } = context(s, t ? { ticket: t.id } : { iteration: i.id })
  const key = 'manager/' + (t?.id || i.id)
  ensure(!s.pending.some((x) => x.key === key), '上次创建结果未知，请先核对原记录，禁止重复执行')
  if (known) ensure(!entry.manager || entry.manager === known, '不能替换已绑定的总管')
  if (entry.manager || known) {
    const id = await env.native.show(known || entry.manager, i.workspace)
    assignable(s, i, t, id)
    entry.manager = id
    return
  }
  if (!create) return
  ensure(values['bot.reuse'] !== '仅复用', '偏好为仅复用，请绑定已有总管')
  const before = await env.native.chats(i.selector)
  ensure(!before.some((row) => sameName(row.name, name)), '发现同名管理会话，请按 ID 绑定后重试 ' + name)
  const choice: AgentChoice = {
    agent: String(values['bot.agent']),
    model: String(values['bot.model']),
    effort: String(values['bot.effort']),
  }
  const payload = transfer(s, i, t)
  let namingUnconfirmed = false
  await journal(s, env, key, '创建 ' + name, async () => {
    let session: string
    try {
      session = await env.native.launch(
        i.selector,
        name,
        payload.prompt,
        choice,
        retainConfirmed ? i.workspace : undefined,
      )
    } catch (error) {
      if (!retainConfirmed || !(error instanceof ManagerRenameUnconfirmed)) throw error
      session = error.session
      namingUnconfirmed = true
    }
    assignable(s, i, t, session)
    entry.manager = session
    if (!namingUnconfirmed) entry.managerName = name
    delivered(entry, payload.view, payload.prompt, 'journaled')
    if (!t && i.delegation?.kind === 'iteration') {
      i.delegation.actor = session
      i.delegation.receipt = 'journaled'
    }
  })
  return namingUnconfirmed ? '已保留原会话，显示名称待核对' : undefined
}
/** 先保存发出的视图。回查只确认该视图，之后的变动单独计算。 */
export async function shareManagers(
  s: Snapshot,
  i: Iteration,
  env: Environment,
  rows: Ticket[],
  includeIteration = true,
) {
  const p = find(s.projects, i.project, '项目')
  let resolved = false
  for (const t of [...rows, ...(includeIteration ? [undefined] : [])]) {
    const actor: Target = t ? s.management[t.id] : i
    if (!actor.manager) continue
    const order =
      !t && i.delegation?.kind === 'iteration' && i.delegation.status === 'waiting' ? i.delegation : undefined
    if (!context(s, t ? { ticket: t.id } : { iteration: i.id }).values['bot.notifyManagers'] && !order)
      continue
    const key = 'share/' + (t?.id || i.id)
    const old = s.pending.find((x) => x.key === key)
    if (old) {
      ensure(old.delivery && old.requestId, '原交接结果未知，请先核对原消息，禁止重复投递')
      await recoverHandoff(s, key, old.requestId, env)
      s.pending = s.pending.filter((x) => x !== old)
      await env.repo.save(s, 'handoff', key, '已核对上次投递')
    }
    const { prompt, view, send } = transfer(s, i, t)
    if (!send || (order?.receipt && actor.handoff === hash(view))) continue
    if (!resolved) {
      await resolveWorkspace(s, p, i, i.workspace, env)
      resolved = true
    }
    await env.native.show(actor.manager, i.workspace)
    const item: Snapshot['pending'][number] = {
      key,
      action: 'initialize',
      detail: '更新总管资料与分工',
      delivery: { brief: view, session: actor.manager, summary: prompt },
    }
    s.pending.push(item)
    await env.repo.save(s, 'pending', key, item.detail)
    try {
      item.requestId = await env.native.share(actor.manager, prompt)
    } catch (e) {
      if (env.native.denied(e)) {
        s.pending = s.pending.filter((x) => x !== item)
        await env.repo.save(s, 'refused', key, '宿主明确拒绝，未投递。保留旧版交接基线。')
        throw Error('宿主明确拒绝投递，未发送。请检查原会话权限后重新预览变更。')
      }
      const req = env.native.requestOf(e)
      if (req) {
        item.requestId = req
        await env.repo.save(s, 'waiting', key, '投递结果待查')
      }
      throw e
    }
    await env.repo.save(s, 'waiting', key, '已收到投递编号')
    delivered(actor, view, prompt, item.requestId)
    if (order) order.receipt = item.requestId
    s.pending = s.pending.filter((x) => x !== item)
    await env.repo.save(s, 'handoff', key, '已交接变更')
  }
}
export async function recoverHandoff(s: Snapshot, key: string, requestId: string, env: Environment) {
  const last = s.events.at(-1),
    item = s.pending.find((x) => x.key === key)
  const original = item?.delivery
  ensure(original || (last?.op === 'pending' && last.target === key), '原投递不可核对，不能按新内容确认')
  const target = key.slice('share/'.length)
  const ticket = s.ledger.tickets.find((t) => t.id === target)
  const i = find(s.iterations, ticket?.iteration ?? target, '原迭代')
  const p = find(s.projects, i.project, '原项目')
  const actor = ticket ? s.management[target] : i
  ensure(
    (!item?.requestId || item.requestId === requestId) && (!original || original.session === actor.manager),
    '原消息或会话不匹配',
  )
  await resolveWorkspace(s, p, i, i.workspace, env)
  await env.native.show(actor.manager, i.workspace)
  await env.native.verifyShare(actor.manager, requestId)
  if (original && !item?.requestId) await env.native.verifyText(actor.manager, i.workspace, original.summary)
  delivered(actor, original?.brief || brief(s, i, ticket), original?.summary || '沿用旧交接', requestId)
  if (!ticket && i.delegation && original?.summary.includes(i.delegation.ref))
    i.delegation.receipt = requestId
  return '已确认原总管接收，免重发。'
}
export function managerTitle(s: Snapshot, i: Iteration, t?: Ticket) {
  const name = managerName(i, t, context(s, t ? { ticket: t.id } : { iteration: i.id }).values)
  if (!t) return name
  const duplicate = s.ledger.tickets.some(
    (x) =>
      x !== t &&
      x.iteration === i.id &&
      sameName(managerName(i, x, context(s, { ticket: x.id }).values), name),
  )
  return duplicate ? name + ' · ' + t.id : name
}
function roleScope(s: Snapshot, i: Iteration) {
  const p = find(s.projects, i.project, '项目')
  return hash([
    i.id,
    i.workspace,
    p.id,
    p.root,
    p.enabled,
    p.orcaProject,
    brief(s, i),
    context(s, { iteration: i.id }).values,
    s.ledger.tickets.filter((x) => x.iteration === i.id).map((t) => s.management[t.id].config),
  ])
}
function authorizedRows(s: Snapshot, i: Iteration, ids: string[]) {
  return ids.map((id) =>
    find(
      s.ledger.tickets.filter((t) => t.iteration === i.id),
      id,
      '原需求',
    ),
  )
}

interface BatchItem {
  ticket: string
  title: string
  action: 'bound' | 'reuse' | 'create' | 'review'
  reason?: string
}
const batchAction = { bound: '已绑定', reuse: '复用', create: '新建', review: '待核对' } as const

/** 只处理用户点名的需求。预览和提交均由原迭代总管的角色入口保护。 */
export async function planManagerBatch(s: Snapshot, i: Iteration, a: Args, env: Environment) {
  const p = find(s.projects, i.project, '原项目')
  ensure(p.enabled && i.manager && i.selector, '请先绑定已启用项目的迭代总管和工作区')
  ensure(
    Array.isArray(a.tickets) &&
      a.tickets.length > 0 &&
      a.tickets.length <= 20 &&
      new Set(a.tickets).size === a.tickets.length,
    '请选择 1 至 20 个不重复的需求编号',
  )
  const rows = authorizedRows(s, i, a.tickets.map((value) => str(value, '需求编号')))
  ensure(new Set(rows).size === rows.length, '需求编号重复')
  const bindings = a.bindings ?? {}
  plain(bindings)
  safe(bindings)
  for (const [id, session] of Object.entries(bindings))
    ensure(
      rows.some((t) => t.id === id) &&
        typeof session === 'string' &&
        /^orca_session_id:[\w][\w.-]*$/.test(session),
      '会话映射与所选需求不一致',
    )
  ensure(new Set(Object.values(bindings)).size === Object.keys(bindings).length, '同一会话不能绑定多个需求')
  const w = await resolveWorkspace(s, p, i, i.workspace, env)
  ensure(selector(w) === i.selector, '工作区映射变化，请先核对')
  ensure(
    !i.delegation || i.delegation.status === 'done',
    '原交接仍在处理中，请先核对原记录或撤销授权',
  )
  await env.native.show(i.manager, i.workspace)
  const chats = await env.native.chats(i.selector)
  const plans = await Promise.all(
    rows.map(async (t) => {
      const entry = s.management[t.id]
      const known = strOrEmpty(bindings[t.id])
      const name = managerTitle(s, i, t)
      const item: BatchItem = { ticket: t.id, title: short(t.title), action: 'review' }
      if (s.pending.some((x) => x.key === 'manager/' + t.id)) {
        item.reason = '上次创建结果未知，请先核对原操作与原会话 ID'
      } else if (entry.manager || known) {
        try {
          ensure(!entry.manager || !known || entry.manager === known, '不能替换已绑定总管')
          if (!entry.manager) ensure(!hold(t), hold(t))
          const session = await env.native.show(known || entry.manager, i.workspace)
          assignable(s, i, t, session)
          item.action = entry.manager ? 'bound' : 'reuse'
          return { item, t, name, session }
        } catch (error) {
          item.reason = clean(error instanceof Error ? error.message : '会话归属待核对')
        }
      } else if (hold(t)) item.reason = hold(t)
      else if (context(s, { ticket: t.id }).values['bot.reuse'] === '仅复用')
        item.reason = '偏好为仅复用，请先核对并选定现有会话'
      else if (chats.some((chat) => sameName(chat.name, name)))
        item.reason = '发现同名会话，请核对归属并按 ID 绑定'
      else item.action = 'create'
      return { item, t, name, session: '' }
    }),
  )
  const items = plans.map(({ item }) => item)
  const detail = [
    i.version + ' · ' + p.name + ' · 核对 ' + items.length + ' 个需求总管',
    ...items.map(
      ({ ticket, title, action, reason }) =>
        ticket + ' ' + title + ' · ' + batchAction[action] + (reason ? ' · ' + reason : ''),
    ),
    '仅处理这批需求，不启动 Worker。创建及发送消息可能消耗模型额度。',
  ].join('\n')
  const proof = hash([
    i.id,
    i.workspace,
    i.manager,
    plans.map(({ item, name, session }) => [item, name, session]),
  ])
  const run = async () => {
    const result: (BatchItem & { outcome: 'ready' | 'review' | 'pending' | 'deferred' })[] = []
    let interrupted = false
    for (const { t, item, name, session } of plans) {
      if (item.action === 'review') {
        result.push({ ...item, outcome: 'review' })
        continue
      }
      if (interrupted) {
        result.push({ ...item, outcome: 'deferred' })
        continue
      }
      try {
        const warning =
          item.action === 'create' ? await ensureManager(s, i, t, name, env, true, undefined, true) : undefined
        if (item.action === 'reuse') {
          await ensureManager(s, i, t, name, env, false, session)
          await env.repo.save(s, 'coordinate', t.id, '按稳定 ID 复用需求总管')
        }
        await shareManagers(s, i, env, [t], false)
        result.push({ ...item, ...(warning ? { reason: warning } : {}), outcome: 'ready' })
      } catch (error) {
        // 读取已落盘的占位。存储失败或修订冲突时，原快照不可继续写入。
        ensure(hash(await env.repo.load()) === hash(s), '保存状态待核对，请重新读取原需求')
        const pending = s.pending.some((x) => x.key === 'manager/' + t.id || x.key === 'share/' + t.id)
        const reason = clean(error instanceof Error ? error.message : '需求总管操作失败')
        result.push({ ...item, reason, outcome: pending ? 'pending' : 'review' })
        interrupted = true
      }
    }
    const ready = result.filter((row) => row.outcome === 'ready').length
    const message =
      '已核对 ' + ready + ' / ' + items.length + ' 个需求总管。' +
      (ready < items.length ? '其余按列表核对或补齐。' : '') + '未启动 Worker。'
    return { items: result, message }
  }
  return { detail, proof, items, run }
}

async function coordinate(
  s: Snapshot,
  i: Iteration,
  rows: Ticket[],
  create: boolean,
  bindings: Args,
  env: Environment,
) {
  ensure(i.manager, '请先绑定迭代总管')
  for (const t of rows) {
    if (hold(t) && !s.management[t.id].manager) continue
    await ensureManager(s, i, t, managerTitle(s, i, t), env, create, strOrEmpty(bindings[t.id]))
    await env.repo.save(s, 'coordinate', t.id, '按需求身份核对总管')
  }
  await shareManagers(
    s,
    i,
    env,
    s.ledger.tickets.filter((x) => x.iteration === i.id),
  )
}
export async function stewardFor(s: Snapshot, p: Project, env: Environment) {
  const record = projectBot(s, p)
  ensure(
    record?.id &&
      record.status === '已绑定' &&
      record.proof &&
      record.project === p.id &&
      record.root === p.root,
    '请在向导重新核对本项目管家',
  )
  const roster = await env.native.roster()
  const matches = roster.bots.filter((b) => b.local && b.id === record.id)
  ensure(
    matches.length === 1 && !matches[0].paused && matches[0].proof === record.proof,
    '原管家不可用或用途已变，请核实本机绑定',
  )
  return record.id
}
export async function continueRole(s: Snapshot, i: Iteration, actor: string, ref: string, env: Environment) {
  const order = i.delegation
  const p = find(s.projects, i.project, '原项目')
  ensure(p.enabled && order?.actor === actor && order.ref === ref, '此会话没有该交接授权')
  ensure(hasAccess(i, { kind: 'handoff', id: ref }), '原交接授权已结束，请从面板核对')
  if (order.status === 'done') return '已完成原交接，没有重复创建。'
  ensure(order.scope === roleScope(s, i), '已授权的范围变化，请在面板重新核对交接')
  const rows = authorizedRows(s, i, order.tickets)
  if (order.kind === 'bot') {
    ensure(
      (await stewardFor(s, p, env)) === actor && order.status === 'waiting',
      '原管家身份变化或已提交，请回查',
    )
    const plan = await initialize(s, p, order.args, env, order)
    order.status = 'started'
    await env.repo.save(s, 'steward', i.id, '已核实本项目管家，开始处理版本入口')
    const message = await plan.run()
    if (i.delegation === order) {
      order.status = 'done'
      finishPermit(i, { kind: 'handoff', id: ref })
    }
    await env.repo.save(s, 'steward', i.id, '管家已交接版本入口')
    return message
  }
  ensure(i.manager === actor, '请由原迭代总管接续')
  await resolveWorkspace(s, p, i, i.workspace, env)
  await env.native.show(actor, i.workspace)
  order.status = 'started'
  await env.repo.save(s, 'coordinate', i.id, '迭代总管已接收分工')
  await coordinate(s, i, rows, order.args.create === true, order.args.bindings as Args, env)
  order.status = 'done'
  finishPermit(i, { kind: 'handoff', id: ref })
  await env.repo.save(s, 'coordinate', i.id, '迭代总管已核对各需求归属')
  return '已核对 ' + rows.length + ' 个需求的归属，未派工。'
}
export async function initialize(
  s: Snapshot,
  p: Project,
  a: Args,
  env: Environment,
  continuation?: Delegation,
  single?: string,
) {
  const version = str(a.version, '版本')
  const existing = one(
    s.iterations.filter((x) => x.project === p.id && x.version === version),
    '同项目版本',
  )
  ensure(!a.iteration || a.iteration === existing?.id, '迭代 ID 与目标版本不一致')
  ensure(!a.ticket && !a.once && !a.level, '初始化只接受项目和目标迭代范围')
  const i: Iteration = existing ?? {
    id: hash([p.id, version]).slice(0, 32),
    version,
    project: p.id,
    workspace: '',
    selector: '',
    manager: '',
    config: {},
  }
  if (!existing) {
    ensure(!s.iterations.some((row) => row.id === i.id), '版本曾经改名，请先核对原 ID')
    s.iterations.push(i)
  }
  if (!continuation) {
    s.selected = p.id
    s.current = i.id
  }
  const { values } = context(s, { iteration: i.id })
  const workspaceName = formatName(String(values['name.workspace']), {
    version,
    title: p.name,
    id: i.id,
    stage: '',
  })
  const mode = a.mode ?? (a.workspace ? 'existing' : 'record')
  ensure(mode === 'record' || mode === 'folder' || mode === 'shared' || mode === 'existing', '工作区模式无效')
  ensure(
    !a.dedicated || (mode === 'folder' && !i.shared && !a.workspace && (!i.workspace || i.versionPath)),
    '独立目录与当前工作区模式冲突',
  )
  ensure(
    mode !== 'shared' ||
      (a.project === p.id && !a.workspace && !i.versionPath && (!i.workspace || sharedId(i.workspace))),
    '请明确原项目，不能用新建替换已有绑定',
  )
  ensure(!a.replay || (mode === 'shared' && !i.workspace), '只可回放未完成的共享工作区请求')
  if (mode !== 'record' && !a.replay)
    ensure(!s.pending.some((x) => x.shared?.iteration === i.id), '上次版本创建结果未知，请先核对原操作')
  const links = a.links ? changeLinks(s, i, undefined, a.links) : []
  const intakeResult = await intake(s, i, a)
  const rows = single
    ? authorizedRows(s, i, [single])
    : continuation
      ? authorizedRows(s, i, continuation.tickets)
      : intakeResult.rows
  const layered =
    mode !== 'record' &&
    (a.delegate === true || a.steward === true || (a.delegate === undefined && i.layered === true))
  const access = duration(values.roleDuration)
  if (layered) checkGrant(i, access)
  const bot = a.steward === true && !i.manager && mode !== 'record' ? await stewardFor(s, p, env) : ''
  const prior = i.delegation
  if (!continuation && mode !== 'record' && prior && prior.status !== 'done') {
    ensure(prior.scope === roleScope(s, i), '旧交接范围变化，请先在面板撤销旧授权再重新预览')
    ensure(layered, '已有本人交接，请勿重复代办')
  }
  const create = (a.createManagers ?? values['bot.autoCreate']) === true && values['bot.reuse'] !== '仅复用'
  const createTickets = (a.createRequirements ?? values['bot.createRequirements']) === true
  const bindings = a.bindings ?? {}
  plain(bindings)
  for (const [key, session] of Object.entries(bindings)) {
    ensure(
      (key === 'iteration' || rows.some((t) => t.id === key)) &&
        typeof session === 'string' &&
        /^orca_session_id:[\w][\w.-]*$/.test(session),
      '会话映射与目标版本不一致',
    )
  }
  const names = new Map(rows.map((t) => [t.id, managerTitle(s, i, t)]))
  const manager = managerName(i, undefined, values)
  if (create && createTickets && mode !== 'record')
    ensure(![...names.values()].includes(manager), '总管名称冲突，请调整命名模板')
  ensure(new Set(Object.values(bindings)).size === Object.keys(bindings).length, '同一总管不能绑定多个范围')
  // 旧版 folder 已登记且尚未返回工作区的记录仍可继续。新版本不能靠路径继承旧版工作区。
  const createShared =
    !i.workspace &&
    (mode === 'shared' || (mode === 'folder' && !a.dedicated && !a.workspace && !existing && !!p.orcaProject))
  if (createShared) ensure(!Object.keys(bindings).length, '已有总管请先选择其工作区，不能绑定到新建版本')
  const shared = createShared ? await planShared(s, p, i, workspaceName, a, env) : undefined
  const plan =
    shared ?? (mode === 'record' ? undefined : await bindVersion(s, p, i, a, workspaceName, mode, env, false))
  if (plan && 'workspace' in plan && plan.workspace && sharedId(plan.workspace.id)) {
    for (const ticket of [undefined, ...rows]) {
      const entry = ticket ? s.management[ticket.id] : i
      const session = strOrEmpty(bindings[ticket?.id || 'iteration']) || entry.manager
      if (!session) continue
      ensure(!entry.manager || entry.manager === session, '禁止替换原总管')
      assignable(s, i, ticket, session)
      await env.native.show(session, plan.workspace.id)
    }
  }
  if (continuation)
    ensure(continuation.plan === hash(plan?.detail ?? ''), '工作区或注册目标已变化，请重新预览')
  const board = mode === 'record' ? '' : boardOffer(i, values)
  const reading =
    plan && !single && !continuation && (create || i.manager || bindings.iteration)
      ? managerReadiness(s.bridge, i, await env.mcpStatus?.().catch(() => undefined))
      : []
  const detail = [
    (existing ? '复用' : '创建') + '迭代 ' + version + ' · ' + p.name,
    !plan
      ? '仅登记，不调用宿主'
      : shared
        ? (a.replay
            ? '仅回放原请求'
            : (p.orcaProject ? '' : '先注册本机文件夹项目，再') + '建立共享工作区 ' + workspaceName) +
          '。共用原目录，不建分支，不执行初始化脚本。'
        : mode === 'folder' && !i.workspace && !a.workspace
          ? (a.dedicated ? '创建并注册独立版本目录 ' + workspaceName : '注册或找回原文件夹工作区') +
            '，不创建 Git 分支。'
          : '核对并复用已有工作区 ' +
            ('workspace' in plan ? plan.workspace?.name || workspaceName : workspaceName),
    ...links,
    intakeResult.detail,
    ...(board ? [board] : []),
    ...reading,
    ...(plan
      ? [
          layered
            ? (bot ? '交由已核实的初始化管家处理版本入口。' : '插件代办版本入口。') +
              '由迭代总管本人按分工确认建立需求总管。需配套 Skill。本版授权同账户角色通道 ' +
              permitLabel(i, access) +
              '，不开启 MCP。'
            : '插件按分工代办管理会话，不使用 Bot 或 MCP。',
          (create ? '按 ID 复用或创建 ' : '仅复用 ') +
            manager +
            '。' +
            (createTickets ? [...names.values()].join('、') : '需求总管按需建立'),
          '只交接分工与资料摘要，不启动阶段 Worker。创建及发送消息可能消耗模型额度。',
        ]
      : []),
  ].join('\n')
  const run = async () => {
    if (mode === 'record') return '已登记 ' + version + ' · ' + rows.length + ' 个需求'
    if (layered) {
      // 管家接力仅沿用既有授权。新确认的单次授权要等生成交接单后才能绑定。
      if (!continuation && access !== 'once') authorize(i, access)
      i.layered = true
      if (!continuation && prior && prior.status !== 'done') {
        if (access === 'once') authorize(i, access, { kind: 'handoff', id: prior.ref })
        await env.enableRoles?.()
        return '原交接 ' + prior.ref + ' 待核对，未重复投递。请原会话用 SprintKit 技能接续。'
      }
      if (access !== 'once') await env.enableRoles?.()
    } else i.layered = false
    if (bot) {
      const order: Delegation = {
        kind: 'bot',
        plan: hash(plan?.detail ?? ''),
        ref: randomUUID().slice(0, 8),
        scope: roleScope(s, i),
        actor: bot,
        args: {
          project: p.id,
          iteration: i.id,
          version,
          mode: createShared ? 'shared' : mode,
          ...(a.workspace ? { workspace: a.workspace } : {}),
          dedicated: !!a.dedicated,
          createManagers: create,
          createRequirements: createTickets,
          bindings,
          delegate: true,
          ...(a.replay ? { replay: true } : {}),
        },
        tickets: rows.map((t) => t.id),
        status: 'waiting',
      }
      i.delegation = order
      if (access === 'once') {
        authorize(i, access, { kind: 'handoff', id: order.ref })
        await env.enableRoles?.()
      }
      await env.repo.save(s, 'steward', i.id, '已授权管家核对版本入口，等待投递')
      const message =
        '请用 SprintKit 技能执行初始化 ' +
        order.ref +
        '，只创建或找回 ' +
        short(version) +
        ' 的版本入口与迭代总管。交接后停止，不建需求会话、不派工。'
      try {
        order.receipt = await env.native.handoffBot(bot, message)
      } catch (e) {
        if (env.native.denied(e)) {
          delete i.delegation
          finishPermit(i, { kind: 'handoff', id: order.ref })
          await env.repo.save(s, 'refused', i.id, '宿主拒绝向管家投递，未执行')
          throw Error('宿主明确拒绝管家投递，请选择插件代办版本入口。')
        }
        throw Error('管家投递结果未知，请核对原管家。未创建工作区，勿重发。')
      }
      i.stewardReceipt = { actor: bot, ref: order.ref, message, receipt: order.receipt }
      return '已交给初始化管家，等待核对版本入口。未启动阶段。'
    }
    await env.repo.save(s, 'intake', i.id, '登记版本与实际任务')
    const workspace = shared
      ? await shared.run()
      : (await bindVersion(s, p, i, a, workspaceName, mode, env, true)).workspace
    if (!workspace)
      return '已保留项目与需求。请在 Orca 打开该目录的文件夹工作区，再按 ID 选择并继续。没有创建 Git 分支。'
    if (!shared) await env.repo.save(s, 'workspace', i.id, '核对工作区 ' + workspace.id)
    await autoBoard(s, p, i, env)
    const need = rows.some(
      (t) => !hold(t) && !s.management[t.id].manager && ((create && createTickets) || bindings[t.id]),
    )
    const assigned = layered && need
    if (assigned) {
      i.delegation = {
        kind: 'iteration',
        ref: randomUUID().slice(0, 8),
        actor: i.manager,
        scope: roleScope(s, i),
        args: { create: create && createTickets, bindings },
        tickets: rows.map((t) => t.id),
        status: 'waiting',
      }
      if (continuation) transferPermit(i, continuation.ref, i.delegation.ref)
      else if (access === 'once') {
        authorize(i, access, { kind: 'handoff', id: i.delegation.ref })
        await env.enableRoles?.()
      }
    }
    await ensureManager(s, i, undefined, manager, env, create, strOrEmpty(bindings.iteration))
    if (!i.manager) {
      if (i.delegation) finishPermit(i, { kind: 'handoff', id: i.delegation.ref })
      delete i.delegation
      return '已绑定工作区。请绑定迭代总管后继续，已保留任务与工作区'
    }
    if (assigned) {
      i.delegation!.actor = i.manager
      await env.repo.save(s, 'coordinate', i.id, '等待迭代总管确认分工')
      await shareManagers(s, i, env, [])
      return '已交接 ' + version + '，等待迭代总管按分工建立或复用需求总管。未启动阶段。'
    }
    if (layered)
      await shareManagers(
        s,
        i,
        env,
        s.ledger.tickets.filter((t) => t.iteration === i.id),
      )
    else await coordinate(s, i, rows, create && createTickets, bindings, env)
    return (
      '已交接 ' +
      version +
      ' · ' +
      rows.filter((t) => s.management[t.id].manager).length +
      ' / ' +
      rows.length +
      ' 个需求总管，执行阶段按需启动'
    )
  }
  return { detail, run, iteration: i, proof: hash([intakeResult.proof, plan?.detail, bot, names.size]) }
}

/** 历史改名只作用于当前版本有明确映射、当前主机能确认聊天 ID 的记录。 */
export async function renameHistory(s: Snapshot, i: Iteration, a: Args, env: Environment) {
  ensure(i.selector, '请先绑定版本工作区')
  const w = await resolveWorkspace(s, find(s.projects, i.project, '项目'), i, i.workspace, env)
  ensure(selector(w) === i.selector, '工作区映射变化')
  const chats = await env.native.chats(i.selector)
  const proposed: { session: string; name: string; entry?: Target }[] = []
  const omitted: string[] = []
  if (!a.ticket && i.manager)
    proposed.push({
      session: i.manager,
      name: managerName(i, undefined, context(s, { iteration: i.id }).values),
      entry: i,
    })
  for (const t of s.ledger.tickets.filter((t) => t.iteration === i.id && (!a.ticket || t.id === a.ticket))) {
    const fields = context(s, { ticket: t.id }).values,
      m = s.management[t.id]
    if (m.manager) proposed.push({ session: m.manager, name: managerName(i, t, fields), entry: m })
    if (a.workers === true)
      for (const job of s.assignments.filter((j) => j.ticket === t.id)) {
        const session = job.receipt.session
        if (!session) {
          omitted.push(t.id + ' ' + job.stage.label + ' 没有可核对的聊天地址')
          continue
        }
        if (proposed.some((x) => x.session === session)) continue
        proposed.push({
          session,
          name: formatName(String(fields['name.worker']), {
            version: i.version,
            title: shortTitle(t.title),
            stage: job.stage.label,
            id: t.externalId,
          }),
        })
      }
  }
  const updates: { chat: string; session: string; name: string; from: string; entry?: Target }[] = []
  for (const item of proposed) {
    const chat = one(
      chats.filter((row) => row.session === item.session),
      '聊天 ID',
    )
    if (!chat?.chat) {
      omitted.push(item.name + ' 缺原生聊天 ID')
      continue
    }
    if (chat.name === item.name) continue
    ensure(
      !proposed.some((x) => x !== item && x.name === item.name) &&
        !chats.some((row) => row.session !== item.session && row.name === item.name),
      '新名称冲突，请在模板中加入 {id}',
    )
    await env.native.show(item.session, i.workspace)
    updates.push({ ...item, chat: chat.chat, from: chat.name })
  }
  return {
    detail:
      '改名范围 ' +
      i.version +
      '。' +
      updates.map((x) => x.from + ' → ' + x.name).join('、') +
      '。跳过 ' +
      omitted.join('、'),
    run: async () => {
      for (const row of updates)
        await journal(s, env, 'rename/' + row.session, '改名 ' + row.name, async () => {
          await env.native.renameChat(row.chat, row.name)
          if (row.entry) row.entry.managerName = row.name
        })
      return '已处理 ' + updates.length + ' 个聊天，跳过 ' + omitted.length + ' 个'
    },
  }
}
