import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { McpMonitor } from '../plugin/src/mcp-status.ts'

const local = 'local.sprintkit'
const git = 'jinhaocong.sprintkit'
const row = (pluginKey: string | null = local, name = 'sprintkit') => ({
  pluginKey,
  name,
  transport: 'command',
  id: randomUUID(),
  agentsOff: [],
  enabledForNewWorkspaces: true,
  enabledWorkspaceCount: 0,
  disabledWorkspaceCount: 0,
})
const declaration = (pluginKey = local, name = 'sprintkit') => ({
  pluginKey,
  status: 'running',
  needsReconsent: false,
  mcpServers: [{ name, detail: 'private-command' }],
})
const host =
  (servers: unknown[], plugins: unknown[] = [declaration()]) =>
  async (kind: 'plugin' | 'mcp') => ({ ok: true, result: kind === 'plugin' ? { plugins } : { servers } })
const read = async (servers: unknown[], plugins?: unknown[]) =>
  new McpMonitor(host(servers, plugins)).status(true, true, '')

test('MCP 两种安装来源与 Orca 冲突命名。注册和连接分别核对', async () => {
  for (const owner of [local, git]) {
    for (const name of ['sprintkit', 'sprintkit-2', 'sprintkit-10']) {
      const result = await read([row(owner, name), row('example.other', 'other')], [declaration(owner)])
      assert.equal(result.registered, true)
      assert.equal(result.serverName, name)
      assert.deepEqual(result.clients, [])
      assert.equal(result.issue, '')
    }
  }
  const result = await read([row(null), row(git, 'sprintkit-3')], [declaration(git)])
  assert.equal(result.serverName, 'sprintkit-3')
  assert.equal(result.registered, true)
})

test('MCP 同名手动项、其他插件和异名声明不计入，空清单与无法核实分开提示', async () => {
  for (const rows of [[], [row(null)], [row('sample.sprintkit')], [row('local.sprintkit.extra')]]) {
    const result = await read(rows)
    assert.equal(result.registered, false)
    assert.equal(result.serverName, '')
    assert.match(result.issue, /未登记/)
  }
  const mismatch = await read([row(local, 'sprintkit-2')], [declaration(local, 'sprintkit-2')])
  assert.equal(mismatch.registered, false)
  for (const input of [
    [{ name: 'sprintkit' }],
    [row(local, 'sprintkit-01')],
    [row(local, 'sprintkit-dev')],
    [{ ...row(), transport: 'http' }],
  ]) {
    assert.equal((await read(input)).registered, null)
  }
  for (const plugins of [
    [],
    [declaration(git)],
    [{ ...declaration(), status: 'pending' }],
    [{ ...declaration(), mcpServers: [{}] }],
    [{ ...declaration(), needsReconsent: true }],
    [{ ...declaration(), mcpServers: [{ name: 'sprintkit' }, { name: 'other' }] }],
  ]) {
    assert.equal((await read([row()], plugins)).registered, null)
  }
})

test('MCP 多来源和重复登记不给出任意服务名', async () => {
  assert.equal((await read([row()], [declaration(), declaration(git)])).registered, null)
  assert.equal(
    (await read([row()], [declaration(), { ...declaration(git), status: 'disabled' }])).registered,
    true,
  )
  for (const key of [git, local]) {
    const result = await read([row(), row(key, 'sprintkit-2')], [declaration(), declaration(key)])
    assert.equal(result.registered, null)
    assert.equal(result.serverName, '')
    assert.match(result.issue, /多份/)
  }
})

test('MCP 注册探针仅缓存公开结论，合并并发查询，心跳不依赖缓存', async () => {
  let now = 5000
  const calls: string[] = []
  const stub = host([row()])
  const monitor = new McpMonitor(
    async (kind) => {
      calls.push(kind)
      return stub(kind)
    },
    () => now,
  )
  const read = () => monitor.status(true, true, '')
  const first = await Promise.all([read(), read(), read()])
  assert.equal(first[0].registered, true)
  assert.deepEqual(calls, ['mcp', 'plugin'])
  monitor.touch(randomUUID(), 'Orca')
  assert.deepEqual((await read()).clients, [{ name: 'Orca', count: 1 }])
  assert.equal(calls.length, 2)
  now += 6001
  await read()
  assert.equal(calls.length, 4)
  monitor.clear()
  assert.deepEqual((await read()).clients, [])
  assert.equal(calls.length, 6)
})

test('MCP 心跳按 UUID 去重、断线即移除、满 30 秒淘汰，不展示未知客户端或敏感原文', async () => {
  let now = 1000
  const monitor = new McpMonitor(host([row()]), () => now)
  const id = randomUUID(),
    id2 = randomUUID(),
    id3 = randomUUID()
  monitor.touch('not-a-uuid', 'Codex')
  monitor.touch(id, 'Codex')
  monitor.touch(id.toUpperCase(), 'codex-mcp-client')
  monitor.touch(id2, 'codex_cli')
  monitor.touch(id3, 'claude-code')
  monitor.touch(randomUUID(), 'private account secret')
  const list = async () => (await monitor.status(true, true, '')).clients
  const status = await monitor.status(true, true, '')
  assert.doesNotMatch(JSON.stringify(status), /private|secret|invalid/)
  assert.equal(status.clients.find((c) => c.name === 'Codex')?.count, 2)
  assert.equal(status.clients.find((c) => c.name === 'Claude')?.count, 1)
  assert.equal(status.clients.find((c) => c.name === '其他客户端')?.count, 1)
  monitor.drop(id2)
  assert.equal((await list()).find((c) => c.name === 'Codex')?.count, 1)
  now += 10_000
  monitor.touch(id, 'codex')
  now += 19_999
  assert.equal((await list()).length, 3)
  now++
  assert.deepEqual(await list(), [{ name: 'Codex', count: 1 }])
  now += 10_000
  assert.deepEqual(await list(), [])
})

test('MCP 内存有上限，禁用或未就绪时不把缓存心跳当成已连接', async () => {
  const monitor = new McpMonitor(host([row()]))
  for (let n = 0; n < 300; n++) monitor.touch(randomUUID(), 'Orca')
  assert.deepEqual((await monitor.status(true, true, '')).clients, [{ name: 'Orca', count: 128 }])
  const disabled = await monitor.status(false, true, '')
  assert.equal(disabled.enabled, false)
  assert.equal(disabled.ready, false)
  assert.equal(disabled.registered, true)
  assert.deepEqual(disabled.clients, [])
  const msg = '本机桥接暂不可用，正在自动重连。'
  const blocked = await monitor.status(true, false, msg)
  assert.equal(blocked.issue, msg)
  assert.deepEqual(blocked.clients, [])
  assert.doesNotMatch((await monitor.status(true, false, 'private details')).issue, /private/)
})

test('MCP 不完整、错误、超时均返回未核实，不泄漏原始数据，失败后可恢复', async () => {
  const read = (monitor: McpMonitor) => monitor.status(true, true, '')
  for (const reply of [
    { ok: false, error: { message: 'secret' } },
    { ok: true, result: { servers: [], truncated: true } },
    null,
    {},
  ]) {
    const result = await read(new McpMonitor(async () => reply))
    assert.equal(result.registered, null)
    assert.match(result.issue, /无法核实/)
  }
  const failure = await read(
    new McpMonitor(async () => {
      throw Error('sensitive-error')
    }),
  )
  assert.doesNotMatch(JSON.stringify(failure), /sensitive/)
  let now = 1000
  const monitor = new McpMonitor(
    (kind) => (now === 1000 ? new Promise(() => {}) : host([row()])(kind)),
    () => now,
    15,
  )
  assert.equal((await read(monitor)).registered, null)
  now += 7000
  assert.equal((await read(monitor)).registered, true)
})
