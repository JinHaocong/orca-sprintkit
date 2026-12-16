import { spawnSync } from 'node:child_process'
import { orca, root, run, report } from './common.mjs'
const result = spawnSync(orca, ['plugin', 'release-entry', '.', '--json'], { cwd: root, encoding: 'utf8' })
const row = JSON.parse(result.stdout)
if (!row.ok) {
  report('catalog', {
    ready: false,
    error: row.error.code,
    reason: '当前 HEAD 不包含可发布的根插件。使用经授权提交的候选再执行本检查。',
  })
  console.error(row.error.code, row.error.message)
  process.exitCode = 1
} else {
  const status = run('git', ['status', '--porcelain', '--untracked-files=all']).stdout.trim()
  if (status) throw Error('工作区与 HEAD 不一致，拒绝把旧条目当作新版本。')
  report('catalog', row.result)
  console.log(JSON.stringify(row.result, null, 2))
}
