import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { root, version } from './common.mjs'

// Orca passes literal argv, not a plugin-relative cwd. Publish a pinned, local-only entry

// The host starts this file only after checking its pinned digest. Never place
// shell commands, project data, user state or secrets in the generated source.
function launcher(digest) {
  return String.raw`import { lstatSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { createConnection } from 'node:net'
import { createInterface } from 'node:readline'

const version = ${JSON.stringify(version)}
const expected = ${JSON.stringify(digest)}
const dir = join(homedir(), '.sprintkit')
const runtime = join(dir, 'mcp-' + expected + '.mjs')
const pointer = join(dir, 'endpoint')
const info = path => lstatSync(path, { throwIfNoEntry: false })
const privateEntry = stat => stat.uid === process.getuid() && !(stat.mode & 0o077)

// No tool imports, subscriptions, timers or retries until the user has enabled the bridge.
function passive() {
  createInterface({ input: process.stdin }).on('line', line => {
    const out = { jsonrpc: '2.0', id: null }
    try {
      const { id, method, params } = JSON.parse(line)
      if (id === undefined) return
      if (id !== null && typeof id !== 'string' && typeof id !== 'number') throw Error()
      out.id = id
      if (method === 'initialize') {
        const v = params?.protocolVersion
        out.result = {
          protocolVersion: ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'].includes(v) ? v : '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'sprintkit', version },
        }
      } else if (method === 'tools/list') out.result = { tools: [] }
      else if (method === 'ping') out.result = {}
      else out.error = { code: -32601, message: 'SprintKit 本机桥接未就绪，请确认授权后重新打开会话。' }
    } catch {
      out.error = { code: -32700, message: 'JSON 无效' }
    }
    process.stdout.write(JSON.stringify(out) + '\n')
  })
}

async function launch() {
  const d = info(dir)
  const self = info(process.argv[1])
  if (!d?.isDirectory() || !privateEntry(d) || !self?.isFile() || !privateEntry(self) || self.mode & 0o200) throw Error()
  const f = info(runtime)
  if (!f) return passive()
  if (!f.isFile() || f.size > 524288 || !privateEntry(f)) throw Error()
  if (createHash('sha256').update(readFileSync(runtime)).digest('hex') !== expected) throw Error()
  const p = info(pointer)
  if (!p) return passive()
  if (!p.isFile() || !privateEntry(p) || p.size !== 16) throw Error()
  const name = readFileSync(pointer, 'utf8')
  if (!/^ipc-[a-f0-9]{8}-[a-f0-9]{3}$/.test(name)) throw Error()
  const address = join(dir, name)
  const s = info(address)
  if (!s) return passive()
  if (!s.isSocket() || s.uid !== process.getuid()) throw Error()
  const online = await new Promise(resolve => {
    const c = createConnection(address)
    const finish = ok => { c.destroy(); resolve(ok) }
    c.setTimeout(800, () => finish(false)).once('error', () => finish(false)).once('connect', () => finish(true))
  })
  if (!online) return passive()
  await import(pathToFileURL(runtime).href)
}
launch().catch(() => {
  console.error('SprintKit MCP 启动校验失败，请检查本机权限、Node 版本和配置中心。')
  process.exitCode = 1
})
`
}

const sha256 = (text) => createHash('sha256').update(text).digest('hex')
function literal(name, text) {
  return (
    'export const ' +
    name +
    ' = [\n' +
    text
      .split('\n')
      .map((line) => '  ' + JSON.stringify(line) + ',')
      .join('\n') +
    "\n].join('\\n')\n"
  )
}

function bundle() {
  const read = (path) => readFileSync(join(root, path), 'utf8')
  const skill = read('sprintkit/scripts/role.mjs')
  const mcp = read('mcp/server.mjs')
  const start = 'if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)'
  assert.ok(
    skill.includes(start) && mcp.includes(start) && mcp.includes("version: '" + version + "'"),
    '请复核 MCP 版本与两份独立入口',
  )
  const code =
    skill.split(start)[0] +
    mcp.split(start)[0].replace(/^import .*from '(?:\.\.\/sprintkit\/scripts\/role\.mjs|node:url)'\n/gm, '') +
    '\nawait serve()\n'
  const digest = sha256(code)
  const launch = launcher(digest)
  const stamp = sha256(launch)
  const file = 'launcher-' + stamp.slice(0, 16) + '.mjs'
  // The manifest is the trust anchor. Use system utilities rather than evaluating
  // code from a workspace. Quote HOME and the filename for spaces and non-ASCII.
  const entry = [
    'file="${HOME:?}/.sprintkit/' + file + '"',
    '[ -f "$file" ] && [ ! -L "$file" ]',
    'hash=$(command -p sha256sum <"$file" 2>/dev/null || command -p shasum -a 256 <"$file")',
    '[ "$hash" = "' + stamp + '  -" ]',
    'exec node "$file"',
  ].join(' && ')
  const source =
    '// Generated with npm run sync:mcp. See scripts/mcp.mjs, sprintkit/scripts/role.mjs and mcp/server.mjs.\n' +
    'export const launcherFile = ' +
    JSON.stringify(file) +
    '\n' +
    'export const launcherDigest = ' +
    JSON.stringify(stamp) +
    '\n' +
    'export const mcpDigest = ' +
    JSON.stringify(digest) +
    '\n' +
    literal('launcherCode', launch) +
    literal('mcpCode', code)
  return {
    source,
    servers: [{ name: 'sprintkit', command: '/bin/sh', args: ['-c', entry] }],
  }
}
export function checkMcp(write = false) {
  const { source, servers } = bundle()
  const file = join(root, 'plugin/src/mcp-bundle.ts')
  if (write) writeFileSync(file, source)
  else assert.ok(readFileSync(file, 'utf8') === source, 'MCP 运行文件有变化，请执行 npm run sync:mcp')
  for (const name of ['orca-plugin.json', 'plugin/orca-plugin.json']) {
    const path = join(root, name)
    const manifest = JSON.parse(readFileSync(path, 'utf8'))
    if (write) {
      manifest.contributes.mcpServers = servers
      writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n')
    } else assert.deepEqual(manifest.contributes.mcpServers, servers, 'MCP 注册与本版服务不一致')
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  checkMcp(process.argv.includes('--write'))
