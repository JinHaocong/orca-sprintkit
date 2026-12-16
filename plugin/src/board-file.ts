import { realpath, readFile, lstat } from 'node:fs/promises'
import { resolve, isAbsolute } from 'node:path'
import { hash } from './store.ts'
import { ensure } from './settings.ts'
import type { Iteration, Project, Snapshot } from './state.ts'
import { resolveWorkspace, type Environment } from './versions.ts'
import { selector } from './projects.ts'

// 文件不含项目路径、账号、资料或可执行指令。只在本机按两个原始 ID 重新匹配。
export const bookmark = (i: Iteration) => 'SprintKit/1 ' + hash([i.project, i.id])
export async function verifyBookmark(s: Snapshot, p: Project, i: Iteration, path: string, env: Environment) {
  ensure(i.workspace && p.enabled, '请在管理与验收绑定本机版本工作区')
  ensure(
    path.length < 1024 &&
      !isAbsolute(path) &&
      !/[\\:\x00-\x1f]/.test(path) &&
      path.split('/').every((x) => x && x !== '.' && x !== '..') &&
      /[^/]+\.sprintkit-board$/.test(path),
    '请填工作区内已保存的 .sprintkit-board 文件相对路径',
  )
  const w = await resolveWorkspace(s, p, i, i.workspace, env)
  ensure(i.selector === selector(w), '工作区选择器已变化，请核对绑定')
  const absolute = resolve(await realpath(w.path), path)
  const info = await lstat(absolute)
  ensure(
    info.isFile() &&
      info.size < 160 &&
      (await realpath(absolute)) === absolute &&
      (await readFile(absolute, 'utf8')).trim() === bookmark(i),
    '入口文件无效、包含符号链接或属于其他版本，请重新导出并绑定',
  )
  return { workspaceId: w.id, path }
}
