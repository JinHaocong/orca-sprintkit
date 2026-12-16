import { realpath, readFile, lstat, writeFile } from 'node:fs/promises'
import { resolve, isAbsolute } from 'node:path'
import { hash } from './store.ts'
import { ensure } from './settings.ts'
import type { Iteration, Project, Snapshot } from './state.ts'
import { context } from './state.ts'
import type { Args } from './domain.ts'
import { resolveWorkspace, type Environment } from './versions.ts'
import { selector } from './projects.ts'

// 文件不含项目路径、账号、资料或可执行指令。只在本机按两个原始 ID 重新匹配。
export const bookmark = (i: Iteration) => 'SprintKit/1 ' + hash([i.project, i.id])
export const boardName = (i: Iteration) => 'SprintKit-' + bookmark(i).slice(-12) + '.sprintkit-board'
export function boardOffer(i: Iteration, values: Args) {
  return values.autoBoard && !i.boardPath
    ? '工作区就绪后在其根目录创建或复用 ' + boardName(i) + ' 并绑定，保留已有文件，不修改 Git 配置。'
    : ''
}

/** 由确认后的版本初始化或显式绑定触发。独占创建，重试时只接管同版原件。 */
export async function createBoard(s: Snapshot, p: Project, i: Iteration, env: Environment) {
  ensure(i.workspace && p.enabled && p.host === 'local' && i.project === p.id, '请先绑定本机版本工作区')
  const w = await resolveWorkspace(s, p, i, i.workspace, env)
  ensure(i.selector === selector(w) && (!w.hostId || w.hostId === 'local'), '工作区身份变化')
  const path = boardName(i)
  const dir = await realpath(w.path)
  ensure(dir === (i.versionPath || p.root), '工作区路径已变化')
  try {
    await writeFile(resolve(dir, path), bookmark(i) + '\n', { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  await verifyBookmark(s, p, i, path, env)
  i.boardPath = path
}
export async function autoBoard(s: Snapshot, p: Project, i: Iteration, env: Environment) {
  if (!i.workspace || !boardOffer(i, context(s, { iteration: i.id }).values)) return
  try {
    await createBoard(s, p, i, env)
  } catch {
    // 不因为一个可选入口中断已创建的版本或重复发起交接。
    s.events.push({
      at: new Date().toISOString(),
      op: 'boardPending',
      target: i.id,
      detail: '入口未绑定，请检查文件冲突或目录权限，再从配置中心重试。',
    })
  }
}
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
