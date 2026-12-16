import assert from 'node:assert/strict'
import { copyFileSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { root, dist, bundle, base, version, digest, run, report } from './common.mjs'
import { checkMcp } from './mcp.mjs'
import { checkManagement } from './management.mjs'
import { checkCommandSkills } from './command-skills.mjs'

checkMcp()
checkManagement()
checkCommandSkills()

function files(path) {
  const entries = readdirSync(path, { withFileTypes: true })
  return entries.flatMap((x) => {
    const full = join(path, x.name)
    assert(!x.isSymbolicLink(), '不收录文件链接 ' + x.name)
    return x.isDirectory() ? files(full) : [full]
  })
}
const versionMeta = JSON.parse(readFileSync(join(root, 'package.json')))
assert.equal(versionMeta.version, version)
const local = JSON.parse(readFileSync(join(root, 'plugin/orca-plugin.json')))
const github = JSON.parse(readFileSync(join(root, 'orca-plugin.json')))
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json')))
for (const item of [versionMeta, lock.packages[''], local, github]) {
  assert.equal(item.version, version)
  assert.equal(item.license, 'MIT')
}
assert.equal(lock.version, version)
for (const folder of ['plugin', 'sprintkit']) {
  assert.equal(digest(join(root, folder, 'LICENSE')), digest(join(root, 'LICENSE')))
}
// 清单和介绍图使用同一批已人工核对的原件，拒绝把临时截屏、元数据或测试附件带入发行包。
const media = {
  'assets/sprintkit-mark.png': [
    'ef71c80d30e68ba254e3a6ecb984529526c5f5ded618104893cfd7e6d6bdb8bd',
    256,
    256,
    256,
  ],
  'assets/center-r12.png': [
    'd5b6748c2ca27cfe65495364a29ec0b3569e18a6af71d09b8aa64b9eb4992b74',
    1419,
    922,
    1536,
  ],
  'assets/architecture.png': [
    'a03f29c0979393035ce1014c258b0ce24410a8a50bccd9e30e57e652eca9766e',
    1989,
    1149,
    1024,
  ],
  'assets/workflow.png': [
    '271a797f4255f1a2613ace56f37ad694564b56b6cf20406a7118178088b94980',
    1989,
    1306,
    1024,
  ],
  'assets/board-r12.png': [
    'c553f21d85baa98dcf97d7aa27d975a891c5004c5c5adb3af939972ac03c1691',
    1419,
    922,
    1536,
  ],
  'assets/sprintkit-icon.png': [
    '15a3206ae922d4b6133b1c42c4462d1dd7c0886b22cf8af3eac5336f6b3971a9',
    384,
    384,
    256,
  ],
  'assets/sprintkit-cover.jpg': [
    '01126aa6dd941f206a864f6fd2c7d70f7e166e8e9dd0f3e36b3d6915ed5c8557',
    1600,
    1000,
    1024,
  ],
  'assets/overview-guide-rc1.png': [
    '01bf2739ab8a7b6f3e04c0be94117d0951e2bfb64c39a09e7dde69d0773b312f',
    1280,
    800,
    1536,
  ],
}
const assets = Object.entries(media).map(([path, [sha, width, height, limit]]) => {
  const file = join(root, 'plugin', path)
  const buf = readFileSync(file)
  assert.equal(digest(file), sha, '请先核实新图的来源、授权与隐私 ' + path)
  assert.ok(buf.length <= limit * 1024)
  const jpeg = path.endsWith('.jpg')
  const start = jpeg ? buf.indexOf(Buffer.from([255, 192])) : 0
  assert.ok(start >= 0)
  assert.equal(jpeg ? buf.readUInt16BE(start + 7) : buf.readUInt32BE(16), width)
  assert.equal(jpeg ? buf.readUInt16BE(start + 5) : buf.readUInt32BE(20), height)
  return { path: 'plugin/' + path, sha, width, height, bytes: buf.length }
})
assert.ok(assets.reduce((n, x) => n + x.bytes, 0) <= 8 * 1024 * 1024)
assert.equal(local.icon, 'assets/sprintkit-icon.png')
assert.equal(local.cover.path, 'assets/sprintkit-cover.jpg')
assert.deepEqual(
  local.screenshots.map((item) => item.path),
  ['assets/center-r12.png', 'assets/board-r12.png', 'assets/workflow.png', 'assets/architecture.png'],
)
assert.equal(local.contributes.panels.length, 1)
assert.equal(
  local.contributes.panels[0].icon.path,
  'M2 8 L12 2 L22 8 L12 14 Z M2 13 L9 17.2 M2 17.7 L9 21.9 M13 18 L16.2 21.2 L22 14.8',
)
assert.equal(local.contributes.newFiles.length, 1)
for (const entry of [...local.contributes.customEditors, ...local.contributes.newFiles]) {
  assert.equal(entry.icon, 'assets/sprintkit-mark.png')
  entry.icon = 'plugin/' + entry.icon
}
assert.equal(local.contributes.statusBarItems[0].icon, 'layers')
local.icon = 'plugin/' + local.icon
for (const item of [local.cover, ...local.screenshots]) {
  assert.ok(item.alt?.trim() && media[item.path])
  item.path = 'plugin/' + item.path
}
local.main = 'plugin/' + local.main
for (const panel of [...local.contributes.panels, ...local.contributes.customEditors])
  panel.entry = 'plugin/' + panel.entry
local.repository = 'https://github.com/JinHaocong/orca-sprintkit'
assert.deepEqual(github, local, '仓库根清单与本地清单不一致')
const names = [
  ...assets.map((a) => a.path),
  'plugin/assets/architecture.excalidraw',
  'plugin/assets/workflow.excalidraw',
  'LICENSE',
  'plugin/LICENSE',
  'docs/安装与升级.md',
  'docs/宿主适配.md',
  'docs/工作流检测.md',
  'docs/来源与报告.md',
  'orca-plugin.json',
  'scripts/catalog.mjs',
  'scripts/mcp.mjs',
  'scripts/command-skills.mjs',
  'scripts/management.mjs',
  'marketplace/README.md',
  'README.md',
  'SOP.md',
  'Orca-SprintKit-v1.0.html',
  'CHANGELOG.md',
  'plugin/orca-plugin.json',
  'plugin/README.md',
  'plugin/tsconfig.json',
  'mcp/server.mjs',
  'mcp/README.md',
  'package.json',
  'package-lock.json',
  'scripts/common.mjs',
  'scripts/verify.mjs',
  'scripts/build.mjs',
  'scripts/shots.mjs',
  ...['plugin/src', 'sprintkit', 'orca-iteration', 'examples', 'tests'].flatMap((dir) =>
    files(join(root, dir)).map((f) => relative(root, f)),
  ),
].sort()
const privateText =
  /(?:\/Users\/[^/\s]+\/|\/home\/[^/\s]+\/|[a-z]:\\Users\\[^\\]+\\|orca_session_id:[a-f\d]{8}-[a-f\d-]{27}|(?:ctx|task|run)_[a-f\d]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|sk-)[A-Za-z0-9_-]{20,}|[?&](?:token|access_token|key|password)=[^\s)&]{5,})/i
for (const name of names) {
  const file = resolve(root, name)
  assert.ok(
    file.startsWith(root + '/') &&
      lstatSync(file).isFile() &&
      !name.split('/').some((x) => x.startsWith('.')),
  )
  if (name.endsWith('.excalidraw')) {
    const diagram = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(diagram.type, 'excalidraw')
    assert.ok(Array.isArray(diagram.elements) && diagram.elements.length > 0)
    assert.ok(!Object.keys(diagram.files || {}).length && diagram.elements.every((e) => !e.link && !e.fileId))
  } else if (!assets.some((a) => a.path === name))
    assert.match(name, /(?:\.(?:json|md|ts|tsx|js|mjs|html)|^(?:plugin\/|sprintkit\/)?LICENSE)$/)
  const content = readFileSync(file, 'utf8')
  assert.ok(!privateText.test(content), '疑似私密数据 ' + name)
  const target = resolve(bundle, name)
  mkdirSync(dirname(target), { recursive: true })
  copyFileSync(file, target)
}
const hashes = names.map((name) => digest(resolve(bundle, name)) + '  ' + name).join('\n') + '\n'
const refs = []
for (const name of names.filter((file) => file.endsWith('.md'))) {
  const text = readFileSync(join(bundle, name), 'utf8')
  for (const [, link] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^https?:|^#/.test(link)) continue
    const target = relative(bundle, resolve(bundle, dirname(name), decodeURI(link.split('#')[0])))
    assert.ok(names.includes(target), '发行包有断链 ' + name + ' → ' + target)
    if (name === 'plugin/README.md')
      assert.ok(target.startsWith('plugin/'), '插件说明不可依赖安装目录外的文件')
    refs.push([name, target])
  }
}
report('assets', { version, assets, refs, pluginManifest: true, rootManifest: true })
writeFileSync(join(bundle, 'SHA256SUMS'), hashes)
assert.deepEqual(
  files(bundle)
    .map((f) => relative(bundle, f))
    .sort(),
  [...names, 'SHA256SUMS'].sort(),
  '发行目录中存在白名单之外的旧文件，请使用干净的输出目录',
)
const outputs = []
for (const [name, folder, prefix] of [
  [base, bundle, base],
  ['sprintkit-skill-' + version, join(bundle, 'sprintkit'), 'sprintkit'],
]) {
  const archive = join(dist, name + '.zip')
  const program = [
    'import pathlib,sys,zipfile',
    'src=pathlib.Path(sys.argv[1])',
    'with zipfile.ZipFile(sys.argv[2],"w",compression=zipfile.ZIP_DEFLATED,compresslevel=9) as out:',
    ' for p in sorted(src.rglob("*")):',
    '  if p.is_file():',
    '   entry=zipfile.ZipInfo(sys.argv[3]+"/"+p.relative_to(src).as_posix(),(2026,12,15,0,0,0))',
    '   entry.create_system=3',
    '   entry.external_attr=0o100644<<16',
    '   out.writestr(entry,p.read_bytes(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)',
  ].join('\n')
  run('python3', ['-c', program, folder, archive, prefix])
  outputs.push(digest(archive) + '  ' + name + '.zip')
}
writeFileSync(join(dist, 'SHA256SUMS'), outputs.join('\n') + '\n')
report('packaging', { version, files: names.length, privacy: 'passed', archives: outputs })
console.log(outputs.join('\n'))
