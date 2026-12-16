import { settingsText } from './words.ts'
import { mkdir, realpath, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve, relative, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Args, RecordMap } from './domain.ts'
import type { Snapshot, Project } from './state.ts'
import { context, find } from './state.ts'
import { ensure, plain, presets, safe, str, validate } from './settings.ts'
import { detect, scan } from './probe.ts'
import { hash } from './store.ts'
export interface Workspace {
  id: string
  name: string
  path: string
  hostId: string | null
  kind: string
  projectId?: string | null
  branch?: string | null
}
export interface Inventory {
  workspaces: Workspace[]
  projects: { id: string; name: string; path: string; hostId: string | null; kind?: string }[]
  truncated: boolean
}
export function selector(w: Workspace) {
  ensure(!w.hostId || w.hostId === 'local', '远程工作区请在目标主机安装并绑定 SprintKit')
  if (w.id.includes('::workspace:')) return 'id:' + w.id
  return w.kind === 'folder' ? (w.id.startsWith('folder:') ? w.id : 'folder:' + w.id) : 'id:' + w.id
}
export function list(input: unknown) {
  ensure(Array.isArray(input) && input.every((v) => typeof v === 'string' && v.trim()), '应为文本列表')
  return input as string[]
}
export function textMap(input: unknown) {
  plain(input)
  ensure(
    Object.values(input).every((v) => typeof v === 'string'),
    '字段必须为文本',
  )
  return input as RecordMap
}
export async function addProject(s: Snapshot, a: Args, commit: boolean) {
  const path = str(a.path, '目录')
  ensure(isAbsolute(path), '请输入绝对路径')
  const config = a.preset ? getPreset(s, a.preset) : {}
  const parent = a.parent ? find(s.projects, a.parent, '上级项目').id : ''
  if (a.create === true) {
    ensure(!['.', '..', ''].includes(basename(path)), '无效目录名')
    const dest = join(await realpath(dirname(path)), basename(path))
    const exists = await stat(dest).catch((e) => {
      if (e.code !== 'ENOENT') throw e
    })
    if (!exists) {
      const name = a.name ? str(a.name, '名称') : basename(path)
      ensure(!s.projects.some((x) => x.name === name), '已有同名项目，请另取名称')
      if (!commit) return '将新建空聚合目录 ' + dest + '，不移动或复制源码'
      await mkdir(dest, { mode: 0o700 })
    } else
      ensure(
        s.projects.some((p) => p.root === dest),
        '目录已存在，请选择已有目录接入',
      )
  }
  const report = await detect(path)
  const found = s.projects.find((p) => p.root === report.path)
  const name = a.name ? str(a.name, '名称') : found?.name || report.name
  ensure(!s.projects.some((x) => x !== found && x.name === name), '已有同名项目，请另取名称')
  const project: Project = found ?? {
    id: randomUUID(),
    root: report.path,
    name,
    enabled: true,
    kind: a.create ? '聚合' : report.kind,
    role: /(^|[-_.])(web|frontend|client|fe)([-_.]|$)/i.test(name)
      ? 'frontend'
      : /(^|[-_.])(api|server|backend|be)([-_.]|$)/i.test(name)
        ? 'backend'
        : 'shared',
    parent,
    rules: '',
    tracker: '',
    test: '',
    start: '',
    dependencies: [],
    contract: '',
    branch: report.branch,
    serial: false,
    report,
    config,
    mapping: {},
    trusted: false,
    host: 'local',
    workspace: '',
    orcaProject: '',
    selector: '',
    skills: [],
  }
  if (!found) {
    s.projects.push(project)
    if (a.preset || s.personal.workflow) await refreshProject(s, project)
  }
  s.selected = project.id
  s.current = s.iterations.find((i) => i.project === s.selected)?.id || ''
  return (found ? '复用 ' : '接入 ') + project.name + ' · ' + report.path + ' · ' + report.status
}
/** 保存时再次核对选择范围，所有子仓都通过才写入一个修订。 */
export async function addChildren(s: Snapshot, a: Args) {
  const path = str(a.path, '伞仓目录')
  ensure(isAbsolute(path), '伞仓目录需为绝对路径')
  const root = await realpath(path)
  const chosen = list(a.paths).map((child) => {
    ensure(isAbsolute(child), '子仓目录需为绝对路径')
    const part = relative(path, child)
    return part === '..' || part.startsWith('..' + sep) || isAbsolute(part) ? child : resolve(root, part)
  })
  ensure(chosen.length > 0 && chosen.length === new Set(chosen).size, '请选择不重复的子仓')
  const reports = await scan(root)
  ensure(
    chosen.every((path) => reports.some((r) => r.path === path)),
    '子仓已变化或位于扫描范围外，请重新扫描',
  )
  const existing = s.projects.find((x) => x.root === root)
  if (!existing) await addProject(s, { path: root }, false)
  const parent = s.projects.find((x) => x.root === root)!
  for (const path of chosen) {
    const found = s.projects.find((x) => x.root === path)
    ensure(!found?.parent || found.parent === parent.id, '已有子仓属于另一伞仓')
    if (found) await editProject(s, found, { fields: { parent: parent.id } })
    else await addProject(s, { path, parent: parent.id }, false)
  }
  s.selected = parent.id
  s.current = s.iterations.find((x) => x.project === parent.id)?.id || ''
  return (existing ? '复用' : '接入') + '伞仓 ' + root + ' 并引用 ' + chosen.join('、') + '，不复制源码'
}
export async function editProject(s: Snapshot, p: Project, a: Args) {
  plain(a.fields)
  for (const [k, v] of Object.entries(a.fields)) {
    if (['name', 'kind', 'rules', 'tracker', 'test', 'start', 'contract', 'branch', 'parent'].includes(k)) {
      ensure(typeof v === 'string', '请输入文本 ' + k)
      if (k === 'name')
        ensure(v.trim() && !s.projects.some((x) => x !== p && x.name === v.trim()), '项目名称为空或重复')
      if (k === 'parent' && v) {
        let next = v
        const seen = new Set([p.id])
        while (next) {
          ensure(!seen.has(next), '伞仓层级循环')
          seen.add(next)
          next = find(s.projects, next, '伞仓').parent
        }
      }
      Object.assign(p, { [k]: v.trim() })
      if (k === 'test' || k === 'start') p.trusted = false
    } else if (k === 'role') {
      ensure(v === 'frontend' || v === 'backend' || v === 'shared' || v === 'fullstack', '项目角色无效')
      p.role = v
    } else if (k === 'skillsPath') {
      ensure(typeof v === 'string' && (!v || isAbsolute(v)), '请提供绝对技能目录')
      p.skillsPath = v
    } else if (k === 'serial' || k === 'enabled' || k === 'mattSetupPending') {
      ensure(typeof v === 'boolean', '需要开关值')
      p[k] = v
    } else if (k === 'dependencies' || k === 'skills') {
      p[k] = list(v)
      if (k === 'dependencies')
        for (const id of p.dependencies) ensure(find(s.projects, id, '依赖项目') !== p, '不可依赖自身')
    } else if (k === 'mapping') p.mapping = textMap(v)
    else if (k === 'root') {
      ensure(
        !s.assignments.some((x) => x.project === p.id && ['running', 'unknown'].includes(x.receipt.state)),
        '运行中禁止更换源码根目录',
      )
      ensure(isAbsolute(str(v, k)), '源码根目录需为绝对路径')
      const root = await realpath(str(v, k))
      ensure(!s.projects.some((x) => x !== p && x.root === root), '目录已绑定')
      if (p.root !== root) {
        ensure(!p.setup?.offer, '请先核对管家申请，再变更目录')
        if (p.setup?.bot || (s.bot.project === p.id && s.bot.id))
          throw Error('原目录已有管家绑定，请单独接入新目录')
        delete p.setup
        ensure(
          !s.iterations.some((i) => i.project === p.id && (i.workspace || i.versionPath)) &&
            !s.pending.some((row) => row.shared?.root === p.root || row.key === 'register/' + p.id),
          '已有工作区绑定或待核对操作，请单独接入新目录',
        )
        p.root = root
        p.trusted = false
        p.workspace = p.selector = p.orcaProject = ''
      }
    } else throw Error('未知项目字段 ' + k)
  }
  const check = (id: string, seen: Set<string>) => {
    ensure(!seen.has(id), '项目依赖成环')
    const deps = find(s.projects, id, '依赖项目').dependencies
    for (const dep of deps) check(dep, new Set([...seen, id]))
  }
  check(p.id, new Set())
  await refreshProject(s, p)
}
export async function refreshProject(s: Snapshot, p: Project) {
  const workflow = String(context(s, { project: p.id }).values.workflow)
  const report = await detect(p.root, {
    workflow,
    rules: p.rules,
    tracker: p.tracker,
    skills: p.skills,
    mapping: p.mapping,
  })
  ensure(report.path === p.root, '真实路径变化，请重新绑定')
  if (hash(report.commands) !== hash(p.report.commands)) p.trusted = false
  p.report = report
  return report
}
export function getPreset(s: Snapshot, name: unknown) {
  const key = str(name, '预设')
  ensure(Object.hasOwn(presets, key) || Object.hasOwn(s.saved, key), '未知预设')
  return structuredClone(presets[key] || s.saved[key])
}
export function portable(fields: Args) {
  validate(fields)
  const data = JSON.stringify(fields)
  ensure(
    !/(?:https?:|file:|[A-Z]:\\\\|\/(?:Users|home|private|var|tmp|opt|root)\/|orca_session_id:|(?:token|password|secret|api[_-]?key)\s*[=:]|[\w.-]+@[\w.-]+\.[a-z]{2,})/i.test(
      data,
    ),
    '预设含本机路径、链接、账号或疑似凭证，请移除后重试',
  )
  return { schema: 2, fields, checksum: hash(fields) }
}
export function imported(data: unknown) {
  plain(data)
  safe(data)
  const fields = data.schema === 1 ? data.preferences : data.fields
  plain(fields)
  ensure(data.schema === 1 || (data.schema === 2 && data.checksum === hash(fields)), '预设版本或校验值错误')
  return portable(fields).fields
}
export function configure(s: Snapshot, a: Args) {
  const { p, i, t } = context(s, a)
  const level = a.level ?? 'project'
  const target =
    level === 'personal'
      ? s.personal
      : level === 'ticket' && t
        ? s.management[t.id].config
        : level === 'iteration' && i
          ? i.config
          : level === 'project'
            ? p?.config
            : null
  ensure(target, '请先选择对应的应用范围')
  const fields = a.preset ? getPreset(s, a.preset) : a.bundle ? imported(a.bundle) : a.fields
  plain(fields)
  ensure(Object.keys(fields).length, '没有需要保存的配置变化')
  if (level === 'ticket') {
    for (const key of ['roleDuration', 'autoBoard', 'taskSource']) {
      if (a.bundle || a.preset) delete fields[key]
      else ensure(!Object.hasOwn(fields, key), '入口、任务来源及授权期限请在迭代或上级设置')
    }
    ensure(Object.keys(fields).length, '预设不含可用于单个需求的字段')
  }
  if (Object.hasOwn(fields, 'stages'))
    for (const key of Object.keys(target)) if (key.startsWith('role.')) delete target[key]
  for (const [key, value] of Object.entries(fields)) {
    if (value === null) delete target[key]
    else target[key] = value
  }
  validate(target)
  context(s, a)
  for (const project of s.projects) context(s, { project: project.id })
  for (const iteration of s.iterations) context(s, { iteration: iteration.id })
  for (const ticket of s.ledger.tickets) context(s, { ticket: ticket.id })
  const count = s.assignments.filter((x) => x.receipt.state === 'running').length
  return (
    '修改' +
    ({ personal: '个人偏好', project: p?.name, iteration: i?.version, ticket: t?.title } as RecordMap)[
      String(level)
    ] +
    '及下级未覆盖字段。' +
    count +
    ' 个运行中阶段沿用快照。' +
    settingsText(fields)
  )
}
