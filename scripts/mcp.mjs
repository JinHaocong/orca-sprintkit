import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { root, version } from './common.mjs'

// Orca passes literal argv, not a plugin-relative cwd. Publish a pinned, local-only entry
// in both manifests. The stdio code is assembled from the same two human-readable sources.
// Orca 可能在用户选择开启桥接前就把服务分发给客户端。未就绪的新进程只做空握手，
// 不加载工具代码、不读项目、不发心跳。用户明确授权后重新打开客户端即可。
const entry = [
  "const fs = require('node:fs'), path = require('node:path');",
  "const dir = path.join(require('node:os').homedir(), '.sprintkit');",
  "const hash = process.argv[1], file = path.join(dir, 'mcp-' + hash + '.mjs');",
  'function passive() {',
  "const lines = require('node:readline').createInterface({input:process.stdin});",
  "lines.on('line', line => {",
  "const out = {jsonrpc:'2.0', id:null};",
  'try {',
  'const {id,method,params} = JSON.parse(line); if (id === undefined) return;',
  "if (id !== null && typeof id !== 'string' && typeof id !== 'number') throw Error();",
  'out.id = id;',
  "if (method === 'initialize') {",
  'const v = params?.protocolVersion;',
  "out.result = {protocolVersion:['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(v) ? v : '2025-06-18',",
  "capabilities:{tools:{}}, serverInfo:{name:'sprintkit',version:" + JSON.stringify(version) + '}};',
  "} else if (method === 'tools/list') out.result = {tools:[]};",
  "else if (method === 'ping') out.result = {};",
  "else out.error = {code:-32601, message:'SprintKit 本机桥接未就绪，请确认授权后重新打开会话。'};",
  "} catch { out.error = {code:-32700, message:'JSON 无效'}; }",
  "process.stdout.write(JSON.stringify(out) + '\\n');",
  '});',
  '}',
  'const info = p => fs.lstatSync(p, {throwIfNoEntry:false});',
  'const privateEntry = s => s.uid === process.getuid?.() && !(s.mode & 0o077);',
  'async function launch() {',
  'if (!process.getuid) return passive();',
  'const d = info(dir); if (!d) return passive();',
  'if (!d.isDirectory() || !privateEntry(d)) throw Error();',
  'const f = info(file); if (!f) return passive();',
  'if (!f.isFile() || f.size > 524288 || !privateEntry(f)) throw Error();',
  "if (require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== hash) throw Error();",
  "const pointer = path.join(dir,'endpoint'), p = info(pointer); if (!p) return passive();",
  'if (!p.isFile() || !privateEntry(p) || p.size !== 16) throw Error();',
  "const name = fs.readFileSync(pointer,'utf8');",
  'if (!/^ipc-[a-f0-9]{8}-[a-f0-9]{3}$/.test(name)) throw Error();',
  'const address = path.join(dir,name), s = info(address); if (!s) return passive();',
  'if (!s.isSocket() || s.uid !== process.getuid()) throw Error();',
  'const online = await new Promise(resolve => {',
  "const c = require('node:net').createConnection(address);",
  'const finish = ok => {c.destroy(); resolve(ok)};',
  "c.setTimeout(800, () => finish(false)).once('error', () => finish(false)).once('connect', () => finish(true));",
  '});',
  'if (!online) return passive();',
  "await import(require('node:url').pathToFileURL(file).href);",
  '}',
  "launch().catch(() => { console.error('SprintKit MCP 启动校验失败，请检查本机权限、Node 版本和配置中心。'); process.exitCode = 1 });",
].join(' ')
assert.ok(entry.length <= 4096 && !/[\r\n]/.test(entry), 'MCP 启动参数须为单行且不超过 4096 个字符')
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
  const digest = createHash('sha256').update(code).digest('hex')
  const source =
    '// Generated with npm run sync:mcp from sprintkit/scripts/role.mjs and mcp/server.mjs.\n' +
    'export const mcpDigest = ' +
    JSON.stringify(digest) +
    '\nexport const mcpCode = [\n' +
    code
      .split('\n')
      .map((line) => '  ' + JSON.stringify(line) + ',')
      .join('\n') +
    "\n].join('\\n')\n"
  return {
    source,
    servers: [{ name: 'sprintkit', command: 'node', args: ['--input-type=commonjs', '-e', entry, digest] }],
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
