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
  const mcpStatus = { registered: false, enabled: false, ready: false }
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
      if (cmd.op === 'mcpStatus')
        return core.repo.load().then((state) => ({ state, data: { ...mcpStatus } }))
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
  return { ui, host, panel, wizardUi, find, all, press, commands, routes, external, core, listeners, mcpStatus }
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
test('迭代总管会话读取检查可刷新，保留待用的会话 ID，且不会提交工作区操作', async () => {
  const x = rig()
  const before = await x.core.repo.load()
  x.ui.jump('迭代管理')
  x.find('Collapsible', '会话读取检查')
  const sessionField = '已有 Orca 会话 ID（可选）'
  x.find('Input', sessionField).onChange!('orca_session_id:existing-manager')
  await x.press('检查读取条件')
  assert.ok(x.all().some((n) => caption(n) === 'Orca MCP 服务 · 未注册'))
  x.mcpStatus.registered = true
  await x.press('重新检查读取条件')
  assert.ok(x.all().some((n) => caption(n) === 'Orca MCP 服务 · 已注册'))
  assert.ok(x.all().some((n) => caption(n) === '本机 MCP 桥接 · 已关闭'))
  assert.equal(x.find('Input', sessionField).value, 'orca_session_id:existing-manager')
  assert.deepEqual(x.commands.map((cmd) => cmd.op), ['mcpStatus', 'mcpStatus'])
  assert.deepEqual(await x.core.repo.load(), before)
})
test('管理与验收 · 默认依赖不能替旧基线背书，确认前后都明确告知只归档', async () => {
  const x = rig()
  const s = await x.core.repo.load()
  const row = s.ledger.tickets[0]
  row.inputs.code = 'B2'
  row.criteria[0].baseline = 'B2'
  row.criteria[0].versions = { code: 'B2' }
  row.criteria[0].result = '失败'
  row.blocks['验收项 A01'] = 1
  await x.core.repo.save(s, 'block', row.id, '测试失败')
  x.host.set(x.ui.snapshot, s)
  x.host.set(x.ui.ticket, row.id)
  for (const [key, value] of Object.entries({
    验收编号: 'A01',
    预期结果: '预期',
    实际与复现步骤: '旧结果',
    证据位置: 'B1 记录',
    代码基线: 'B1',
    验证环境: 'UAT',
  }))
    x.find('Input', key).onChange!(value)
  x.find('Select', '产品结论').onChange!('已验收')
  await x.press('保存验收证据')
  assert.match(x.host.read(x.ui.preview)?.text || '', /仅保存为历史证据/)
  await x.press('确认应用')
  assert.match(x.all().map(caption).join(' '), /仅归档/)
  assert.equal((await x.core.repo.load()).ledger.tickets[0].criteria[0].result, '失败')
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
  await a.press('单独设置本机 MCP')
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
test('并发切换项目或迭代后，重新读取前保留原草稿，明确放弃后不串到新版本', async () => {
  for (const project of ['sample', 'service']) {
    const x = rig()
    x.ui.jump('迭代管理')
    const field = () => x.find('Input', 'Galaxia 个人任务链接（可选）')
    const url = 'https://example.invalid/old-project'
    field().onChange!(url)
    x.host.set(x.ui.results, { inventory: { workspaces: [] }, readWorker: 'old' })
    const next = await x.core.repo.load()
    next.iterations.push({ ...next.iterations[0], id: 'r13', version: 'R13', project })
    next.selected = project
    next.current = 'r13'
    await x.core.repo.save(next, 'select', 'r13', '切换')
    await x.ui.request('read')
    assert.equal(x.host.read(x.ui.snapshot).current, 'r12')
    assert.equal(field().value, url)
    assert.deepEqual(x.host.read(x.ui.results), {})
    assert.equal(x.host.read(x.ui.preview), null)
    await x.press('重新读取')
    await x.press('继续编辑')
    assert.equal(field().value, url)
    await x.find('IconButton', '刷新数据').onPress!()
    await x.press('放弃并继续')
    assert.equal(x.host.read(x.ui.snapshot).current, 'r13')
    assert.equal(field().value, '')
    await x.press('预览初始化与交接')
    assert.equal(x.commands.at(-1)?.args?.version, 'R13')
    assert.equal(x.commands.at(-1)?.args?.project, project)
    assert.equal(x.commands.at(-1)?.args?.links, undefined)
    assert.equal((await x.core.repo.load()).revision, 1)
  }
})
test('原需求未提交证据、旧查询结果和预览不会带入同迭代其他需求', async () => {
  const x = rig()
  const selectTicket = (key: string) => x.find('Tree').onSelect!({ key })
  selectTicket('REQ-2')
  const evidence = () => x.find('Input', '证据位置')
  evidence().onChange!('仅属于原需求的证据')
  x.host.set(x.ui.results, { readWorker: '旧回执' })
  await x.press('概览')
  await x.press('继续编辑')
  assert.equal(evidence().value, '仅属于原需求的证据')
  await x.press('概览')
  await x.press('放弃并继续')
  selectTicket('REQ-3')
  assert.equal(x.host.read(x.ui.ticket), 'REQ-3')
  assert.equal(evidence().value, '')
  assert.deepEqual(x.host.read(x.ui.results), {})
  assert.equal(x.host.read(x.ui.preview), null)
  assert.equal(x.commands.length, 0)
})
test('直接改版本号时分工、资料、工作区与角色复用草稿按版本隔离，改回可续填', async () => {
  const x = rig()
  x.ui.jump('迭代管理')
  const version = () => x.find('Input', '版本号')
  const link = () => x.find('Input', 'Galaxia 个人任务链接（可选）')
  const source = () => x.find('Select', '任务数据')
  const mode = () => x.find('Select', '工作区与交接')
  const url = 'https://example.invalid/old'
  const tasks = '00033 | 演练 | 甲 | frontend'
  link().onChange!(url)
  source().onChange!('text')
  x.find('Textarea', '每行一条任务').onChange!(tasks)
  mode().onChange!('existing')
  x.find('Input', '原会话 ID').onChange!('old-manager')
  x.host.set(x.ui.results, { versions: [] })
  version().onChange!('0009007199254740993')
  assert.equal(link().value, '')
  assert.equal(source().value, 'links')
  assert.equal(mode().value, 'record')
  assert.deepEqual(x.host.read(x.ui.results), {})
  await x.press('预览初始化与交接')
  assert.deepEqual(x.commands.at(-1)?.args, {
    project: 'sample',
    version: '0009007199254740993',
    mode: 'record',
  })
  await x.press('取消')
  version().onChange!('R12')
  assert.equal(link().value, url)
  assert.equal(source().value, 'text')
  assert.equal(x.find('Textarea', '每行一条任务').value, tasks)
  assert.equal(x.find('Input', '原会话 ID').value, 'old-manager')
  assert.equal(x.host.read(x.ui.preview), null)
})
test('项目和迭代列表的切换先核对草稿，再单独预览选择命令', async () => {
  const x = rig()
  x.ui.jump('项目管理')
  x.find('Input', '项目名').onChange!('未保存编辑')
  x.find('ListItem', '订单服务').onPress!()
  assert.equal(x.commands.length, 0)
  await x.press('继续编辑')
  assert.equal(x.find('Input', '项目名').value, '未保存编辑')
  x.find('ListItem', '订单服务').onPress!()
  await x.press('放弃并继续')
  assert.equal(x.commands.length, 1)
  assert.equal(x.commands.at(-1)?.op, 'select')
  assert.equal((await x.core.repo.load()).selected, 'sample')
  await x.press('确认应用')
  assert.equal((await x.core.repo.load()).selected, 'service')
  assert.equal(x.find('Input', '项目名').value, '订单服务')
})
