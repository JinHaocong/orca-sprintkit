import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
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
  const result = run(orca, ['plugin', action, folder, '--json'], cwd)
  const response = JSON.parse(result.stdout)
  assert.equal(response.ok, true)
  return { data: response.result, log: result.stderr }
}
export function testCount(text) {
  const found = text.match(/# pass (\d+)/)
  assert.ok(found && text.includes('# fail 0') && text.includes('# skipped 0'), '缺少完整 TAP 结果')
  return parseInt(found[1], 10)
}
