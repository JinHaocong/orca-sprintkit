import { randomUUID, createHash } from 'node:crypto'
import { join } from 'node:path'
import { link, lstat, mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { mcpCode, mcpDigest, launcherFile, launcherCode, launcherDigest } from './mcp-bundle.ts'
import { ensure } from './settings.ts'

const corrupt = 'MCP 启动文件校验失败，请核对安装来源。'

/** 内容寻址，同版可复用。禁止跟随符号链接、覆盖既有文件或替换其他版本。 */
async function materialize(dir: string, name: string, code: string, expected: string, mode: number) {
  const file = join(dir, name)
  const existing = await lstat(file).catch((error) => {
    if (error.code !== 'ENOENT') throw error
    return null
  })
  if (!existing) {
    const tmp = join(dir, '.mcp-' + randomUUID())
    await writeFile(tmp, code, { flag: 'wx', mode })
    try {
      await link(tmp, file).catch((error) => {
        if (error.code !== 'EEXIST') throw error
      })
    } finally {
      await unlink(tmp)
    }
  }
  const info = existing ?? (await lstat(file))
  ensure(
    info.isFile() &&
      info.uid === process.getuid?.() &&
      (info.mode & 0o777) === mode &&
      info.size === Buffer.byteLength(code),
    corrupt,
  )
  ensure(
    createHash('sha256')
      .update(await readFile(file))
      .digest('hex') === expected,
    corrupt,
  )
}

/** 插件获批启动后准备握手入口。不开管理端点，不启动子进程，不触及工作区。 */
export async function ensureLauncher(dir: string) {
  if (process.platform === 'win32') return
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const folder = await lstat(dir)
  ensure(folder.isDirectory() && folder.uid === process.getuid?.() && !(folder.mode & 0o077), corrupt)
  await materialize(dir, launcherFile, launcherCode, launcherDigest, 0o400)
}

/** 仅在用户确认开启管理桥接后安装可执行工具，并复核入口。 */
export async function installMcp(dir: string) {
  await ensureLauncher(dir)
  await materialize(dir, 'mcp-' + mcpDigest + '.mjs', mcpCode, mcpDigest, 0o600)
}
