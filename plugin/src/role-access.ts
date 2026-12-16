import type { Iteration, Snapshot } from './state.ts'
import type { McpStatus } from './mcp-status.ts'
import { ensure } from './settings.ts'

export const roleDurations = {
  once: '仅本次操作',
  day: '24 小时',
  week: '7 天',
  iteration: '至迭代结束',
  manual: '长期有效，手动撤销',
}
export type RoleMode = keyof typeof roleDurations
export type RoleTarget = { kind: 'handoff' | 'stage'; id: string }
export type RolePermit = RoleTarget & { until: number }
const day = 86_400_000
// 保留早期时间戳字段供宿主判断是否需要角色通道。长期授权由显式撤销控制。
const indefinite = 8_640_000_000_000_000
export function duration(value: unknown): RoleMode {
  if (value === undefined) return 'day'
  ensure(typeof value === 'string' && Object.hasOwn(roleDurations, value), '未知的角色授权期限')
  return value as RoleMode
}
function deadline(i: Iteration) {
  if (!i.period?.end) return indefinite
  const end = new Date(i.period.end + 'T00:00:00')
  end.setDate(end.getDate() + 1)
  const until = end.getTime()
  ensure(Number.isSafeInteger(until), '无法核实迭代截止日')
  return until
}
export function permitLabel(i: Iteration, mode: RoleMode) {
  const label = roleDurations[mode]
  if (mode === 'once') return label + '（限原交接或阶段单，最长 24 小时）'
  if (mode === 'iteration')
    return label + (i.period?.end ? '（最晚本地 ' + i.period.end + ' 日终）' : '（手动结束本版协作）')
  return label
}
export function checkGrant(i: Iteration, mode: RoleMode, now = Date.now()) {
  ensure(!i.rolesEnded, '本版角色协作已结束，请先在面板核对并重新开放')
  if (mode === 'iteration') ensure(deadline(i) > now, '已过迭代截止日，请核对周期或调整角色授权期限')
}
export function authorize(i: Iteration, mode: RoleMode, target?: RoleTarget, now = Date.now()) {
  checkGrant(i, mode, now)
  if (mode === 'once') {
    ensure(target?.id, '仅本次操作需在交接或委托阶段时确认，不能单独开放整版')
    const permits = (i.rolePermits || []).filter(
      (x) => x.until > now && !(x.id === target.id && x.kind === target.kind),
    )
    permits.push({ ...target, until: now + day })
    i.rolePermits = permits
    i.roleUntil = Math.max(...permits.map((x) => x.until))
  } else {
    delete i.rolePermits
    i.roleUntil =
      mode === 'manual'
        ? indefinite
        : mode === 'iteration'
          ? deadline(i)
          : now + day * (mode === 'week' ? 7 : 1)
  }
  i.roleMode = mode
}
export function clearGrant(i: Iteration) {
  delete i.roleUntil
  delete i.roleMode
  delete i.rolePermits
}
export function hasAccess(i: Iteration, target?: RoleTarget, now = Date.now()) {
  if (i.rolesEnded || !(Number(i.roleUntil) > now)) return false
  if (i.roleMode !== 'once') return true
  return (
    !!target && !!i.rolePermits?.some((x) => x.kind === target.kind && x.id === target.id && x.until > now)
  )
}

export type ManagerMcpStatus = Pick<McpStatus, 'registered' | 'enabled' | 'ready'>

export function managerReadiness(bridge: boolean, i?: Iteration, mcp?: ManagerMcpStatus) {
  const now = Date.now()
  const registered = mcp?.registered
  const bridgeStatus = !bridge
    ? '已关闭'
    : !mcp?.enabled
      ? '已开启，待核实就绪状态'
      : mcp.ready
        ? '已开启并就绪'
        : '已开启，尚未就绪'
  const authorized = !!i && hasAccess(i, undefined, now)
  const roleStatus = !i
    ? '登记版本后核对'
    : authorized
      ? '已授权 · ' + permitLabel(i, i.roleMode ?? 'day')
      : i.rolesEnded
        ? '本版角色协作已结束'
        : i.roleMode === 'once' && Number(i.roleUntil) > now
          ? '仅限已授权的单次操作'
          : i.roleUntil
            ? '已到期'
            : '未授权'
  return [
    'Orca MCP 服务 · ' + (registered === true ? '已注册' : registered === false ? '未注册' : '待核实'),
    '本机 MCP 桥接 · ' + bridgeStatus,
    '本版角色读取 · ' + roleStatus,
    ...(registered !== true ? ['在 Orca「设置 → MCP 服务器 → 来自插件」检查 SprintKit 注册与分发。'] : []),
    ...(!bridge || !mcp?.ready ? ['在 SprintKit「配置中心 → 偏好设置 → 本机 MCP」开启或刷新桥接。'] : []),
    ...(!authorized ? ['在「迭代管理 → 初始化或继续交接」按需授权本版角色读取。'] : []),
    '目标会话 · 在绑定的总管会话发起 SprintKit 只读查询，核实工具已加载且身份可读。工具缺失时核对 Orca 分发范围后重开会话。',
    '读取条件缺失时仍可继续交接摘要，按需完成配置后重新检查。',
  ]
}

/** 管家只可将已获准的交接转给本版迭代总管。继承原到期时间，不能重新授权。 */
export function transfer(i: Iteration, from: string, to: string) {
  const target: RoleTarget = { kind: 'handoff', id: from }
  ensure(hasAccess(i, target), '交接授权已过期，请重新核对')
  if (i.roleMode === 'once') {
    const permit = i.rolePermits!.find((x) => x.kind === 'handoff' && x.id === from)!
    permit.id = to
  }
}
export function finishPermit(i: Iteration, target: RoleTarget) {
  if (i.roleMode !== 'once') return
  const permits = i.rolePermits!.filter((x) => x.kind !== target.kind || x.id !== target.id)
  if (!permits.length) return clearGrant(i)
  i.rolePermits = permits
  i.roleUntil = Math.max(...permits.map((x) => x.until))
}
/** 编辑周期只能缩短已确认的授权，延长周期不自动续权。 */
export function shorten(i: Iteration) {
  if (i.roleMode === 'iteration' && i.roleUntil) i.roleUntil = Math.min(i.roleUntil, deadline(i))
}
export function revoke(s: Snapshot, i: Iteration) {
  clearGrant(i)
  delete i.delegation
  i.layered = false
  for (const item of s.pending) {
    if (item.job?.iteration !== i.id || !item.order) continue
    // 不删除待核对的原单。重新开放角色访问也不得恢复之前被撤销的派工许可。
    item.order.revoked = true
  }
  for (const row of s.ledger.tickets.filter((x) => x.iteration === i.id)) {
    const m = s.management[row.id]
    if (m.automation) {
      m.automation = ''
      m.pause = '本版角色授权已撤销，请重新核对自动推进。'
    }
  }
}
export function validateGrant(i: Iteration) {
  const mode = duration(i.roleMode)
  if (i.rolesEnded !== undefined) ensure(typeof i.rolesEnded === 'boolean', '角色协作状态错误')
  if (i.roleUntil !== undefined)
    ensure(
      !i.rolesEnded && Number.isSafeInteger(i.roleUntil) && i.roleUntil > 0 && i.roleUntil <= indefinite,
      '角色通道有效期错误',
    )
  if (i.roleMode) ensure(i.roleUntil, '角色通道期限缺失')
  if (mode === 'iteration') ensure(i.roleUntil! <= deadline(i), '角色通道超出迭代截止日')
  if (mode !== 'once') return ensure(i.rolePermits === undefined, '角色授权范围混用')
  const grants = i.rolePermits
  ensure(
    Array.isArray(grants) &&
      grants.length > 0 &&
      grants.every(
        (x) =>
          ['handoff', 'stage'].includes(x.kind) &&
          typeof x.id === 'string' &&
          x.id &&
          Number.isSafeInteger(x.until) &&
          x.until > 0 &&
          x.until <= i.roleUntil!,
      ) &&
      grants.some((x) => x.until === i.roleUntil),
    '单次授权缺少操作范围或有效期',
  )
}
