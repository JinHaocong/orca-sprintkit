import type { Project, Iteration, Snapshot } from './state.ts'
import type { BotCandidate } from './domain.ts'

export function projectBot(s: Snapshot, p?: Project) {
  if (!p) return
  if (p.setup?.bot) return p.setup.bot
  if (s.bot.project === p.id && s.bot.root === p.root) return s.bot
}

/** 只暴露可确认的归属。多项目旧版全局记录留给本人核对，不根据当前选中项认领。 */
export function progress(s: Snapshot, p?: Project, i?: Iteration) {
  const bot = projectBot(s, p)
  const legacy = !s.bot.project && (s.bot.id || s.bot.status === '待确认') ? s.bot : undefined
  const status =
    p?.setup?.status ??
    (bot?.status === '已绑定' ? 'bound' : p ? 'active' : s.welcomeSkipped ? 'skipped' : 'fresh')
  const entry = status === 'fresh' ? '开始使用' : status === 'active' ? '继续初始化' : ''
  return {
    status,
    entry,
    project: p?.id,
    root: p?.root,
    iteration: i?.id,
    version: i?.version,
    bot,
    legacy,
    offer: p?.setup?.offer,
    next: p?.setup?.offer
      ? '核对原生卡片并刷新 Bot'
      : !p
        ? '检测 Agent 并接入项目'
        : !i
          ? bot?.status === '已绑定'
            ? '启用对话后，在本项目管家中使用 /new-iteration 或 /import-iteration'
            : '先启用对话或登记版本'
          : entry
            ? '核对管家和项目设置'
            : '可进入迭代，设置中可重开向导',
  }
}

export const setupLabels: Record<string, string> = {
  'bot.agent': 'Agent',
  'bot.model': '模型',
  'bot.effort': '推理强度',
  'name.bot': '管家名称',
  'bot.purpose': '管家职责',
  'bot.handoff': '交接说明',
  'name.workspace': '版本工作区',
  'name.manager': '迭代总管',
  'name.frontend': '前端需求总管',
  'name.backend': '后端需求总管',
  'name.fullstack': '全栈需求总管',
  'name.worker': '执行会话',
  workflow: '工作流',
}

export function botReason(bot: BotCandidate, p: Project) {
  if (!bot.local) return '其他主机，仅供核对'
  if (bot.paused) return '已暂停，需先在 Orca 恢复'
  // 自述可能被截断，永不作为归属证明。仅对新提议写入的明确项目标签做排除。
  const target = bot.purpose.match(/\[SprintKit 项目 ([\w.-]+)\]/)?.[1]
  return target && target !== p.id ? '专用于其他项目' : ''
}
