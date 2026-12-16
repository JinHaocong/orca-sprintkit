import { createHash, randomUUID } from 'node:crypto'
import { constants, type BigIntStats } from 'node:fs'
import { link, lstat, mkdir, open, readdir, realpath, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { commandSkills } from './command-skills-bundle.ts'
import { ensure } from './settings.ts'

type Targets = { projectRoot: string; botId: string }
type Directory = { path: string; identity: string }
type SkillFile = { path: string; content: string; ready: boolean }

const missing = (error: unknown) => (error as NodeJS.ErrnoException)?.code === 'ENOENT'
const exists = (error: unknown) => (error as NodeJS.ErrnoException)?.code === 'EEXIST'
const owned = (info: BigIntStats) => Number(info.uid) === process.getuid?.() && !(info.mode & 0o022n)
const identity = (info: BigIntStats) => `${info.dev}:${info.ino}`
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const payloadDigest = digest(commandSkills)
const inside = (path: string, directory: string) =>
  path === directory || path.startsWith(directory.endsWith(sep) ? directory : directory + sep)

async function info(path: string) {
  return lstat(path, { bigint: true }).catch((error) => {
    if (!missing(error)) throw error
    return undefined
  })
}

async function folder(path: string, optional = false): Promise<Directory> {
  const stat = await info(path)
  if (!stat) {
    ensure(optional, '技能目录不存在 · ' + path)
    return { path, identity: '' }
  }
  ensure(
    stat.isDirectory() && owned(stat) && (await realpath(path)) === path,
    '不能核实目录归属或存在符号链接 · ' + path,
  )
  return { path, identity: identity(stat) }
}

async function readOwned(path: string, stat: BigIntStats, limit: number) {
  ensure(stat.isFile() && owned(stat) && stat.size <= BigInt(limit), '文件类型、归属或大小不符 · ' + path)
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const opened = await file.stat({ bigint: true })
    ensure(opened.isFile() && owned(opened) && identity(opened) === identity(stat), '文件已变化 · ' + path)
    if (opened.size > BigInt(limit)) throw Error('文件大小已变化 · ' + path)
    const buffer = Buffer.alloc(limit + 1)
    let size = 0
    while (size < buffer.length) {
      const { bytesRead } = await file.read(buffer, size, buffer.length - size, size)
      if (!bytesRead) break
      size += bytesRead
    }
    ensure(size <= limit, '文件大小已变化 · ' + path)
    return buffer.subarray(0, size)
  } finally {
    await file.close()
  }
}

async function botDirectory(base: string, botId: string) {
  const matches: Directory[] = []
  for (const entry of await readdir(base, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    const path = join(base, entry.name)
    // 其他 Bot 不参与设置，只核对目录身份和 bot.json 中的 ID。
    try {
      const directory = await folder(path)
      const metadata = join(path, 'bot.json')
      const stat = await info(metadata)
      if (!stat) continue
      const parsed = JSON.parse((await readOwned(metadata, stat, 128 * 1024)).toString('utf8'))
      if (parsed?.id === botId) matches.push(directory)
    } catch {
      // 缺失、损坏、外部链接和非本账户的目录均不能作为身份依据。
    }
  }
  ensure(matches.length === 1, '无法核实唯一的本机管家技能目录，请确认 Bot 已创建且可用')
  return matches[0]
}

async function fileReady(path: string, content: string) {
  const stat = await info(path)
  if (!stat) return false
  const expected = Buffer.from(content)
  ensure(
    stat.size === BigInt(expected.length) && (await readOwned(path, stat, expected.length)).equals(expected),
    '已有不同内容，请先核对原技能文件 · ' + path,
  )
  return true
}

function sameDirectory(previous: Directory, actual: Directory) {
  ensure(
    previous.path === actual.path && (!previous.identity || actual.identity === previous.identity),
    '技能目录已变化，请重新预览 · ' + previous.path,
  )
}

async function createFolder(directory: Directory) {
  const current = await folder(directory.path, true)
  sameDirectory(directory, current)
  if (current.identity) return current
  await mkdir(current.path, { mode: 0o700 }).catch((error) => {
    if (!exists(error)) throw error
  })
  return folder(current.path)
}

async function writeSkill(file: SkillFile) {
  if (await fileReady(file.path, file.content)) return
  const temp = join(dirname(file.path), '.sprintkit-' + randomUUID())
  await writeFile(temp, file.content, { flag: 'wx', mode: 0o600 })
  try {
    // 硬链接一次提交整个文件。若其他动作先写入，保留原件并核对实际内容。
    await link(temp, file.path).catch((error) => {
      if (!exists(error)) throw error
    })
  } finally {
    await unlink(temp)
  }
  ensure(await fileReady(file.path, file.content), '指令技能未写入 · ' + file.path)
}

/** 先核对两个目标的全部文件，确认后补齐缺项。中途退出时再次确认可继续。 */
export async function planConversationSkills(
  { projectRoot, botId }: Targets,
  { home = homedir() }: { home?: string } = {},
) {
  ensure(process.getuid, '当前系统无法核对技能文件归属')
  ensure(isAbsolute(projectRoot) && resolve(projectRoot) === projectRoot, '请先核对项目实际路径')
  ensure(isAbsolute(home) && resolve(home) === home, '无法核对本机用户目录')
  const profile = join(home, '.orca')
  const appDirectories = ['.orca', '.agents', '.codex', '.claude', '.sprintkit']
  ensure(
    !inside(home, projectRoot) && !appDirectories.some((name) => inside(projectRoot, join(home, name))),
    '请选择工作项目目录',
  )
  ensure(typeof botId === 'string' && /^[\w][\w.-]{0,127}$/.test(botId), '请核对本机管家 ID')
  const bots = join(profile, 'bots')

  async function readPlan() {
    const ownedRoots = await Promise.all([folder(home), folder(profile), folder(bots), folder(projectRoot)])
    const bot = await botDirectory(bots, botId)
    const anchors = [...ownedRoots, bot]
    const projectAgents = join(projectRoot, '.agents')
    const targets = [join(projectAgents, 'skills'), join(bot.path, 'skills')]
    const directories = [await folder(projectAgents, true)]
    const files: SkillFile[] = []
    for (const target of targets) {
      directories.push(await folder(target, true))
      for (const name of new Set(commandSkills.map(([name]) => name))) {
        directories.push(await folder(join(target, name), true))
      }
      for (const [name, file, content] of commandSkills) {
        const path = join(target, name, file)
        files.push({ path, content, ready: await fileReady(path, content) })
      }
    }
    const scope = digest([anchors, botId, targets, payloadDigest])
    return { anchors, targets, directories, files, scope, ready: files.every((file) => file.ready) }
  }

  const plan = await readPlan()
  return {
    ready: plan.ready,
    proof: digest([plan.scope, plan.directories]),
    preview: [
      '项目指令技能 · ' + plan.targets[0],
      '管家指令技能 · ' + plan.targets[1],
      plan.ready ? '五条指令已安装并核对' : '补齐五条指令和配套脚本，保留现有文件',
    ],
    run: async () => {
      const current = await readPlan()
      ensure(current.scope === plan.scope, '项目或管家身份已变化，请重新预览')
      plan.directories.forEach((row, index) => sameDirectory(row, current.directories[index]))
      if (current.ready) return
      const checked = new Map(current.anchors.map((row) => [row.path, row]))
      async function checkChain(path: string) {
        const chain: Directory[] = []
        for (let directory = path; checked.has(directory); directory = dirname(directory))
          chain.unshift(checked.get(directory)!)
        for (const dir of chain) sameDirectory(dir, await folder(dir.path))
      }
      for (const dir of current.directories) {
        await checkChain(dirname(dir.path))
        checked.set(dir.path, await createFolder(dir))
      }
      for (const file of current.files.filter((row) => !row.ready)) {
        await checkChain(dirname(file.path))
        await writeSkill(file)
      }
      ensure((await readPlan()).ready, '技能未写全，重新打开向导可继续')
    },
  }
}
