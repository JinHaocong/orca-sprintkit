import { sameName, versionName } from './folder-cli.ts'
import type { Args } from './domain.ts'
import { type Workspace } from './projects.ts'
import { ensure, str } from './settings.ts'
import { find, type Snapshot, type Project, type Iteration, type SharedIntent } from './state.ts'
import { hash } from './store.ts'
import { versions, attachVersion, available, sharedId, type Environment } from './versions.ts'

const named = (rows: Workspace[], name: string) => rows.filter((w) => sameName(w.name, name))
const ids = (rows: Workspace[]) => rows.map((w) => w.id).sort()

type Catalog = Awaited<ReturnType<typeof versions>>
function snapshot(c: Catalog) {
  return hash([c.repoId, [...c.rows, ...c.folders].map((row) => [row.id, row.name]).sort()])
}

function checkNew(s: Snapshot, p: Project, i: Iteration, c: Catalog, name: string) {
  ensure(!named([...c.rows, ...c.folders], name).length, '已有同名工作区，请核对原版本，明确选择已有 ID')
  for (const old of s.iterations.filter((x) => x.project === p.id && x !== i && sharedId(x.workspace))) {
    ensure(
      old.selector === 'id:' + old.workspace &&
        c.rows.some((w) => w.id === old.workspace && (!old.shared || w.name === old.shared.name)),
      '已有版本的工作区绑定已失效，请先核对',
    )
  }
}

function verified(s: Snapshot, i: Iteration, intent: SharedIntent, catalog: Catalog, id: string) {
  const matches = named([...catalog.rows, ...catalog.folders], intent.name)
  const w = catalog.rows.find((row) => row.id === id)
  ensure(
    catalog.repoId === intent.repoId &&
      w &&
      sharedId(id) &&
      w.name === intent.name &&
      matches.length === 1 &&
      !intent.before.includes(id) &&
      (!intent.receiptId || intent.receiptId === id),
    '工作区尚未同步、同名、非新增或与回执不符，保留待核对记录',
  )
  available(s, i, id)
  return w
}

export async function recoverVersion(s: Snapshot, intent: SharedIntent, a: Args, env: Environment) {
  const i = find(s.iterations, intent.iteration, '待核对版本')
  const p = find(s.projects, i.project, '目标项目')
  const c = await versions(p, env)
  ensure(!a.iteration || a.iteration === i.id, '需核对原迭代')
  ensure(!a.project || a.project === p.id, '需核对原项目')
  if (a.absent === true) {
    const acknowledged = a.otherWorkspaces ?? []
    ensure(
      Array.isArray(acknowledged) && acknowledged.every((id) => typeof id === 'string' && sharedId(id)),
      '请逐项核对其他新增版本的完整工作区 ID',
    )
    const original = intent.before.filter(sharedId)
    const latest = ids(c.rows.filter((w) => sharedId(w.id)))
    const extras = c.rows.filter((w) => sharedId(w.id) && !original.includes(w.id))
    ensure(
      !a.workspace &&
        !intent.receiptId &&
        !intent.invalid &&
        intent.before.every((id) => c.rows.some((row) => row.id === id)) &&
        hash(latest) === hash([...original, ...acknowledged].sort()) &&
        hash(ids(extras)) === hash([...acknowledged].sort()) &&
        !named([...c.rows, ...c.folders], intent.name).length,
      '清单变化或回执待核实。请独立核实其他新增版本 ID，不能以同名项或未知回执解除占位',
    )
    return (
      '已人工核实未创建 ' +
      intent.name +
      '，仅解除占位。其他新增版本 ' +
      (extras.map((w) => w.name + ' · ' + w.id).join('、') || '无')
    )
  }
  const id = str(a.workspace, '已核对的完整版本工作区 ID')
  const w = verified(s, i, intent, c, id)
  attachVersion(s, p, i, w)
  return '仅恢复原版本绑定 ' + w.name + ' · ' + id + '，请重新预览交接'
}

/** 新建和响应丢失后的回放共用检查点。回放只用宿主原 requestId，绝不降级为新请求。 */
export async function planShared(
  s: Snapshot,
  p: Project,
  i: Iteration,
  name: string,
  a: Args,
  env: Environment,
) {
  ensure(
    a.project === p.id && !a.dedicated && !a.workspace,
    '共享新建需明确项目，不能同时选择已有工作区或独立目录',
  )
  ensure(
    !i.workspace &&
      !i.selector &&
      !i.shared &&
      !i.versionPath &&
      !i.versionProject &&
      !i.manager &&
      !s.ledger.tickets.some((t) => t.iteration === i.id && s.management[t.id].manager) &&
      !s.assignments.some((j) => j.iteration === i.id),
    '当前版本已有绑定或历史，不能另建工作区',
  )
  versionName(name)
  const key = 'shared/' + i.id
  const pending = s.pending.find((x) => x.key === key)?.shared
  ensure(
    !s.pending.some(
      (x) =>
        x.key === 'register/' + p.id ||
        (x.shared?.root === p.root && x.key !== key) ||
        x.key === 'version/' + i.id ||
        x.key === 'directory/' + i.id,
    ),
    '原项目有待核对的操作，禁止重复创建',
  )
  if (a.replay)
    ensure(
      pending?.requestId &&
        !pending.receiptId &&
        !pending.invalid &&
        pending.name === name &&
        pending.version === i.version,
      '没有可安全回放的原始请求',
    )
  else ensure(!pending, '上次创建结果未知，请先核对原工作区或回放原请求')
  const current = await versions(p, env, !pending)
  if (!pending) checkNew(s, p, i, current, name)
  const detail =
    (current.repoId ? '本机文件夹项目 ' + current.repoId : '先注册本机文件夹项目') +
    ' · ' +
    p.root +
    '\n' +
    (pending ? '仅回放原请求 ' + pending.requestId : '新建独立工作区 ID') +
    ' · ' +
    name +
    '，共享原目录，不另建目录或 Git 分支，跳过 setup。版本清单 ' +
    snapshot(current).slice(0, 16)
  const run = async () => {
    let c = await versions(p, env, !current.repoId)
    ensure(snapshot(c) === snapshot(current), '预览后项目或工作区已变化，请重新确认')
    if (!c.repoId) {
      const regKey = 'register/' + p.id
      s.pending.push({ key: regKey, action: 'register', detail: '注册文件夹项目 ' + p.root })
      await env.repo.save(s, 'pending', regKey, p.root)
      p.orcaProject = await env.native.register(p.root)
      s.pending = s.pending.filter((x) => x.key !== regKey)
      await env.repo.save(s, 'register', p.id, p.orcaProject)
      c = await versions(p, env)
    }
    p.orcaProject = c.repoId
    const intent: SharedIntent = pending ?? {
      iteration: i.id,
      version: i.version,
      repoId: c.repoId,
      root: p.root,
      name,
      before: ids(c.rows),
    }
    if (!pending) {
      checkNew(s, p, i, c, name)
      s.pending.push({
        key,
        action: '创建共享版本工作区',
        detail: name + ' · ' + c.repoId + ' · ' + p.root,
        shared: intent,
      })
      await env.repo.save(s, 'pending', key, detail)
    }
    const live = await versions(p, env)
    ensure(snapshot(live) === snapshot(c), '待执行时工作区列表变化，请核对原操作')
    let created: string
    try {
      created = await env.native.folders.issue(intent)
    } catch (error) {
      await env.repo.save(s, 'uncertain', key, '创建未确认，请核对原请求和 ID')
      throw error
    }
    intent.receiptId = created
    await env.repo.save(s, 'receipt', key, created)
    const w = verified(s, i, intent, await versions(p, env), created)
    attachVersion(s, p, i, w)
    s.pending = s.pending.filter((x) => x.key !== key)
    await env.repo.save(s, 'workspace', i.id, '已核对并绑定 ' + w.id)
    return w
  }
  return { detail, run }
}
