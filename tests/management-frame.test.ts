import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createPanels } from '../plugin/src/mgmt-panels.js'
import { runtime, type Child, type ElementNode } from '../plugin/src/mgmt-runtime.ts'
import { fixture } from '../plugin/src/fixture.ts'
import { migrate } from '../plugin/src/store.ts'
import { Core } from '../plugin/src/core.ts'
import { Native } from '../plugin/src/native.ts'
import type { Command } from '../plugin/src/state.ts'

function nodes(child: Child): ElementNode[] {
  if (Array.isArray(child)) return child.flatMap(nodes)
  if (!child || typeof child !== 'object') return []
  return [child, ...child.children.flatMap(nodes)]
}
const caption = (x: ElementNode) => x.children.filter((v) => typeof v === 'string').join('')
function rig(fresh = false) {
  const mem = new Map<string, unknown>()
  if (!fresh) mem.set('current', fixture().current)
  const commands: Command[] = [],
    external: string[] = [],
    routes: string[] = []
  const native = new Native(async (args) => {
    if (args[0] === 'agent' && args[1] === 'installed') return { agents: [{ id: 'codex', default: true }] }
    if (args[0] === 'bot' && args[1] === 'list') return { bots: [] }
    throw Error('未授权的调用')
  })
  const core = new Core(
    {
      get: async (k) => structuredClone(mem.get(k)),
      set: async (k, v) => {
        mem.set(k, structuredClone(v))
      },
    },
    {
      inventory: async () => ({ projects: [], workspaces: [], truncated: false }),
      open: async () => {
        throw Error('未授权打开')
      },
      notify: async () => {},
    },
    native,
  )
  const listeners = new Set<(x: { revision: number }) => void>()
  const host = runtime(() => {}, {
    request: (cmd) => {
      commands.push(cmd)
      return core.request(cmd)
    },
    onChanged: (fn) => {
      listeners.add(fn)
      return {
        dispose: () => {
          listeners.delete(fn)
        },
      }
    },
    external: async (url) => {
      external.push(url)
      return { opened: true }
    },
    board: () => {
      routes.push('看板')
    },
    saveAs: async () => {
      throw Error('未授权另存')
    },
  })
  const { ui, panel, wizardUi } = createPanels(host)
  host.set(ui.snapshot, migrate(mem.get('current')))
  function all() {
    return nodes(panel.Panel())
  }
  function find(type: string, label = '') {
    const found = all().find(
      (x) =>
        x.type === type &&
        (!label || x.props.title === label || x.props.label === label || caption(x) === label),
    )
    assert.ok(found, type + ' ' + label)
    return found.props
  }
  const press = async (label: string) => {
    const b = find('Button', label)
    assert.equal(!!b.disabled, false)
    assert.ok(b.onPress)
    await b.onPress()
  }
  return { ui, host, panel, wizardUi, find, all, press, commands, routes, external, core, listeners }
}
test('工作台管理页来自原 TSX，保留进度、项目、迭代、授权、模板、恢复和首次向导，不从文档加载脚本', async () => {
  const x = rig()
  const file = readFileSync(new URL('../plugin/src/mgmt-panels.js', import.meta.url), 'utf8')
  assert.doesNotMatch(file, /\beval\s*\(|\bnew Function\b|\bdocument\.|\bnode:|\brequire\(/)
  for (const name of ['panel', 'ui', 'projects-ui', 'intake-ui', 'settings-ui', 'report-ui', 'wizard-ui'])
    assert.ok(file.includes('// ' + name + '.tsx'))
  for (const [name, label] of Object.entries({
    工作台: '迭代汇总',
    项目管理: '编辑项目与分支约束',
    迭代管理: '初始化或继续交接',
    智能体与角色: '会话与工作区命名',
    工作流编排: '流程与模板',
    输出模板: '实时预览',
    偏好设置: '本机集成与恢复',
  })) {
    x.ui.jump(name)
    x.find('Collapsible', label)
  }
  assert.equal(x.commands.length, 0)
  x.ui.jump('工作台')
  await x.press('打开看板 ↗')
  assert.deepEqual(x.routes, ['看板'])
  assert.deepEqual(x.external, [])
  assert.equal(x.commands.length, 0)
})
test('管理页仅在操作后提交 Core，取消不写入，其他入口修订会使旧确认失效', async () => {
  const x = rig()
  const ref = x.find('Tree').items!.find((item) => item.key === 'REQ-2')!.children![0]
  x.find('Tree').onAction!({ key: ref.key })
  assert.equal(x.host.read(x.ui.ticket), 'REQ-2')
  x.find('Collapsible', '验收与证据')
  x.find('Collapsible', '阶段与会话')
  assert.equal(x.commands.length, 0)
  x.find('Input', '阻塞原因').onChange!('演练阻塞')
  await x.press('新增一轮')
  assert.equal(x.commands[0].op, 'block')
  assert.equal(x.commands[0].confirm, undefined)
  await x.press('取消')
  assert.equal((await x.core.repo.load()).revision, 0)
  await x.press('新增一轮')
  const previous = await x.core.repo.load()
  await x.core.repo.save(previous, 'config', 'personal', '并发检查')
  await x.press('确认应用')
  assert.match(x.host.read(x.ui.error), /修订冲突/)
  await x.press('新增一轮')
  await x.press('确认应用')
  assert.ok(x.commands.at(-1)?.confirm)
  const after = await x.core.repo.load()
  assert.equal(after.ledger.tickets.find((t) => t.id === 'REQ-2')!.blocks['演练阻塞'], 1)
  assert.deepEqual(after.assignments, previous.assignments)
})
test('工作台中打开向导只读，项目与草稿按挂载实例隔离，订阅可释放', async () => {
  const a = rig(true),
    b = rig()
  const subscriptions: { dispose(): void }[] = []
  a.panel.setup({ subscriptions })
  await new Promise<void>((ok) => setImmediate(ok))
  assert.equal(a.listeners.size, 2)
  assert.deepEqual(
    a.commands.map((c) => c.op),
    ['read'],
  )
  await a.press('开始使用')
  assert.deepEqual(
    a.commands.map((c) => c.op),
    ['read', 'agents'],
  )
  a.find('Switch', '启用本机 MCP')
  await a.press('稍后再说')
  assert.equal(a.host.read(a.wizardUi.wizard), null)
  b.ui.jump('项目管理')
  b.find('Input', '磁盘目录').onChange!('示例目录')
  assert.deepEqual(a.host.read(a.ui.draft), {})
  assert.equal(a.host.read(a.ui.tab), '工作台')
  assert.equal((await a.core.repo.load()).revision, 0)
  for (const subscription of subscriptions) subscription.dispose()
  assert.equal(a.listeners.size, 0)
})
test('右侧只显示所选需求的验收表单，不能从此入口切换项目或进入其他需求', () => {
  const x = rig()
  x.host.set(x.ui.ticketOnly, true)
  x.host.set(x.ui.ticket, 'REQ-2')
  x.find('Collapsible', '验收与证据')
  x.find('Collapsible', '阶段与会话')
  assert.equal(
    x
      .all()
      .some((node) => node.type === 'Tabs' || node.props.label === '切换项目' || caption(node) === '概览'),
    false,
  )
  x.host.set(x.ui.ticket, 'lost')
  assert.equal(
    x.all().some((node) => node.type === 'Tree'),
    false,
  )
  x.find('Text', '需求或当前迭代已变化，请返回后重新选择。')
})
