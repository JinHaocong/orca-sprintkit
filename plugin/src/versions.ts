import { realpath } from 'node:fs/promises'
import { folderIdentity } from './folder-cli.ts'
import { ensure, formatName } from './settings.ts'
import { type Repository } from './store.ts'
import { context, type Iteration, type Project, type Snapshot } from './state.ts'
import { selector, type Inventory, type Workspace } from './projects.ts'
import { type Native } from './native.ts'
import type { ManagerMcpStatus } from './role-access.ts'

export interface Environment {
  reconcile?: (s: Snapshot, row: Snapshot['assignments'][number]) => Promise<boolean>
  enableRoles?: () => Promise<void>
  mcpStatus?: (refresh?: boolean) => Promise<ManagerMcpStatus>
  repo: Repository
  native: Native
  inventory: () => Promise<Inventory>
}

export async function versions(p: Project, env: Environment, allowRegistration = false) {
  const inv = await env.inventory()
  const ref = await folderIdentity(p, inv)
  const repoId = ref?.repoId
  if (!repoId || !ref) {
    ensure(allowRegistration, '请先接入本机已注册的文件夹项目')
    return { repoId: '', rows: [] as Workspace[], folders: [] as Workspace[] }
  }
  const rows = await env.native.folders.list(ref)
  const byId = new Map(rows.map((w) => [w.id, w]))
  const folders: Workspace[] = []
  const seen = new Set<string>()
  for (const w of inv.workspaces) {
    const listed = byId.get(w.id)
    if (!listed && w.projectId !== repoId && w.path !== p.root) continue
    ensure(
      !seen.has(w.id) &&
        w.path === p.root &&
        (!w.projectId || w.projectId === repoId) &&
        (w.hostId === 'local' || (w.kind === 'folder' && w.hostId === null)) &&
        !w.branch,
      '宿主工作区有重复 ID、非本机记录或项目路径冲突',
    )
    seen.add(w.id)
    if (listed) ensure(listed.name === w.name, 'CLI 与宿主工作区名称不一致，请等待同步')
    else {
      ensure(w.kind === 'folder' && !w.id.includes('::workspace:'), '宿主与版本列表不一致，请先核对归属')
      folders.push(w)
    }
  }
  if (p.workspace) {
    const bound = [...rows, ...folders].find((w) => w.id === p.workspace)
    ensure(bound && selector(bound) === p.selector, '原项目工作区绑定已失效，停止操作')
  } else ensure(!p.selector, '项目工作区选择器缺少原始 ID')
  return { repoId, rows, folders }
}

export function sharedId(id: string) {
  return id.includes('::workspace:')
}

export function available(s: Snapshot, i: Iteration, id: string) {
  ensure(
    !i.versionPath &&
      !i.versionProject &&
      (!i.workspace || i.workspace === id) &&
      (!i.selector || i.selector === 'id:' + id),
    '该版本已有其他工作区或独立目录，不能替换',
  )
  ensure(
    !s.pending.some(
      (x) =>
        x.shared &&
        x.shared.iteration !== i.id &&
        (x.shared.receiptId === id ||
          (id.startsWith(x.shared.repoId + '::' + x.shared.root + '::workspace:') &&
            !x.shared.before.includes(id))),
    ),
    '该工作区可能属于另一待核对操作',
  )
  ensure(
    !s.iterations.some((other) => other !== i && other.workspace === id),
    '该工作区已属于其他版本，不能接管',
  )
}

export function attachVersion(s: Snapshot, p: Project, i: Iteration, w: Workspace) {
  available(s, i, w.id)
  ensure(
    w.projectId && sharedId(w.id) && (!p.orcaProject || p.orcaProject === w.projectId),
    '工作区不属于当前文件夹项目',
  )
  p.orcaProject = w.projectId
  i.workspace = w.id
  i.selector = selector(w)
  i.shared = { repoId: w.projectId, root: w.path, name: w.name }
}

/** 对话、面板、调度和历史操作只认已绑定 ID。CLI 新版本可先于宿主侧栏出现。 */
export async function resolveWorkspace(s: Snapshot, p: Project, i: Iteration, id: string, env: Environment) {
  ensure(id, '请先绑定工作区')
  ensure(!s.pending.some((x) => x.shared?.iteration === i.id), '版本创建结果未知，请先核对原操作')
  if (sharedId(id)) {
    available(s, i, id)
    const { rows } = await versions(p, env)
    const w = rows.find((row) => row.id === id)
    ensure(w, '原版本工作区不可见，请核对完整 ID')
    if (!i.workspace) {
      const template = String(context(s, { iteration: i.id }).values['name.workspace'])
      ensure(
        w.name === formatName(template, { version: i.version, id: i.id, title: p.name, stage: '' }),
        '指定工作区名称与目标版本不一致，请先核实版本和命名模板',
      )
    }
    ensure(
      !i.shared || (i.shared.name === w.name && p.orcaProject === w.projectId && i.shared.root === w.path),
      '已绑定的工作区名称或归属变化，禁止自动接管或改名',
    )
    return w
  }
  ensure(!i.shared && !sharedId(i.workspace), '共享版本禁止更换工作区')
  const inv = await env.inventory()
  const matches = inv.workspaces.filter((w) => w.id === id)
  ensure(!inv.truncated && matches.length === 1, '原工作区不可见或 ID 不唯一，请核对绑定')
  const w = matches[0]
  selector(w)
  const projectId = i.versionProject || p.orcaProject
  ensure(
    (await realpath(w.path)) === (i.versionPath || p.root) &&
      (!projectId || !w.projectId || projectId === w.projectId),
    '工作区与项目或版本目录不符',
  )
  if (i.versionPath) ensure(w.kind === 'folder', '独立版本目录仅支持文件夹工作区')
  return w
}
