import { test, assert, mount, mountWorker, mockHost } from 'orca/testing'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Bridge } from './bridge.ts'
import { Native } from './native.ts'
import { migrate } from './store.ts'
import { fixture } from './fixture.ts'
import * as main from './worker.ts'
import * as panel from './panel.tsx'
import type { Args } from './domain.ts'
import { projectBot } from './setup.ts'

async function rig(existing = true) {
  const home = await mkdtemp(join(tmpdir(), 'setup-'))
  const host = mockHost({
    storage: existing ? fixture() : {},
    results: {
      'project.list': { projects: [], truncated: false },
      'workspace.list': { workspaces: [], truncated: false },
    },
  })
  const calls: string[] = []
  const bots: Args[] = []
  let fail = false
  const native = new Native(async (args) => {
    const cmd = args.slice(0, 2).join(' ')
    calls.push(cmd)
    if (cmd === 'agent installed') return { agents: [{ id: 'codex', default: true }] }
    if (cmd === 'agent models') return { models: [{ id: 'one', supportedReasoningEfforts: ['high'] }] }
    if (cmd === 'bot list') {
      if (fail) throw { code: 'runtime_unavailable' }
      return { bots }
    }
    if (cmd === 'bot create' && args[2] === '--offer') return { offered: true }
    throw Error('隔离宿主拒绝 ' + cmd)
  })
  const worker = await mountWorker(
    {
      default: (api: Parameters<typeof main.run>[0]) =>
        main.run(api, new Bridge(join(home, 'isolated')), native),
      deactivate: main.deactivate,
    },
    { host },
  )
  let view = await mount(panel, { host })
  const press = (text: string) => view.press({ text })
  const type = (label: string, text: string) => view.type({ label }, text, { replace: true })
  const select = (label: string, value: string) => view.select({ label }, value)
  const has = (text: string | RegExp) => !!view.find({ text })
  const toggle = (label: string) => view.toggle({ label })
  function check() {
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.warnings, [])
    assert.deepEqual(view.refusals, [])
  }
  return {
    press,
    type,
    select,
    has,
    toggle,
    worker,
    bots,
    home,
    calls,
    offline: (value: boolean) => {
      fail = value
    },
    state: () => migrate(host.data().storage.current),
    async reopen() {
      check()
      await view.unmount()
      view = await mount(panel, { host })
    },
    async close() {
      try {
        check()
      } finally {
        await view.unmount()
        await worker.deactivate()
        await rm(home, { recursive: true, force: true })
      }
    },
  }
}

test('向导 MCP 开关单独确认，返回和稍后再说不改开关，重新打开可关闭', async () => {
  const x = await rig()
  const { press, toggle, has } = x
  try {
    await press('继续初始化')
    await press('单独设置本机 MCP')
    assert.ok(has(/本机全局设置/))
    await toggle('启用本机 MCP')
    assert.ok(has(/来自插件/))
    assert.equal(x.state().bridge, false)
    await press('返回修改')
    assert.equal(x.state().bridge, false)
    await toggle('启用本机 MCP')
    await press('确认应用')
    assert.ok(has('选择智能体'))
    assert.ok(has(/连接状态需另行核实/))
    assert.equal(x.state().bridge, true)
    await toggle('启用本机 MCP')
    await press('稍后再说')
    assert.equal(x.state().bridge, true)
    await x.reopen()
    await press('继续初始化')
    await press('单独设置本机 MCP')
    assert.ok(has(/连接状态需另行核实/))
    await toggle('启用本机 MCP')
    assert.ok(has(/关闭后所有项目/))
    await press('确认应用')
    assert.equal(x.state().bridge, false)
    assert.deepEqual(
      x.state().events.map((e) => e.op),
      ['bridge', 'bridge'],
    )
  } finally {
    await x.close()
  }
})

test('RC6 全新面板跳过与重开，单模型和聚合目录，登记版本后进入迭代，无隐式启动', async () => {
  const x = await rig(false)
  const { press, select, type, has } = x
  try {
    assert.deepEqual(x.calls, [])
    await press('开始使用')
    assert.deepEqual(x.calls, ['agent installed'])
    await press('跳过向导')
    await press('确认应用')
    await x.reopen()
    assert.ok(!has('开始使用'))
    assert.equal((await x.worker.request('board', { op: 'view' })).view?.guide, '')
    await select('功能导航', '偏好设置')
    await press('打开首次使用向导')
    await select('Agent', 'codex')
    await press('查询可用模型与强度')
    await select('模型', 'one')
    await select('推理强度', 'high')
    await press('下一步 · 选择项目')
    await select('项目来源', 'create')
    await type('新目录绝对路径', join(x.home, 'aggregate'))
    await type('项目名称（可选）', '演练项目')
    await select('新项目模板', 'Lightweight')
    await press('预览接入项目')
    assert.equal(x.state().projects.length, 0)
    await press('确认应用')
    await type('版本号', '000900719925474099312345')
    await press('预览版本入口')
    await press('确认应用')
    assert.ok(has('本机列表中暂无 Bot。'))
    await press('暂不绑定，继续')
    await type('迭代总管', '{version} 协调')
    await press('预览并确认')
    await press('返回修改')
    await press('预览并确认')
    await press('确认应用')
    assert.ok(has('迭代已就绪'))
    await press('进入迭代')
    const s = x.state()
    assert.equal(s.iterations[0].version, '000900719925474099312345')
    assert.equal(s.projects[0].setup?.status, 'done')
    assert.equal(s.projects[0].config['bot.model'], 'one')
    assert.equal(s.projects[0].config['bot.effort'], 'high')
    assert.equal(s.projects[0].config.workflow, 'Standard')
    assert.equal(s.projects[0].config['name.manager'], '{version} 协调')
    assert.deepEqual(s.personal, {})
    assert.ok(x.calls.every((op) => ['bot list', 'agent installed', 'agent models'].includes(op)))
    assert.equal((await x.worker.request('board', { op: 'view' })).view?.guide, '')
  } finally {
    await x.close()
  }
})

test('RC6 已接入用户，离线恢复、同名与远端甄别，完整 ID 经确认绑定，重开不打扰', async () => {
  const x = await rig()
  const { press, has, toggle } = x
  try {
    const before = x.state()
    x.bots.push(
      { id: '0001', name: '迭代管家', specialty: '仅服务另一个业务项目。' },
      { id: '000900719925474099398765', name: '迭代管家', specialty: '示例商城的入口协调与交接。' },
      { id: 'remote', name: '迭代管家', server: { name: '配对机', on: 'other' } },
    )
    x.offline(true)
    await press('继续初始化')
    await press('下一步 · 选择项目')
    await press('下一步 · 核对管家')
    assert.ok(has(/列表读取失败/))
    assert.ok(!has(/本机列表中暂无/))
    x.offline(false)
    await press('刷新 Bot 列表')
    assert.ok(has(/仅服务另一个业务项目/))
    assert.ok(has(/配对机/))
    assert.ok(!has('核对 ID · remote'))
    await press('核对 ID · 000900719925474099398765')
    await toggle('我已核对完整 ID 和用途，确认适用于本项目')
    await press('选用此管家')
    await press('预览并确认')
    assert.ok(!projectBot(x.state(), x.state().projects[0]))
    await press('确认应用')
    await x.reopen()
    assert.ok(!has('继续初始化'))
    const s = x.state()
    assert.equal(projectBot(s, s.projects[0])?.id, '000900719925474099398765')
    assert.equal(projectBot(s, s.projects[1]), undefined)
    assert.deepEqual(s.ledger, before.ledger)
    assert.deepEqual(s.iterations, before.iterations)
    assert.deepEqual(s.assignments, before.assignments)
    assert.deepEqual(s.management, before.management)
  } finally {
    await x.close()
  }
})

for (const self of [false, true]) {
  test(
    'RC6 ' +
      (self ? '有 Bot 上下文仅提议一次' : '普通面板只生成可复制交接') +
      '，卡片待确认时重开，刷新并核对新增 ID',
    async () => {
      const x = await rig()
      const { press, has, toggle } = x
      try {
        x.bots.push({ id: 'helper', name: '助手', self })
        await press('继续初始化')
        await press('下一步 · 选择项目')
        await press('下一步 · 核对管家')
        await press('申请新建管家')
        await press(self ? '预览原生创建提议' : '预览交接文案')
        assert.ok(!x.calls.includes('bot create'))
        await press('确认应用')
        const offer = x.state().projects[0].setup?.offer
        assert.equal(offer?.phase, self ? 'waiting' : 'copy')
        assert.equal(offer?.handoff.includes('原生卡片'), !self)
        assert.equal(offer?.handoff.includes('--offer'), false)
        await x.reopen()
        await press('继续初始化')
        assert.ok(!has('核对 ID · helper'))
        assert.ok(!has('申请新建管家'))
        x.bots.push({
          id: 'created',
          name: '本人修改过名称',
          specialty: '[SprintKit 项目 sample] 仅做初始化与交接',
        })
        await press('刷新 Bot 列表')
        await press('核对 ID · created')
        await toggle('我已确认原生创建结果、完整 ID 与适用项目')
        await press('选用此管家')
        await press('预览并确认')
        await press('确认应用')
        assert.equal(x.state().projects[0].setup?.bot?.id, 'created')
        assert.equal(x.calls.filter((op) => op === 'bot create').length, self ? 1 : 0)
        assert.ok(!x.state().projects[0].setup?.offer)
      } finally {
        await x.close()
      }
    },
  )
}
