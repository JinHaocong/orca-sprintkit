import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import {
  base,
  bundle,
  version,
  root,
  dist,
  run,
  plugin,
  testCount,
  report,
  digest,
  orca,
  withComponentHarness,
} from './common.mjs'

const tests = (dir) =>
  run(
    process.execPath,
    [
      '--experimental-strip-types',
      '--test',
      ...readdirSync(join(dir, 'tests'))
        .filter((x) => x.endsWith('.test.ts'))
        .map((x) => 'tests/' + x),
    ],
    dir,
  )
function verifyHashes(folder) {
  const list = readFileSync(join(folder, 'SHA256SUMS'), 'utf8').trim().split('\n')
  for (const line of list) {
    const [expected, name] = line.split('  ')
    assert.equal(digest(join(folder, name)), expected, '校验失败 ' + name)
  }
  return list.length
}
function formScenarios(dir) {
  return withComponentHarness(dir, (scratch) => plugin('check', 'plugin', scratch).data.panels)
}
function native(dir, label) {
  const { data: validation } = plugin('validate', 'plugin', dir)
  const { data: inspection } = plugin('inspect', 'plugin', dir)
  assert.equal(validation.valid, true)
  const servers = inspection.plugin.grants.contributions.filter((x) => x.kind === 'mcpServers')
  assert.deepEqual(
    servers.map((x) => x.name),
    ['sprintkit'],
  )
  assert.deepEqual(inspection.plugin.grants.capabilities.map((x) => x.kind).sort(), [
    'agent:read',
    'notifications:show',
    'storage:own',
    'workspace:read',
    'workspace:write',
  ])
  assert.equal(inspection.plugin.needsApproval, true)
  assert.equal(inspection.plugin.version, version)
  const { data: checks } = plugin('check', 'plugin', dir)
  assert.deepEqual(checks.editors.map((x) => x.editor).sort(), ['center', 'workbench'])
  for (const kind of ['panels', 'newFiles']) {
    assert.deepEqual(
      inspection.plugin.grants.contributions.filter((x) => x.kind === kind).map((x) => x.name),
      ['SprintKit'],
    )
  }
  for (const editor of checks.editors) {
    assert.deepEqual(editor.issues, [])
    assert.deepEqual(editor.warnings, [])
  }
  assert.equal(checks.editors[0].editor, 'workbench')
  assert.deepEqual(checks.editors[0].issues, [])
  assert.deepEqual(checks.editors[0].warnings, [])
  const panels = formScenarios(dir).map(({ scenario, summary, issues, warnings, tree }) => {
    assert.deepEqual(issues, [])
    assert.deepEqual(warnings, [])
    const state = JSON.stringify(tree)
    if (scenario === 'damaged') assert.match(state, /校验失败/)
    else assert.doesNotMatch(state, /未完成|mockHost:/)
    if (scenario === 'iteration') assert.match(state, /"value":33\.33/)
    if (scenario === 'fresh') assert.match(state, /开始使用/)
    if (scenario === 'iteration') assert.match(state, /继续初始化/)
    if (scenario === 'setupSkipped' || scenario === 'setupBound')
      assert.doesNotMatch(state, /继续初始化|开始使用/)
    if (scenario === 'reopen') assert.match(state, /打开首次使用向导/)
    if (scenario === 'shared') assert.match(state, /核对原记录/)
    if (scenario === 'recovery') assert.match(state, /创建共享版本工作区/)
    return { scenario, summary, issues, warnings }
  })
  assert.ok(panels.length >= 15)
  const { data: tests, log } = plugin('test', 'plugin', dir)
  const count = testCount(log)
  const data = {
    valid: validation.valid,
    plugin: inspection.plugin,
    contentHash: inspection.contentHash,
    fileCount: inspection.fileCount,
    panels,
    editors: checks.editors,
    tests: count,
    testNames: log
      .split('\n')
      .filter((line) => line.startsWith('ok '))
      .map((line) => line.replace(/^ok \d+ - /, '')),
    files: tests.files,
  }
  report(label, data)
  return data
}
const source = join(root, 'plugin')
plugin('types', source)
run(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'plugin'])
run(process.execPath, [
  'node_modules/typescript/bin/tsc',
  '--noEmit',
  '--target',
  'ES2023',
  '--module',
  'NodeNext',
  '--allowImportingTsExtensions',
  '--strict',
  '--skipLibCheck',
  'tests/version-workspace.test.ts',
  'tests/board.test.ts',
  'tests/onboarding.test.ts',
  'tests/roles.test.ts',
  ...readdirSync(join(root, 'tests'))
    .filter((x) =>
      /^(?:center|access|theme|auto-board|manual-stage|management-frame|workbench|workflow-guard|stage-validity|status|mcp).*\.test\.ts$/.test(
        x,
      ),
    )
    .map((x) => 'tests/' + x),
  'plugin/.orca/types/orca-worker/index.d.ts',
  'plugin/.orca/types/orca/index.d.ts',
  'plugin/.orca/types/orca-services/index.d.ts',
  'plugin/.orca/types/orca-host/index.d.ts',
  'plugin/.orca/types/orca-frame/index.d.ts',
  'plugin/src/protocol.ts',
])
console.log('类型检查通过')
const core = tests(root)
const count = testCount(core.stdout)
report('core', {
  tests: count,
  scenarios: core.stdout
    .split('\n')
    .filter((x) => x.startsWith('ok '))
    .map((x) => x.replace(/^ok \d+ - /, '')),
})
console.log('核心回归', count)
const original = native(root, 'source')
console.log('原生测试', original.tests, '场景', original.panels.length)
run(process.execPath, ['scripts/build.mjs'])
assert.equal(verifyHashes(dist), 2)
const firstBuild = readFileSync(join(dist, 'SHA256SUMS'), 'utf8')
run(process.execPath, ['scripts/build.mjs'])
assert.equal(verifyHashes(dist), 2)
assert.equal(readFileSync(join(dist, 'SHA256SUMS'), 'utf8'), firstBuild, '连续构建的发行包不一致')
report('reproducibility', { version, identical: true, archives: firstBuild.trim().split('\n') })
const temp = mkdtempSync(join(tmpdir(), 'sk-release-'))
try {
  const release = join(temp, base)
  const extract =
    'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2])'
  run('python3', ['-c', extract, join(dist, base + '.zip'), temp])
  run('python3', ['-c', extract, join(dist, 'sprintkit-skill-' + version + '.zip'), temp])
  for (const name of [
    'sprintkit/LICENSE',
    'sprintkit/SKILL.md',
    'sprintkit/scripts/role.mjs',
    'sprintkit/references/sessions.md',
  ])
    assert.equal(digest(join(temp, name)), digest(join(release, name)))
  const files = verifyHashes(release)
  assert.equal(files, verifyHashes(bundle))
  const github = plugin('validate', '.', release).data
  const githubInspect = plugin('inspect', '.', release).data
  assert.deepEqual(
    githubInspect.plugin.grants.contributions.filter((x) => x.kind === 'mcpServers').map((x) => x.name),
    ['sprintkit'],
  )
  const replay = plugin('check', '.', release).data
  assert.ok(github.valid && githubInspect.plugin.needsApproval)
  assert.equal(githubInspect.plugin.version, version)
  assert.deepEqual(githubInspect.plugin.grants, original.plugin.grants)
  assert.equal(replay.panels.length, 0)
  assert.equal(replay.editors[0].editor, 'workbench')
  assert.deepEqual(replay.editors.map((x) => x.editor).sort(), ['center', 'workbench'])
  for (const editor of replay.editors) {
    assert.deepEqual(editor.issues, [])
    assert.deepEqual(editor.warnings, [])
  }
  assert.deepEqual(replay.editors[0].issues, [])
  assert.deepEqual(replay.editors[0].warnings, [])
  report('github-structure', {
    version,
    valid: github.valid,
    contentHash: githubInspect.contentHash,
    editors: replay.editors.map((x) => x.editor),
    source: 'clean archive root',
    published: false,
  })
  const unpacked = native(release, 'unpacked')
  const staged = plugin('inspect', join(bundle, 'plugin')).data
  assert.equal(unpacked.contentHash, staged.contentHash)
  assert.equal(unpacked.tests, original.tests)
  const clean = tests(release)
  assert.equal(testCount(clean.stdout), count)
  const wizardCore = clean.stdout.split('\n').filter((line) => /^ok \d+ - RC6 /.test(line))
  const wizardNative = unpacked.testNames.filter((name) => name.startsWith('RC6 '))
  assert.ok(wizardCore.length >= 7 && wizardNative.length >= 4)
  report('onboarding', {
    version,
    core: wizardCore,
    native: wizardNative,
    liveHost: false,
    reproduce: 'npm run verify',
    scope: '隔离 CLI、Orca 组件测试宿主和临时目录，无真实 Bot 或模型调用',
  })
  const cases = clean.stdout
    .split('\n')
    .filter((line) => /^ok \d+ - RC[34] /.test(line))
    .map((line) => line.replace(/^ok \d+ - /, ''))
  const integration = unpacked.testNames.filter((name) => name.includes('RC4'))
  assert.ok(cases.filter((x) => x.startsWith('RC4')).length >= 8 && integration.length >= 1)
  report('flow', {
    version,
    cases,
    integration,
    environment: '真实临时目录和本机临时 MCP 进程，Orca 测试宿主与脱敏 CLI 回执，未执行真实创建或派工',
    reproduce: 'node --experimental-strip-types --test tests/version-workspace.test.ts tests/native.test.ts',
  })
  run(process.execPath, ['--experimental-strip-types', '--test', 'tests/roles.test.ts'], release, {
    SPRINTKIT_TRACE_DIR: join(dist, 'evidence'),
  })
  const trace = JSON.parse(readFileSync(join(dist, 'evidence/role-trace.json'), 'utf8'))
  const events = trace.events
  assert.equal(events.filter((e) => e.phase === '补齐需求总管' && e.target === 'chat0').length, 0)
  assert.deepEqual(
    events.filter((e) => e.phase === '本人派工').map((e) => e.command),
    ['agent send', 'orchestration run-create', 'orchestration task-list', 'orchestration worker-start'],
  )
  assert.ok(events.filter((e) => e.message).every((e) => Array.from(e.message).length === e.length))
  assert.deepEqual(
    events.filter((e) => e.phase === '补 PRD').map((e) => e.target),
    ['chat1', 'chat0'],
  )
  assert.equal(trace.counts['补 PRD'], 2)
  assert.equal(trace.counts['重开复用'], 0)
  assert.equal(events.filter((e) => e.command === 'orchestration worker-start').length, 1)
  const summary = {
    githubStructure: true,
    remoteInstall: false,
    version,
    host: run(orca, ['--version']).stdout.trim(),
    node: process.version,
    typecheck: true,
    reproducible: true,
    roles: trace.counts,
    trace: 'role-trace.json',
    checksums: files,
    standaloneSkill: true,
    source: { core: count, native: original.tests, scenarios: original.panels.length },
    unpacked: { core: count, native: unpacked.tests, scenarios: unpacked.panels.length },
    contentHash: unpacked.contentHash,
    editorStaticCheck: unpacked.editors[0],
    editors: unpacked.editors,
    approvalRequired: true,
    componentHarness: '临时组件清单独立验证原始 TSX 表单。正式入口的 HTML 联动另行验证。',
    liveHost: false,
    archives: readFileSync(join(dist, 'SHA256SUMS'), 'utf8').trim().split('\n'),
    mcp: {
      declaration: 'sprintkit',
      verifiedBy: 'tests/mcp-auto.test.ts',
      sources: ['orca-plugin.json', 'plugin/orca-plugin.json'],
      registration: 'simulated list responses',
      userInstallation: false,
    },
  }
  report('acceptance', summary)
  console.log(JSON.stringify(summary, null, 2))
} finally {
  rmSync(temp, { recursive: true, force: true })
}
