import { Report } from './report-ui.tsx'
import {
  read,
  Stack,
  Text,
  Heading,
  List,
  ListItem,
  Separator,
  type OrcaNode,
  Row,
  Badge,
  Collapsible,
  Select,
  CodeView,
  files,
  Input,
  Switch,
  Checkbox,
  Button,
  Box,
} from 'orca'
import { render } from './reports.ts'
import { projectBot } from './setup.ts'
import { startWizard } from './wizard-ui.tsx'
import {
  stage,
  resetStage,
  stageLabels,
  names,
  nameLabels,
  formatName,
  presets,
  reportLabels,
  type Stage,
} from './settings.ts'
import {
  button,
  icon,
  clip,
  entry,
  jump,
  layer,
  here,
  request,
  field,
  value,
  words,
  select,
  toggle,
  put,
  results,
} from './ui.tsx'
import type { Catalog, RecordMap, Template } from './domain.ts'
import type { Workspace } from './projects.ts'
import type { SharedIntent } from './state.ts'

function CatalogView() {
  const entries = read(results).discover as Catalog[] | undefined
  return (
    <Stack>
      {button('发现 Agent 与模型', () => request('discover'))}
      {entries?.map((e) => (
        <Collapsible key={e.agent} title={e.agent + (e.isDefault ? ' · 默认' : '')} description={e.note}>
          <Stack>
            <Text>{e.models.join('、') || '继承宿主配置'}</Text>
            <Text muted>{e.efforts.join('、')}</Text>
          </Stack>
        </Collapsible>
      ))}
      {entries?.length === 0 && <Text tone="warning">未发现 Agent，请在目标主机安装并授权。</Text>}
    </Stack>
  )
}
const botFields: RecordMap = {
  'name.bot': '管家名称',
  'bot.purpose': '职责',
  'bot.agent': 'Agent',
  'bot.model': '模型',
  'bot.effort': '强度',
  'bot.dedupe': '查重规则',
  'bot.handoff': '交接说明',
  'bot.reuse': '复用策略',
  'bot.autoCreate': '允许在初始化确认后创建总管',
  'bot.createRequirements': '为导入的实际需求建立总管',
  'bot.notifyManagers': '资料变更时交接给已绑定总管',
}
export function Roles() {
  const { s, p, i, t } = here(),
    { control, values, save, sources } = layer()
  const bot = projectBot(s, p)
  return (
    <Stack gap="md">
      <Text weight="semibold">管理会话</Text>
      <List label="会话角色">
        <ListItem
          icon="bot"
          title={String(values['name.bot'])}
          description={'初始化与交接 · ' + (bot?.status || '未绑定')}
          onPress={() => put('botOpen', value('botOpen') === 'yes' ? '' : 'yes')}
        />
        <ListItem
          icon="calendar"
          title="迭代总管"
          description="版本进度与跨需求协调"
          onPress={() => jump('迭代管理')}
        />
        <ListItem
          icon="layers"
          title="需求总管"
          description="独立验收目标与阶段派工"
          onPress={() => jump('工作台')}
        />
        <ListItem
          icon="branch"
          title="执行角色"
          description="查看流程与阶段模型"
          onPress={() => jump('工作流编排')}
        />
      </List>
      <Separator />
      {control}
      <Collapsible
        title="初始化管家"
        open={value('botOpen') === 'yes'}
        onChange={(open) => put('botOpen', open ? 'yes' : '')}
      >
        <CatalogView />
        <Stack>
          {Object.entries(botFields).map(([k, l]) => {
            const label = l + ' · ' + sources[k]
            if (typeof values[k] === 'boolean') return toggle(k, label, values[k])
            if (k === 'bot.dedupe')
              return select(
                k,
                label,
                { '稳定 ID 和真实路径': '稳定 ID 和真实路径', '仅稳定 ID': '仅稳定 ID' },
                String(values[k]),
              )
            if (k === 'bot.reuse')
              return select(k, label, { 优先复用: '优先复用', 仅复用: '仅复用' }, String(values[k]))
            return field(k, label, String(values[k]))
          })}
          <Row wrap>
            {button(
              '保存管家设置',
              () =>
                save(
                  Object.fromEntries(
                    Object.keys(botFields).map((k) => [
                      k,
                      typeof values[k] === 'boolean'
                        ? value(k, String(values[k])) === 'true'
                        : value(k, String(values[k])),
                    ]),
                  ),
                ),
              true,
            )}
            {button('恢复继承', () => save(Object.fromEntries(Object.keys(botFields).map((k) => [k, null]))))}
          </Row>
        </Stack>
      </Collapsible>
      <Collapsible
        title={'本机 Bot · ' + (bot?.status || '未绑定')}
        description={bot?.id || '请按项目核对本机 Bot 的用途和 ID'}
      >
        <Stack>
          {button('查找管家或申请新建', startWizard)}
          <Text muted>先核对本机 ID。原生创建需由本人在 Bot 聊天中确认。</Text>
        </Stack>
      </Collapsible>
      <Collapsible title="会话与工作区命名" description="先保存模板，再选择是否应用到历史聊天">
        <Stack>
          {i && (
            <Stack>
              {toggle('renameWorkers', '包含可核对的执行聊天')}
              {button('预览本迭代历史改名', () =>
                request('renameHistory', { iteration: i.id, workers: value('renameWorkers') === 'true' }),
              )}
              {t &&
                button('只改当前需求的聊天', () =>
                  request('renameHistory', { ticket: t.id, workers: value('renameWorkers') === 'true' }),
                )}
            </Stack>
          )}
          {Object.keys(names).map((k) => {
            const key = 'name.' + k,
              text = value(key, String(values[key]))
            let preview = ''
            try {
              preview = formatName(text, { title: '搜索', version: 'R12', stage: '风险分析', id: 'S01' })
            } catch {
              preview = '请检查变量'
            }
            return (
              <Stack key={k} gap="xs">
                {field(key, nameLabels[k] + ' · ' + sources[key], String(values[key]))}
                <Text muted>预览 · {preview}</Text>
                <Row wrap>
                  {button('应用', () => save({ [key]: text }))}
                  {button('恢复继承', () => save({ [key]: null }))}
                </Row>
              </Stack>
            )
          })}
        </Stack>
      </Collapsible>
    </Stack>
  )
}
function dependencyGraph(stages: Stage[], editor: OrcaNode) {
  const remaining = new Set(stages.filter((s) => s.enabled).map((s) => s.id))
  const tiers: Stage[][] = []
  while (remaining.size) {
    const ready = stages.filter((s) => remaining.has(s.id) && s.deps.every((id) => !remaining.has(id)))
    if (!ready.length) break
    tiers.push(ready)
    ready.forEach((s) => remaining.delete(s.id))
  }
  if (stages.some((s) => !s.enabled)) tiers.push(stages.filter((s) => !s.enabled))
  return (
    <Stack gap="sm">
      {tiers.map((tier, index) => {
        const parallel = tier.length > 1 && tier[0].enabled
        const join = tier.some((x) => x.deps.length > 1)
        const expanded = tier.some((x) => x.id === value('stage'))
        return (
          <Stack gap="xs" key={tier[0].id}>
            {(parallel || join || !tier[0].enabled) && (
              <Row wrap gap="sm">
                <Badge tone={tier[0].enabled ? 'accent' : 'neutral'}>
                  {!tier[0].enabled ? '已停用' : parallel ? '并行' : '汇合'}
                </Badge>
                <Text muted size="xs">
                  {!tier[0].enabled
                    ? '不参与调度'
                    : parallel
                      ? '契约确认且范围互斥时可并行'
                      : '前置全部完成后汇合'}
                </Text>
              </Row>
            )}
            <List label={'第 ' + (index + 1) + ' 组阶段'}>
              {tier.map((x) => (
                <ListItem
                  key={'stage-' + x.id}
                  title={String(index + 1).padStart(2, '0') + '　' + clip(x.label, 25)}
                  icon={
                    !x.enabled
                      ? 'pause'
                      : parallel
                        ? 'branch'
                        : join
                          ? 'layers'
                          : x.write
                            ? 'edit'
                            : 'file-text'
                  }
                  current={value('stage') === x.id}
                  onPress={() => put('stage', value('stage') === x.id ? '' : x.id)}
                  description={
                    join
                      ? '等待 ' + x.deps.map((id) => stages.find((row) => row.id === id)?.label).join('、')
                      : [x.write ? '写入' : '只读', x.auto ? '自动' : '手动', x.model || '继承模型'].join(
                          '  ·  ',
                        )
                  }
                />
              ))}
            </List>
            {expanded && editor}
          </Stack>
        )
      })}
    </Stack>
  )
}
export function Workflow() {
  const { control, level, scope, values, sources, save } = layer(),
    { s, p, i, t } = here()
  const local =
    level === 'personal'
      ? s.personal
      : level === 'project'
        ? p?.config
        : level === 'iteration'
          ? i?.config
          : t
            ? s.management[t.id].config
            : undefined
  const stages = values.stages as Stage[]
  const current = stages.find((x) => x.id === value('stage')) || stages[0]
  const prefix = level + current.id + '.'
  const row = { ...current }
  const catalog = read(results).discover as Catalog[] | undefined
  const agent = value(prefix + 'agent', current.agent)
  const selected = agent ? catalog?.find((c) => c.agent === agent) : catalog?.find((c) => c.isDefault)
  const model = value(prefix + 'model', current.model)
  const fields = Object.entries(stageLabels).map(([k, base]) => {
    const label = base + ' · ' + sources['role.' + current.id + '.' + k]
    const v = k === 'independent' ? current.independent !== false : current[k as keyof Stage]
    const initial = Array.isArray(v) ? v.join(',') : String(v)
    const name = prefix + k,
      raw = value(name, initial)
    Object.assign(row, {
      [k]: Array.isArray(v)
        ? words(raw)
        : typeof v === 'boolean'
          ? raw === 'true'
          : k === 'retry'
            ? Number(raw)
            : raw,
    })
    if (k === 'deps')
      return (
        <Collapsible
          title={label}
          description={row.deps.map((id) => stages.find((s) => s.id === id)?.label).join('、') || '无需等待'}
        >
          <Stack>
            {stages
              .filter((s) => s !== current)
              .map((s) => (
                <Checkbox
                  key={s.id}
                  label={s.label}
                  checked={row.deps.includes(s.id)}
                  onChange={(on) =>
                    put(name, (on ? [...row.deps, s.id] : row.deps.filter((id) => id !== s.id)).join(','))
                  }
                />
              ))}
          </Stack>
        </Collapsible>
      )
    if (typeof v === 'boolean') return toggle(name, label, v)
    if (k === 'side')
      return select(name, label, { all: '全部', frontend: '前端', backend: '后端', both: '双端' }, initial)
    if (['agent', 'model', 'effort'].includes(k) && catalog?.length) {
      const choices =
        k === 'agent'
          ? catalog.map((c) => c.agent)
          : k === 'model'
            ? selected?.models
            : (selected?.modelEfforts?.[model] ?? selected?.efforts)
      if (choices?.length)
        return (
          <Select
            label={label}
            value={raw || '-'}
            options={[
              { value: '-', label: '继承宿主设置' },
              ...choices.slice(0, 499).map((id) => ({ value: id, label: id })),
            ]}
            onChange={(v) => {
              put(name, v === '-' ? '' : v)
              if (k === 'agent') put(prefix + 'model', '')
              if (k !== 'effort') put(prefix + 'effort', '')
            }}
          />
        )
    }
    return field(
      name,
      label + (Array.isArray(v) ? '（逗号分隔）' : ''),
      initial,
      ['agent', 'model', 'effort'].includes(k) ? '留空继承宿主' : '',
      k === 'prompt',
    )
  })
  const index = stages.indexOf(current)
  function move(by: number) {
    const changed = [...stages]
    changed.splice(index, 1)
    changed.splice(index + by, 0, current)
    return save({ stageOrder: changed.map((row) => row.id) })
  }
  const input = (key: string) => fields[Object.keys(stageLabels).indexOf(key)]
  const editor = (
    <Box background="muted" padding="sm" radius="sm" gap="sm">
      <Row wrap justify="between">
        <Text weight="semibold">{clip(current.label, 18)}</Text>
        <Row gap="xs">
          {icon('collapse', '上移阶段', () => move(-1), index === 0)}
          {icon('next', '下移阶段', () => move(1), index === stages.length - 1)}
          {icon('remove', '移除阶段', () => save({ stages: stages.filter((x) => x !== current) }))}
        </Row>
      </Row>
      {input('enabled')}
      {input('label')}
      {input('model')}
      {input('effort')}
      <Collapsible title="智能体与职责">
        <Stack>
          <CatalogView />
          {input('agent')}
          {input('prompt')}
          {input('skills')}
        </Stack>
      </Collapsible>
      <Collapsible title="范围与写入">
        <Stack>
          {input('side')}
          {input('write')}
          {input('paths')}
        </Stack>
      </Collapsible>
      {input('deps')}
      <Collapsible title="条件、输出与重试">
        <Stack>
          {['inputs', 'start', 'complete', 'output', 'retry'].map(input)}
          <Text muted>“需手动确认”阻止自动启动。“需登记证据”要求后续阶段等待证据。</Text>
        </Stack>
      </Collapsible>
      <Collapsible title="自动化与会话">
        <Stack>
          {input('auto')}
          {input('independent')}
          {input('keep')}
          {input('reuse')}
        </Stack>
      </Collapsible>
      <Row wrap>
        {button(
          '保存阶段',
          () =>
            save(
              Object.fromEntries(
                Object.entries(row)
                  .filter(([key, v]) => JSON.stringify(current[key as keyof Stage]) !== JSON.stringify(v))
                  .map(([key, v]) => ['role.' + current.id + '.' + key, v]),
              ),
            ),
          true,
        )}
        {button('恢复本角色覆盖', () => save(resetStage(local ?? {}, current.id)))}
        {button('恢复阶段列表继承', () => save({ stages: null }))}
      </Row>
    </Box>
  )
  return (
    <Stack gap="sm">
      <Row justify="between" wrap>
        <Text weight="semibold">执行流程　{stages.filter((s) => s.enabled).length} 阶段</Text>
        <Badge>{values.workflow === 'auto' ? '自动识别' : String(values.workflow)}</Badge>
      </Row>
      {dependencyGraph(stages, editor)}
      <Separator />
      {control}
      <Collapsible title="新增阶段">
        <Stack>
          {field('newId', '英文标识')}
          {field('newName', '阶段名')}
          {button('添加阶段', () => save({ stages: [...stages, stage(value('newId'), value('newName'))] }))}
        </Stack>
      </Collapsible>

      <Collapsible
        title="流程与模板"
        description={String(values.workflow) === 'auto' ? '自动识别' : String(values.workflow)}
      >
        <Stack>
          {select(
            'workflow',
            '识别方式 · ' + sources.workflow,
            {
              auto: '自动识别',
              Standard: 'SprintKit 标准',
              Matt: 'Matt',
              Superpowers: 'Superpowers',
              custom: '自定义映射',
            },
            String(values.workflow),
          )}
          <Row wrap>
            {button('保存方式', () => save({ workflow: value('workflow', String(values.workflow)) }))}
            {button('恢复方式', () => save({ workflow: null }))}
          </Row>
          {select(
            'preset',
            '选择模板',
            Object.fromEntries([...Object.keys(presets), ...Object.keys(s.saved)].map((k) => [k, k])),
            'Standard',
          )}
          {button('预览模板', () =>
            request('config', { ...scope, level, preset: value('preset', 'Standard') }),
          )}
          {field('copy', '另存为模板')}
          {button('复制当前配置', () =>
            request('savePreset', { ...scope, name: value('copy'), fields: values }),
          )}
        </Stack>
      </Collapsible>

      <Text muted size="xs">
        可在工作台「配置中心 → 工作流编排 → 列表」拖动调整阶段顺序。
      </Text>
    </Stack>
  )
}
function editFields(key: string, items: Template['fields'], facts: RecordMap) {
  const selected = items.find((x) => x.key === value(key + '.selected')) ?? items[0]
  const index = items.indexOf(selected)
  const store = (fields: Template['fields']) => put(key + '.fields', JSON.stringify(fields, null, 2))
  const update = (change: Partial<Template['fields'][number]>) =>
    store(items.map((x) => (x === selected ? { ...x, ...change } : x)))
  function move(by: number) {
    const next = [...items]
    next.splice(index, 1)
    next.splice(index + by, 0, selected)
    put(key + '.selected', selected.key)
    store(next)
  }
  return (
    <Stack gap="sm">
      <Stack gap="xs">
        {items.map((item, n) => (
          <Stack key={item.key} gap="xs">
            <Row justify="between" wrap gap="xs">
              <Button
                key={'field-' + item.key}
                variant="ghost"
                size="sm"
                icon={value(key + '.selected') === item.key ? 'collapse' : 'expand'}
                onPress={() => put(key + '.selected', value(key + '.selected') === item.key ? '' : item.key)}
              >
                {String(n + 1).padStart(2, '0')}　{clip(item.label || '待命名', 18)}
              </Button>
              <Text size="xs" muted>
                {item.required ? '必填' : '可选'}
              </Text>
            </Row>
            {item === selected && value(key + '.selected') === item.key && (
              <Box background="muted" padding="sm" radius="sm" gap="sm">
                <Row wrap>
                  {button('上移字段', () => move(-1), false, index === 0)}
                  {button('下移字段', () => move(1), false, index === items.length - 1)}
                  {button(
                    '移除字段',
                    () => store(items.filter((x) => x !== selected)),
                    false,
                    items.length <= 1,
                  )}
                </Row>
                <Input label="字段名称" value={selected.label} onChange={(label) => update({ label })} />
                <Switch
                  label="设为必填"
                  checked={selected.required}
                  onChange={(required) => update({ required })}
                />
                <Input
                  label="字段内容"
                  value={facts[selected.key] || ''}
                  placeholder="输入事实查看效果"
                  onChange={(v) =>
                    put(key + '.facts', JSON.stringify({ ...facts, [selected.key]: v }, null, 2))
                  }
                />
              </Box>
            )}
          </Stack>
        ))}
      </Stack>
      <Collapsible title="新增字段">
        <Stack>
          {field(key + '.newKey', '事实标识', '', '例如 ownerTeam')}
          {field(key + '.newLabel', '新增字段名称')}
          {button('添加字段', () => {
            const id = value(key + '.newKey').trim(),
              name = value(key + '.newLabel').trim()
            if (!name || !id || items.some((x) => x.key === id)) throw Error('请填写字段名称和唯一的事实标识')
            store([...items, { key: id, label: name, required: false }])
            put(key + '.selected', id)
          })}
        </Stack>
      </Collapsible>
    </Stack>
  )
}
export function Reports() {
  const { control, values, sources, save } = layer(),
    { s, i } = here()
  const kind = value('template', 'risk'),
    key = 'report.' + kind
  const template = values[key] as Template
  const text = value(key + '.fields', JSON.stringify(template.fields, null, 2))
  const changed = {
    style: value(key + '.style', template.style),
    format: value(key + '.format', template.format),
  } as Template
  const facts = value(key + '.facts', '{}')
  let output = '',
    valid = false,
    controls = null
  try {
    changed.fields = JSON.parse(text)
    const input = JSON.parse(facts)
    if (
      Array.isArray(changed.fields) &&
      changed.fields.length &&
      changed.fields.length <= 100 &&
      changed.fields.every(
        (x) =>
          x && typeof x.label === 'string' && typeof x.key === 'string' && typeof x.required === 'boolean',
      ) &&
      input &&
      typeof input === 'object' &&
      Object.values(input).every((x) => typeof x === 'string')
    )
      controls = editFields(key, changed.fields, input)
    output = render(changed, input)
    valid = true
  } catch (e) {
    output = (e as Error).message
  }
  return (
    <Stack gap="md">
      <List label="输出模板">
        {Object.entries(reportLabels).map(([id, label]) => (
          <ListItem
            key={'report-' + id}
            icon="file-text"
            title={label}
            current={kind === id}
            onPress={() => put('template', id)}
          >
            <Text muted size="xs">
              {(values['report.' + id] as Template).fields.length} 项
            </Text>
          </ListItem>
        ))}
      </List>
      <Separator />
      <Row wrap justify="between">
        <Heading level={2}>{clip(template.style, 22)}</Heading>
        <Badge>{sources[key]}</Badge>
      </Row>
      {controls || <Text tone="warning">请在高级选项修正字段或重置草稿</Text>}
      <Collapsible title="标题与展示格式">
        <Stack>
          {field(key + '.style', '标题风格', template.style)}
          {select(key + '.format', '展示格式', { markdown: 'Markdown', table: '表格' }, template.format)}
        </Stack>
      </Collapsible>
      {control}
      <Collapsible title="高级选项 · JSON">
        <Stack>
          {field(key + '.fields', '字段定义', JSON.stringify(template.fields, null, 2), '', true)}
          {field(key + '.facts', '报告事实', '{}', '', true)}
          {button('重置草稿', () => {
            put(key + '.fields', JSON.stringify(template.fields, null, 2))
            put(key + '.facts', '{}')
          })}
        </Stack>
      </Collapsible>
      <Row wrap>
        {button('应用模板', () => save({ [key]: changed }), true, !valid)}
        {button('恢复继承', () => save({ [key]: null }))}
        {i &&
          button(
            '保存报告事实',
            () => request('record', { iteration: i.id, kind, facts: JSON.parse(facts) }),
            false,
            !valid,
          )}
      </Row>
      <Collapsible title="实时预览" defaultOpen>
        {valid ? (
          <Report template={changed} facts={JSON.parse(facts)} />
        ) : (
          <Text tone="danger">{output}</Text>
        )}
      </Collapsible>
      {s.reports.some((r) => r.iteration === i?.id && r.kind === kind) && (
        <Text weight="medium">历史报告</Text>
      )}
      {s.reports
        .filter((r) => r.iteration === i?.id && r.kind === kind)
        .slice(-8)
        .reverse()
        .map((r) => (
          <Collapsible title={r.at}>
            <Report template={template} facts={r.facts} />
          </Collapsible>
        ))}
    </Stack>
  )
}
export function Preferences() {
  const { s } = here(),
    { control, values, save, sources, scope, level } = layer()
  const bundle = read(results).export as { omitted?: string[] } | undefined
  const otherVersions = (intent: SharedIntent) =>
    ((read(results).versions as Workspace[] | undefined) || []).filter(
      (w) => w.projectId === intent.repoId && w.path === intent.root && !intent.before.includes(w.id),
    )
  return (
    <Stack gap="md">
      <Text weight="semibold">自动化</Text>
      <Collapsible
        title="进度与提醒"
        description={[
          values.notifications ? '重要提醒已开启' : '重要提醒已关闭',
          values.daily ? '每日汇总' : '',
          values.weekly ? '周报草稿' : '',
        ]
          .filter(Boolean)
          .join(' · ')}
      >
        <Stack>
          {toggle('notify', '重要阻塞与决策提醒', !!values.notifications)}
          {toggle('daily', '每日汇总', !!values.daily)}
          {toggle('weekly', '每周五草稿', !!values.weekly)}
          {toggle('external', '外部连接器同步', !!values.external)}
          {field('hour', '本地整点（0 至 23）', String(values.hour))}
          {button(
            '保存提醒',
            () =>
              save({
                notifications: value('notify', String(values.notifications)) === 'true',
                daily: value('daily', String(values.daily)) === 'true',
                weekly: value('weekly', String(values.weekly)) === 'true',
                external: value('external', String(values.external)) === 'true',
                hour: Number(value('hour', String(values.hour))),
              }),
            true,
          )}
          <Text muted>仅在插件启用期间运行。关闭后停止新增草稿。</Text>
        </Stack>
      </Collapsible>
      <Separator />
      <Text weight="semibold">配置</Text>
      {control}
      <Collapsible title="逐字段查看来源与恢复">
        <Stack>
          {Object.keys(values).map((k) => (
            <Stack key={k} gap="xs">
              <Text>
                {k} · {sources[k]}
              </Text>
              <CodeView code={JSON.stringify(values[k]).slice(0, 15000)} wrap />
              {button('恢复 ' + k, () => save({ [k]: null }))}
            </Stack>
          ))}
        </Stack>
      </Collapsible>
      <Collapsible title="跨项目迁移" description="导入与导出可移植预设">
        <Stack>
          {button('生成可移植预设', () => request('export', { ...scope, level, sanitize: true }))}
          {!!bundle && (
            <Stack>
              <Text muted>
                {bundle.omitted?.length
                  ? '已移除或替换以下敏感内容，请核对后分享。' + bundle.omitted.join('、')
                  : '分享前请核对自定义提示词和路径。'}
              </Text>
              <CodeView code={JSON.stringify(bundle, null, 2).slice(0, 15000)} wrap />
              {button('另存 JSON', () =>
                files.saveAs({
                  suggestedName: 'sprintkit.json',
                  mimeType: 'application/json',
                  data: JSON.stringify(bundle, null, 2),
                }),
              )}
            </Stack>
          )}
          {field('bundle', '导入预设 JSON', '', '请勿粘贴私密标识和凭证', true)}
          {button('预览导入', () =>
            request('config', { ...scope, level, bundle: JSON.parse(value('bundle')) }),
          )}
        </Stack>
      </Collapsible>
      <Separator />
      <Text weight="semibold">本机</Text>
      <Collapsible
        title="本机集成与恢复"
        description={s.bridge ? 'MCP 已启用' : 'MCP 已关闭'}
        defaultOpen={read(entry) === 'recovery' || !!s.pending.length}
      >
        <Stack>
          <Text>MCP · {s.bridge ? '本机桥接已开启，客户端需单独核实' : '已关闭'}</Text>
          <Text muted>
            插件自动登记服务。到「配置中心 → 偏好设置 → 本机 MCP」核对注册、桥接和客户端状态。
          </Text>
          {button(s.bridge ? '关闭 MCP' : '开启本机 MCP', () => request('bridge', { enabled: !s.bridge }))}
          {s.bridge && s.current && (
            <Stack>
              <Text muted>需启用外部同步。仅将核对后的版本汇总交由已授权 MCP 客户端提取并写回回执。</Text>
              {field('destination', '已授权的外部目标标识')}
              {button('预览同步内容', () =>
                request('queue', { iteration: s.current, destination: value('destination') }),
              )}
              {s.outbox
                .filter((x) => x.iteration === s.current)
                .slice(-8)
                .map((x) => (
                  <Text key={x.id}>
                    {x.destination} · {x.receipt || '等待连接器回执'}
                  </Text>
                ))}
            </Stack>
          )}
          <Row wrap>
            {button('创建备份', () => request('backup'))}
            {button('恢复备份', () => request('restore'))}
            {button('回退上一修订', () => request('restore', { key: 'previous' }))}
          </Row>
          {s.pending.map((item) => (
            <Collapsible key={item.key} title={item.action} description={item.detail}>
              <Stack>
                {field(item.key, '已核对的宿主结果和依据')}
                {item.key.startsWith('share/') &&
                  field('delivery.' + item.key, '原消息请求 ID（核实成功后免重送）')}
                {item.runOnly && (
                  <Text>原 Run · {item.job?.receipt.run}。仅在核实没有任务后解除占位，保留原编号。</Text>
                )}
                {item.job &&
                  !item.runOnly &&
                  !item.viaManager &&
                  field('original.' + item.key, '原始 Dispatch ID')}
                {item.viaManager && (
                  <Text>请切回原迭代，点击「核对总管回执」。未取得回复或投递超时不代表未派发。</Text>
                )}
                {item.order && toggle('cancel.' + item.key, '明确撤销尚未领取的授权')}
                {item.job && toggle('absent.' + item.key, '已核实宿主未发出此任务')}
                {item.delivery && !item.requestId && toggle('absent.' + item.key, '已独立核实交接未投递')}
                {item.shared && (
                  <Stack>
                    <Text>
                      原版本 {item.shared.version} · {item.shared.name} · {item.shared.repoId}
                    </Text>
                    {item.shared.requestId && !item.shared.receiptId && !item.shared.invalid && (
                      <Text>原请求 {item.shared.requestId}，可在初始化中仅回放原请求。</Text>
                    )}
                    {item.shared.invalid && (
                      <Text tone="warning">原始回执不可信，请独立核对完整 ID、目录与创建记录。</Text>
                    )}
                    {field('ws.' + item.key, '核实后的工作区完整 ID', item.shared.receiptId || '')}
                    {!item.shared.receiptId && toggle('absent.' + item.key, '已独立核实宿主从未创建此版本')}
                    {value('absent.' + item.key) === 'true' && (
                      <Stack>
                        {button('列出其他新增版本', () =>
                          request('versions', {
                            project: s.iterations.find((i) => i.id === item.shared!.iteration)!.project,
                          }),
                        )}
                        {otherVersions(item.shared).map((w) => (
                          <Stack key={w.id}>
                            <Text>{w.id}</Text>
                            {toggle('other.' + item.key + w.id, '已核实「' + w.name + '」由其他请求创建')}
                          </Stack>
                        ))}
                      </Stack>
                    )}
                  </Stack>
                )}
                {button('登记核对结果', () =>
                  request('recover', {
                    key: item.key,
                    verified: true,
                    reason: value(item.key),
                    ...(value('delivery.' + item.key) ? { deliveryId: value('delivery.' + item.key) } : {}),
                    dispatch: value('original.' + item.key),
                    ...(item.shared && value('ws.' + item.key, item.shared.receiptId || '')
                      ? { workspace: value('ws.' + item.key, item.shared.receiptId || '') }
                      : {}),
                    ...(item.order ? { cancel: value('cancel.' + item.key) === 'true' } : {}),
                    absent: value('absent.' + item.key) === 'true',
                    ...(item.shared && value('absent.' + item.key) === 'true'
                      ? {
                          otherWorkspaces: otherVersions(item.shared)
                            .filter((w) => value('other.' + item.key + w.id) === 'true')
                            .map((w) => w.id),
                        }
                      : {}),
                  }),
                )}
              </Stack>
            </Collapsible>
          ))}
        </Stack>
      </Collapsible>
      <Collapsible title="最近活动">
        {s.events
          .slice(-20)
          .reverse()
          .map((x) => (
            <Text>
              {x.at} · {x.detail}
            </Text>
          ))}
      </Collapsible>
    </Stack>
  )
}
