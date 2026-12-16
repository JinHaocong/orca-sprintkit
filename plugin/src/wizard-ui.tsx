import {
  atom,
  read,
  set,
  update,
  plugin,
  Stack,
  Row,
  Heading,
  Button,
  Progress,
  Text,
  Input,
  Select,
  Checkbox,
  Switch,
  Callout,
  Textarea,
  Spinner,
  Box,
  type PanelContext,
} from 'orca'
import { snapshot, loading, request, jump, ticket, draft, fail, button } from './ui.tsx'
import { Wizard, steps, headings } from './wizard.ts'
import { controls, type Control } from './wizard-content.ts'
import { progress } from './setup.ts'

export const wizard = atom<Wizard | null>(null)
const render = atom(0)
const draw = () => update(render, (n) => n + 1)
export function watchWizard(ctx: PanelContext) {
  ctx.subscriptions.push(plugin.on('changed', ({ revision }) => read(wizard)?.stale(revision)))
}

export async function startWizard() {
  if (read(wizard) || read(loading)) return
  if (Object.keys(read(draft)).length) return fail(Error('请先保存当前表单，或刷新放弃输入后重开向导。'))
  const w = new Wizard(
    {
      request: (cmd) => plugin.request('sprintkit', cmd, { timeoutMs: 120000 }),
      draw,
      leave: async (enter) => {
        set(wizard, null)
        set(ticket, '')
        if (enter) jump('迭代管理')
        await request('read')
      },
    },
    read(snapshot),
  )
  set(wizard, w)
  await w.run('start')
}

export function Invitation({ settings }: { settings: boolean }) {
  const s = read(snapshot)
  const p = s.projects.find((row) => row.id === s.selected)
  const { entry } = progress(s, p)
  if (settings) return button('打开首次使用向导', startWizard)
  if (!entry || read(loading)) return null
  if (p)
    return (
      <Row justify="between" wrap>
        <Text muted size="sm">
          初始化管家与项目规则
        </Text>
        {button(entry, startWizard)}
      </Row>
    )
  return (
    <Box border radius="md" padding="md" gap="sm">
      <Heading level={2}>欢迎使用 SprintKit</Heading>
      <Text muted>选一个项目，用迭代管家在对话开版，或直接登记版本使用看板。</Text>
      {button(entry, startWizard, true)}
    </Box>
  )
}

function control(w: Wizard, c: Control, key: string) {
  const change = (v: string) => {
    if ('key' in c) w.change(c.key, v)
    draw()
  }
  switch (c.kind) {
    case 'action':
      return (
        <Button
          key={key}
          disabled={w.busy || c.disabled}
          tone={c.primary ? 'accent' : 'neutral'}
          variant={c.primary ? 'solid' : 'outline'}
          onPress={() => w.run(c.key, c.value)}
        >
          {c.label}
        </Button>
      )
    case 'input':
      return (
        <Input
          key={key}
          label={c.label}
          value={c.value}
          placeholder={c.hint}
          disabled={w.busy}
          onChange={change}
        />
      )
    case 'bridge':
      return (
        <Switch
          key={key}
          label={c.label}
          checked={c.enabled}
          disabled={w.busy}
          onChange={(enabled) => w.run('bridge', enabled ? 'on' : 'off')}
        />
      )
    case 'check':
      return (
        <Checkbox
          key={key}
          label={c.label}
          checked={c.value === 'yes'}
          disabled={w.busy}
          onChange={(v) => change(v ? 'yes' : '')}
        />
      )
    case 'select':
      return (
        <Select
          key={key}
          label={c.label}
          value={c.value || '-'}
          options={c.options!.map(([value, label]) => ({ value: value || '-', label }))}
          disabled={w.busy}
          onChange={(v) => change(v === '-' ? '' : v)}
        />
      )
    case 'copy':
      return <Textarea key={key} label="交接文案 · 全选复制" rows={7} value={c.label} onChange={draw} />
    case 'warning':
      return (
        <Text key={key} tone="warning">
          {c.label}
        </Text>
      )
    case 'title':
      return (
        <Text key={key} weight="semibold">
          {c.label}
        </Text>
      )
    case 'summary':
      return (
        <Box key={key} padding="sm" radius="md" background="muted" gap="xs">
          {c.label.split('\n').map((line, j) => (
            <Text key={String(j)}>{line}</Text>
          ))}
        </Box>
      )
    case 'text':
      return (
        <Text key={key} muted>
          {c.label}
        </Text>
      )
  }
}
export function SetupPanel() {
  read(render)
  const w = read(wizard)!
  return (
    <Stack gap="md">
      <Row justify="between" wrap>
        <Text muted>SprintKit · 首次使用</Text>
        <Button variant="ghost" size="sm" disabled={w.busy} onPress={() => w.run('close')}>
          稍后再说
        </Button>
      </Row>
      <Progress label={steps.join(' · ')} value={Math.min(100, 20 * (w.step + 1))} />
      <Heading level={2}>{w.pending ? '核对本次变更' : headings[w.step]}</Heading>
      {w.busy && <Spinner label="正在核对" />}
      {!!w.error && (
        <Callout title="操作未完成" tone="warning">
          <Text>{w.error}</Text>
        </Callout>
      )}
      {controls(w).map((c, n) => control(w, c, 'step-' + w.step + '-' + ('key' in c ? c.key + '-' : '') + n))}
    </Stack>
  )
}
