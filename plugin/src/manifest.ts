import { settingsText } from './words.ts'
import { readdir, realpath, lstat } from 'node:fs/promises'
import { isAbsolute, dirname, resolve, join } from 'node:path'
import type { Args } from './domain.ts'
import { readSelection } from './sources.ts'
import { addProject, editProject, list } from './projects.ts'
import { find, type Snapshot, type Project } from './state.ts'
import { ensure, plain, safe, str } from './settings.ts'

function workflowName(v: unknown) {
  const values: Record<string, string> = {
    standard: 'Standard',
    sprintkit: 'Standard',
    'sprintkit-standard': 'Standard',
    matt: 'Matt',
    auto: 'auto',
    superpowers: 'Superpowers',
    custom: 'custom',
  }
  const name = str(v ?? 'auto', '工作流').toLowerCase()
  ensure(Object.hasOwn(values, name), '未识别的工作流 ' + name)
  return values[name]
}
export function roleFor(kind: string): NonNullable<Project['role']> {
  if (/^(frontend|front[-_]?end|web|client|前端|fe)$/i.test(kind)) return 'frontend'
  if (/^(backend|back[-_]?end|server|api|后端|be)$/i.test(kind)) return 'backend'
  if (/^(fullstack|full-stack|全栈)$/i.test(kind)) return 'fullstack'
  return 'shared'
}
export async function directory(path: unknown) {
  const raw = str(path, '目录')
  ensure(isAbsolute(raw), '请输入绝对路径')
  const root = await realpath(raw)
  ensure(root !== dirname(root), '请缩小目录选择范围')
  const entries = await readdir(root, { withFileTypes: true })
  const dirs = entries.filter(
    (row) => row.isDirectory() && !row.name.startsWith('.') && row.name !== 'node_modules',
  )
  return {
    root,
    dirs: dirs.slice(0, 200).map((row) => ({ name: row.name, path: join(root, row.name) })),
    more: dirs.length > 200,
  }
}
export async function skillFolder(path: unknown) {
  const { root, dirs } = await directory(path)
  const names: string[] = []
  for (const dir of dirs) {
    if ((await realpath(dir.path)) !== dir.path) continue
    const marker = await lstat(join(dir.path, 'SKILL.md')).catch((e) => {
      if (e.code !== 'ENOENT') throw e
    })
    if (marker?.isFile()) names.push(dir.name)
  }
  return { root, names, source: '已发现本机技能文件，未执行' }
}
export async function projectManifest(path: unknown) {
  const { text, ext, digest } = await readSelection(path)
  ensure(ext === '.json', '请选择 projects.json')
  const body = JSON.parse(text)
  plain(body)
  safe(body)
  plain(body.projects)
  const root = resolve(dirname(str(path, '清单路径')), str(body.umbrellaRoot, 'umbrellaRoot'))
  ensure(root !== dirname(root), '请明确聚合根目录')
  const entries = Object.entries(body.projects)
  ensure(entries.length > 0 && entries.length <= 128, '清单需要 1 至 128 个项目')
  const projects = entries.map(([key, item]) => {
    plain(item)
    const sourcePath = resolve(root, str(item.sourcePath, 'sourcePath'))
    const kind = str(item.kind || 'shared', '项目类型')
    const enabled = item.enabled ?? true,
      pending = item.mattSetupPending ?? false
    ensure(typeof enabled === 'boolean' && typeof pending === 'boolean', '启用与 Matt 待配置标志须为布尔值')
    const skillsPath = item.skillsPath ? resolve(sourcePath, str(item.skillsPath, 'skillsPath')) : ''
    const test =
      item.test === undefined ? '' : typeof item.test === 'string' ? item.test : JSON.stringify(item.test)
    ensure(
      !/(?:https?:\/\/[^/\s]*@|(?:token|password|secret|api[_-]?key)\s*[:=])/i.test(test),
      '测试入口疑似含凭证',
    )
    return {
      key,
      name: str(item.name || key, '项目名'),
      kind,
      role: roleFor(kind),
      sourcePath,
      skillsPath,
      enabled,
      workflow: workflowName(item.workflow),
      mattSetupPending: pending,
      test,
    }
  })
  return { root, digest, projects }
}
export async function importManifest(s: Snapshot, a: Args) {
  const { root, digest, projects } = await projectManifest(a.path)
  ensure(a.digest === digest, '清单已变更，请重新读取')
  const selected = list(a.selected)
  ensure(
    selected.length &&
      new Set(selected).size === selected.length &&
      selected.every((key) => projects.some((p) => p.key === key)),
    '请明确选择清单中的项目',
  )
  const chosen = projects.filter((p) => selected.includes(p.key))
  const detail =
    '接入 ' +
    root +
    '。仅检测选定的源码目录，技能目录不自动读取。' +
    chosen.map((p) => p.name + ' · ' + p.kind).join('、')
  return {
    detail,
    apply: async () => {
      const parentRoot = await realpath(root)
      await addProject(s, { path: parentRoot }, false)
      const parent = find(s.projects, s.selected, '聚合项目')
      const seen = new Set([parentRoot])
      for (const item of chosen) {
        const path = await realpath(item.sourcePath)
        ensure(path === item.sourcePath, '源码路径包含别名，请在清单中明确使用真实路径 ' + item.name)
        ensure(!seen.has(path), '多个项目指向同一源码目录')
        seen.add(path)
        const existing = s.projects.find((x) => x.root === path)
        ensure(!existing?.parent || existing.parent === parent.id, '项目已属于另一伞仓')
        ensure(
          !s.projects.some((x) => x.parent === parent.id && x.sourceKey === item.key && x.root !== path),
          '稳定项目编号的源码位置有变化，请先手动核对',
        )
        await addProject(s, { path, name: item.name, parent: parent.id }, false)
        const project = find(s.projects, s.selected, '子仓')
        project.sourceKey = item.key
        project.config.workflow = item.workflow
        project.trusted = false
        await editProject(s, project, {
          fields: {
            parent: parent.id,
            kind: item.kind,
            role: item.role,
            enabled: item.enabled,
            mattSetupPending: item.mattSetupPending,
            test: item.test,
            skillsPath: item.skillsPath,
          },
        })
      }
      s.selected = parent.id
      s.current = s.iterations.find((x) => x.project === parent.id)?.id || ''
      return { project: parent.id, imported: chosen.length }
    },
  }
}
export async function batch(s: Snapshot, a: Args) {
  const selected = list(a.projects)
  plain(a.fields)
  ensure(selected.length && selected.length === new Set(selected).size, '请选取不同的项目')
  const fields = { ...a.fields }
  ensure(
    Object.keys(fields).every((k) =>
      [
        'role',
        'enabled',
        'serial',
        'workflow',
        'mattSetupPending',
        'skills',
        'rules',
        'tracker',
        'contract',
      ].includes(k),
    ),
    '批量字段不允许更换路径、分支或信任命令',
  )
  const workflow = fields.workflow ? workflowName(fields.workflow) : null
  delete fields.workflow
  const projects = selected.map((id) => find(s.projects, id, '项目'))
  for (const p of projects) {
    if (workflow) p.config.workflow = workflow
    await editProject(s, p, { fields })
  }
  return '批量更新 ' + projects.map((p) => p.name).join('、') + ' ' + settingsText(a.fields)
}
