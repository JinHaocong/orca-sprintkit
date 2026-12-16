import type { RecordMap, ReportName, Template } from './domain.ts'

function preset(
  style: string,
  fields: [string, string, boolean?][],
  format: Template['format'] = 'markdown',
): Template {
  return { style, format, fields: fields.map(([key, label, required = false]) => ({ key, label, required })) }
}

/** 字段名是事实的稳定索引。改名、排序和切换版式只影响显示。 */
export const templates: Record<ReportName, Template> = {
  boundary: preset('需求边界', [
    ['goal', '业务目标', true],
    ['scope', '交付范围', true],
    ['excluded', '不在范围内'],
    ['compatibility', '兼容要求'],
    ['constraints', '约束与授权'],
    ['dependencies', '依赖与受影响端'],
    ['assumptions', '假设'],
    ['criteria', '验收标准', true],
    ['decisions', '待确认'],
    ['next', '下一步'],
  ]),
  risk: preset('风险复核', [
    ['risk', '风险', true],
    ['level', '等级', true],
    ['trigger', '触发条件'],
    ['impact', '影响', true],
    ['evidence', '依据', true],
    ['mitigation', '应对方案'],
    ['verification', '验证方法', true],
    ['owner', '责任人'],
    ['next', '下一步'],
  ]),
  stage: preset('阶段回报', [
    ['ticket', '需求'],
    ['stage', '阶段', true],
    ['goal', '本次目标'],
    ['round', '轮次'],
    ['changes', '完成内容'],
    ['execution', '执行结果', true],
    ['result', '产品结论', true],
    ['versions', '输入版本'],
    ['baseline', '代码基线'],
    ['environment', '环境'],
    ['evidence', '证据', true],
    ['unverified', '未验证项'],
    ['risks', '风险与阻塞'],
    ['owner', '责任人'],
    ['next', '下一步', true],
  ]),
  ticket: preset('需求交付', [
    ['ticket', '需求', true],
    ['source', '来源与别名'],
    ['scope', '交付范围'],
    ['owner', '负责人'],
    ['progress', '进展', true],
    ['inputs', '资料与版本'],
    ['changes', '变更'],
    ['criteria', '逐项验收', true],
    ['evidence', '证据'],
    ['unverified', '未验证项'],
    ['delivery', '交付状态'],
    ['risks', '风险与阻塞'],
    ['decisions', '待确认'],
    ['next', '下一步', true],
  ]),
  iteration: preset(
    '版本汇总',
    [
      ['iteration', '版本', true],
      ['progress', '进展', true],
      ['tickets', '需求与归属'],
      ['changes', '本次变更'],
      ['risks', '阻塞与跨需求风险'],
      ['decisions', '待确认'],
      ['delivery', '交付状态'],
      ['evidence', '验收证据'],
      ['unverified', '未验证项'],
      ['next', '下一步', true],
    ],
    'table',
  ),
}

function plain(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  const proto = Object.getPrototypeOf(value)
  return (
    (proto === Object.prototype || proto === null) &&
    Object.entries(Object.getOwnPropertyDescriptors(value)).every(
      ([key, field]) => !['constructor', 'prototype', '__proto__'].includes(key) && 'value' in field,
    )
  )
}

function validKey(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[\p{L}\p{N}_.:-]{1,128}$/u.test(value) &&
    !['__proto__', 'constructor', 'prototype'].includes(value)
  )
}

function label(value: unknown): boolean {
  return (
    typeof value === 'string' && !!value.trim() && value.length <= 128 && !/[\u0000-\u001f\u007f]/.test(value)
  )
}

export function validateTemplate(template: Template): void {
  if (
    !plain(template) ||
    Object.keys(template).some((k) => !['style', 'format', 'fields'].includes(k)) ||
    !label(template.style) ||
    !['markdown', 'table'].includes(template.format) ||
    !Array.isArray(template.fields) ||
    !template.fields.length ||
    template.fields.length > 100
  ) {
    throw new Error('报告模板的风格、格式或字段列表无效')
  }
  const keys = new Set<string>()
  for (let i = 0; i < template.fields.length; i++) {
    const field = Object.getOwnPropertyDescriptor(template.fields, i)?.value
    if (
      !plain(field) ||
      Object.keys(field).some((k) => !['label', 'required', 'key'].includes(k)) ||
      !validKey(field.key) ||
      !label(field.label) ||
      typeof field.required !== 'boolean'
    ) {
      throw new Error('报告字段无效')
    }
    if (keys.has(field.key)) throw new Error(`报告字段重复：${field.key}`)
    keys.add(field.key)
  }
}

// 事实按纯文本显示。避免换行、管道、链接或 HTML 被解释为模板的一部分。
function escapeText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/([\\`*_{}\[\]|~])/g, '\\$1')
    .replace(/\r\n?|\n/g, '<br>')
}

/** 预览保留必填占位，严格输出时一次列出全部缺项。 */
export function render(template: Template, facts: RecordMap, strict = false): string {
  validateTemplate(template)
  if (
    !plain(facts) ||
    typeof strict !== 'boolean' ||
    Object.entries(facts).some(
      ([key, value]) =>
        !validKey(key) ||
        typeof value !== 'string' ||
        /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value),
    )
  ) {
    throw new Error('报告事实无效')
  }
  const table = template.format === 'table'
  const lines = [`### ${escapeText(template.style)}`, '']
  if (table) lines.push('| 字段 | 内容 |', '| --- | --- |')
  const missing: string[] = []
  for (const { key, label, required } of template.fields) {
    const value = Object.hasOwn(facts, key) ? facts[key].trim() : ''
    if (!value && !required) continue
    if (!value) missing.push(label)
    const title = escapeText(label)
    const content = escapeText(value || '待补充')
    lines.push(table ? `| ${title} | ${content} |` : `- **${title}**　${content}`)
  }
  if (strict && missing.length) throw new Error(`缺少必填字段：${missing.join('、')}`)
  return lines.join('\n')
}

/** 模板导出仍走 render。无 Markdown 表格引擎的界面按字段绘制。 */
export function reportView(template: Template, facts: RecordMap) {
  validateTemplate(template)
  return {
    title: template.style,
    format: template.format,
    rows: template.fields.flatMap(({ key, label, required }) => {
      let value = Object.hasOwn(facts, key) ? facts[key].trim() : ''
      // 旧存档可能只保留半段原生事件。保留账本原稿，展示时避免误读。
      if (['changes', 'delivery', 'inputs', 'versions'].includes(key) && /[{[]\s*"/.test(value)) {
        value = key === 'changes' ? '历史变更请核对原记录' : '详见原始记录'
      }
      return value || required ? [{ label, value: value || '待补充' }] : []
    }),
  }
}
