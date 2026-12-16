import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { lstat, mkdtemp, readFile, readdir, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Core } from '../plugin/src/core.ts'
import { fixture } from '../plugin/src/fixture.ts'
import { Native } from '../plugin/src/native.ts'
import { boardName, bookmark } from '../plugin/src/board-file.ts'
import { encode, migrate } from '../plugin/src/store.ts'
import { answerCenter, projectCenter } from '../plugin/src/center-hub.ts'
import type { Args } from '../plugin/src/domain.ts'

const target = { project: 'sample', iteration: 'r12' }
const automatic = { ...target, auto: true }
async function sandbox(t: TestContext) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'sk-entry-')))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const state = migrate(fixture().current)
  const iteration = state.iterations[0]
  const workspace = {
    id: 'folder:sample',
    name: '示例商城',
    path: dir,
    kind: 'folder',
    hostId: 'local',
    projectId: 'demo',
  }
  Object.assign(state.projects[0], {
    root: dir,
    orcaProject: 'demo',
    workspace: workspace.id,
    selector: workspace.id,
  })
  const data = new Map<string, unknown>([['current', encode(state)]])
  const storage = {
    get: async (k: string) => structuredClone(data.get(k)),
    set: async (k: string, v: unknown) => data.set(k, structuredClone(v)),
  }
  const host = {
    inventory: async () => ({ projects: [], workspaces: [workspace], truncated: false }),
    open: async () => assert.fail('不应打开真实会话'),
    notify: async () => assert.fail('不应发送真实通知'),
  }
  const fresh = () => new Core(storage, host, new Native(async () => assert.fail('不应调用 CLI')))
  const core = fresh()
  const preview = async (op: string, args: Args) => {
    const command = { op, args, revision: (await core.repo.load()).revision }
    const plan = await core.request(command)
    assert.equal(plan.error, undefined, op + ' 预览 ' + plan.error)
    assert.ok(plan.confirm)
    return { detail: plan.preview!, save: async () => core.request({ ...command, confirm: plan.confirm }) }
  }
  const apply = async (op: string, args: Args) => {
    const result = await (await preview(op, args)).save()
    assert.equal(result.error, undefined, op + ' 确认 ' + result.error)
    return result.state
  }
  return {
    dir,
    iteration,
    workspace,
    core,
    fresh,
    preview,
    apply,
    bind: { ...target, workspace: workspace.id },
    file: join(dir, boardName(iteration)),
  }
}

test('看板入口 · 旧版本可从配置中心预览并确认补建专用入口', async (t) => {
  const { dir, bind, apply, iteration, core } = await sandbox(t)
  const { revision } = await apply('bind', bind)
  const command = { op: 'boardPath', args: { auto: true }, revision }
  const scope = { ...target, level: 'iteration' as const }
  const request = core.request.bind(core)
  const plan = await answerCenter(request, { scope, command })
  assert.ok(plan.confirm, plan.error)
  assert.ok(plan.preview?.includes(boardName(iteration)))
  assert.ok(!plan.preview?.includes(dir))
  assert.deepEqual(await readdir(dir), [])
  const result = await answerCenter(request, { scope, command: { ...command, confirm: plan.confirm } })
  assert.equal(result.error, undefined)
  assert.deepEqual(await readdir(dir), [boardName(iteration)])
  assert.equal((await answerCenter(request, { scope })).view?.access?.path, boardName(iteration))
})

test('看板入口 · 默认与仅登记零写入，开启偏好不补写，低层关闭覆盖个人默认', async (t) => {
  const { dir, apply, bind, preview } = await sandbox(t)
  assert.doesNotMatch((await preview('bind', bind)).detail, /\.sprintkit-board/)
  await apply('bind', bind)
  await apply('config', { level: 'personal', fields: { autoBoard: true } })
  await apply('initialize', { ...target, version: 'R12', mode: 'record' })
  await apply('config', { ...target, level: 'iteration', fields: { autoBoard: false } })
  const noBoard = await apply('bind', bind)
  assert.ok(!noBoard.iterations[0].boardPath)
  assert.deepEqual(await readdir(dir), [])
})

test('看板入口 · 确认后仅写本版指纹，反复绑定与重开复用已有原件', async (t) => {
  const { dir, iteration, preview, bind, apply, fresh, file } = await sandbox(t)
  await apply('config', { level: 'project', project: target.project, fields: { autoBoard: true } })
  const plan = await preview('bind', bind)
  const fileName = boardName(iteration)
  assert.ok(plan.detail.includes(fileName))
  assert.deepEqual(await readdir(dir), [])
  const saved = await plan.save()
  assert.equal(saved.error, undefined)
  assert.equal(saved.state.iterations[0].boardPath, fileName)
  assert.deepEqual(await readdir(dir), [fileName])
  assert.equal(await readFile(file, 'utf8'), bookmark(iteration) + '\n')
  const first = await stat(file, { bigint: true })
  if (process.platform !== 'win32') assert.equal(first.mode & 0o077n, 0n)
  await apply('bind', bind)
  await apply('boardPath', automatic)
  await apply('boardPath', { ...target, path: '' })
  assert.ok(!(await fresh().repo.load()).iterations[0].boardPath)
  await apply('boardPath', automatic)
  const view = projectCenter(await fresh().repo.load())
  assert.equal(view.access?.path, fileName)
  assert.equal(view.access?.issue, false)
  const end = await stat(file, { bigint: true })
  assert.equal(end.ino, first.ino)
  assert.equal(end.mtimeNs, first.mtimeNs)
})

test('看板入口 · 向导、初始化和新增迭代的预览文件名稳定，同目录按版本隔离', async (t) => {
  const { dir, apply, preview, workspace } = await sandbox(t)
  await apply('config', { level: 'personal', fields: { autoBoard: true } })
  const created: string[] = []
  for (const [op, args] of [
    ['setup', { project: 'sample', action: 'entry', version: 'R13', workspace: workspace.id }],
    [
      'initialize',
      { project: 'sample', version: 'R14', workspace: workspace.id, mode: 'existing', createManagers: false },
    ],
    ['iteration', { project: 'sample', version: 'R15' }],
  ] as const) {
    const plan = await preview(op, args)
    assert.match(plan.detail, /\.sprintkit-board/)
    assert.deepEqual((await readdir(dir)).sort(), created.slice().sort())
    const result = await plan.save()
    assert.equal(result.error, undefined, op + ' 确认 ' + result.error)
    const entry = result.state.iterations.find((i) => i.version === args.version)!
    assert.equal(entry.boardPath, boardName(entry))
    assert.ok(plan.detail.includes(entry.boardPath))
    assert.equal(await readFile(join(dir, entry.boardPath), 'utf8'), bookmark(entry) + '\n')
    created.push(entry.boardPath)
  }
  assert.equal(new Set(created).size, 3)
  assert.deepEqual((await readdir(dir)).sort(), created.sort())
})

for (const kind of ['异文', '符号链接'] as const) {
  test('看板入口 · ' + kind + '不覆盖，自动绑定只标记待处理，显式重试仍被拒绝', async (t) => {
    const { apply, bind, file, iteration, preview, core, dir } = await sandbox(t)
    const original = join(dir, 'other.txt')
    const text = kind === '异文' ? '保留已有内容' : bookmark(iteration) + '\n'
    if (kind === '异文') await writeFile(file, text)
    else {
      await writeFile(original, text)
      await symlink(original, file)
    }
    await apply('config', { ...target, level: 'iteration', fields: { autoBoard: true } })
    const saved = await apply('bind', bind)
    assert.equal(saved.iterations[0].workspace, bind.workspace)
    assert.ok(!saved.iterations[0].boardPath)
    assert.equal(projectCenter(saved).access?.issue, true)
    const result = await (await preview('boardPath', automatic)).save()
    assert.match(result.error!, /无效|符号链接|其他版本|冲突/)
    assert.ok(!(await core.repo.load()).iterations[0].boardPath)
    assert.equal(await readFile(file, 'utf8'), text)
    assert.equal((await lstat(file)).isSymbolicLink(), kind === '符号链接')
  })
}

test('看板入口 · 原绑定、工作区身份与预览修订不能被静默替换', async (t) => {
  const { dir, workspace, iteration, apply, bind, preview, core } = await sandbox(t)
  await apply('bind', bind)
  const stale = await preview('boardPath', automatic)
  await apply('rename', { ...target, version: 'R12a' })
  assert.match((await stale.save()).error!, /修订冲突/)
  const changed = await preview('boardPath', automatic)
  workspace.projectId = 'other'
  assert.match((await changed.save()).error!, /不符|身份/)
  assert.deepEqual(await readdir(dir), [])
  workspace.projectId = 'demo'
  const custom = 'custom.sprintkit-board'
  await writeFile(join(dir, custom), bookmark(iteration))
  await apply('boardPath', { ...target, path: custom })
  const state = await core.repo.load()
  assert.match(
    (await core.request({ op: 'boardPath', args: automatic, revision: state.revision })).error!,
    /自定义入口/,
  )
  await apply('config', { level: 'personal', fields: { autoBoard: true } })
  await apply('bind', bind)
  assert.deepEqual(await readdir(dir), [custom])
  assert.equal((await core.repo.load()).iterations[0].boardPath, custom)
})
