import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fixture } from '../plugin/src/fixture.ts'
import { context, type Snapshot } from '../plugin/src/state.ts'
import { configure, imported, portable } from '../plugin/src/projects.ts'
import { hash, encode, migrate, Repository } from '../plugin/src/store.ts'
import { resetStage, resolve, stage, type Stage } from '../plugin/src/settings.ts'
import { patchLayer } from '../plugin/src/center-model.ts'
import { Core } from '../plugin/src/core.ts'
import { Native } from '../plugin/src/native.ts'
import type { Args } from '../plugin/src/domain.ts'

const project = { level: 'project', project: 'sample' }
const version = { level: 'iteration', iteration: 'r12' }
const task = { level: 'ticket', ticket: 'REQ-2' }
const sample = () => migrate(fixture().current)
function service(data: Map<string, unknown>) {
  const unavailable = async () => assert.fail('本次只允许内存读写')
  return new Core(
    { get: async (k) => structuredClone(data.get(k)), set: async (k, v) => data.set(k, structuredClone(v)) },
    { inventory: unavailable, open: unavailable, notify: unavailable },
    new Native(unavailable),
  )
}
const list = (s: Snapshot, scope: Args = task) => context(s, scope).values.stages as Stage[]
const byId = (s: Snapshot, id: string) => list(s).find((x) => x.id === id)!
function storage(s: Snapshot, backup: Snapshot, source = 'backup') {
  const data = new Map<string, unknown>([
    ['current', encode(s)],
    [source, encode(backup)],
  ])
  const repo = new Repository({
    get: async (k) => structuredClone(data.get(k)),
    set: async (k, v) => data.set(k, structuredClone(v)),
  })
  return { repo, data }
}

test('恢复不隐藏运行中、回执未知或待核对阶段，手工备份和上一修订均在预览前拒绝', async () => {
  for (const key of ['backup', 'previous'] as const)
    for (const state of ['running', 'unknown', 'pending']) {
      const s = sample(),
        bak = sample()
      configure(bak, { ...version, preset: 'Lightweight' })
      const job = s.assignments.find((row) => row.stage.id === 'risk')!
      if (state === 'pending') {
        s.assignments = s.assignments.filter((row) => row !== job)
        s.pending.push({ key: 'pending', action: 'dispatch', detail: '本机演练', job })
      } else job.receipt.state = state
      const { repo, data } = storage(s, bak, key)
      const before = structuredClone(data)
      await assert.rejects(repo.previewRestore(key), /待确认|派工/)
      await assert.rejects(repo.restore(key), /待确认|派工/)
      assert.deepEqual(data, before)
    }
})

test('恢复检查备份之后新增的需求，角色覆盖无上级阶段时不写回', async () => {
  const s = sample(),
    bak = sample()
  const ticket = 'REQ-3'
  delete bak.management[ticket]
  bak.ledger.tickets = bak.ledger.tickets.filter((t) => t.id !== ticket)
  configure(bak, { ...project, preset: 'Lightweight' })
  s.management[ticket].config = { 'role.risk.model': 'example-model' }
  const { repo, data } = storage(s, bak)
  const before = structuredClone(data)
  await assert.rejects(repo.previewRestore('backup'), /需求.*risk.*恢复继承/)
  assert.deepEqual(data, before)
})

test('子仓与迭代同名 ID 也仅按原对象层级恢复，预览后备份变化需重新确认', async () => {
  const s = sample(),
    bak = sample()
  for (const x of [s, bak]) x.projects[1].id = 'r12'
  bak.projects[1].config = { hour: 11 }
  bak.iterations[0].config = { hour: 14 }
  const { repo, data } = storage(s, bak)
  const proof = await repo.previewRestore('backup')
  bak.iterations[0].config.hour = 18
  data.set('backup', encode(bak))
  await assert.rejects(repo.restore('backup', proof), /重新预览/)
  assert.deepEqual(await repo.load(), s)
  const result = await repo.restore('backup', await repo.previewRestore('backup'))
  assert.equal(result.projects[1].config.hour, 11)
  assert.equal(result.iterations[0].config.hour, 18)
  assert.deepEqual(result.assignments, s.assignments)
  assert.deepEqual(result.ledger, s.ledger)
})

test('子仓仍在执行的角色不能被旧流程截断', async () => {
  const s = sample(),
    bak = sample()
  const job = s.assignments.find((row) => row.stage.id === 'risk')!
  job.receipt.state = 'running'
  job.project = 'service'
  s.management[job.ticket].targets.risk = 'service'
  configure(bak, { level: 'project', project: 'service', preset: 'Lightweight' })
  const { repo } = storage(s, bak)
  await assert.rejects(repo.previewRestore('backup'), /派工/)
})

test('排序保存 ID 而非数据副本，既有角色覆盖保留，上级更新和新增节点继续继承', () => {
  const s = sample()
  configure(s, { ...version, fields: { 'role.analysis.prompt': '本迭代单独要求' } })
  const ids = list(s)
    .map((x) => x.id)
    .reverse()
  configure(s, { ...version, fields: { stageOrder: ids } })
  assert.equal(s.iterations[0].config.stages, undefined)
  assert.deepEqual(
    list(s).map((x) => x.id),
    ids,
  )
  configure(s, { ...project, fields: { 'role.risk.model': 'model-one' } })
  assert.equal(byId(s, 'risk').model, 'model-one')
  assert.equal(byId(s, 'analysis').prompt, '本迭代单独要求')
  const next = [...list(s, project), stage('review', '复核')]
  configure(s, { ...project, fields: { stages: next } })
  assert.deepEqual(
    list(s).map((x) => x.id),
    [...ids, 'review'],
  )
  const effective = context(s, task).values
  assert.ok(!('stageOrder' in effective))
  const sorted = list(s, project).reverse()
  configure(s, { ...project, fields: { stages: sorted } })
  assert.ok((s.projects[0].config.stages as Stage[])[0].id === 'analysis')
  assert.deepEqual(
    s.projects[0].config.stageOrder,
    sorted.map((x) => x.id),
  )
  configure(s, { ...version, fields: { stages: null } })
  assert.deepEqual(s.iterations[0].config, {})
})

test('老排序入口提交全量数组时仍保留后续模型继承，非法排序拒绝', () => {
  const s = sample()
  const rows = structuredClone(list(s)).reverse()
  configure(s, { ...project, fields: { stages: rows } })
  assert.equal(s.projects[0].config.stages, undefined)
  configure(s, { level: 'personal', fields: { 'role.risk.model': 'upstream' } })
  assert.equal(byId(s, 'risk').model, 'upstream')
  for (const stageOrder of [['risk', 'risk'], [1], ['bad/path']])
    assert.throws(() => configure(s, { ...task, fields: { stageOrder } }))
})

test('有完整流程快照时单阶段恢复仍跟随父级，其他角色和顺序不变，重启和本机草稿一致', () => {
  const s = sample()
  configure(s, { ...version, preset: 'Fullstack' })
  configure(s, { ...version, fields: { 'role.risk.model': 'old', 'role.analysis.label': '本地分析' } })
  const patch = resetStage(s.iterations[0].config, 'risk')
  const layers = [
    { label: '项目', values: s.projects[0].config },
    { label: '迭代', values: s.iterations[0].config },
  ]
  const draft = resolve(patchLayer(layers, patch))
  assert.equal(draft.sources['role.risk.model'], '内置默认')
  configure(s, { ...version, fields: patch })
  configure(s, {
    ...version,
    fields: {
      stageOrder: list(s)
        .map((x) => x.id)
        .reverse(),
    },
  })
  configure(s, {
    ...project,
    fields: { 'role.risk.model': 'next', 'role.risk.effort': 'high', 'role.analysis.label': '上层分析' },
  })
  const after = migrate(encode(s))
  assert.equal(byId(after, 'risk').model, 'next')
  assert.equal(byId(after, 'risk').effort, 'high')
  assert.equal(byId(after, 'analysis').label, '本地分析')
  assert.equal(context(after, task).sources['role.risk.model'], '项目')
  assert.deepEqual(byId(after, 'frontend').inputs, ['contract'])
  assert.equal(list(after)[0].id, 'verify')
  assert.ok(!('inheritedStages' in context(after, task).values))
  configure(after, { ...version, preset: 'Standard' })
  assert.equal(byId(after, 'risk').model, '')
  assert.equal(after.iterations[0].config.inheritedStages, undefined)
})

test('默认严格拒绝，显式分享只移除敏感字段，重新计算内容摘要，导入保留其余字段', () => {
  for (const secret of [
    '/Volumes/private/demo',
    '/srv/example',
    '/etc/sample',
    '~/local/path',
    'C:\\sample\\foo',
    '\\\\example\\share',
    'ssh://demo.invalid/settings',
    'ghp_' + 'x'.repeat(25),
    'sk-' + 'y'.repeat(24),
    'user.demo' + '@example.invalid',
    'Bearer ' + 'example',
    'https://example.invalid/private',
  ]) {
    const fields = { 'bot.purpose': '附加说明 ' + secret, hour: 8 }
    const before = structuredClone(fields)
    assert.throws(() => portable(fields), /本机路径/)
    assert.throws(() => imported({ schema: 1, preferences: fields }), /本机路径/)
    const bundle = portable(fields, true)
    assert.deepEqual(bundle.fields, { hour: 8 })
    assert.ok(bundle.omitted?.length)
    assert.equal(bundle.checksum, hash(bundle.fields))
    assert.deepEqual(imported(JSON.parse(JSON.stringify(bundle))), { hour: 8 })
    assert.ok(!JSON.stringify(bundle).includes(secret))
    assert.deepEqual(fields, before)
  }
})

test('含敏感提示词时仅替换对应文字并关闭该阶段自动推进，分享文件与校验和均可复用', () => {
  const s = sample()
  configure(s, {
    ...project,
    fields: {
      'role.risk.auto': true,
      'role.risk.prompt': '读取 /Volumes/demo/doc',
      'role.frontend.paths': ['src/views'],
    },
  })
  const fields = context(s, task).values
  const bundle = portable(fields, true)
  assert.doesNotMatch(JSON.stringify(bundle), /Volumes/)
  const copy = sample()
  configure(copy, { ...project, bundle })
  assert.equal(byId(copy, 'risk').auto, false)
  assert.equal(byId(copy, 'risk').start, '需手动确认')
  assert.deepEqual(byId(copy, 'frontend').paths, ['src/views'])
  assert.equal(byId(s, 'risk').auto, true)
  assert.throws(() => imported({ ...bundle, fields: { ...bundle.fields, hour: 22 } }), /校验/)
})

test('Core 导出显式开启脱敏，面板与对话结果一致，旧默认路径严格拒绝', async () => {
  const s = sample()
  s.bridge = true
  s.personal = {
    'bot.purpose': '读取 /mnt/share/example',
    'role.risk.prompt': '查看 https://example.invalid/private',
  }
  const { data } = storage(s, s)
  const core = service(data)
  const request = { op: 'export', args: { level: 'personal', sanitize: true } }
  assert.match((await core.request({ op: 'export' })).error!, /本机路径/)
  const panel = await core.request(request)
  const mcp = await core.client(request, '')
  assert.ok('data' in mcp, mcp.error)
  assert.deepEqual(panel.data, mcp.data)
  const bundle = panel.data as ReturnType<typeof portable>
  assert.ok(bundle.omitted?.length)
  assert.doesNotMatch(JSON.stringify(bundle), /\/mnt|example\.invalid/)
  assert.deepEqual(imported(bundle), bundle.fields)
  assert.equal((await core.repo.load()).personal['bot.purpose'], s.personal['bot.purpose'])
})

test('Core 恢复预览即阻止冲突，旧凭据不能确认已变化的备份', async () => {
  const s = sample(),
    backup = sample()
  const { data } = storage(s, backup)
  const core = service(data)
  const cmd = { op: 'restore', revision: s.revision }
  const preview = await core.request(cmd)
  assert.ok(preview.confirm, preview.error)
  backup.personal = { hour: 3 }
  data.set('backup', encode(backup))
  assert.match((await core.request({ ...cmd, confirm: preview.confirm })).error!, /预览/)
  configure(backup, { ...version, preset: 'Lightweight' })
  s.assignments.find((x) => x.stage.id === 'risk')!.receipt.state = 'running'
  data.set('current', encode(s))
  data.set('backup', encode(backup))
  const blocked = await core.request(cmd)
  assert.match(blocked.error!, /派工/)
  assert.equal(blocked.confirm, undefined)
  assert.deepEqual((await core.repo.load()).assignments, s.assignments)
})
