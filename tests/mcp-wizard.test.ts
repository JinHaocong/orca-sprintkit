import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Core } from '../plugin/src/core.ts'
import { Native } from '../plugin/src/native.ts'
import { encode, migrate } from '../plugin/src/store.ts'
import { fixture } from '../plugin/src/fixture.ts'
import type { Command } from '../plugin/src/state.ts'
import { Wizard } from '../plugin/src/wizard.ts'
import { controls } from '../plugin/src/wizard-content.ts'

function rig(enabled = false) {
  const state = migrate(fixture().current)
  state.bridge = enabled
  const saved = new Map<string, unknown>([['current', encode(state)]])
  const commands: Command[] = []
  const visits: boolean[] = []
  const core = new Core(
    {
      get: async (k) => structuredClone(saved.get(k)),
      set: async (k, v) => {
        saved.set(k, structuredClone(v))
      },
    },
    {
      inventory: async () => ({ projects: [], workspaces: [], truncated: false }),
      open: async () => {
        throw Error('禁止调用宿主')
      },
      notify: async () => {
        throw Error('禁止发送通知')
      },
    },
    new Native(async (args) => {
      if (args[0] === 'agent' && args[1] === 'installed') return { agents: [{ id: 'codex', default: true }] }
      if (args[0] === 'bot' && args[1] === 'list') return { bots: [] }
      throw Error('未授权的宿主调用')
    }),
  )
  const w = new Wizard(
    {
      draw: () => {},
      leave: (enter) => {
        visits.push(enter)
      },
      request: (cmd) => {
        commands.push(cmd)
        return core.request(cmd)
      },
    },
    state,
  )
  const status = () => controls(w).find((c) => c.kind === 'bridge')?.enabled
  return { w, core, status, commands, visits }
}

test('MCP 向导只根据已保存的全局开关显示，独立确认不提交项目草稿或角色授权', async () => {
  const { w, core, status, commands, visits } = rig()
  await w.run('start')
  assert.equal(status(), undefined)
  await w.run('bridgeOptions')
  assert.equal(status(), false)
  w.change('bot.agent', 'codex')
  const original = await core.repo.load()
  await w.run('bridge', 'on')
  assert.equal(w.pending?.command.op, 'bridge')
  assert.deepEqual({ ...w.pending?.command.args }, { enabled: true })
  assert.deepEqual(await core.repo.load(), original)
  await w.run('cancel')
  assert.equal(status(), false)
  await w.run('bridge', 'on')
  await w.run('confirm')
  assert.equal(w.step, 0)
  assert.equal(status(), true)
  assert.equal(w.edits['bot.agent'], 'codex')
  const enabled = await core.repo.load()
  assert.deepEqual(enabled.projects, original.projects)
  assert.deepEqual(enabled.iterations, original.iterations)
  assert.deepEqual(enabled.assignments, original.assignments)
  const calls = commands.length
  await w.run('bridge', 'on')
  assert.equal(commands.length, calls)
  await w.run('project')
  await w.run('entry')
  await w.run('later')
  await w.run('finish')
  assert.equal(w.pending?.command.op, 'setup')
  assert.equal(w.pending?.command.args?.action, 'finish')
  assert.deepEqual(w.pending?.command.args?.fields, {
    'bot.agent': 'codex',
    'bot.model': '',
    'bot.effort': '',
  })
  await w.run('confirm')
  assert.equal(w.step, 5, w.error)
  assert.equal(status(), true)
  await w.run('bridge', 'off')
  await w.run('confirm')
  assert.equal(w.step, 5)
  assert.equal(status(), false)
  await w.run('enter')
  assert.deepEqual(visits, [true])
  assert.deepEqual(
    (await core.repo.load()).events.map((e) => e.op),
    ['bridge', 'setup', 'bridge'],
  )
})

test('跳过向导和未确认时退出不会改变 MCP，全局修订冲突使旧预览失效', async () => {
  for (const initial of [false, true]) {
    const { w, core, visits, status } = rig(initial)
    await w.run('start')
    await w.run('bridgeOptions')
    assert.equal(status(), initial)
    await w.run('skip')
    await w.run('confirm')
    assert.deepEqual(visits, [false])
    assert.equal((await core.repo.load()).bridge, initial)
    const y = rig(initial)
    await y.w.run('start')
    await y.w.run('bridge', initial ? 'off' : 'on')
    await y.w.run('close')
    assert.equal(y.w.pending, undefined)
    await y.w.run('confirm')
    assert.deepEqual(y.visits, [false])
    assert.equal((await y.core.repo.load()).bridge, initial)
  }
  const { w, core } = rig()
  await w.run('start')
  await w.run('bridge', 'on')
  const prev = await core.repo.load()
  await core.repo.save(prev, 'config', 'personal', '并发测试')
  await w.run('confirm')
  assert.equal(w.conflict, true)
  assert.equal((await core.repo.load()).bridge, false)
  await w.run('reload')
  assert.equal(w.conflict, false)
  assert.equal(w.pending, undefined)
})

test('首次向导在版本建立前配置对话，确认一次后可从原管家开版或接入', async () => {
  const state = migrate(fixture().current)
  state.current = ''
  state.iterations = []
  state.ledger = { tickets: [], seen: [] }
  state.management = {}
  const p = state.projects.find((row) => row.id === state.selected)!
  const commands: Command[] = []
  const bot = {
    id: 'steward-1',
    name: '示例管家',
    purpose: '版本初始化',
    host: 'local',
    proof: 'original-proof',
    local: true,
    paused: false,
  }
  let botExists = false
  let registered = false
  const w = new Wizard(
    {
      draw() {},
      leave() {},
      async request(cmd) {
        commands.push(cmd)
        switch (cmd.op) {
          case 'agents':
            return { state, data: [] }
          case 'roster':
            return { state, data: { bots: botExists ? [bot] : [], caller: '', unreachable: [] } }
          case 'conversationStatus':
            assert.deepEqual(cmd.args, { project: p.id })
            return {
              state,
              data: {
                state: registered ? 'ready' : state.bridge ? 'needs-mcp' : 'needs-bot',
                ...(state.bridge ? { bot } : {}),
                skillsReady: state.bridge,
                bridgeEnabled: state.bridge,
                bridgeReady: state.bridge,
                registered,
                message: '正在等待 Orca 注册',
              },
            }
          case 'enableConversation':
            assert.deepEqual(cmd.args, { project: p.id, id: bot.id, proof: bot.proof, verified: true })
            if (!cmd.confirm) return { state, preview: '本项目及管家 Skill，开启 MCP', confirm: 'enable' }
            return {
              state: Object.assign(state, { bridge: true, revision: 1 }),
            }
          case 'openConversation':
            assert.deepEqual(cmd.args, { project: p.id })
            return { state }
          default:
            throw Error('意外请求 ' + cmd.op)
        }
      },
    },
    state,
  )
  const has = (part: string) => controls(w).some(({ label }) => label.includes(part))
  await w.run('start')
  await w.run('project')
  assert.ok(has('使用管家对话'))
  await w.run('dialogue')
  assert.equal(w.i, undefined)
  assert.ok(has('Bots → ＋'))
  assert.equal(has('启用对话'), false)
  botExists = true
  await w.run('bots')
  await w.run('pick', bot.id)
  await w.run('enableDialogue')
  assert.ok(has('确认启用对话'))
  assert.equal(state.bridge, false)
  assert.equal(commands.filter((cmd) => cmd.op === 'enableConversation' && cmd.confirm).length, 0)
  await w.run('cancel')
  assert.equal(w.step, 2)
  assert.equal(state.bridge, false)
  await w.run('enableDialogue')
  await w.run('confirm')
  assert.equal(state.bridge, true)
  assert.ok(has('正在等待 Orca 注册'))
  assert.equal(has('打开管家对话'), false)
  registered = true
  await w.run('dialogueStatus')
  assert.ok(has('/new-iteration R42'))
  assert.ok(has('/import-iteration R41'))
  assert.equal(has('进入迭代'), false)
  await w.run('openDialogue')
  assert.equal(commands.at(-1)?.op, 'openConversation')
  assert.equal(commands.filter((cmd) => cmd.op === 'enableConversation' && cmd.confirm).length, 1)
  assert.equal(commands.filter((cmd) => cmd.op === 'setup').length, 0)
  assert.deepEqual(state.iterations, [])
  await w.run('back')
  assert.equal(w.dialogueStatus, undefined)
  assert.equal(has('打开管家对话'), false)
})
