import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { root } from './common.mjs'

const directory = join(root, 'sprintkit', 'commands')
const support = 'sprintkit-command-support'

export function checkCommandSkills(write = false) {
  const entries = [
    [support, 'conversation.md', join(directory, support, 'conversation.md')],
    [support, 'role.mjs', join(root, 'sprintkit', 'scripts', 'role.mjs')],
    ...['setup-project', 'new-iteration', 'import-iteration', 'open-requirements', 'set-stage'].map(
      (name) => [name, 'SKILL.md', join(directory, name, 'SKILL.md')],
    ),
  ]
  const lines = [
    '// Generated with npm run sync:skills from the SprintKit command Skill sources.',
    'export const commandSkills = [',
  ]
  for (const [folder, name, input] of entries) {
    const source = readFileSync(input, 'utf8')
    assert.ok(source.endsWith('\n'), '指令技能源文件缺少结尾换行 ' + input)
    lines.push(`  [${JSON.stringify(folder)}, ${JSON.stringify(name)}, [`)
    for (const line of source.split('\n')) lines.push('    ' + JSON.stringify(line) + ',')
    lines.push("  ].join('\\n')],")
  }
  lines.push('] as const', '')
  const file = join(root, 'plugin', 'src', 'command-skills-bundle.ts')
  if (write) writeFileSync(file, lines.join('\n'))
  else assert.equal(readFileSync(file, 'utf8'), lines.join('\n'), '请执行 npm run sync:skills')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  checkCommandSkills(process.argv.includes('--write'))
