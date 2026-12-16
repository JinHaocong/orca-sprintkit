import { createConnection, createServer, type Server } from 'node:net'
import { lstat, mkdir, writeFile, unlink, readFile, link } from 'node:fs/promises'
import { readFileSync, unlinkSync, lstatSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { ensure } from './settings.ts'
import type { Command } from './state.ts'

const busy = '检测到其他实例，请只启用一个 SprintKit。'
const missing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === 'ENOENT'
async function pointer(file: string) {
  try {
    const info = await lstat(file)
    ensure(info.isFile() && info.uid === process.getuid?.() && !(info.mode & 0o077) && info.size <= 32, busy)
    const text = await readFile(file, 'utf8')
    ensure(/^ipc-[a-f0-9-]{12}$/.test(text), busy)
    return text
  } catch (error) {
    if (missing(error)) return ''
    throw error
  }
}
async function alive(path: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection(path)
    const finish = (up: boolean) => {
      socket.destroy()
      resolve(up)
    }
    socket.setTimeout(600, () => finish(true))
    socket.once('connect', () => finish(true))
    socket.once('error', (err) =>
      finish(!['ENOENT', 'ECONNREFUSED'].includes((err as NodeJS.ErrnoException).code || '')),
    )
  })
}

/** 本机进程间通信。目录权限隔离其他系统账户，不监听网络端口。 */
export class Bridge {
  private server?: Server
  readonly location: string
  constructor(location = join(homedir(), '.sprintkit')) {
    this.location = location
  }
  private endpoint = 'endpoint'
  private owner = ''
  async healthy() {
    if (!this.server?.listening || !this.owner) return false
    const name = await pointer(join(this.location, this.endpoint))
    if (name !== this.owner) return false
    const info = await lstat(join(this.location, name)).catch(() => null)
    return !!info?.isSocket() && info.uid === process.getuid?.()
  }
  roles() {
    const scoped = new Bridge(this.location)
    scoped.endpoint = 'roles'
    return scoped
  }
  async open(request: (cmd: Command) => Promise<unknown>, prepare?: (dir: string) => Promise<void>) {
    if (this.server && !prepare && (await this.healthy())) return
    ensure(process.platform !== 'win32', '本机桥接仅支持 Unix 系统')
    await mkdir(this.location, { recursive: true, mode: 0o700 })
    const info = await lstat(this.location)
    ensure(
      info.isDirectory() && !(info.mode & 0o077) && info.uid === process.getuid?.(),
      '本机 MCP 目录须归本人所有且权限为 0700',
    )
    if (prepare) await prepare(this.location)
    if (this.server) {
      if (await this.healthy()) return
      this.close()
    }
    const file = join(this.location, this.endpoint)
    const prior = await pointer(file)
    if (prior) {
      ensure(!(await alive(join(this.location, prior))) && (await pointer(file)) === prior, busy)
      await unlink(file)
    }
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
          ensure(this.server === server && server.listening, '通道已关闭')
          client.end(JSON.stringify(await request(JSON.parse(data))) + '\n')
        } catch {
          client.end('{"error":"请求无效"}\n')
        }
      })
    })
    await new Promise<void>((ok, fail) => server.once('error', fail).listen(socket, ok))
    this.server = server
    server.on('error', () => {
      if (this.server === server) this.close()
    })
    try {
      await writeFile(socket + '.tmp', name, { flag: 'wx', mode: 0o600 })
      try {
        await link(socket + '.tmp', file)
        this.owner = name
      } finally {
        await unlink(socket + '.tmp')
      }
    } catch (e) {
      this.close()
      throw e
    }
  }
  close() {
    this.server?.close()
    this.server = undefined
    const file = join(this.location, this.endpoint)
    try {
      if (this.owner) {
        const info = lstatSync(file)
        if (info.isFile() && info.size === this.owner.length && readFileSync(file, 'utf8') === this.owner)
          unlinkSync(file)
      }
    } catch {
      /* 已丢失的端点由下次启用按真实监听状态核实。 */
    }
    this.owner = ''
  }
}
