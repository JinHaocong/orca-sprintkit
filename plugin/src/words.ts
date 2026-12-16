import type { RecordMap } from './domain.ts'

/** 展示层只取业务摘要。原始证据、ID 和精确输入留在账本。 */
export function clean(value: string) {
  return value
    .replace(
      /https?:\/\/\S+|(?:file:\/\/|\/(?:Users|home|private|tmp|var|opt|root|Volumes|mnt|etc)\/|[a-z]:\\Users\\)\S*/gi,
      '〔资料〕',
    )
    .replace(
      /(?:bearer\s+|(?:token|secret|password|api[_-]?key|authorization)\s*[:=]\s*)\S+|(?:gh[pousr]_|github_pat_|sk-)[\w-]{16,}/gi,
      '〔已隐藏〕',
    )
    .replace(
      /(?:orca_session_id:|(?:ctx|run|task)_)[\w.-]+|\b[a-f\d]{20,}\b|\b[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\b/gi,
      '〔内部记录〕',
    )
    .replace(/\b(?:[\w-]+::)?[a-f\d]{16,}\b/gi, '〔编号〕')
    .replace(/--(?:from|spec|agent|model|run|worktree|effort|dispatch|task|json|full)\b\S*/gi, '〔工具参数〕')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[{[]\s*"[\s\S]*/g, '〔结构化资料〕')
    .trim()
}
export function short(text: string, n = 44) {
  const chars = Array.from(clean(text))
  return chars.length > n ? chars.slice(0, n - 1).join('') + '…' : chars.join('')
}
export function fieldsText(fields: RecordMap) {
  return Object.entries(fields)
    .filter(([key]) => !key.startsWith('ref.'))
    .map(
      ([key, value]) =>
        clean(key) +
        ' · ' +
        (value.startsWith('ref:') ? '第 ' + (value.split('@').at(-1) || '1') + ' 版' : clean(value)),
    )
    .join('、')
}
export function eventLabel(op: string) {
  return (
    (
      {
        import: '对账分工',
        intake: '登记版本分工',
        file: '导入需求',
        link: '调整输入版本',
        references: '更新资料',
        scope: '调整范围',
        release: '更新交付',
        block: '更新阻塞',
        accept: '登记验收',
        calibrateStage: '校准历史阶段',
        releaseChecklist: '登记提测清单',
        dispatch: '提交阶段',
        collect: '收取派工回执',
        check: '核对执行结果',
        record: '登记报告',
        targets: '调整目标仓库',
        progress: '需求进度回报',
      } as RecordMap
    )[op] || ''
  )
}
export function settingsText(values: Record<string, unknown>) {
  return Object.entries(values)
    .map(
      ([k, v]) =>
        (k === 'stages' ? '阶段' : k === 'workflow' ? '工作流' : k) +
        ' · ' +
        (v === null
          ? '恢复继承'
          : typeof v === 'boolean'
            ? v
              ? '开启'
              : '关闭'
            : Array.isArray(v)
              ? v.map((x) => (typeof x === 'string' ? x : x.label || x.name || '配置项')).join('、')
              : typeof v === 'object'
                ? '更新配置'
                : String(v)),
    )
    .join('，')
}
