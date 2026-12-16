import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, realpath, rename, rm, stat, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { commandSkills } from '../plugin/src/command-skills-bundle.ts'
import { planConversationSkills } from '../plugin/src/conversation-skills.ts'

async function fixture(t: TestContext) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'sk-skill-plan-')))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const home = join(dir, 'home')
  const project = join(dir, 'project')
  const bot = join(home, '.orca', 'bots', 'test-steward')
  const botId = 'local-steward'
  await mkdir(bot, { recursive: true })
  await mkdir(project)
  await writeFile(join(bot, 'bot.json'), JSON.stringify({ id: botId, name: '原名可变化' }))
  const plan = (projectRoot = project) => planConversationSkills({ projectRoot, botId }, { home })
  return { dir, home, project, bot, botId, plan }
}

const skillRoot = (project: string) => join(project, '.agents', 'skills')
const first = 'setup-project/SKILL.md'
const savedFile = async (file: string) => {
  const { ino, mode, mtimeMs } = await stat(file)
  return { ino, mode, mtimeMs }
}

test('发行包安装前可预览，确认后两个范围有运行所需的相同技能和支持脚本', async (t) => {
  const x = await fixture(t)
  const preview = await x.plan()
  assert.equal(preview.ready, false)
  assert.equal(preview.proof, (await x.plan()).proof)
  assert.ok(preview.preview.some((line) => line.includes(skillRoot(x.project))))
  await assert.rejects(stat(skillRoot(x.project)), /ENOENT/)
  await preview.run()
  const roots = [skillRoot(x.project), join(x.bot, 'skills')]
  assert.equal(commandSkills.filter(([, name]) => name === 'SKILL.md').length, 5)
  for (const [directory, name, content] of commandSkills) {
    const source = name === 'role.mjs'
      ? new URL('../sprintkit/scripts/role.mjs', import.meta.url)
      : new URL(`../sprintkit/commands/${directory}/${name}`, import.meta.url)
    assert.equal(content, await readFile(source, 'utf8'))
    for (const root of roots) assert.equal(await readFile(join(root, directory, name), 'utf8'), content)
  }
  const original = await savedFile(join(roots[0], first))
  const again = await x.plan()
  assert.equal(again.ready, true)
  await again.run()
  assert.deepEqual(await savedFile(join(roots[0], first)), original)
  await assert.rejects(stat(join(x.home, '.agents', 'skills')), /ENOENT/)
})

test('安装中断后只补缺项，保留已存在的版本文件', async (t) => {
  const x = await fixture(t)
  const [one, two] = await Promise.all([x.plan(), x.plan()])
  await Promise.all([one.run(), two.run()])
  const existing = join(skillRoot(x.project), first)
  const missing = join(x.bot, 'skills', 'sprintkit-command-support', 'role.mjs')
  const original = await savedFile(existing)
  await unlink(missing)
  const interrupted = await x.plan()
  assert.equal(interrupted.ready, false)
  await interrupted.run()
  assert.equal((await x.plan()).ready, true)
  assert.deepEqual(await savedFile(existing), original)
})

test('管家现有同名文件有差异时整次预览停止，项目不落盘', async (t) => {
  const x = await fixture(t)
  const path = join(x.bot, 'skills', first)
  await mkdir(join(x.bot, 'skills', 'setup-project'), { recursive: true })
  await writeFile(path, '保留原技能')
  await assert.rejects(x.plan(), /已有不同内容/)
  await assert.rejects(stat(skillRoot(x.project)), /ENOENT/)
  assert.equal(await readFile(path, 'utf8'), '保留原技能')
})

test('符号链接、重名身份和宽泛项目范围都不能安装', async (t) => {
  const x = await fixture(t)
  const outside = join(x.dir, 'outside')
  await mkdir(outside)
  const agents = join(x.project, '.agents')
  const preview = await x.plan()
  await symlink(outside, agents, 'dir')
  await assert.rejects(preview.run(), /符号链接/)
  await assert.rejects(stat(join(outside, 'skills')), /ENOENT/)
  await unlink(agents)
  const duplicate = join(x.home, '.orca', 'bots', 'alias')
  await mkdir(duplicate)
  await writeFile(join(duplicate, 'bot.json'), JSON.stringify({ id: x.botId, name: '另一个目录' }))
  await assert.rejects(x.plan(), /唯一/)
  await assert.rejects(x.plan(x.home), /工作项目目录/)
  await assert.rejects(x.plan(x.bot), /工作项目目录/)
  await assert.rejects(x.plan(join(x.home, '.agents')), /工作项目目录/)
  await assert.rejects(x.plan(join(x.home, '.claude', 'skills')), /工作项目目录/)
})

test('目录在预览后被替换时要求重新确认', async (t) => {
  const x = await fixture(t)
  await mkdir(skillRoot(x.project), { recursive: true })
  const preview = await x.plan()
  await rename(skillRoot(x.project), join(x.dir, 'old-skills'))
  await mkdir(skillRoot(x.project))
  await assert.rejects(preview.run(), /目录已变化/)
  await assert.rejects(stat(join(skillRoot(x.project), first)), /ENOENT/)
  await assert.rejects(stat(join(x.bot, 'skills')), /ENOENT/)
})
