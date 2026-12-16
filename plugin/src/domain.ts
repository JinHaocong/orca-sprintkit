export type Scope = 'frontend' | 'backend' | 'fullstack' | 'light' | 'bug'
export type Result = 'Mock' | '真实联调' | '失败' | '部分通过' | '阻塞' | '未测' | '不适用' | '已验收'
export type AcceptanceCoverage = 'frontend' | 'backend' | 'fullstack'
export type RecordMap = Record<string, string>
export type Args = Record<string, unknown>
export interface ReferenceLink {
  id: string
  kind: string
  name: string
  url: string
  revision: number
  read: boolean
}
export interface Evidence {
  id: string
  expected: string
  actual: string
  evidence: string
  versions: RecordMap
  baseline: string
  environment: string
  owner: string
  result: Result
  review: boolean
  coverage?: AcceptanceCoverage
}
export interface Ticket {
  /** 对应当前已明确确认的版本或链接修订。 */
  confirmedContract?: string
  /** 通过验收后新增、影响尚未判定的业务资料。 */
  pendingMaterials?: string[]
  removedLinks?: string[]
  links?: ReferenceLink[]
  members?: string[]
  work?: { externalId: string; title: string; owner: string; scope: Scope; description?: string }[]
  id: string
  iteration: string
  source: string
  externalId: string
  aliases: string[]
  owner: string
  title: string
  scope: Scope
  inputs: RecordMap
  criteria: Evidence[]
  delivery: RecordMap
  blocks: Record<string, number>
  changes: string[]
  history: Evidence[]
  routes: { to: 'implement' | 'verify'; reason: string; criterion: string; done: boolean }[]
}
export interface Ledger {
  tickets: Ticket[]
  seen: string[]
}
export type ReportName = 'boundary' | 'risk' | 'stage' | 'ticket' | 'iteration'
export interface Template {
  fields: { key: string; label: string; required: boolean }[]
  style: string
  format: 'markdown' | 'table'
}
export interface Detection {
  path: string
  name: string
  branch: string
  dirty: string[]
  kind: string
  manifests: string[]
  commands: RecordMap
  workflow: string
  status: string
  reasons: string[]
  missing: string[]
  records: string[]
  skills: string[]
}
export interface Probe {
  workflow?: string
  required?: string[]
  skills?: string[]
  mapping?: RecordMap
  tracker?: string
  rules?: string
}
export type CLI = (args: string[], cwd?: string) => Promise<any>
export interface AgentChoice {
  agent?: string
  model?: string
  effort?: string
}
export interface Start extends AgentChoice {
  workspace: string
  cwd: string
  manager: string
  run?: string
  title: string
  spec: string
  keep: boolean
}
export interface Receipt {
  retained?: boolean
  run: string
  task: string
  dispatch: string
  session: string
  state: string
}
export interface Catalog {
  unavailable?: boolean
  agent: string
  isDefault: boolean
  models: string[]
  efforts: string[]
  modelEfforts?: Record<string, string[]>
  note: string
}

export interface BotCandidate {
  id: string
  name: string
  purpose: string
  host: string
  local: boolean
  paused: boolean
  proof: string
}
export interface Roster {
  bots: BotCandidate[]
  caller: string
  unreachable: string[]
}
