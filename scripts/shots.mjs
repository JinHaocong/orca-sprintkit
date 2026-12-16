import { spawnSync } from 'node:child_process'
import { mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { bundle, root, dist, report, orca, digest } from './common.mjs'
const path = join(dist, 'shots')
mkdirSync(path, { recursive: true })
const dir = existsSync(join(bundle, 'plugin/orca-plugin.json')) ? bundle : root
const results = []
outer: for (const [width, theme] of [
  [280, 'light'],
  [460, 'dark'],
  [280, 'dark'],
  [460, 'light'],
]) {
  for (const scenario of ['iteration', 'workflow', 'template', 'projects']) {
    const name = [scenario, width, theme].join('-') + '.png'
    const result = spawnSync(
      orca,
      [
        'plugin',
        'shot',
        'plugin',
        '--scenario',
        scenario,
        '--panel',
        'management',
        '--width',
        String(width),
        '--height',
        '1180',
        '--theme',
        theme,
        '--out',
        join(path, name),
        '--json',
      ],
      { cwd: dir, encoding: 'utf8', timeout: 45000 },
    )
    const answer = JSON.parse(result.stdout)
    if (!answer.ok) {
      results.push({
        scenario,
        width,
        theme,
        code: answer.error.code,
        message: answer.error.message.replaceAll(root, '.'),
      })
      process.exitCode = 1
      break outer
    }
    const { replay, settled, errors, themeApplied } = answer.result
    results.push({
      scenario,
      width,
      theme,
      name,
      replay,
      settled,
      errors,
      themeApplied,
      digest: digest(join(path, name)),
    })
    if (!replay || !settled || errors.length || !themeApplied || answer.result.theme !== theme) {
      process.exitCode = 1
      break outer
    }
  }
}
report('shots', results)
console.log(JSON.stringify(results, null, 2))
