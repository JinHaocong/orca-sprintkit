import type { Command } from './state.ts'
import { ensure, plain, safe, str } from './settings.ts'

const inputs: Record<string, string> = {
  directories: 'path',
  skillDirectory: 'path',
  installedSkills: '',
  manifest: 'path',
  importManifest: 'path digest selected',
  batch: 'projects fields',
  authorizeRoles: 'enabled end reopen',
  initialize:
    'version mode workspace dedicated links tasks file createManagers createRequirements bindings replay delegate steward',
  conversation: 'command orcaProject version workspace session links tasks tickets bindings stage state source evidence',
  calibrateStage: 'stage state source evidence',
  releaseChecklist: 'tickets branch build environment evidence outstanding receipt',
  versions: '',
  material: 'id',
  references: 'items handoff eventId',
  renameHistory: 'workers',
  boardPath: 'path auto',
  period: 'start end',
  question: 'question',
  read: '',
  inspectScope: '',
  inventory: '',
  scan: 'path',
  detect: 'path',
  onboarding: '',
  conversationStatus: '',
  openConversation: '',
  enableConversation: 'id proof verified replaced fields',
  setup: 'action fields id proof version workspace replaced verified',
  agents: '',
  roster: '',
  discover: 'agent',
  effective: '',
  bots: '',
  show: 'session',
  export: 'sanitize',
  confirmContract: 'version',
  reviewImpact: 'id affected',
  report: 'facts kind strict display',
  project: 'name path create workspace orcaProject preset parent',
  edit: 'fields',
  legacy: 'path',
  select: '',
  bind: 'workspace',
  register: '',
  refresh: '',
  trust: 'value',
  iteration: 'version',
  rename: 'version',
  manager: 'session',
  bot: 'id bind proof replaced verified',
  offer: 'fields',
  targets: 'targets provider',
  config: 'fields preset bundle',
  savePreset: 'fields name',
  deletePreset: 'name',
  import: 'source owner pages snapshot eventId version handoff',
  file: 'path handoff',
  scope: 'scope eventId handoff',
  link: 'key value eventId handoff',
  block: 'reason resolved eventId',
  accept: 'id owner expected actual evidence versions result baseline environment eventId coverage',
  release: 'key value eventId',
  open: 'job',
  manualStage: 'stage evidence',
  dispatch: 'stage follow data environment note criterion route viaManager',
  collect: 'stage',
  check: 'job result dispatch',
  record: 'kind facts',
  backup: '',
  restore: 'key',
  bridge: 'enabled',
  recover: 'key verified reason dispatch absent cancel workspace otherWorkspaces deliveryId',
  automate: 'enabled',
  queue: 'destination',
  outbox: '',
  ack: 'id receipt',
  readWorker: 'job',
  renameWorkspace: '',
  proposeBot: '',
  children: 'path paths',
}
const bools = [
  'sanitize',
  'affected',
  'viaManager',
  'delegate',
  'steward',
  'replay',
  'enabled',
  'create',
  'strict',
  'display',
  'bind',
  'follow',
  'verified',
  'absent',
  'cancel',
  'snapshot',
  'resolved',
  'dedicated',
  'createManagers',
  'createRequirements',
  'handoff',
  'workers',
]
const scopes = ['project', 'iteration', 'ticket', 'once', 'level']
/** 面板和本机客户端使用相同参数边界。禁止空 ID 悄悄落到当前选中项。 */
export function validateCommand(cmd: Command) {
  plain(cmd)
  safe(cmd)
  ensure(
    Object.keys(cmd).every((k) => ['op', 'args', 'revision', 'confirm'].includes(k)),
    '请求含未知参数',
  )
  const { op, args = {}, revision, confirm } = cmd
  ensure(typeof op === 'string' && Object.hasOwn(inputs, op), '未知操作')
  ensure(revision === undefined || (Number.isSafeInteger(revision) && revision >= 0), '修订号无效')
  if (confirm !== undefined) str(confirm, '确认标识')
  plain(args)
  if (op === 'setup') {
    const specific: Record<string, string[]> = {
      skip: ['project'],
      entry: ['project', 'iteration', 'workspace', 'version'],
      cancelOffer: ['project', 'iteration', 'verified'],
      finish: ['project', 'iteration', 'id', 'proof', 'fields', 'replaced', 'verified'],
    }
    ensure(
      typeof args.action === 'string' &&
        Object.hasOwn(specific, args.action) &&
        Object.keys(args).every((k) => k === 'action' || specific[args.action as string].includes(k)),
      '引导步骤或参数无效',
    )
  }
  ensure(JSON.stringify(cmd).length <= 512 * 1024, '请求过大，请拆分数据')
  const fields = new Set([...scopes, ...inputs[op].split(' ').filter(Boolean)])
  for (const [key, v] of Object.entries(args)) {
    ensure(fields.has(key), '未知参数 ' + key)
    if (bools.includes(key)) ensure(typeof v === 'boolean', key + ' 应为布尔值')
    if (
      [
        'project',
        'iteration',
        'ticket',
        'job',
        'id',
        'eventId',
        'workspace',
        'stage',
        'orcaProject',
        'criterion',
      ].includes(key)
    )
      ensure(str(v, key) === v, key + ' 不允许首尾空白')
    if (key === 'level')
      ensure(['personal', 'project', 'iteration', 'ticket'].includes(String(v)), '应用范围无效')
    if (key === 'once') plain(v)
  }
  if (op === 'config') {
    ensure(
      ['fields', 'bundle', 'preset'].filter((k) => Object.hasOwn(args, k)).length === 1,
      '请提供一种配置来源',
    )
    if (Object.hasOwn(args, 'fields')) plain(args.fields)
  }
  if (op === 'restore')
    ensure(args.key === undefined || args.key === 'previous' || args.key === 'backup', '恢复来源无效')
}
