import { randomUUID, createHash } from 'node:crypto'
import { join } from 'node:path'
import { link, lstat, readFile, unlink, writeFile } from 'node:fs/promises'
import { mcpCode, mcpDigest } from './mcp-bundle.ts'
import { ensure } from './settings.ts'

const fileName = 'mcp-' + mcpDigest + '.mjs'
const corrupt = 'MCP 启动文件校验失败，请核对安装来源。'

/** 仅在用户在面板授权后调用。校验存量文件，不覆盖用户文件或跟随符号链接。 */
export async function installMcp(dir: string) {
  const file = join(dir, fileName)
  const existing = await lstat(file).catch((error) => {
    if (error.code !== 'ENOENT') throw error
    return null
  })
  if (!existing) {
    const tmp = join(dir, '.mcp-' + randomUUID())
    await writeFile(tmp, mcpCode, { flag: 'wx', mode: 0o600 })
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
      !(info.mode & 0o077) &&
      info.size === Buffer.byteLength(mcpCode),
    corrupt,
  )
  ensure(
    createHash('sha256')
      .update(await readFile(file))
      .digest('hex') === mcpDigest,
    corrupt,
  )
}
