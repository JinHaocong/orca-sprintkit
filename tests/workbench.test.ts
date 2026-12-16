import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Core } from '../plugin/src/core.ts'
import { Bridge } from '../plugin/src/bridge.ts'
import { run, deactivate } from '../plugin/src/worker.ts'
import { answerCenter } from '../plugin/src/center-hub.ts'
import { withoutStage } from '../plugin/src/center-delete.ts'
import { fixture } from '../plugin/src/fixture.ts'
import { stage } from '../plugin/src/settings.ts'
import { migrate, encode } from '../plugin/src/store.ts'
import type { Command } from '../plugin/src/state.ts'

const scope = { level: 'iteration' as const, project: 'sample', iteration: 'r12' }
function setup() {
  const s = migrate(fixture().current)
  s.bridge = true
  const disk = new Map<string, unknown>([['current', encode(s)]])
  const core = new Core(
    {
      get: async (k) => structuredClone(disk.get(k)),
      set: async (k, v) => disk.set(k, structuredClone(v)),
    },
    {
      inventory: async () => ({ projects: [], workspaces: [], truncated: false }),
      open: async () => assert.fail('不得打开真实会话'),
      notify: async () => assert.fail('不得发送通知'),
    },
  )
  const exec = (command: Command) => answerCenter((cmd) => core.request(cmd), { scope, command })
  const apply = async (command: Command) => {
    const res = await exec(command)
    assert.ok(res.confirm, res.error)
    const saved = await exec({ ...command, confirm: res.confirm })
    assert.equal(saved.error, undefined)
    return saved
  }
  return { core, exec, apply }
}

test('删除阶段仅替换受影响依赖，保留其他前置、并行分支和输入，禁止空图', () => {
  const a = stage('a', '甲'),
    b = stage('b', '乙', ['a']),
    c = stage('c', '丙', ['a', 'b']),
    d = stage('d', '丁', ['b']),
    e = stage('e', '戊', ['c', 'd'])
  const before = [a, b, c, d, e]
  const { rows } = withoutStage(before, 'b')
  assert.deepEqual(
    rows.map((r) => r.deps),
    [[], ['a'], ['a'], ['c', 'd']],
  )
  assert.deepEqual(c.deps, ['a', 'b'])
  assert.throws(() => withoutStage([a], 'a'), /至少保留/)
  assert.throws(() => withoutStage(before, 'missing'), /变化/)
})
test('自定义预设删除要求同一预览和当前修订，已应用的配置与执行历史独立保留', async () => {
  const { core, exec, apply } = setup()
  const name = '我的预设'
  await apply({ op: 'savePreset', args: { name, fields: { hour: 16 } }, revision: 0 })
  const del = { op: 'deletePreset', args: { name }, revision: 1 }
  const plan = await exec(del)
  assert.ok(plan.confirm, plan.error)
  assert.deepEqual((await core.repo.load()).saved[name], { hour: 16 })
  await apply({ op: 'config', args: { preset: name }, revision: 1 })
  assert.ok((await exec({ ...del, confirm: plan.confirm })).error)
  const before = await core.repo.load()
  assert.ok(before.saved[name])
  assert.equal(before.iterations[0].config.hour, 16)
  await apply({ ...del, revision: 2 })
  const after = await core.repo.load()
  assert.ok(!Object.hasOwn(after.saved, name))
  assert.deepEqual(after.iterations, before.iterations)
  assert.deepEqual(after.assignments, before.assignments)
  assert.deepEqual(after.ledger, before.ledger)
  assert.ok((await exec({ ...del, revision: 3 })).error)
})
test('禁止删除内置、未知和原型键，不能伪造删除预览或从 MCP 删除本机预设', async () => {
  const { core, exec, apply } = setup()
  const name = '临时'
  await apply({ op: 'savePreset', args: { name, fields: { hour: 15 } }, revision: 0 })
  for (const id of ['Fullstack', 'Standard', '未知', '__proto__', 'constructor']) {
    const result = await exec({ op: 'deletePreset', args: { name: id }, revision: 1 })
    assert.ok(result.error)
    assert.ok(!result.confirm)
  }
  const cmd = { op: 'deletePreset', args: { name, level: 'personal' }, revision: 1 }
  assert.ok((await core.request({ ...cmd, confirm: 'fake' })).error)
  assert.ok((await core.request(cmd, 'mcp')).error)
  assert.deepEqual((await core.repo.load()).saved[name], { hour: 15 })
})
test('只有工作台、旧配置文件入口和唯一的协作侧栏可使用管理接口', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sk-workbench-'))
  const handlers = new Map<string, Function>()
  const host = {
    storage: { get: async () => undefined, set: async () => assert.fail('读取不能写入') },
    panels: { handle: (id: string, f: Function) => handlers.set(id, f), post() {} },
    commands: { register() {} },
    log() {},
    host: {
      call: async (name: string) => {
        assert.equal(name, 'statusBar.update')
        return {}
      },
    },
  }
  try {
    await run(host as unknown as Parameters<typeof run>[0], new Bridge(join(root, '.sprintkit')))
    const invoke = (surface: string, contributionId: string) =>
      handlers.get('management')!({ op: 'read' }, { panel: { surface, contributionId, id: 'test' } })
    for (const id of ['workbench', 'center']) assert.equal((await invoke('editor', id)).state.revision, 0)
    assert.equal((await invoke('panel', 'sprintkit')).state.revision, 0)
    for (const [kind, id] of [
      ['editor', 'sprintkit'],
      ['panel', 'workbench'],
      ['panel', 'management'],
      ['editor', 'unknown'],
    ])
      assert.throws(() => invoke(kind, id), /仅限/)
  } finally {
    deactivate()
    await rm(root, { recursive: true, force: true })
  }
})
