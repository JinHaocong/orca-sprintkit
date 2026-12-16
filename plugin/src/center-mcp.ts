import type { McpStatus } from './mcp-status.ts'
import { btn, esc, svg, toggle } from './center-ui.ts'

export type McpReading = { status?: McpStatus; loading: boolean; failed: boolean }

export function mcpCard() {
  return `<section class="mcp-card" aria-labelledby="mcp-title">
  <div class="lineup prefhead">
    <h2 class="stitle" id="mcp-title">本机 MCP</h2><span class="mcp-tag">本机全局</span>
    <div class="space"></div>
    ${btn('mcp-refresh', svg('sync', 15) + '刷新', 'inln qlink', '刷新 MCP 状态')}
  </div>
  <div class="sblock">
    <div class="settingsrow">
      <div class="icob">${svg('link', 18)}</div>
      <div><strong>本机桥接</strong><p>适用于本机所有项目，开关与各迭代的角色授权相互独立。</p></div>
      <div class="space"></div>
      ${toggle('mcp-switch', false, '本机 MCP 桥接', true)}
    </div>
    <p class="helptext mcp-draft" hidden>请先保存或放弃草稿，再更改本机 MCP 开关。</p>
    <div class="mcp-info" role="status" aria-live="polite">正在读取 MCP 状态…</div>
    <div class="mcp-help">
      <p>开启前先到 <strong>Orca 设置 → MCP 服务器 → 来自插件</strong> 核对智能体和工作区。部分客户端需要重开已有会话。</p>
      <p>自动启动需要本机可用的 Node.js 22.13 或更新版本。已手动接入时，请避免重复启用同一工具。</p>
      <p>约每 10 秒刷新。仅统计近 30 秒内观测到的活跃客户端，无法据此确认具体会话身份。</p>
    </div>
  </div>
  </section>`
}

// 客户端名称可能由外部进程提供，只展示简短名称，不透传地址、命令或原始错误。
function label(name: string, fallback: string) {
  if (
    !/^[\p{L}\p{N}][\p{L}\p{N} ._()（）-]{0,47}$/u.test(name) ||
    /(?:bearer|token|password|key|secret|sk-|gh[pousr]_|github_pat_|[a-f0-9]{20})/i.test(name)
  )
    return fallback
  return esc(name)
}

function reading(value: unknown): McpStatus {
  const s = value as McpStatus
  if (
    !s ||
    typeof s.enabled !== 'boolean' ||
    typeof s.ready !== 'boolean' ||
    (typeof s.registered !== 'boolean' && s.registered !== null) ||
    typeof s.serverName !== 'string' ||
    typeof s.issue !== 'string' ||
    !Array.isArray(s.clients) ||
    !s.clients.every((c) => c && typeof c.name === 'string' && Number.isSafeInteger(c.count) && c.count > 0)
  )
    throw Error('无法核对本机 MCP 状态')
  return s
}

export function mcpInfo({ status: s, failed }: McpReading) {
  if (!s) return failed ? 'MCP 状态暂不可用，请刷新后重试。' : '正在读取 MCP 状态…'
  const registered = s.registered === null ? '待核实' : s.registered ? '已注册' : '未注册'
  const server = s.registered && /^sprintkit(?:-\d+)?$/.test(s.serverName) ? esc(s.serverName) : ''
  const bridge = s.enabled ? (s.ready ? '已开启 · 就绪' : '已开启 · 未就绪') : '已关闭'
  const clients = s.clients.map((c) => label(c.name, '未命名客户端') + ' × ' + c.count).join('、')
  const issue =
    s.issue &&
    (s.issue.length <= 100 &&
    /^[\p{Script=Han}\s，。！？；、（）·：→]*$/u.test(s.issue.replace(/MCP|Orca|SprintKit|CLI|Unix/g, ''))
      ? esc(s.issue)
      : '请在 Orca 设置中核实服务状态。')
  const line = (name: string, value: string) => '<div><dt>' + name + '</dt><dd>' + value + '</dd></div>'
  return (
    '<dl>' +
    line('桥接状态', bridge) +
    line('Orca 注册', registered + (server ? ' · ' + server : '')) +
    line('活跃客户端', clients ? '已连接 · ' + clients : '暂未观测到连接') +
    '</dl>' +
    (issue ? '<p class="mcp-issue">' + issue + '</p>' : '')
  )
}

export function paintMcp(root: HTMLElement, state: McpReading, blocked: boolean, dirty: boolean) {
  const card = root.querySelector<HTMLElement>('.mcp-card')
  if (!card) return
  const control = card.querySelector<HTMLButtonElement>('[data-cmd="mcp-switch"]')!
  const enabled = state.status?.enabled === true
  control.setAttribute('aria-checked', String(enabled))
  control.classList.toggle('off', !enabled)
  control.disabled = !state.status || blocked || dirty
  card.querySelector<HTMLElement>('.mcp-draft')!.hidden = !dirty
  const refresh = card.querySelector<HTMLButtonElement>('[data-cmd="mcp-refresh"]')!
  refresh.disabled = state.loading
  refresh.setAttribute('aria-busy', String(state.loading))
  const info = card.querySelector<HTMLElement>('.mcp-info')!
  const next = mcpInfo(state)
  if (info.innerHTML !== next) info.innerHTML = next
}

/** 状态读取与编辑器草稿、修订号分开。停留期间只刷新卡片并丢弃离开前的旧回执。 */
export function mcpMonitor(
  read: () => Promise<unknown>,
  paint: (value: McpReading) => void,
  schedule: (refresh: () => void, ms: number) => () => void = (refresh, ms) => {
    const timer = window.setInterval(refresh, ms)
    return () => window.clearInterval(timer)
  },
) {
  let current: McpReading = { loading: false, failed: false }
  let stop: (() => void) | undefined
  let generation = 0
  async function refresh() {
    if (!stop || current.loading) return
    const started = generation
    current = { ...current, loading: true }
    paint(current)
    let status: McpStatus | undefined
    try {
      status = reading(await read())
    } catch {
      /* 失败后禁用开关，用户仍可手动刷新。 */
    }
    if (started !== generation) return
    current = { status, loading: false, failed: !status }
    paint(current)
  }
  function show(visible: boolean) {
    if (!visible) {
      stop?.()
      stop = undefined
      generation++
      current = { loading: false, failed: false }
      return
    }
    if (stop) return paint(current)
    stop = schedule(() => void refresh(), 10_000)
    void refresh()
  }
  return {
    show,
    refresh,
    get current() {
      return current
    },
  }
}

export function mcpChange(enabled: boolean) {
  return {
    title: enabled ? '开启本机 MCP？' : '关闭本机 MCP？',
    scope: '本机全局 · 所有项目和工作区',
    detail: enabled
      ? 'Orca 可能向所有适用的新会话分发此服务，请先核对智能体和工作区范围。同版启动文件经校验后保存在本机账户私有目录。开启后，同一系统账户下的客户端可读取项目并按确认流程调用操作。'
      : '确认后立即关闭本机桥接，所有项目的 MCP 客户端都将无法通过该桥接访问 SprintKit。',
    hint: '此操作不会改变各迭代的角色授权或所选范围的偏好设置。',
  }
}
