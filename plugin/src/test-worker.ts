import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import activate, { deactivate as stop, run } from './worker.ts'
import { Bridge } from './bridge.ts'
let home = ''
// Never let the test runner's worker use the normal account's MCP directory.
export default async function isolated(api: Parameters<typeof activate>[0]) {
  home = await mkdtemp(join(tmpdir(), 'sk-test-'))
  await run(api, new Bridge(join(home, '.sprintkit')))
}
export { run }
export async function deactivate() {
  stop()
  const dir = home
  home = ''
  if (dir) await rm(dir, { recursive: true, force: true })
}
