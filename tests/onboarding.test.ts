import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Core } from '../plugin/src/core.ts'
import { Native } from '../plugin/src/native.ts'
import { encode, migrate } from '../plugin/src/store.ts'
import { fixture } from '../plugin/src/fixture.ts'
import { empty, context, type Snapshot } from '../plugin/src/state.ts'
import type { Roster, Args } from '../plugin/src/domain.ts'
import { progress, projectBot } from '../plugin/src/setup.ts'
import { boardView } from '../plugin/src/board-model.ts'
import { Wizard } from '../plugin/src/wizard.ts'

const target = { project: 'sample', iteration: 'r12' }
const id = '000900719925474099398765'
const row = { name: '迭代管家', id, specialty: '仅负责示例商城的初始化与交接。' }

function rig(s: Snapshot = migrate(fixture().current)) {
  const store = new Map<string, unknown>()
  store.set('current', encode(s))
  const storage = {
    get: async (key: string) => structuredClone(store.get(key)),
    set: async (key: string, v: unknown) => store.set(key, structuredClone(v)),
  }
  const host = {
    inventory: async () => ({
      projects: [],
      workspaces: [
        { id: 'folder:a', name: '工作区', hostId: 'local', path: s.projects[0]?.root, kind: 'folder' },
      ],
      truncated: false,
    }),
    open: async () => {
      throw Error('禁止打开')
    },
    notify: async () => {
      throw Error('禁止通知')
    },
  }
  const calls: string[][] = []
  const roster: Args[] = []
  let lost = false
  const native = new Native(async (args) => {
    calls.push(args)
    assert.deepEqual(args.slice(-3), ['--environment', 'local', '--json'])
    if (args[0] === 'bot' && args[1] === 'list') return { bots: roster }
    if (args[0] === 'bot' && args[1] === 'create' && args[2] === '--offer') {
      if (lost) throw { code: 'timeout' }
      return { message: 'offered' }
    }
    if (args[0] === 'agent' && args[1] === 'installed') return { agents: [{ id: 'codex', default: true }] }
    throw Error('禁止启动')
  })
  let core = new Core(storage, host, native)
  const prep = async (op: string, args: Args, source = 'panel') => {
    const cmd = { op, args, revision: (await core.repo.load()).revision }
    const r = await core.request(cmd, source)
    assert.equal(r.error, undefined, r.error)
    assert.ok(r.confirm)
    return { ...cmd, confirm: r.confirm }
  }
  const apply = async (op: string, args: Args, source = 'panel') => {
    const r = await core.request(await prep(op, args, source), source)
    assert.equal(r.error, undefined, r.error)
    return r.state
  }
  const binding = async (id: string, scope: Args = target) => {
    const answer = await core.request({ op: 'roster' })
    const bot = (answer.data as Roster).bots.find((b) => b.id === id)
    return { ...scope, id, action: 'finish', proof: bot?.proof || 'missing', verified: true }
  }
  return {
    get core() {
      return core
    },
    roster,
    apply,
    prep,
    binding,
    calls,
    lose: () => (lost = true),
    restart: () => {
      core = new Core(storage, host, native)
    },
  }
}

test('RC6 沿用 RC5 单项目原管家，多项目旧记录不跨项目引用，跳过与设置相互隔离', async () => {
  const s = migrate(fixture().current)
  s.bot = { id, status: '已绑定' }
  const multiple = migrate(encode(s))
  assert.equal(projectBot(multiple, multiple.projects[0]), undefined)
  assert.equal(progress(multiple, multiple.projects[1]).legacy?.id, id)
  const x = rig(s)
  await x.apply('setup', { action: 'skip', project: 'service' })
  x.restart()
  const after = await x.core.repo.load()
  assert.equal(progress(after, after.projects[0]).entry, '继续初始化')
  assert.equal(progress(after, after.projects[1]).entry, '')
  assert.deepEqual(after.bot, s.bot)
  s.projects.splice(1)
  const single = migrate(encode(s))
  assert.equal(projectBot(single, single.projects[0])?.id, id)
  assert.equal(boardView(single, single.iterations[0]).guide, '')
  single.projects.push(multiple.projects[1])
  const again = migrate(encode(single))
  assert.equal(projectBot(again, again.projects[1]), undefined)
  assert.equal(projectBot(again, again.projects[0])?.id, id)
})

test('RC6 新入口只登记与复用工作区，拒绝漏传版本 ID、错项目和替换', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sk-entry-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const s = migrate(fixture().current)
  s.projects[0].root = root
  const x = rig(s)
  const cmd = { action: 'entry', version: '0007', project: 'sample', workspace: 'folder:a' }
  const first = await x.apply('setup', cmd)
  const i = first.iterations.at(-1)!
  assert.equal(i.version, '0007')
  assert.equal(i.workspace, 'folder:a')
  assert.deepEqual(first.iterations[0], s.iterations[0])
  assert.deepEqual(first.ledger, s.ledger)
  await assert.rejects(x.prep('setup', cmd), /已有版本/)
  await assert.rejects(x.prep('setup', { ...cmd, iteration: i.id }), /已有版本/)
  await assert.rejects(x.prep('setup', { ...cmd, iteration: i.id, project: 'service' }), /不匹配/)
  await x.apply('setup', { ...target, action: 'entry', version: 'R12' })
  assert.deepEqual(x.calls, [])
})

test('RC6 远端、暂停、明确跨项目、同名和过时用途均不冒认，失效 ID 需明确留档', async () => {
  const x = rig()
  x.roster.push(
    row,
    { ...row, id: 'paused', paused: true },
    { ...row, id: 'other', specialty: '[SprintKit 项目 service] 只做初始化' },
    { ...row, id: 'remote', server: { name: '演练主机', on: 'demo' } },
  )
  for (const other of ['remote', 'paused', 'other', 'missing'])
    await assert.rejects(x.prep('setup', await x.binding(other)))
  await assert.rejects(x.prep('offer', target), /同名/)
  const original = await x.binding(id)
  const cmd = await x.prep('setup', original)
  x.roster[0].specialty = '仅用于其他业务'
  assert.match((await x.core.request(cmd)).error!, /用途/)
  assert.equal((await x.core.repo.load()).revision, 0)
  x.roster[0].specialty = '示例商城'
  const bound = await x.apply('setup', await x.binding(id))
  assert.equal(bound.projects[0].setup?.bot?.id, id)
  x.roster.push({ ...row, id: 'next' })
  const next = await x.binding('next')
  await assert.rejects(x.prep('setup', { ...next, replaced: id }), /禁止覆盖/)
  x.roster.shift()
  await assert.rejects(x.prep('setup', next), /禁止覆盖/)
  const recovered = await x.apply('setup', { ...next, replaced: id })
  assert.equal(recovered.projects[0].setup?.history?.[0].id, id)
  assert.equal(projectBot(recovered, recovered.projects[0])?.id, 'next')
  assert.equal(projectBot(recovered, recovered.projects[1]), undefined)
})

test('RC6 原生提议超时不重试，同一确认并发只提交一次，重启刷新核对新增 ID', async () => {
  const x = rig()
  x.roster.push({ id: 'origin', self: true, name: '助手' })
  x.lose()
  const cmd = await x.prep('offer', target)
  assert.equal(
    x.calls.some((a) => a[1] === 'create'),
    false,
  )
  const pair = await Promise.all([x.core.request(cmd), x.core.request(cmd)])
  assert.ok(pair.every((r) => r.error))
  assert.equal(x.calls.filter((a) => a[1] === 'create').length, 1)
  x.restart()
  const pending = await x.core.repo.load()
  assert.equal(pending.projects[0].setup?.offer?.phase, 'unknown')
  assert.ok(!pending.projects[0].setup?.bot)
  await assert.rejects(x.prep('offer', target), /待核对/)
  await assert.rejects(x.prep('setup', await x.binding('origin')), /新增/)
  x.roster.push({ ...row, name: '本人已编辑新名称' })
  const saved = await x.apply('setup', await x.binding(id))
  assert.equal(projectBot(saved, saved.projects[0])?.id, id)
  assert.equal(saved.projects[0].setup?.offer, undefined)
  assert.equal(x.calls.filter((a) => a[1] === 'create').length, 1)
})

test('先为本机项目核对并绑定管家，首次版本留给管家对话创建', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sk-project-offer-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const s = empty()
  const [sample, service] = migrate(fixture().current).projects
  s.projects.push({ ...sample, root }, service)
  s.selected = sample.id
  const x = rig(s)
  const project = { project: sample.id }
  x.roster.push({ id: 'origin', self: true, name: '助手' })
  const offer = await x.prep('offer', project)
  assert.equal(x.calls.filter((a) => a[1] === 'create').length, 0)
  const applied = await x.core.request(offer)
  assert.equal(applied.error, undefined)
  assert.equal(applied.state.projects[0].setup?.offer?.iteration, '')
  assert.equal(applied.state.projects[0].setup?.offer?.phase, 'waiting')
  assert.deepEqual(applied.state.iterations, [])
  x.restart()
  await assert.rejects(x.prep('offer', project), /待核对/)
  const original = await x.binding('origin', project)
  await assert.rejects(x.prep('setup', original), /新增/)
  x.roster.push(row)
  const binding = await x.binding(id, project)
  const fields = { 'name.manager': '项目版 {version}' }
  const connected = await x.apply('setup', { ...binding, fields })
  assert.equal(projectBot(connected, connected.projects[0])?.id, id)
  assert.deepEqual(connected.projects[0].config, fields)
  assert.equal(connected.projects[0].setup?.offer, undefined)
  assert.equal(connected.projects[0].setup?.status, 'done')
  assert.equal(connected.current, '')
  assert.deepEqual(connected.iterations, [])
  assert.deepEqual(connected.ledger, s.ledger)
  assert.match(progress(connected, connected.projects[0]).next, /\/new-iteration/)
  await assert.rejects(
    x.prep('bot', { project: service.id, id, bind: true, proof: binding.proof, verified: true }),
    /其他项目/,
  )
  assert.equal(x.calls.filter((a) => a[1] === 'create').length, 1)
})

test('没有本机 Bot 时只恢复项目申请文案，重新读取仍不登记版本', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sk-project-copy-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const s = empty()
  const sample = migrate(fixture().current).projects[0]
  s.projects.push({ ...sample, root })
  const x = rig(s)
  const project = { project: sample.id }
  const pending = await x.apply('offer', project)
  const record = pending.projects[0].setup?.offer
  assert.equal(record?.iteration, '')
  assert.equal(record?.phase, 'copy')
  assert.match(record!.handoff, /\[SprintKit 项目 sample\]/)
  x.restart()
  assert.equal((await x.core.request({ op: 'proposeBot', args: project })).data, record?.handoff)
  assert.equal(x.calls.filter((a) => a[1] === 'create').length, 0)
  const cancel = { ...project, action: 'cancelOffer' }
  await assert.rejects(x.prep('setup', cancel), /创建结果/)
  const cleared = await x.apply('setup', { ...cancel, verified: true })
  assert.equal(cleared.projects[0].setup?.offer, undefined)
  assert.deepEqual(cleared.iterations, [])
})

test('RC6 未登录、空列表、目录失败、远端嵌套、重复 ID 与不完整响应严格区分', async () => {
  const fail = new Native(async () => {
    throw { code: 'not_logged_in' }
  })
  await assert.rejects(fail.roster(), /未登录/)
  await assert.rejects(fail.installed(), /未登录/)
  for (const reply of [
    {},
    { bots: [], partial: true },
    { bots: [], truncated: true },
    { bots: [row, row] },
    { bots: [], totalCount: 1 },
    { bots: [{ ...row, id: 12 }] },
  ]) {
    await assert.rejects(new Native(async () => reply).roster())
  }
  const data = await new Native(async () => ({
    bots: [],
    clients: [{ name: '配对客户端', bots: [row] }],
    unreachable: [{ name: '离线主机' }],
  })).roster()
  assert.equal(data.bots[0].local, false)
  assert.deepEqual(data.unreachable, ['离线主机'])
  const emptyHost = new Native(async () => ({ agents: [], bots: [] }))
  assert.deepEqual((await emptyHost.roster()).bots, [])
  assert.deepEqual(await emptyHost.installed(), [])
  const x = rig(empty())
  const result = await x.core.request({ op: 'discover', args: { agent: 'codex' } })
  assert.equal((result.data as { unavailable: boolean }[])[0].unavailable, true)
})

test('RC6 普通面板文案可恢复，取消需核实，清单变化后旧预览无效，过期提议不得重发', async () => {
  const x = rig()
  const args = {
    ...target,
    fields: { 'name.bot': '商城管家', 'bot.agent': 'codex', 'bot.model': 'demo', 'bot.effort': 'high' },
  }
  const cmd = await x.prep('offer', args)
  x.roster.push(row)
  assert.match((await x.core.request(cmd)).error!, /预览/)
  const after = await x.apply('offer', args)
  const pending = after.projects[0].setup!.offer!
  assert.equal(pending.phase, 'copy')
  assert.doesNotMatch(pending.handoff, /--offer|--effort|demo|high/)
  assert.equal(pending.fields['bot.effort'], 'high')
  assert.equal((await x.core.request({ op: 'proposeBot', args: target })).data, pending.handoff)
  assert.equal(
    x.calls.some((a) => a[1] === 'create'),
    false,
  )
  await assert.rejects(x.prep('offer', args))
  const cancel = { ...target, action: 'cancelOffer' }
  await assert.rejects(x.prep('setup', cancel))
  x.roster.push({ ...row, id: 'new', name: '商城管家' })
  await assert.rejects(x.prep('setup', { ...cancel, verified: true }), /同名新增/)
  x.roster.pop()
  const cleared = await x.apply('setup', { ...cancel, verified: true })
  assert.equal(cleared.projects[0].setup?.offer, undefined)
  assert.deepEqual(cleared.personal, {})
})

test('RC6 MCP 与面板共享项目进度和层级设置，令牌隔离，修订冲突后重读', async () => {
  const s = migrate(fixture().current)
  s.bridge = true
  s.personal = { 'name.manager': '个人版 {version}' }
  s.iterations[0].config = { 'name.manager': '本版 {version}' }
  const x = rig(s)
  const wizard = new Wizard({ request: (cmd) => x.core.request(cmd), draw: () => {}, leave: () => {} }, s)
  await wizard.run('start')
  const args = { ...target, action: 'finish', fields: { 'name.manager': '项目版 {version}' } }
  const cmd = await x.prep('setup', args, 'mcp')
  assert.match((await x.core.request(cmd)).error!, /预览/)
  const result = await x.core.request(cmd, 'mcp')
  assert.equal(result.error, undefined)
  assert.deepEqual(result.state.personal, s.personal)
  assert.equal(context(result.state, target).values['name.manager'], '本版 {version}')
  assert.equal(context(result.state, { project: 'sample' }).values['name.manager'], '项目版 {version}')
  assert.equal(context(result.state, { project: 'service' }).values['name.manager'], '个人版 {version}')
  assert.deepEqual(
    (await x.core.request({ op: 'onboarding' })).data,
    (await x.core.request({ op: 'onboarding' }, 'mcp')).data,
  )
  await wizard.run('skip')
  assert.equal(wizard.conflict, true)
  await wizard.run('reload')
  assert.equal(wizard.conflict, false)
  assert.equal(wizard.s.revision, result.state.revision)
  assert.equal(wizard.p?.setup?.status, 'done')
  assert.deepEqual(result.state.ledger, s.ledger)
  await assert.rejects(x.prep('setup', { ...args, fields: { 'bot.autoCreate': true } }))
  await assert.rejects(x.prep('setup', { ...args, once: { 'bot.model': 'wrong' } }))
})
