import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { readFileSync, writeFileSync, mkdirSync, cpSync, mkdtempSync, rmSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

export const root = resolve(import.meta.dirname, '..')
export const version = JSON.parse(readFileSync(resolve(root, 'plugin/orca-plugin.json'))).version
export const base = 'SprintKit-' + version
export const dist = resolve(root, 'dist', version)
export const bundle = resolve(dist, base)
export const evidence = resolve(dist, 'evidence')
export const orca =
  process.env.ORCA_CLI_COMMAND ||
  (process.env.ORCA_DEV_REPO_ROOT
    ? 'orca-dev'
    : process.platform === 'linux' && !process.env.ORCA_TERMINAL_HANDLE
      ? 'orca-ide'
      : 'orca')
export const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
export function report(name, data) {
  mkdirSync(evidence, { recursive: true })
  writeFileSync(resolve(evidence, name + '.json'), JSON.stringify(data, null, 2) + '\n')
}
export function run(bin, args, cwd = root, vars = {}) {
  const result = spawnSync(bin, args, {
    cwd,
    env: { ...process.env, ...vars },
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    timeout: 180000,
  })
  if (result.status !== 0)
    throw Error([bin, ...args, result.error, result.stdout, result.stderr].join(' ').slice(-4800))
  return result
}
export function plugin(action, folder, cwd = root) {
  // Orca check can activate a component panel's worker. Keep generated files outside the real account.
  const home =
    action === 'check' || action === 'test' ? mkdtempSync(resolve(tmpdir(), 'sk-verify-home-')) : ''
  let result
  try {
    result = run(orca, ['plugin', action, folder, '--json'], cwd, home ? { HOME: home } : {})
  } finally {
    if (home) rmSync(home, { recursive: true, force: true })
  }
  const response = JSON.parse(result.stdout)
  assert.equal(response.ok, true)
  return { data: response.result, log: result.stderr }
}
// The original TSX definitions run in an isolated component harness, separate from the shipping HTML views.
export function withComponentHarness(dir, perform) {
  const scratch = mkdtempSync(resolve(tmpdir(), 'sk-forms-'))
  try {
    const folder = resolve(scratch, 'plugin')
    for (const f of ['src', 'assets', 'orca-plugin.json'])
      cpSync(resolve(dir, 'plugin', f), resolve(folder, f), { recursive: true })
    const path = resolve(folder, 'orca-plugin.json')
    const manifest = JSON.parse(readFileSync(path, 'utf8'))
    manifest.main = 'src/test-worker.ts'
    manifest.contributes.panels = [
      { id: 'management', title: '管理与验收', icon: 'check', ui: 'components', entry: 'src/panel.tsx' },
    ]
    writeFileSync(path, JSON.stringify(manifest))
    return perform(scratch)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}
export function testCount(text) {
  const found = text.match(/# pass (\d+)/)
  assert.ok(found && text.includes('# fail 0') && text.includes('# skipped 0'), '缺少完整 TAP 结果')
  return parseInt(found[1], 10)
}
