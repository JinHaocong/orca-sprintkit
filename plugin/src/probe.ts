import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { access, lstat, open, opendir, realpath } from 'node:fs/promises'
import { devNull } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'

import type { Detection, Probe, RecordMap } from './domain.ts'

const run = promisify(execFile)
const invalid = /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/
const id = /^[\p{L}\p{N}][\p{L}\p{N}_.:-]{0,127}$/u
const workflows = ['auto', 'Standard', 'Matt', 'Superpowers', 'custom']
const matt = [
  'grill-with-docs',
  'domain-modeling',
  'to-spec',
  'to-tickets',
  'implement',
  'tdd',
  'code-review',
  'integration-acceptance',
]
const powers = [
  'brainstorming',
  'writing-plans',
  'executing-plans',
  'test-driven-development',
  'requesting-code-review',
  'verification-before-completion',
]
const aliases: RecordMap = {
  'domain-clarification': 'domain-modeling',
  领域澄清: 'domain-modeling',
  联调验收: 'integration-acceptance',
  'fullstack-workflow': 'integration-acceptance',
}

function plain(value: unknown): value is Record<string, unknown> {
  return (
    !!value && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
}

function validName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    id.test(name) &&
    !Object.hasOwn(Object.prototype, name) &&
    name !== 'prototype'
  )
}

function validate(options: Probe): Required<Probe> {
  if (
    !plain(options as unknown) ||
    Object.keys(options).some(
      (key) => !['workflow', 'rules', 'tracker', 'mapping', 'skills', 'required'].includes(key),
    )
  ) {
    throw new Error('无效的探测参数')
  }
  const { workflow = 'auto', mapping = {}, required = [], skills = [], tracker = '', rules = '' } = options
  if (!workflows.includes(workflow)) throw new Error('未知工作流')
  if (![tracker, rules].every((v) => typeof v === 'string' && v.length <= 65536 && !v.includes('\0')))
    throw new Error('无效的工作流依据')
  if (![required, skills].every((v) => Array.isArray(v) && v.length <= 512 && [...v].every(validName)))
    throw new Error('无效的技能名称')
  if (
    !plain(mapping) ||
    Object.keys(mapping).length > 128 ||
    !Object.entries(mapping).every((pair) => pair.every(validName))
  ) {
    throw new Error('无效的阶段映射')
  }
  return { workflow, mapping: { ...mapping }, required: [...required], skills: [...skills], tracker, rules }
}

async function rootOf(path: string) {
  if (typeof path !== 'string' || !isAbsolute(path) || invalid.test(path))
    throw new Error('需要有效的绝对路径')
  try {
    const root = await realpath(path)
    if (invalid.test(root) || !(await lstat(root)).isDirectory()) throw new Error()
    await access(root, constants.R_OK | constants.X_OK)
    return root
  } catch {
    throw new Error('项目目录不存在或不可读')
  }
}

function inside(root: string, path: string) {
  const rel = relative(root, path)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
}

async function stat(path: string) {
  try {
    return await lstat(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

/** 限制实际读取量，拒绝设备、管道以及最后一级软链。 */
async function read(path: string, limit = 256 * 1024) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await file.stat()
    if (!info.isFile() || info.size > limit) throw new Error('探测文件无效或过大')
    const buffer = Buffer.alloc(info.size)
    const { bytesRead } = await file.read(buffer)
    if (bytesRead !== info.size) throw new Error('探测期间文件发生变化')
    return buffer.toString('utf8')
  } finally {
    await file.close()
  }
}

async function entries(path: string, budget: { left: number }) {
  const list = []
  for await (const entry of await opendir(path)) {
    if (--budget.left < 0) throw new Error('目录条目超出探测上限，请缩小范围')
    if (!entry.isSymbolicLink() && !invalid.test(entry.name)) list.push(entry)
  }
  return list.sort((a, b) => a.name.localeCompare(b.name, 'en'))
}

/** 仅接受 Git 标准的双向 worktree 关联。扫描时先校验边界，再接触目标元数据。 */
async function worktree(root: string, boundary?: string) {
  const marker = join(root, '.git')
  const link = /^gitdir: ([^\r\n\0]+)\r?\n?$/.exec(await read(marker, 4096))
  if (!link) throw new Error('无效的 worktree 指针')
  const dir = resolve(root, link[1])
  if (boundary && !inside(boundary, dir)) return
  const common = dirname(dirname(dir))
  if (boundary && !inside(boundary, common)) return
  if (basename(common) !== '.git' || basename(dirname(dir)) !== 'worktrees' || invalid.test(dir))
    throw new Error('无效的 worktree 元数据目录')
  let path = boundary ?? common
  for (const part of relative(path, dir).split(sep)) {
    path = join(path, part)
    if (!(await lstat(path)).isDirectory()) throw new Error('worktree 元数据路径无效')
  }
  if ((await realpath(dir)) !== dir) throw new Error('拒绝 worktree 元数据软链')
  const backlink = (await read(join(dir, 'gitdir'), 4096)).trimEnd()
  const shared = (await read(join(dir, 'commondir'), 4096)).trimEnd()
  if (resolve(dir, backlink) !== marker || !['../..', relative(dir, common), common].includes(shared))
    throw new Error('worktree 反向引用不匹配')
  return { dir, common }
}

/** git status 也可能运行清理过滤器或文件监控程序。拒绝外部配置和重定向，隔离用户配置。 */
async function gitState(root: string, boundary?: string) {
  const marker = join(root, '.git')
  const meta = await stat(marker)
  if (!meta) return
  if (!meta.isDirectory() && !meta.isFile()) throw new Error('拒绝不可信的 .git 路径')
  const git = meta.isDirectory() ? { dir: marker, common: marker } : await worktree(root, boundary)
  if (!git) return
  const { common, dir } = git
  for (const base of new Set([common, dir])) {
    for (const file of [
      'HEAD',
      'index',
      'objects',
      'refs',
      'info',
      'packed-refs',
      'commondir',
      'objects/info',
      'refs/heads',
      'info/exclude',
      'info/attributes',
    ]) {
      if ((await stat(join(base, file)))?.isSymbolicLink()) throw new Error('拒绝 Git 元数据软链')
    }
    for (const file of ['config', 'config.worktree']) {
      const config = join(base, file)
      if (await stat(config)) {
        const content = await read(config)
        if (
          /\[\s*(?:include(?:if)?|filter)\b/i.test(content) ||
          /\b(?:worktree|promisor|partialclone)\s*=/i.test(content)
        ) {
          throw new Error('Git 配置包含外部引用或过滤器，无法安全探测')
        }
      }
    }
  }
  if ((await stat(join(common, 'commondir'))) || (await stat(join(common, 'objects/info/alternates'))))
    throw new Error('拒绝外部 Git 元数据')
  const head = (await read(join(dir, 'HEAD'), 4096)).trimEnd()
  const branch = /^ref: refs\/heads\/(.+)$/.exec(head)?.[1] ?? ''
  if (invalid.test(head) || head.includes('\ufffd') || branch.includes('..')) throw new Error('Git HEAD 无效')
  let ref = join(common, 'refs/heads')
  if (branch)
    for (const part of branch.split('/')) {
      ref = join(ref, part)
      if ((await stat(ref))?.isSymbolicLink()) throw new Error('拒绝分支引用软链')
    }
  const args = [
    '--no-optional-locks',
    '--no-pager',
    '--git-dir=' + dir,
    '--work-tree=' + root,
    '-c',
    'core.fsmonitor=false',
    '-c',
    'core.hooksPath=' + devNull,
    '-c',
    'core.untrackedCache=false',
    '-c',
    'core.attributesFile=' + devNull,
    '-c',
    'core.excludesFile=' + devNull,
    'status',
    '--porcelain=v1',
    '-z',
    '--no-renames',
    '--ignore-submodules=all',
    '--untracked-files=normal',
  ]
  try {
    const { stdout } = await run('git', args, {
      cwd: root,
      timeout: 8000,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
      env: {
        PATH:
          process.platform === 'win32' ? process.env.PATH : '/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: devNull,
        GIT_ATTR_NOSYSTEM: '1',
        GIT_TERMINAL_PROMPT: '0',
        GIT_NO_LAZY_FETCH: '1',
        GIT_ALLOW_PROTOCOL: '',
      },
    })
    const dirty = stdout.split('\0').filter(Boolean)
    if (
      dirty.some(
        (line) =>
          invalid.test(line) || line.includes('\ufffd') || !inside(root, resolve(root, line.slice(3))),
      )
    )
      throw new Error()
    return { kind: meta.isDirectory() ? 'repo' : 'worktree', branch, dirty }
  } catch {
    throw new Error('Git 状态不可用，请检查仓库、权限或改动规模')
  }
}

const packages = [
  'package.json',
  'pnpm-workspace.yaml',
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
  'pyproject.toml',
  'requirements.txt',
  'Pipfile',
  'pytest.ini',
  'go.mod',
  'go.work',
  'Cargo.toml',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'Makefile',
  'Gemfile',
  'composer.json',
  'pubspec.yaml',
  'Dockerfile',
  'compose.yaml',
  'docker-compose.yml',
]
const configFiles = ['.sprintkit.json', 'sprintkit.json', '.sprintkit/config.json', '.orca/sprintkit.json']
const skillRoots = [
  'skills',
  ...['.agents', '.claude', '.codex', '.orca', '.github', '.cursor'].map((dir) => dir + '/skills'),
]
const rules =
  /^(?:agents|claude|gemini|contributing|workflow|sop|copilot-instructions|项目规范|工作流|开发规范)\.md$|^\.cursorrules$/i
const tracker =
  /^(?:trackers?|tickets?|tasks?|issues?|backlog|roadmap|需求索引|项目跟踪|跟踪器|看板|任务清单)(?:[._-]|$)/i
const record =
  /(?:^|[/._ -])(?:spec(?:ification)?s?|tickets?|summar(?:y|ies)|contracts?|acceptance|verification|openapi|trackers?|tasks?|issues?|backlog|plans?)(?:[/._ -]|$)|规格|需求|工单|任务|摘要|总结|契约|验收|跟踪|看板/i
const skip = new Set([
  'node_modules',
  'vendor',
  'dist',
  'build',
  'target',
  'coverage',
  'out',
  'venv',
  '__pycache__',
  'Pods',
])

function visitDirectory(rel: string) {
  if (skillRoots.some((p) => p === rel || p.startsWith(rel + '/') || rel.startsWith(p + '/'))) return true
  if (configFiles.some((p) => p.startsWith(rel + '/'))) return true
  const first = rel.split('/')[0]
  return (
    /^(?:docs?|\.matt|\.specify|\.tickets|\.tracker|\.superpowers|\.sprintkit)$/i.test(first) ||
    record.test(first)
  )
}

/** 仅枚举约定的项目资料和技能目录，绝不在 detect 中递归搜仓。 */
async function inventory(root: string) {
  const budget = { left: 4096 }
  const manifests: string[] = [],
    records: string[] = [],
    skillFiles: string[] = []
  let empty = false
  async function walk(dir: string, depth: number) {
    const path = join(root, dir)
    if (dir && ((await realpath(path)) !== path || (await stat(join(path, '.git'))))) return
    const files = await entries(path, budget)
    if (!dir) empty = budget.left === 4096
    for (const file of files) {
      const name = file.name
      const rel = dir ? dir + '/' + name : name
      const skill = skillRoots.some((prefix) => rel.startsWith(prefix + '/'))
      if (file.isDirectory()) {
        if (depth >= 5 || skip.has(name) || (dir && name.startsWith('.'))) continue
        if (visitDirectory(rel)) await walk(rel, depth + 1)
      } else if (file.isFile()) {
        if (skill) {
          if (name === 'SKILL.md' && !skillRoots.includes(dir)) skillFiles.push(rel)
          continue
        }
        const rule = rules.test(name) && ['', 'docs', '.github'].includes(dir)
        const index = tracker.test(name) && /\.(md|txt|json|ya?ml)$/i.test(name) && depth <= 1
        if (packages.includes(rel) || configFiles.includes(rel) || rule || index || rel === 'README.md')
          manifests.push(rel)
        if (
          (record.test(rel) || tracker.test(name)) &&
          /\.(?:mdx?|txt|ya?ml|jsonl?|csv|rst|pdf|docx?|xlsx?)$/i.test(name)
        )
          records.push(rel)
      }
    }
  }
  await walk('', 0)
  return { empty, manifests, records, skillFiles }
}

function json(text: string) {
  try {
    const value: unknown = JSON.parse(text)
    if (plain(value)) return value
  } catch {
    /* 无法解析的清单保留文件名，不能提供命令。 */
  }
}

/** 命令入口仅供预览。指纹随脚本正文改变，让已有信任在重检时失效。 */
function commands(files: Map<string, string>, pkg: Record<string, unknown> | undefined) {
  const result: RecordMap = {}
  if (pkg && plain(pkg.scripts)) {
    const manager =
      typeof pkg.packageManager === 'string' && /^(npm|pnpm|yarn|bun)@[\w.+-]+$/.exec(pkg.packageManager)?.[1]
    const runner =
      manager ||
      (files.has('pnpm-lock.yaml')
        ? 'pnpm'
        : files.has('yarn.lock')
          ? 'yarn'
          : files.has('bun.lock') || files.has('bun.lockb')
            ? 'bun'
            : 'npm')
    for (const key of [
      'test',
      'test:unit',
      'test:e2e',
      'test:integration',
      'start',
      'dev',
      'serve',
      'preview',
      'build',
      'lint',
      'typecheck',
      'check',
    ]) {
      const script = pkg.scripts[key]
      if (typeof script === 'string' && script.trim()) result[key] = runner + ' run ' + key
    }
  }
  const make = files.get('Makefile') ?? ''
  for (const key of ['test', 'start', 'dev', 'serve']) {
    if (!result[key] && new RegExp('^' + key + '[ \\t]*:', 'm').test(make)) result[key] = 'make ' + key
  }
  if (!result.start && (result.dev || result.serve)) result.start = result.dev || result.serve
  if (!result.test) {
    if (files.has('go.mod')) result.test = 'go test ./...'
    else if (files.has('Cargo.toml')) result.test = 'cargo test'
    else if (files.has('pom.xml')) result.test = 'mvn test'
    else if (files.has('build.gradle') || files.has('build.gradle.kts')) result.test = 'gradle test'
    else if (
      files.has('pytest.ini') ||
      /pytest/i.test((files.get('pyproject.toml') ?? '') + (files.get('requirements.txt') ?? ''))
    )
      result.test = 'python -m pytest'
  }
  if (Object.keys(result).length) {
    const inputs = [...files].filter(([name]) => packages.includes(name))
    result.sha256 = createHash('sha256').update(JSON.stringify(inputs)).digest('hex')
  }
  return result
}

export function canonical(name: string) {
  if (Object.hasOwn(aliases, name)) return aliases[name]
  const bare = name.replace(/^superpowers:/, '')
  return powers.includes(bare) ? bare : name
}

function signals(text: string) {
  const hints: string[] = []
  if (/\bmatt\b|\b(?:grill-with-docs|to-spec|to-tickets)\b/i.test(text)) hints.push('Matt')
  if (/\bsuperpowers\b/i.test(text)) hints.push('Superpowers')
  if (/^(?:standard|标准)$/i.test(text.trim()) || /(?:standard|标准)\s*(?:workflow|工作流|流程)/i.test(text))
    hints.push('Standard')
  if (/^(?:custom|自定义)$/i.test(text.trim()) || /(?:custom|自定义)\s*(?:workflow|工作流|流程)/i.test(text))
    hints.push('custom')
  return hints
}

function prose(text: string) {
  let fence = ''
  return text
    .split(/\r?\n/)
    .filter((line) => {
      const token = /^[ \t]*(\x60{3,}|~{3,})/.exec(line)?.[1]
      if (token && (!fence || token.startsWith(fence))) {
        fence = fence ? '' : token
        return false
      }
      return !fence && !/^[ \t]*>/.test(line)
    })
    .join('\n')
}

function selectWorkflow(
  options: Required<Probe>,
  files: Map<string, string>,
  pkg: Record<string, unknown> | undefined,
  records: string[],
  skills: string[],
  reasons: string[],
) {
  const declarations = new Set<string>(),
    conventions = new Set<string>(),
    trackers = new Set<string>(),
    installed = new Set<string>()
  function note(source: string, name: string, set: Set<string>) {
    if (name === 'auto') return
    reasons.push(source + ' → ' + name)
    set.add(name)
  }
  function declare(source: string, value: unknown) {
    if (typeof value !== 'string') throw new Error('工作流声明无效')
    const name = workflows.find((item) => item.toLowerCase() === value.toLowerCase())
    if (!name) throw new Error('未知工作流声明')
    note(source, name, declarations)
  }
  function hints(source: string, text: string, level: Set<string>) {
    if (!text) return
    const body = prose(text)
    const labels = body.matchAll(
      /^[ \t]*(?:[#*-]+[ \t]*)?(?:workflow|工作流)[ \t]*[:=：][ \t]*(matt|superpowers|standard|custom|auto|标准|自定义)(?:\s|$)/gim,
    )
    let explicit = false
    for (const [, label] of labels) {
      declare(source, label === '标准' ? 'Standard' : label === '自定义' ? 'custom' : label)
      explicit = true
    }
    if (!explicit) for (const name of signals(body)) note(source, name, level)
  }
  note('显式选择', options.workflow, declarations)
  hints('指定规范', options.rules, conventions)
  hints('指定跟踪器', options.tracker, trackers)
  if (plain(pkg?.sprintkit) && Object.hasOwn(pkg.sprintkit, 'workflow'))
    declare('package.json', pkg.sprintkit.workflow)
  for (const [path, text] of files) {
    if (configFiles.includes(path)) {
      const config = json(text)
      if (!config) throw new Error('工作流配置无法解析')
      if (Object.hasOwn(config, 'workflow')) declare(path, config.workflow)
    } else if (rules.test(basename(path))) hints('规范 ' + path, text, conventions)
    else if (tracker.test(basename(path))) hints('跟踪器 ' + path, text, trackers)
  }
  if (records.some((p) => /(^|\/)\.?(?:superpowers)\//i.test(p)))
    note('Superpowers 记录目录', 'Superpowers', trackers)
  if (records.some((p) => /(^|\/)\.?matt\//i.test(p))) note('Matt 记录目录', 'Matt', trackers)
  const available = new Set(skills.map(canonical))
  if (['grill-with-docs', 'to-spec', 'to-tickets'].some((name) => available.has(name)))
    note('Matt 专用技能', 'Matt', installed)
  if (
    skills.some((name) => name.startsWith('superpowers:')) ||
    powers.filter((name) => available.has(name)).length >= 2
  ) {
    note('Superpowers 技能', 'Superpowers', installed)
  }
  const strongest = [declarations, conventions, trackers, installed].find((level) => level.size)
  const conflict = !!strongest && strongest.size > 1
  const fallback = Object.keys(options.mapping).length || options.required.length ? 'custom' : 'auto'
  const workflow = conflict ? options.workflow : (strongest?.values().next().value ?? fallback)
  return { workflow, conflict, available }
}

function assess(options: Required<Probe>, selected: ReturnType<typeof selectWorkflow>, reasons: string[]) {
  const { workflow, conflict, available } = selected
  const stages = new Map<string, string>()
  const defaults = workflow === 'Matt' ? matt : workflow === 'Superpowers' ? powers : []
  for (const key of defaults) stages.set(key, key)
  for (const [key, skill] of Object.entries(options.mapping)) stages.set(canonical(key), skill)
  const required = [...new Set([...stages.values(), ...options.required])]
  const missing = required.filter((name) => !available.has(canonical(name)))
  let status = '已就绪'
  if (conflict) status = '冲突'
  else if (workflow === 'auto' || (workflow === 'custom' && !required.length)) status = '未配置'
  else if (missing.length) status = missing.length === required.length ? '缺失' : '部分就绪'
  if (conflict) reasons.push('同级工作流依据冲突，请核对声明')
  else if (status === '未配置')
    reasons.push(workflow === 'custom' ? '未配置自定义阶段或技能' : '未发现明确的工作流依据')
  else {
    if (workflow === 'Standard') reasons.push('Standard 使用内置阶段')
    if (stages.size)
      reasons.push(
        '阶段技能 ' +
          [...stages].map(([stage, name]) => (stage === name ? name : stage + ' → ' + name)).join('、'),
      )
    if (required.length)
      reasons.push('已发现所需技能 ' + (required.length - missing.length) + '/' + required.length)
    if (missing.length) reasons.push('缺少技能 ' + missing.join('、'))
  }
  return { workflow, status, missing }
}

async function inspect(
  path: string,
  options: Required<Probe>,
  git: Awaited<ReturnType<typeof gitState>>,
): Promise<Detection> {
  const { manifests, records, skillFiles, empty } = await inventory(path)
  const reasons: string[] = []
  const files = new Map<string, string>(),
    known = new Set(options.skills)
  const provided = known.size
  if (provided) reasons.push('调用方提供技能 ' + provided + ' 项')
  if (skillFiles.length + manifests.length > 512) throw new Error('清单或技能数量超出上限')
  let remaining = 4 * 1024 * 1024
  async function load(file: string) {
    const full = join(path, file)
    if ((await realpath(dirname(full))) !== dirname(full)) throw new Error('资料目录在探测期间发生变化')
    const text = await read(full, Math.min(remaining, 256 * 1024))
    remaining -= Buffer.byteLength(text)
    return text
  }
  for (const file of manifests) {
    if (file === 'README.md' || /lock(?:\.json|\.yaml|b)?$/.test(file)) files.set(file, '')
    else files.set(file, await load(file))
  }
  for (const file of skillFiles) {
    const text = (await load(file)).trim()
    const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)
    const name =
      header?.[1]
        .match(/^name:[ \t]*(.*)$/m)?.[1]
        .trim()
        .replace(/^['"]|['"]$/g, '') ?? basename(dirname(file))
    if (text && validName(name)) known.add(name)
  }
  if (known.size > provided) reasons.push('项目内发现技能 ' + (known.size - provided) + ' 项')
  const skills = [...known].sort()
  const pkg = json(files.get('package.json') ?? '')
  if (files.has('package.json') && !pkg) reasons.push('package.json 无效，已忽略其中声明和命令')
  const entries = commands(files, pkg)
  if (entries.sha256) reasons.push('命令为未信任的候选入口，未执行')
  if (git && !git.branch) reasons.push('HEAD 未指向分支，禁止写入')
  if (git?.dirty.length) reasons.push('已有改动 ' + git.dirty.length + ' 项')
  if (records.length) reasons.push('可沿用已有记录 ' + records.length + ' 项')
  const selected = selectWorkflow(options, files, pkg, records, skills, reasons)
  const workflow = assess(options, selected, reasons)
  const kind =
    git?.kind ??
    (empty ? 'empty' : manifests.some((file) => packages.includes(file)) ? 'project' : 'aggregate')
  return {
    path,
    name: basename(path),
    kind,
    branch: git?.branch ?? '',
    dirty: git?.dirty ?? [],
    manifests,
    commands: entries,
    ...workflow,
    reasons,
    records,
    skills,
  }
}

/** 只检测用户选定的目录，不向上查找仓库，不加载用户目录下的技能。 */
export async function detect(path: string, options: Probe = {}): Promise<Detection> {
  const config = validate(options)
  const root = await rootOf(path)
  return inspect(root, config, await gitState(root))
}

/** 仅在给定伞仓下扫描。遇到独立仓库停止下钻，不跟随目录链接。 */
export async function scan(path: string, options: Probe = {}): Promise<Detection[]> {
  const config = validate(options)
  const root = await rootOf(path)
  if (dirname(root) === root) throw new Error('禁止扫描文件系统根目录')
  const result: Detection[] = [],
    budget = { left: 8192 }
  let visited = 0
  async function walk(parent: string, depth: number) {
    for (const entry of await entries(parent, budget)) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || skip.has(entry.name)) continue
      const child = join(parent, entry.name)
      if (++visited > 512) throw new Error('目录数量超出扫描上限，请缩小范围')
      if (!inside(root, child) || (await realpath(child)) !== child) continue
      const marker = await stat(join(child, '.git'))
      if (!marker) {
        if (depth < 4) await walk(child, depth + 1)
      } else if (marker.isDirectory() || marker.isFile()) {
        if (result.length >= 64) throw new Error('子仓数量超出扫描上限，请缩小范围')
        const git = await gitState(child, root)
        if (git) result.push(await inspect(child, config, git))
      }
    }
  }
  await walk(root, 1)
  return result
}
