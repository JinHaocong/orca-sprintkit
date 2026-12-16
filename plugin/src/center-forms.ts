import type { Args, Catalog, RecordMap, ReportName, Template } from './domain.ts'
import { formatName, nameLabels, presets, reportLabels, shortTitle, safe, type Stage } from './settings.ts'
import { render, reportView, validateTemplate } from './reports.ts'
import { formStyle } from './center-forms-style.ts'
import { svg } from './center-ui.ts'

export interface FormContext {
  values: Args
  sources: RecordMap
  saved: Record<string, Args>
  catalog: Catalog[]
  change: (fields: Args) => void
  restore: (keys: string[]) => void
  inheritStage?: (id: string) => void
  discover: () => void
  preset: (name: string) => void
  removePreset?: (name: string) => void
  saveAs: () => void
  transfer: (op: 'import' | 'export', bundle?: unknown) => void
  fail: (message: string) => void
}

type Tab = 'agents' | 'names' | 'templates' | 'presets'
type UI = { role: string; report: ReportName }
const selections = new WeakMap<HTMLElement, UI>()
const stringError = (e: unknown) => (e instanceof Error ? e.message : '请核对配置后重试')

// 模型目录和用户内容始终作为文本使用，避免拼进 HTML 或选择器。
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...children: (Node | string)[]) {
  const result = document.createElement(tag)
  result.className = cls
  result.append(...children)
  return result
}
const box = (cls: string, ...children: (Node | string)[]) => el('div', cls, ...children)
const note = (value: string) => el('p', 'cf-mute', value)
const head = (title: string, ...items: HTMLElement[]) => box('cf-between', el('h2', '', title), ...items)
function action(label: string, fn: () => void, cls = '') {
  const b = el('button', cls, label)
  b.type = 'button'
  b.onclick = fn
  return b
}
function textField(label: string, initial: string, update: (v: string) => void, area = false) {
  const input = area ? el('textarea', '') : el('input', '')
  input.value = initial
  input.setAttribute('aria-label', label)
  input.oninput = () => update(input.value)
  return input
}
function select(label: string, initial: string, choices: RecordMap, update: (v: string) => void) {
  const input = el('select', '')
  input.setAttribute('aria-label', label)
  for (const [v, name] of Object.entries(choices)) {
    const opt = el('option', '', name)
    opt.value = v
    input.append(opt)
  }
  input.value = initial
  input.onchange = () => update(input.value)
  return input
}
function check(label: string, initial: boolean, update: (on: boolean) => void) {
  const input = el('input', '')
  input.type = 'checkbox'
  input.checked = initial
  input.onchange = () => update(input.checked)
  return el('label', 'cf-check', input, label)
}
function field(label: string, control: HTMLElement, source?: string) {
  const title = el('span', 'cf-between', label)
  if (source) title.append(el('small', '', source))
  return el('label', 'cf-field', title, control)
}
function choose(title: string, active: boolean, click: () => void) {
  const b = action(title, click)
  b.setAttribute('aria-pressed', String(active))
  return b
}
const restore = (ctx: FormContext, keys: string[]) => action('恢复继承', () => ctx.restore(keys), 'cf-link')

export function namePreview(key: string, value: string, example: RecordMap) {
  const projectName = key === 'bot' || key === 'workspace'
  return formatName(value, {
    version: example.version,
    id: projectName || key === 'manager' ? example.iteration : example.id,
    title: projectName ? example.project : key === 'manager' ? '' : shortTitle(example.title),
    stage: key === 'bot' ? '初始化' : key === 'worker' ? example.stage : '',
  })
}

function naming(ctx: FormContext) {
  const example: RecordMap = {
    project: '示例商城',
    iteration: 'R12',
    version: '1.2.3',
    title: '商品搜索',
    stage: '风险分析',
    id: 'S01',
  }
  const previews: (() => void)[] = []
  const rows = box('cf-card cf-fields')
  for (const [id, label] of Object.entries(nameLabels)) {
    const key = 'name.' + id
    const preview = el('output', '')
    const input = textField(label + '命名规则', String(ctx.values[key]), (v) => {
      ctx.change({ [key]: v })
      refresh()
    })
    const refresh = () => {
      try {
        preview.textContent = namePreview(id, input.value, example)
        preview.className = ''
        input.removeAttribute('aria-invalid')
      } catch {
        preview.textContent = '检查变量，名称不能为空'
        preview.className = 'cf-alert'
        input.setAttribute('aria-invalid', 'true')
      }
    }
    refresh()
    previews.push(refresh)
    const button = restore(ctx, [key])
    button.setAttribute('aria-label', label + '恢复继承')
    rows.append(
      box('cf-name', box('', el('h3', '', label), note(ctx.sources[key] || '')), input, preview, button),
    )
  }
  const sample = box('cf-triple')
  for (const [k, label] of [
    ['version', '版本号'],
    ['title', '需求名称'],
    ['stage', '阶段名称'],
  ]) {
    sample.append(
      field(
        label,
        textField('示例' + label, example[k], (v) => {
          example[k] = v
          for (const refresh of previews) refresh()
        }),
      ),
    )
  }
  return box(
    'cf-stack',
    head(
      '会话与工作区命名',
      restore(
        ctx,
        Object.keys(nameLabels).map((k) => 'name.' + k),
      ),
    ),
    box(
      'cf-card cf-stack-sm',
      el('h3', '', '预览示例'),
      sample,
      note('变量可用 {version}、{title}、{stage}、{id}。示例仅在此预览，不会重命名已有会话。'),
    ),
    rows,
  )
}

// 切换智能体或模型时，同时清除可能已失效的下级选项。
export function modelChange(prefix: string, key: 'agent' | 'model' | 'effort', value: string): Args {
  const patch: Args = { [prefix + key]: value }
  if (key === 'agent') patch[prefix + 'model'] = ''
  if (key !== 'effort') patch[prefix + 'effort'] = ''
  return patch
}

const botKeys = [
  'name.bot',
  'bot.purpose',
  'bot.handoff',
  'bot.dedupe',
  'bot.reuse',
  'bot.autoCreate',
  'bot.createRequirements',
  'bot.notifyManagers',
]
const stageKeys = ['label', 'prompt', 'skills', 'keep', 'reuse']
const labelOfEffort: RecordMap = {
  off: '关闭',
  minimal: '最低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '最高',
}

function models(ctx: FormContext, prefix: string, fields: Args) {
  const root = box('cf-stack-sm')
  const defaultAgent =
    ctx.catalog.find((c) => c.isDefault) || (ctx.catalog.length === 1 ? ctx.catalog[0] : undefined)
  const choices = (key: 'agent' | 'model' | 'effort', label: string, options: string[]) => {
    const v = String(fields[prefix + key] || '')
    const items = Array.from(new Set(['', ...options, v]))
    const labels = Object.fromEntries(
      items.map((id) => [
        id,
        !id
          ? '跟随默认'
          : key === 'effort' && Object.hasOwn(labelOfEffort, id)
            ? labelOfEffort[id] + ' · ' + id
            : id,
      ]),
    )
    const input = select(label, v, labels, (next) => {
      const patch = modelChange(prefix, key, next)
      // 与首次向导一致。选中具体模型时同时固定它所属的智能体。
      if (key === 'model' && next && !fields[prefix + 'agent'] && defaultAgent)
        patch[prefix + 'agent'] = defaultAgent.agent
      Object.assign(fields, patch)
      ctx.change(patch)
      paint()
    })
    input.disabled = items.length === 1 || (key === 'effort' && !fields[prefix + 'model'])
    return field(label, input, ctx.sources[prefix + key])
  }
  function paint() {
    const agent = fields[prefix + 'agent']
    const model = String(fields[prefix + 'model'] || '')
    const selected = agent ? ctx.catalog.find((c) => c.agent === agent) : defaultAgent
    const levels =
      model && selected?.modelEfforts && Object.hasOwn(selected.modelEfforts, model)
        ? selected.modelEfforts[model]
        : selected?.efforts || []
    root.replaceChildren(
      box(
        'cf-triple',
        choices(
          'agent',
          '智能体',
          ctx.catalog.map((c) => c.agent),
        ),
        choices('model', '模型', selected?.models || []),
        choices('effort', '推理强度', model ? levels : []),
      ),
    )
    if (!ctx.catalog.length) root.append(note('点击「查询模型」读取本机目录。查询可能短暂启动发现会话。'))
    else if (!selected || selected.unavailable)
      root.append(note('请选择可用的智能体或刷新目录。原设置保持不变。'))
    else if (model && !selected.models.includes(model))
      root.append(note('原模型未出现在目录中。请核对本机权限或选择其他模型。'))
    else if (!model) root.append(note('选择具体模型后，可调整它支持的推理强度。'))
  }
  paint()
  return root
}

function roles(ctx: FormContext, ui: UI) {
  const stages = ctx.values.stages as Stage[]
  const fields: Args = { ...ctx.values }
  for (const s of stages) for (const [k, val] of Object.entries(s)) fields['role.' + s.id + '.' + k] = val
  const list = box('cf-choice-list')
  const detail = box('cf-card cf-stack')
  function paint() {
    const stage = stages.find((s) => 'role.' + s.id === ui.role)
    const prefix = stage ? 'role.' + stage.id + '.' : 'bot.'
    const name = stage ? String(fields[prefix + 'label']) : '初始化管家'
    function entry(id: string, title: string) {
      return choose(title, ui.role === id, () => {
        ui.role = id
        paint()
      })
    }
    if (!stage) ui.role = 'bot'
    list.replaceChildren(
      entry('bot', '迭代管家与总管'),
      ...stages.map((s) => entry('role.' + s.id, String(fields['role.' + s.id + '.label']) || s.id)),
    )
    const update = (key: string, v: unknown) => {
      fields[key] = v
      ctx.change({ [key]: v })
    }
    const input = (key: string, label: string, area = false) =>
      field(
        label,
        textField(
          label,
          String(fields[key]),
          (v) => {
            update(key, v)
            if (stage && key === prefix + 'label') {
              const active = list.querySelector('button[aria-pressed=true]')
              if (active) active.textContent = v || stage.id
              title.textContent = v || stage.id
            }
          },
          area,
        ),
        ctx.sources[key],
      )
    const title = el('h3', '', name || stage?.id || '')
    const keys = stage ? stageKeys.map((k) => prefix + k) : [...botKeys]
    keys.push(...['agent', 'model', 'effort'].map((k) => prefix + k))
    detail.replaceChildren(
      box(
        'cf-between',
        title,
        stage && ctx.inheritStage
          ? action('恢复整阶段继承', () => ctx.inheritStage!(stage.id), 'cf-link')
          : restore(ctx, keys),
      ),
      note(
        stage
          ? '本阶段的新任务采用下列设置。运行中的任务保留原配置。'
          : '管理会话共用以下模型。已绑定 Bot 的权限与系统指令不会被改写。',
      ),
      models(ctx, prefix, fields),
    )
    if (stage) {
      detail.append(
        input(prefix + 'label', '角色名称'),
        input(prefix + 'prompt', '角色职责', true),
        field(
          '技能（以逗号分隔）',
          textField('技能', (fields[prefix + 'skills'] as string[]).join(', '), (v) =>
            update(
              prefix + 'skills',
              Array.from(
                new Set(
                  v
                    .split(/[,，]/)
                    .map((x) => x.trim())
                    .filter(Boolean),
                ),
              ),
            ),
          ),
          ctx.sources[prefix + 'skills'],
        ),
        check('完成后保留会话', !!fields[prefix + 'keep'], (v) => update(prefix + 'keep', v)),
        check('后续工作复用原会话', !!fields[prefix + 'reuse'], (v) => update(prefix + 'reuse', v)),
      )
    } else {
      const choice = (key: string, label: string, opts: string[]) =>
        field(
          label,
          select(label, String(fields[key]), Object.fromEntries(opts.map((x) => [x, x])), (v) =>
            update(key, v),
          ),
          ctx.sources[key],
        )
      detail.append(
        input('name.bot', '管家名称'),
        input('bot.purpose', '管家职责', true),
        input('bot.handoff', '交接说明'),
        box(
          'cf-grid',
          choice('bot.dedupe', '查重规则', ['稳定 ID 和真实路径', '仅稳定 ID']),
          choice('bot.reuse', '复用策略', ['优先复用', '仅复用']),
        ),
      )
      for (const [key, label] of [
        ['bot.autoCreate', '初始化确认后允许创建总管'],
        ['bot.createRequirements', '为实际分工建立需求总管'],
        ['bot.notifyManagers', '资料变更时通知已绑定总管'],
      ]) {
        detail.append(check(label, !!fields[key], (v) => update(key, v)))
      }
    }
  }
  paint()
  return box(
    'cf-stack',
    head('智能体与角色', action('查询模型', ctx.discover)),
    box('cf-split', list, detail),
  )
}

// 修改文案或调整顺序时保留原字段标识，支持历史报告重新渲染。
type Field = Template['fields'][number]
export function addField(template: Template, label: string, key: string): Template {
  const title = label.trim()
  if (!title) throw Error('请填写字段名称')
  const id = key.trim() || title
  if (template.fields.some((f) => f.key === id)) throw Error('字段标识重复，请使用其他标识')
  const result = { ...template, fields: [...template.fields, { key: id, label: title, required: false }] }
  validateTemplate(result)
  return result
}
export function moveField(template: Template, index: number, op: 'up' | 'down' | 'delete'): Template {
  const items = [...template.fields]
  const target = index + (op === 'up' ? -1 : 1)
  if (!items[index] || (op === 'delete' ? items.length === 1 : !items[target])) return template
  const [row] = items.splice(index, 1)
  if (op !== 'delete') items.splice(target, 0, row)
  return { ...template, fields: items }
}

const samples: RecordMap = {
  goal: '搜索后快速定位商品',
  scope: '列表、分页和筛选',
  criteria: '筛选时重置到第一页',
  next: '补充分页测试',
  risk: '筛选后列表为空',
  level: '中',
  trigger: '切换分类后仍使用原页码',
  impact: '商品列表',
  evidence: '示例验收记录',
  mitigation: '重置页码',
  verification: '在第 3 页切换分类',
  owner: '示例成员',
  stage: '需求分析',
  execution: '分析完成',
  result: '待验收',
  iteration: 'R12',
  ticket: '商品搜索',
  progress: '已完成 2 个阶段',
  changes: '补充筛选条件',
}
function previewReport(panel: HTMLElement, template: Template, facts: RecordMap) {
  panel.replaceChildren(el('h3', '', '实时预览'), note('仅使用示例内容，不会保存到报告。'))
  try {
    const { title, rows, format } = reportView(template, facts)
    panel.append(el('h2', '', title))
    if (!rows.length) panel.append(note('填写示例或勾选必填后预览。'))
    else if (format === 'table') {
      const table = el('table', '', el('thead', '', el('tr', '', el('th', '', '字段'), el('th', '', '内容'))))
      const body = el('tbody', '')
      for (const r of rows) body.append(el('tr', '', el('td', '', r.label), el('td', '', r.value)))
      table.append(body)
      panel.append(table)
    } else for (const r of rows) panel.append(el('p', '', el('strong', '', r.label + '　'), r.value))
    panel.append(
      el(
        'details',
        '',
        el('summary', '', '查看 Markdown 原文'),
        el('pre', 'cf-code', render(template, facts)),
      ),
    )
  } catch (e) {
    panel.append(el('p', 'cf-alert', stringError(e)))
  }
}

function templatesForm(ctx: FormContext, ui: UI) {
  // 示例仅用于本页预览，不能写入报告或配置草稿。
  const drafts = new Map<ReportName, Template>()
  const examples = new Map<ReportName, RecordMap>()
  const tabs = box('cf-tabs')
  const tools = box('cf-stack-sm')
  const rows = box('cf-card cf-fields')
  const preview = box('cf-card cf-preview cf-stack-sm')
  const add = box('cf-card cf-stack-sm')
  function paint() {
    const kind = ui.report
    const key = 'report.' + kind
    const facts = examples.get(kind) || { ...samples }
    examples.set(kind, facts)
    let template = drafts.get(kind) || structuredClone(ctx.values[key] as Template)
    function update(t: Template, redraw = false) {
      template = t
      drafts.set(kind, t)
      ctx.change({ [key]: t })
      previewReport(preview, t, facts)
      if (redraw) paintRows()
    }
    function patch(index: number, fields: Partial<Field>) {
      const items = template.fields.map((f, i) => (i === index ? { ...f, ...fields } : f))
      update({ ...template, fields: items })
    }
    function paintRows() {
      rows.replaceChildren()
      template.fields.forEach((f, index) => {
        const btn = (op: 'up' | 'down' | 'delete', symbol: string, title: string, disabled: boolean) => {
          const b = action(symbol, () => update(moveField(template, index, op), true), 'cf-small')
          b.disabled = disabled
          b.title = title
          b.setAttribute('aria-label', title + ' ' + f.key)
          return b
        }
        const input = textField('字段名称 ' + f.key, f.label, (v) => patch(index, { label: v }))
        input.maxLength = 128
        const sample = textField(
          '示例内容 ' + f.key,
          Object.hasOwn(facts, f.key) ? facts[f.key] : '',
          (v) => {
            facts[f.key] = v
            previewReport(preview, template, facts)
          },
        )
        sample.placeholder = '示例内容'
        const lock = check('必填', f.required, (v) => patch(index, { required: v }))
        lock.querySelector('input')!.setAttribute('aria-label', '必填 ' + f.key)
        rows.append(
          box(
            'cf-template-row',
            box('cf-stack-xs', input, el('small', 'cf-code', f.key)),
            box('cf-stack-xs', sample, lock),
            box(
              'cf-stack-xs',
              box(
                'cf-row',
                btn('up', '↑', '上移字段', !index),
                btn('down', '↓', '下移字段', index === template.fields.length - 1),
              ),
              btn('delete', '删除', '删除字段', template.fields.length === 1),
            ),
          ),
        )
      })
    }
    tabs.replaceChildren(
      ...(Object.keys(reportLabels) as ReportName[]).map((id) =>
        choose(reportLabels[id], kind === id, () => {
          ui.report = id
          paint()
        }),
      ),
    )
    const title = textField('报告标题', template.style, (v) => update({ ...template, style: v }))
    title.maxLength = 128
    tools.replaceChildren(
      box('cf-between', note('配置来源 · ' + (ctx.sources[key] || '内置默认')), restore(ctx, [key])),
      box(
        'cf-grid',
        field('报告标题', title),
        field(
          '展示格式',
          select('展示格式', template.format, { markdown: 'Markdown', table: '表格' }, (v) =>
            update({ ...template, format: v === 'table' ? 'table' : 'markdown' }),
          ),
        ),
      ),
    )
    const label = textField('新字段名称', '', () => {})
    const code = textField('新字段标识', '', () => {})
    label.maxLength = code.maxLength = 128
    code.placeholder = '默认使用名称'
    const validation = note('名称可以修改，标识用于匹配原有事实。')
    add.replaceChildren(
      box('cf-grid', field('新字段名称', label), field('标识（可选）', code)),
      box(
        'cf-between',
        validation,
        action('添加字段', () => {
          try {
            update(addField(template, label.value, code.value), true)
            label.value = code.value = ''
            validation.className = 'cf-mute'
            validation.textContent = '字段已添加到草稿'
            rows.lastElementChild?.querySelector('input')?.focus()
          } catch (e) {
            validation.className = 'cf-alert'
            validation.textContent = stringError(e)
          }
        }),
      ),
    )
    paintRows()
    previewReport(preview, template, facts)
  }
  paint()
  return box(
    'cf-stack',
    head('输出模板', tabs),
    box('cf-editgrid', box('cf-stack-sm', tools, add, rows), preview),
  )
}

// 预设字段和校验和由 Core 复核。只上传解析结果，不传递文件路径和句柄。
export function parsePreset(contents: string): unknown {
  let data: unknown
  try {
    data = JSON.parse(contents.replace(/^\uFEFF/, ''))
  } catch {
    throw Error('无法解析文件，请选择 SprintKit 导出的 JSON 预设')
  }
  safe(data)
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('无效的预设文件')
  const record = data as Args
  const fields = record.schema === 1 ? record.preferences : record.schema === 2 ? record.fields : null
  if (!fields || typeof fields !== 'object' || Array.isArray(fields) || !Object.keys(fields).length)
    throw Error('预设版本或配置内容不匹配')
  return data
}
const presetLabels: RecordMap = {
  Standard: '通用项目，按需求范围选择阶段。',
  Lightweight: '小需求和缺陷修复，保留分析、实现与验收。',
  Fullstack: '跨端协作，前后端实现均需接口契约。',
  'Fullstack + Matt': '结合 Matt 的规格、拆票、实现与评审技能。',
}

export function canRemovePreset(saved: Record<string, Args>, name: string) {
  return Object.hasOwn(saved, name) && !Object.hasOwn(presets, name)
}
function library(ctx: FormContext) {
  const file = el('input', '')
  file.type = 'file'
  file.accept = '.json,application/json'
  file.setAttribute('aria-label', '导入预设文件')
  file.onchange = async () => {
    const selected = file.files?.[0]
    file.value = ''
    if (!selected) return
    try {
      if (selected.size > 512 * 1024) throw Error('预设文件过大，请选择 512 KB 以内的文件')
      const bundle = parsePreset(await selected.text())
      if (file.isConnected) ctx.transfer('import', bundle)
    } catch (e) {
      if (file.isConnected) ctx.fail(stringError(e))
    }
  }
  const tools = box(
    'cf-row',
    el('label', 'cf-upload', '导入预设', file),
    action('导出当前配置', () => ctx.transfer('export')),
  )
  function cards(items: Record<string, Args>, builtin: boolean) {
    return box(
      'cf-grid',
      ...Object.entries(items).map(([name, values]) => {
        const stages = Array.isArray(values.stages) ? (values.stages as Stage[]).filter((s) => s.enabled) : []
        const controls = box(
          'cf-row',
          action('预览应用', () => ctx.preset(name), 'cf-small'),
        )
        if (!builtin && ctx.removePreset && canRemovePreset(ctx.saved, name)) {
          const remove = action(
            '删除预设',
            () => {
              if (remove.isConnected && canRemovePreset(ctx.saved, name)) ctx.removePreset?.(name)
            },
            'cf-small cf-delete-preset',
          )
          remove.setAttribute('aria-label', '删除预设「' + name + '」')
          remove.insertAdjacentHTML('afterbegin', svg('trash', 15))
          controls.append(remove)
        }
        const card = box(
          'cf-card cf-stack-sm',
          box('cf-between', el('h3', '', name), controls),
          note(builtin ? presetLabels[name] : '个人保存 · ' + Object.keys(values).length + ' 项配置'),
        )
        if (stages.length) {
          const steps = box('cf-steps')
          for (const s of stages) steps.append(el('span', 'cf-step', s.label))
          card.append(steps)
        }
        return card
      }),
    )
  }
  return box(
    'cf-stack',
    head('内置预设', tools),
    note('导出时先检查敏感内容并预览处理结果。导入时选择本机预设文件，核对作用范围与变更后确认。'),
    cards(presets, true),
    head('我的预设', action('另存当前配置', ctx.saveAs)),
    Object.keys(ctx.saved).length
      ? cards(ctx.saved, false)
      : box('cf-card', note('还没有个人预设。另存当前配置，其他项目也可以复用。')),
  )
}

export function renderForms(root: HTMLElement, tab: Tab, ctx: FormContext): void {
  const ui = selections.get(root) || { role: 'bot', report: 'boundary' as const }
  selections.set(root, ui)
  const content = { agents: roles, names: naming, templates: templatesForm, presets: library }[tab](ctx, ui)
  root.replaceChildren(el('style', '', formStyle), box('cf-root', content))
}
