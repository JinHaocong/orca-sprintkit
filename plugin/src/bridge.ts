import { createServer, type Server } from 'node:net'
import { lstat, mkdir, writeFile, rename } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { ensure } from './settings.ts'
import type { Command } from './state.ts'

/** 本机进程间通信。目录权限隔离其他系统账户，不监听网络端口。 */
export class Bridge {
  private server?: Server
  private location: string
  constructor(location = join(homedir(), '.sprintkit')) {
    this.location = location
  }
  private endpoint = 'endpoint'
  roles() {
    const scoped = new Bridge(this.location)
    scoped.endpoint = 'roles'
    return scoped
  }
  async open(request: (cmd: Command) => Promise<unknown>) {
    if (this.server) return
    ensure(process.platform !== 'win32', '本机桥接仅支持 Unix 系统')
    await mkdir(this.location, { recursive: true, mode: 0o700 })
    const info = await lstat(this.location)
    ensure(
      info.isDirectory() && !(info.mode & 0o077) && info.uid === process.getuid?.(),
      '本机 MCP 目录须归本人所有且权限为 0700',
    )
    const name = 'ipc-' + randomUUID().slice(0, 12)
    const socket = join(this.location, name)
    ensure(Buffer.byteLength(socket) < 100, '本机 MCP 路径过长')
    const server = createServer((client) => {
      let data = '',
        complete = false
      client.setEncoding('utf8').setTimeout(120000, () => client.destroy())
      client.on('error', () => client.destroy())
      client.on('data', async (chunk) => {
        if (complete) return
        data += chunk
        if (Buffer.byteLength(data) > 512 * 1024) {
          client.destroy()
          return
        }
        if (!data.includes('\n')) return
        complete = true
        try {
          client.end(JSON.stringify(await request(JSON.parse(data))) + '\n')
        } catch {
          client.end('{"error":"请求无效"}\n')
        }
      })
    })
    await new Promise<void>((ok, fail) => server.once('error', fail).listen(socket, ok))
    this.server = server
    try {
      await writeFile(socket + '.tmp', name, { flag: 'wx', mode: 0o600 })
      await rename(socket + '.tmp', join(this.location, this.endpoint))
    } catch (e) {
      this.close()
      throw e
    }
  }
  close() {
    this.server?.close()
    this.server = undefined
  }
}
