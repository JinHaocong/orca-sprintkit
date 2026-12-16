import type { Command } from './state.ts'
import type { Bridge } from './bridge.ts'
import { McpMonitor } from './mcp-status.ts'
import { installMcp } from './mcp-runtime.ts'

type Handler = (cmd: Command) => Promise<unknown>

/** The switch is persisted by Core. Presence is volatile, scoped to this listener,
 * and never used to choose a caller or replay an operation. */
export class McpService {
  private readonly bridge: Bridge
  private readonly monitor: McpMonitor
  private readonly execute: Handler
  private wanted = false
  private stopped = false
  private issue = ''
  private latest = -1
  private running?: Promise<void>
  private timer?: ReturnType<typeof setInterval>
  constructor(bridge: Bridge, execute: Handler, monitor = new McpMonitor()) {
    this.bridge = bridge
    this.monitor = monitor
    this.execute = execute
  }
  private handle: Handler = async (cmd) => {
    if (!this.wanted || this.stopped) return { error: '本机 MCP 已关闭' }
    if (cmd?.op === 'mcpPresence' || cmd?.op === 'mcpGoodbye') {
      const { id, name } = cmd.args || {}
      if (typeof id !== 'string') return { error: '缺少连接标识' }
      if (cmd.op === 'mcpGoodbye') this.monitor.drop(id)
      else if (typeof name === 'string') this.monitor.touch(id, name)
      return { ok: true }
    }
    return this.execute(cmd)
  }
  private check() {
    if (!this.wanted || this.stopped) return Promise.resolve()
    if (!this.running) {
      this.running = this.bridge
        .open(this.handle, installMcp)
        .then(() => {
          this.issue = ''
        })
        .catch((err: unknown) => {
          this.bridge.close()
          this.monitor.clear()
          this.issue =
            err instanceof Error &&
            ['检测到其他实例，请只启用一个 SprintKit。', 'MCP 启动文件校验失败，请核对安装来源。'].includes(
              err.message,
            )
              ? err.message
              : '本机桥接暂不可用，正在自动重连。'
        })
        .finally(() => {
          this.running = undefined
          if (!this.wanted || this.stopped) this.bridge.close()
        })
    }
    return this.running
  }
  async sync(enabled: boolean, revision: number) {
    if (this.stopped || revision < this.latest) return
    this.latest = revision
    if (this.wanted === enabled) {
      await this.running
      return
    }
    this.wanted = enabled
    if (!enabled) {
      this.reset()
      return
    }
    this.timer = setInterval(() => void this.check(), 10_000)
    this.timer.unref?.()
    await this.check()
  }
  async status(refresh = false) {
    await this.check()
    const active = this.wanted && !this.stopped
    const ready = active && !this.issue && (await this.bridge.healthy().catch(() => false))
    const result = await this.monitor.status(active, ready, this.issue, refresh)
    if (!this.wanted || this.stopped) return { ...result, enabled: false, ready: false, clients: [] }
    return result
  }
  private reset() {
    clearInterval(this.timer)
    this.timer = undefined
    this.bridge.close()
    this.monitor.clear()
    this.issue = ''
  }
  close() {
    this.stopped = true
    this.wanted = false
    this.reset()
  }
}
