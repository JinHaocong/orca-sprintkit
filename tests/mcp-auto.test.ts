import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { existsSync, readFileSync } from 'node:fs'
import { once } from 'node:events'
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  symlink,
  unlink,
  writeFile,
  lstat,
  chmod,
} from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { run, deactivate } from '../plugin/src/worker.ts'
import { Bridge } from '../plugin/src/bridge.ts'
import { McpMonitor, type McpStatus } from '../plugin/src/mcp-status.ts'
import { launcherFile, launcherCode, launcherDigest, mcpDigest, mcpCode } from '../plugin/src/mcp-bundle.ts'
import { ensureLauncher } from '../plugin/src/mcp-runtime.ts'
import { McpService } from '../plugin/src/mcp-service.ts'
import type { Command, Answer } from '../plugin/src/state.ts'
import type { CenterRequest, CenterReply } from '../plugin/src/center-model.ts'

const manifests = ['../orca-plugin.json', '../plugin/orca-plugin.json'].map((path) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')),
)
type Host = Parameters<typeof run>[0]
async function sandbox(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), 'sk-mcp-'))
  const path = join(home, '.sprintkit')
  const cwd = join(home, '空白 工作区')
  await mkdir(cwd)
  const env = { HOME: home, PATH: process.env.PATH }
  const disk = new Map<string, unknown>(),
    handlers = new Map<string, Function>()
  const mock = {
    storage: {
      get: async (k: string) => structuredClone(disk.get(k)),
      set: async (k: string, v: unknown) => disk.set(k, structuredClone(v)),
    },
    panels: { handle: (n: string, f: Function) => handlers.set(n, f), post() {} },
    commands: { register() {} },
    log() {},
    host: {
      call: async (op: string) => {
        if (op === 'statusBar.update') return {}
        throw Error('拒绝调用宿主')
      },
    },
  }
  const start = async () => {
    deactivate()
    handlers.clear()
    await ensureLauncher(path)
    const monitor = new McpMonitor(async (kind) => ({
      ok: true,
      result:
        kind === 'plugin'
          ? {
              plugins: [
                { pluginKey: 'local.sprintkit', status: 'running', mcpServers: [{ name: 'sprintkit' }] },
              ],
            }
          : { servers: [{ name: 'sprintkit-2', pluginKey: 'local.sprintkit', transport: 'command' }] },
    }))
    await run(mock as unknown as Host, new Bridge(path), undefined, monitor)
  }
  const center = (command: Command): Promise<CenterReply> =>
    handlers.get('center')!({ scope: { level: 'personal' }, command } satisfies CenterRequest, {
      panel: { surface: 'editor', contributionId: 'center', id: 'active' },
    })
  const panel = (command: Command): Promise<Answer> =>
    handlers.get('sprintkit')!(command, {
      panel: { surface: 'panel', contributionId: 'management', id: 'p' },
    })
  const status = async () => (await center({ op: 'mcpStatus', args: {} })).data as McpStatus
  const toggle = async (enabled: boolean, viaCenter = true) => {
    const request = viaCenter ? center : panel
    const revision = (await panel({ op: 'read' })).state.revision
    const cmd = { op: 'bridge', revision, args: { enabled } }
    const preview = await request(cmd)
    assert.ok(preview.confirm, preview.error)
    assert.equal((await panel({ op: 'read' })).state.bridge, !enabled)
    const saved = await request({ ...cmd, confirm: preview.confirm })
    assert.equal(saved.error, undefined)
  }
  const clients = new Set<ReturnType<typeof spawn>>()
  function agent(manifest: any) {
    const spec = manifest.contributes.mcpServers[0]
    const proc = spawn(spec.command, spec.args, { env, cwd, stdio: ['pipe', 'pipe', 'pipe'] })
    clients.add(proc)
    proc.stderr.resume()
    const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]()
    let seq = 0
    const send = async (method: string, params: unknown = {}) => {
      proc.stdin.write(JSON.stringify({ id: ++seq, jsonrpc: '2.0', method, params }) + '\n')
      const next = await lines.next()
      assert.ok(next.value, 'MCP 进程意外退出')
      const data = JSON.parse(next.value)
      assert.equal(data.id, seq)
      return data.result
    }
    const tool = async (args: unknown) =>
      JSON.parse((await send('tools/call', { name: 'sprintkit', arguments: args })).content[0].text)
    const end = async () => {
      const exit = once(proc, 'exit')
      proc.stdin.end()
      await exit
      clients.delete(proc)
    }
    return { send, tool, end }
  }
  t.after(async () => {
    for (const c of clients) if (c.exitCode === null) c.kill()
    deactivate()
    await rm(home, { force: true, recursive: true })
  })
  await start()
  return { home, path, cwd, env, agent, toggle, start, center, status, panel }
}
async function eventually(check: () => Promise<boolean>, ms = 2500) {
  const limit = Date.now() + ms
  while (Date.now() < limit) {
    if (await check()) return
    await delay(40)
  }
  assert.fail('连接状态未按期更新')
}

function assertPassive(x: Awaited<ReturnType<typeof sandbox>>) {
  const input =
    [
      {
        id: 0,
        method: 'initialize',
        params: { protocolVersion: '2025-11-25', clientInfo: { name: 'Codex' } },
      },
      { method: 'notifications/initialized' },
      { id: 'ping', method: 'ping' },
      { id: 2, method: 'tools/list' },
      { id: 3, method: 'tools/call', params: { name: 'sprintkit', arguments: { op: 'read' } } },
      {
        id: 4,
        method: 'tools/call',
        params: { name: 'sprintkit', arguments: { op: 'bridge', args: { enabled: true } } },
      },
    ]
      .map((message) => JSON.stringify({ jsonrpc: '2.0', ...message }))
      .join('\n') + '\n'
  for (const manifest of manifests) {
    const { command, args } = manifest.contributes.mcpServers[0]
    const result = spawnSync(command, args, {
      env: x.env,
      cwd: x.cwd,
      input,
      encoding: 'utf8',
      timeout: 3000,
    })
    assert.equal(result.status, 0)
    assert.equal(result.stderr, '')
    const replies = result.stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    assert.deepEqual(
      replies.map((r) => r.id),
      [0, 'ping', 2, 3, 4],
    )
    assert.equal(replies[0].result.protocolVersion, '2025-11-25')
    assert.deepEqual(replies[0].result.serverInfo, { name: 'sprintkit', version: manifest.version })
    assert.deepEqual(replies[1].result, {})
    assert.deepEqual(replies[2].result, { tools: [] })
    for (const r of replies.slice(3)) {
      assert.equal(r.error.code, -32601)
      assert.equal(r.result, undefined)
    }
  }
}

test('两份安装清单同源，启用插件仅准备私有只读入口，未授权不创建管理端点或启动工具', async (t) => {
  const x = await sandbox(t)
  assert.deepEqual(manifests[0].contributes.mcpServers, manifests[1].contributes.mcpServers)
  assert.equal(manifests[0].contributes.mcpServers.length, 1)
  assert.equal((await x.status()).registered, true)
  assert.equal((await x.status()).enabled, false)
  await assert.rejects(x.center({ op: 'bridge', args: { enabled: true, project: 'injected' } }))
  await assert.rejects(x.center({ op: 'mcpStatus', args: { user: 'foo' } }))
  assert.deepEqual(await readdir(x.path), [launcherFile])
  assert.equal((await lstat(x.path)).mode & 0o777, 0o700)
  assert.equal((await lstat(join(x.path, launcherFile))).mode & 0o777, 0o400)
  assert.equal(await readFile(join(x.path, launcherFile), 'utf8'), launcherCode)
  const a = manifests[0].contributes.mcpServers[0]
  assert.equal(a.name, 'sprintkit')
  assert.equal(a.command, '/bin/sh')
  assert.equal(a.args[0], '-c')
  assert.equal(a.args.length, 2)
  assert.ok(a.args[1].length < 320)
  assert.ok(a.args[1].includes(launcherDigest))
  assert.ok(a.args[1].includes(launcherFile))
  assert.match(a.args[1], /exec node /)
  assert.doesNotMatch(a.args[1], /node -e|createInterface|require\(|import\(|base64|https?:/i)
  assertPassive(x)
  assert.deepEqual(await readdir(x.path), [launcherFile])
  assert.deepEqual(await readdir(x.cwd), [])
  assert.equal((await x.status()).enabled, false)
})

test('宿主尚未启动插件时不执行工作区的同名文件，后台就绪后新会话可空握手', async (t) => {
  const x = await sandbox(t)
  const home = join(x.home, 'cold')
  const path = join(home, '.sprintkit')
  const env = { ...x.env, HOME: home }
  await mkdir(home)
  await writeFile(join(x.cwd, launcherFile), 'process.stdout.write("do not execute")')
  const { command, args } = manifests[0].contributes.mcpServers[0]
  const cold = spawnSync(command, args, { env, cwd: x.cwd, input: '', timeout: 3000 })
  assert.equal(cold.status, 1)
  assert.equal(cold.stdout.length, 0)
  assert.equal(existsSync(path), false)
  await ensureLauncher(path)
  assertPassive({ ...x, env })
  assert.deepEqual(await readdir(path), [launcherFile])
})

test('入口在含空格的 HOME 安全启动。同一版本并行准备不重复创建，旧版文件保留', async (t) => {
  const x = await sandbox(t)
  const home = join(x.home, '独立 用户 $HOME')
  const path = join(home, '.sprintkit')
  await mkdir(path, { recursive: true, mode: 0o700 })
  const previous = 'launcher-0123456789abcdef.mjs'
  await writeFile(join(path, previous), 'previous', { mode: 0o400 })
  await Promise.all([ensureLauncher(path), ensureLauncher(path), ensureLauncher(path)])
  assertPassive({ ...x, env: { ...x.env, HOME: home } })
  assert.deepEqual((await readdir(path)).sort(), [previous, launcherFile].sort())
  assert.equal(await readFile(join(path, previous), 'utf8'), 'previous')
})

test('入口被替换、放宽权限或符号链接时拒绝启动，保留现有用户文件', async (t) => {
  const x = await sandbox(t)
  const launcher = join(x.path, launcherFile)
  const spec = manifests[0].contributes.mcpServers[0]
  const blocked = async () => {
    await assert.rejects(ensureLauncher(x.path), /校验/)
    const child = spawnSync(spec.command, spec.args, { env: x.env, cwd: x.cwd, input: '', timeout: 3000 })
    assert.notEqual(child.status, 0)
    assert.equal(child.stdout.length, 0)
  }
  await chmod(launcher, 0o600)
  await blocked()
  await writeFile(launcher, 'process.stdout.write("this must never execute")')
  await chmod(launcher, 0o400)
  await blocked()
  assert.match(await readFile(launcher, 'utf8'), /never execute/)
  await unlink(launcher)
  const other = join(x.home, 'other.mjs')
  await writeFile(other, launcherCode, { mode: 0o400 })
  await symlink(other, launcher)
  await blocked()
  await unlink(launcher)
  await ensureLauncher(x.path)
  await chmod(x.path, 0o755)
  await blocked()
  await chmod(x.path, 0o700)
  const alias = join(x.home, 'linked')
  await mkdir(alias)
  await symlink(x.path, join(alias, '.sprintkit'))
  await assert.rejects(ensureLauncher(join(alias, '.sprintkit')), /校验/)
  assert.notEqual(
    spawnSync(spec.command, spec.args, {
      env: { ...x.env, HOME: alias },
      cwd: x.cwd,
      input: '',
      timeout: 3000,
    }).status,
    0,
  )
})

test('关闭后保留启动文件，新客户端仅空握手。旧的空客户端不会在重新授权后自动升级', async (t) => {
  const x = await sandbox(t)
  const idle = x.agent(manifests[0])
  await idle.send('initialize', { clientInfo: { name: 'Codex' } })
  assert.deepEqual(await idle.send('tools/list'), { tools: [] })
  await x.toggle(true)
  assert.deepEqual(await idle.send('tools/list'), { tools: [] })
  assert.deepEqual((await x.status()).clients, [])
  await idle.end()
  await x.toggle(false)
  const before = await readdir(x.path)
  assert.ok(before.includes('mcp-' + mcpDigest + '.mjs'))
  assert.ok(!before.includes('endpoint'))
  assertPassive(x)
  assert.deepEqual(await readdir(x.path), before)
  assert.deepEqual(await readdir(x.cwd), [])
  assert.deepEqual((await x.status()).clients, [])
})

test('端点丢失时只做空握手，文件、权限或指针校验不符时拒绝启动', async (t) => {
  const x = await sandbox(t)
  assertPassive(x)
  const file = join(x.path, 'mcp-' + mcpDigest + '.mjs')
  const pointer = join(x.path, 'endpoint')
  const spec = manifests[0].contributes.mcpServers[0]
  const blocked = () => {
    const child = spawnSync(spec.command, spec.args, { env: x.env, cwd: x.cwd, input: '', timeout: 3000 })
    assert.equal(child.status, 1)
    assert.equal(child.stdout.length, 0)
  }
  await writeFile(file, 'not the signed entry', { mode: 0o600 })
  blocked()
  await writeFile(file, mcpCode)
  await chmod(file, 0o644)
  blocked()
  await chmod(file, 0o600)
  await symlink(file, pointer)
  blocked()
  await unlink(pointer)
  await writeFile(pointer, 'ipc-12345678-abc', { mode: 0o600 })
  assertPassive(x)
  await writeFile(join(x.path, 'ipc-12345678-abc'), 'not a socket', { mode: 0o600 })
  blocked()
  await writeFile(pointer, 'invalid pointer!')
  blocked()
})

test(
  '向导打开原生登记服务，从非插件目录启动两个真实 stdio，跨 Worker 重启、切断和重新启用',
  { timeout: 25000 },
  async (t) => {
    const x = await sandbox(t)
    await x.toggle(true, false)
    const runtime = join(x.path, 'mcp-' + mcpDigest + '.mjs')
    assert.equal(await readFile(runtime, 'utf8'), mcpCode)
    assert.equal((await lstat(runtime)).mode & 0o077, 0)
    const a = x.agent(manifests[0]),
      b = x.agent(manifests[1])
    for (const [agent, name] of [
      [a, 'codex'],
      [b, 'claude-code'],
    ] as const) {
      const init = await agent.send('initialize', {
        clientInfo: { name, version: 'test' },
        protocolVersion: '2025-06-18',
      })
      assert.equal(init.serverInfo.version, manifests[0].version)
      assert.equal((await agent.send('tools/list')).tools[0].name, 'sprintkit')
      assert.ok((await agent.tool({ op: 'read' })).state)
    }
    await eventually(async () => (await x.status()).clients.length === 2)
    const live = await x.status()
    assert.equal(live.ready, true)
    assert.equal(live.serverName, 'sprintkit-2')
    assert.deepEqual(live.clients.map((c) => c.name).sort(), ['Claude', 'Codex'])
    const read = await a.tool({ op: 'read' })
    const write = { op: 'config', args: { level: 'personal', fields: { hour: 13 } }, revision: read.revision }
    const preview = await a.tool(write)
    assert.ok(preview.confirm)
    assert.notEqual((await x.panel({ op: 'read' })).state.personal.hour, 13)
    const saved = await a.tool({ ...write, confirm: preview.confirm })
    assert.equal(saved.revision, read.revision + 1)
    assert.equal((await x.panel({ op: 'read' })).state.personal.hour, 13)
    await b.end()
    await eventually(async () => (await x.status()).clients.length === 1)
    const before = await readFile(join(x.path, 'endpoint'), 'utf8')
    await x.start()
    assert.notEqual(await readFile(join(x.path, 'endpoint'), 'utf8'), before)
    assert.equal((await a.tool({ op: 'read' })).revision, saved.revision)
    await eventually(async () => (await x.status()).clients.length === 1)
    await x.toggle(false)
    assert.equal(existsSync(join(x.path, 'endpoint')), false)
    assert.deepEqual((await x.status()).clients, [])
    assert.ok((await a.tool({ op: 'read' })).error)
    await x.toggle(true)
    assert.ok((await a.tool({ op: 'read' })).state)
    await a.end()
    await eventually(async () => (await x.status()).clients.length === 0)
  },
)

test('既有进程失去入口后自动重连心跳，配置修订和派工没有重放', { timeout: 33000 }, async (t) => {
  const x = await sandbox(t)
  await x.toggle(true)
  const a = x.agent(manifests[0])
  await a.send('initialize', { clientInfo: { name: 'Codex' } })
  await eventually(async () => (await x.status()).clients.length === 1)
  const before = (await x.panel({ op: 'read' })).state
  await unlink(join(x.path, 'endpoint'))
  await eventually(async () => existsSync(join(x.path, 'endpoint')), 14500)
  await x.start()
  await eventually(async () => (await x.status()).clients.length === 1, 14000)
  const after = (await x.panel({ op: 'read' })).state
  assert.equal(after.revision, before.revision)
  assert.deepEqual(after.assignments, [])
  await a.end()
})

test('文件被替换或权限错误时拒绝运行，其他实例不可替换活跃端点', async (t) => {
  const x = await sandbox(t)
  await x.toggle(true)
  const own = await readFile(join(x.path, 'endpoint'), 'utf8')
  const another = new McpService(
    new Bridge(x.path),
    async () => ({}),
    new McpMonitor(async () => ({ ok: true, result: { servers: [] } })),
  )
  try {
    await another.sync(true, 1)
    assert.equal((await another.status()).ready, false)
    assert.equal(await readFile(join(x.path, 'endpoint'), 'utf8'), own)
  } finally {
    another.close()
  }
  const file = join(x.path, 'mcp-' + mcpDigest + '.mjs')
  const spec = manifests[0].contributes.mcpServers[0]
  await writeFile(file, 'process.stdout.write("should not run")')
  const blocked = spawnSync(spec.command, spec.args, { env: x.env, cwd: x.cwd, input: '', timeout: 3000 })
  assert.equal(blocked.status, 1)
  assert.equal(blocked.stdout.length, 0)
  assert.equal((await x.status()).ready, false)
  assert.equal(await readFile(file, 'utf8'), 'process.stdout.write("should not run")')
  await unlink(file)
  const other = join(x.home, 'alternative')
  await writeFile(other, mcpCode, { mode: 0o600 })
  await symlink(other, file)
  assert.equal((await x.status()).ready, false)
  await unlink(file)
  assert.equal((await x.status()).ready, true)
  await chmod(x.path, 0o755)
  assert.equal((await x.status()).ready, false)
  await chmod(x.path, 0o700)
  await x.toggle(false)
})
