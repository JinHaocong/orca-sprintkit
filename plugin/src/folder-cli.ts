import { lstat, realpath } from 'node:fs/promises'
import { isAbsolute, join, resolve, dirname } from 'node:path'
import type { Args } from './domain.ts'
import type { Inventory, Workspace } from './projects.ts'
import { ensure, plain, str } from './settings.ts'
import type { Project, SharedIntent } from './state.ts'
import { localScope, verifyOwner } from './identity.ts'

export interface FolderIdentity {
  repoId: string
  root: string
}
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i
const opaque = /^[a-zA-Z0-9_][\w.-]*$/
const cap = 10000

function local(row: Args) {
  localScope(row)
  for (const key of ['hostId', 'environmentId', 'environment', 'host']) {
    const raw = row[key]
    if (raw === undefined) continue
    if (typeof raw === 'string') ensure(raw === 'local', '目标不在本机')
    else {
      plain(raw)
      ensure(
        (raw.kind === 'local' || raw.id === 'local') &&
          (!raw.kind || raw.kind === 'local') &&
          (!raw.id || raw.id === 'local'),
        '工作区主机身份不明确',
      )
    }
  }
  ensure(
    !row.addressUnavailable && (!row.address || (row.address as Args).environment === 'local'),
    '本机工作区缺少可信地址',
  )
  for (const k of ['sshConnectionId', 'sshHostId', 'remoteHostId', 'runtimeId', 'wslDistro'])
    ensure(row[k] == null || row[k] === '', '远程仓库不能创建本机共享版本')
}

function complete(row: Args, count?: number) {
  local(row)
  ensure(
    (row.truncated === undefined || row.truncated === false) &&
      !row.nextCursor &&
      !row.hasMore &&
      !row.partial,
    '宿主列表被截断，不能安全判重',
  )
  if (count !== undefined) {
    ensure(
      count < cap && [row.totalCount, row.total].every((v) => v === undefined || v === count),
      '列表数量不完整',
    )
  }
  if (row.scope !== undefined) {
    plain(row.scope)
    for (const k of ['uncovered', 'notCovered', 'unavailableHosts', 'missingHosts', 'excludedHosts']) {
      const missing = row.scope[k]
      ensure(!missing || (Array.isArray(missing) && missing.length === 0), '宿主查询范围不完整')
    }
  }
}
export function versionName(name: string) {
  ensure(
    str(name, '版本工作区名称') === name &&
      name.length <= 160 &&
      !/^[.-]$|^-|[\\/:\u0000-\u001f\u007f]/.test(name) &&
      name !== '..',
    '请输入不含路径、选项和控制符的版本工作区名',
  )
  return name
}
export function sameName(a: string, b: string) {
  return a.trim().normalize('NFKC').toLowerCase() === b.trim().normalize('NFKC').toLowerCase()
}
async function plainFolder(path: string) {
  ensure(
    isAbsolute(path) && (await realpath(path)) === path && (await lstat(path)).isDirectory(),
    '文件夹真实路径已变化或并非本地目录',
  )
  ensure(!path.includes('::workspace:'), '目录包含工作区分隔符，无法区分身份')
  for (let dir = path; ; dir = dirname(dir)) {
    const git = await lstat(join(dir, '.git')).catch((error) => {
      if (error.code !== 'ENOENT') throw error
    })
    ensure(!git, '检测到 Git 标记，禁止自动创建共享版本')
    if (dir === dirname(dir)) break
  }
}
/** 项目目录是受信任的类型来源。工作区列表对同一目录可能显示为 worktree 或 git。 */
export async function folderIdentity(p: Project, inv: Inventory, expected = p.orcaProject) {
  ensure(p.enabled && p.host === 'local' && p.report.path === p.root, '项目未启用或本机路径不一致')
  ensure(!['repo', 'worktree', 'git'].includes(p.report.kind), 'Git 项目不能自动创建共享版本')
  ensure(inv.truncated === false, '宿主项目或工作区列表不完整')
  await plainFolder(p.root)
  const matched = inv.projects.filter((x) => resolve(x.path) === p.root || (!!expected && x.id === expected))
  // 目录别名不能作为另一项目注册。只比较已列出的本机路径，不枚举目录内容。
  for (const other of inv.projects) {
    if (other.hostId !== 'local' || matched.includes(other) || !isAbsolute(other.path)) continue
    const canonical = await realpath(other.path).catch(() => undefined)
    ensure(canonical !== p.root, '已有项目通过目录别名指向相同位置，请按原 ID 核实')
  }
  if (!matched.length && !expected) {
    ensure(
      !p.workspace && !p.selector && !inv.workspaces.some((w) => w.path === p.root),
      '已有工作区的归属无法确认，禁止重复注册',
    )
    return
  }
  ensure(matched.length === 1, '未找到唯一的本机注册项目，请核对 ID 和路径')
  const row = matched[0]
  ensure(
    row.kind === 'folder' &&
      row.hostId === 'local' &&
      row.path === p.root &&
      (!expected || row.id === expected),
    '仅允许已核实身份、类型和路径的本机文件夹项目',
  )
  ensure(
    typeof row.id === 'string' &&
      opaque.test(row.id) &&
      inv.projects.filter((r) => r.id === row.id).length === 1,
    '项目 ID 无效',
  )
  return { repoId: row.id, root: p.root }
}

function validateTree(input: Args, ref: FolderIdentity, main: boolean) {
  local(input)
  verifyOwner(input, ref.repoId)
  ensure(
    input.path === ref.root &&
      input.branch === '' &&
      (input.head === undefined || input.head === '') &&
      (input.isBare === undefined || input.isBare === false) &&
      (input.isMainWorktree === undefined || input.isMainWorktree === main) &&
      input.parentWorktreeId == null,
    '工作区目录、Git 标记或层级不符',
  )
}

function validateVersion(input: unknown, ref: FolderIdentity, creation = false): Workspace {
  plain(input)
  const prefix = ref.repoId + '::' + ref.root + '::workspace:'
  const id = str(input.id, '工作区 ID')
  const main = !creation && input.isMainWorktree === true && id === ref.repoId + '::' + ref.root
  ensure(
    id === input.id && (main || (id.startsWith(prefix) && uuid.test(id.slice(prefix.length)))),
    '工作区 ID 不符合文件夹版本身份',
  )
  validateTree(input, ref, main)
  if (input.git !== undefined) {
    plain(input.git)
    validateTree(input.git, ref, main)
    ensure(input.git.isMainWorktree === main, '嵌套的主工作区标记不一致')
  }
  if (input.address !== undefined) {
    plain(input.address)
    ensure(input.address.worktree === 'id:' + id, '工作区地址与 ID 不匹配')
  }
  if (creation)
    ensure(
      typeof input.displayName === 'string' &&
        input.isMainWorktree === false &&
        input.parentWorktreeId === null,
      '创建回执缺少主工作区或父级信息',
    )
  const name = str(input.displayName ?? input.name, '工作区显示名')
  ensure(name === (input.displayName ?? input.name), '工作区名称不明确')
  return { id, name, path: ref.root, projectId: ref.repoId, kind: 'worktree', hostId: 'local' }
}
function registration(data: Args, ref: FolderIdentity) {
  complete(data)
  verifyOwner(data, ref.repoId)
  const row = data.repo
  plain(row)
  complete(row)
  verifyOwner(row, ref.repoId)
  ensure(
    row.id === ref.repoId && row.kind === 'folder' && row.path === ref.root,
    'repo show 未确认原文件夹项目，禁止创建',
  )
}
export class FolderCli {
  private readonly run: (args: string[]) => Promise<Args>
  constructor(run: (args: string[]) => Promise<Args>) {
    this.run = run
  }
  private async confirm(ref: FolderIdentity) {
    ensure(typeof ref.repoId === 'string' && opaque.test(ref.repoId), '缺精确项目 ID')
    await plainFolder(ref.root)
    const data = await this.run(['repo', 'show', '--repo', 'id:' + ref.repoId])
    registration(data, ref)
  }
  async list(ref: FolderIdentity) {
    await this.confirm(ref)
    const data = await this.run(['worktree', 'list', '--repo', 'id:' + ref.repoId, '--limit', String(cap)])
    const rows = data.worktrees
    ensure(Array.isArray(rows), '无法读取项目的版本工作区')
    complete(data, rows.length)
    verifyOwner(data, ref.repoId)
    const result = rows.map((row) => validateVersion(row, ref))
    ensure(new Set(result.map((w) => w.id)).size === result.length, '版本列表有重复身份')
    return result
  }
  /** 固定本地、精确项目、无父级、跳过项目脚本。此处从不接收任意 CLI 参数或派工的目标选择器。 */
  async issue(intent: SharedIntent) {
    const { repoId, root, name, requestId } = intent
    versionName(name)
    ensure(!intent.receiptId && !intent.invalid, '已收到回执，禁止重新创建')
    const rows = await this.list({ repoId, root })
    const matches = rows.filter((row) => sameName(row.name, name))
    if (!requestId)
      ensure(
        !matches.length && JSON.stringify(rows.map((w) => w.id).sort()) === JSON.stringify(intent.before),
        '工作区列表变化或已有同名版本，停止创建',
      )
    else
      ensure(
        opaque.test(requestId) && matches.length <= 1 && !matches.some((w) => intent.before.includes(w.id)),
        '恢复请求 ID 无效或原工作区有冲突',
      )
    await this.confirm({ repoId, root })
    const args = [
      'worktree',
      'create',
      '--repo',
      'id:' + repoId,
      '--name',
      name,
      '--no-parent',
      '--setup',
      'skip',
    ]
    if (requestId) args.push('--retry-request', requestId)
    const data = await this.run(args).catch((error) => {
      // 只接受创建请求自己的回放标识，不能把查询命令的错误当成已提交的创建。
      const id = (error as { requestId?: unknown })?.requestId
      if (!requestId && typeof id === 'string' && opaque.test(id)) intent.requestId = id
      throw error
    })
    try {
      complete(data)
      verifyOwner(data, repoId)
      const row = validateVersion(data.worktree, intent, true)
      ensure(
        row.name === name && !intent.before.includes(row.id),
        '回执不是本次请求的新版本，禁止接管旧工作区',
      )
      return row.id
    } catch (error) {
      intent.invalid = true
      throw error
    }
  }
}
