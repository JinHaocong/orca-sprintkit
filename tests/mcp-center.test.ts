import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prefsPage } from '../plugin/src/center-view.ts'
import { mcpChange, mcpInfo, mcpMonitor, paintMcp, type McpReading } from '../plugin/src/center-mcp.ts'
import { defaultFields } from '../plugin/src/settings.ts'
import type { McpStatus } from '../plugin/src/mcp-status.ts'
import type { CenterView } from '../plugin/src/center-model.ts'

const active: McpStatus = {
  enabled: true,
  ready: true,
  registered: true,
  serverName: 'sprintkit-2',
  clients: [
    { name: 'Codex', count: 2 },
    { name: 'Claude Code', count: 1 },
  ],
  issue: '',
}
const closed: McpStatus = { ...active, enabled: false, ready: false, clients: [] }
const describe = (status: McpStatus) => mcpInfo({ status, failed: false, loading: false })

test('配置中心 MCP · 所有范围都有本机全局入口和核实说明，开关与角色授权相互独立', () => {
  const base = {
    revision: 1,
    layers: [],
    saved: {},
    choices: { personal: [], project: [], iteration: [], ticket: [] },
  }
  for (const level of ['personal', 'project', 'iteration', 'ticket'] as const) {
    const view: CenterView = { ...base, scope: { level } }
    const html = prefsPage(view, defaultFields, false)
    assert.match(html, /本机全局/)
    assert.match(html, /data-cmd="mcp-switch"[^>]*disabled/)
    assert.match(html, /data-cmd="mcp-refresh"/)
    assert.match(html, /Orca 设置 → MCP 服务器 → 来自插件/)
    assert.match(html, /智能体和工作区/)
    assert.match(html, /重开已有会话/)
    assert.match(html, /角色授权相互独立/)
    assert.match(html, /无法据此确认具体会话身份/)
  }
  for (const enabled of [true, false]) {
    const plan = mcpChange(enabled)
    assert.match(plan.scope, /本机全局.*所有项目/)
    assert.match(plan.hint, /不会改变.*角色授权/)
    if (enabled) assert.match(plan.detail, /同一系统账户/)
    else assert.match(plan.detail, /立即关闭/)
  }
})

test('配置中心 MCP · 注册、桥接就绪和活跃客户端分别展示，不把未知或未连接说成已连接', () => {
  const running = describe(active)
  assert.match(running, /已开启 · 就绪/)
  assert.match(running, /已注册 · sprintkit-2/)
  assert.match(running, /已连接 · Codex × 2、Claude Code × 1/)
  const idle = describe({
    ...active,
    registered: false,
    ready: false,
    clients: [],
    issue: '尚未就绪，请稍后重试。',
  })
  assert.match(idle, /已开启 · 未就绪/)
  assert.match(idle, /未注册/)
  assert.match(idle, /尚未就绪，请稍后重试。/)
  assert.doesNotMatch(idle, /已连接/)
  const unavailable = describe({ ...closed, registered: null, serverName: '' })
  assert.match(unavailable, /已关闭/)
  assert.match(unavailable, /待核实/)
  assert.doesNotMatch(unavailable, /已注册|未注册|已连接/)
})

test('配置中心 MCP · 服务名、客户端名称和故障信息不透传本机路径或凭据', () => {
  const html = describe({
    ...active,
    serverName: 'C:\\local\\server',
    issue: '连接错误 {"url":"file:///private/example"}',
    clients: [
      '<img src=x>',
      '/sample/private',
      'Authorization: invalid',
      'token=placeholder',
      'bearer demo',
    ].map((name) => ({ name, count: 1 })),
  })
  assert.doesNotMatch(html, /local|file:|private|img|Authorization|placeholder|bearer|[{}]/)
  assert.match(html, /请在 Orca 设置中核实服务状态/)
})

test('配置中心 MCP · 可见时约十秒刷新，连续刷新合并，停用后旧回执不能覆盖新状态', async () => {
  const replies: ((status: unknown) => void)[] = []
  let tick: (() => void) | undefined,
    stops = 0
  const paints: McpReading[] = []
  const monitor = mcpMonitor(
    () => new Promise((resolve) => replies.push(resolve)),
    (r) => paints.push(r),
    (cb, ms) => {
      assert.equal(ms, 10000)
      tick = cb
      return () => {
        stops++
        tick = undefined
      }
    },
  )
  monitor.show(true)
  monitor.show(true)
  await monitor.refresh()
  tick!()
  assert.equal(replies.length, 1)
  monitor.show(false)
  assert.equal(stops, 1)
  monitor.show(true)
  replies[1](closed)
  await Promise.resolve()
  assert.equal(monitor.current.status?.enabled, false)
  replies[0](active)
  await Promise.resolve()
  assert.equal(monitor.current.status?.enabled, false)
  tick!()
  replies[2](active)
  await Promise.resolve()
  assert.equal(monitor.current.status?.enabled, true)
  const manual = monitor.refresh()
  replies[3]({ enabled: false })
  await manual
  assert.equal(monitor.current.failed, true)
  assert.equal(monitor.current.status, undefined)
  assert.match(mcpInfo(monitor.current), /暂不可用/)
  monitor.show(false)
  assert.equal(stops, 2)
  await monitor.refresh()
  assert.equal(replies.length, 4)
  assert.ok(paints.length > 0)
})

test('配置中心 MCP · 读取失败隐藏原始错误，手动刷新恢复', async () => {
  let fail = true
  const monitor = mcpMonitor(
    async () => {
      if (fail) throw Error('private-path')
      return active
    },
    () => {},
    () => () => {},
  )
  monitor.show(true)
  await Promise.resolve()
  assert.equal(monitor.current.failed, true)
  assert.doesNotMatch(mcpInfo(monitor.current), /private-path/)
  fail = false
  await monitor.refresh()
  assert.deepEqual(monitor.current.status, active)
  assert.equal(monitor.current.failed, false)
  monitor.show(false)
})

test('配置中心 MCP · 仅更新卡片，脏草稿或保存中不可切换，手动刷新不覆盖草稿', () => {
  const state = { status: active, failed: false, loading: false }
  const control = { disabled: false, classList: { toggle() {} }, setAttribute() {} }
  const refresh = { disabled: false, setAttribute() {} }
  const hint = { hidden: true }
  const info = { innerHTML: '' }
  const fields: Record<string, unknown> = {
    '[data-cmd="mcp-switch"]': control,
    '[data-cmd="mcp-refresh"]': refresh,
    '.mcp-draft': hint,
    '.mcp-info': info,
  }
  const card = { querySelector: (key: string) => fields[key] }
  const root = {
    innerHTML: '未保存的编辑',
    querySelector: (key: string) => (key === '.mcp-card' ? card : null),
  }
  const run = (reading: McpReading, pending: boolean, dirty: boolean) =>
    paintMcp(root as unknown as HTMLElement, reading, pending, dirty)
  run(state, false, true)
  assert.equal(control.disabled, true)
  assert.equal(hint.hidden, false)
  assert.equal(refresh.disabled, false)
  run({ ...state, loading: true }, true, false)
  assert.equal(control.disabled, true)
  assert.equal(refresh.disabled, true)
  run({ ...state, status: closed }, false, false)
  assert.match(info.innerHTML, /已关闭/)
  assert.equal(control.disabled, false)
  assert.equal(hint.hidden, true)
  assert.equal(root.innerHTML, '未保存的编辑')
})
