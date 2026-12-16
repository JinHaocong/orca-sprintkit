import type { Args, Catalog, RecordMap, Roster } from './domain.ts'
import type { Inventory, Workspace } from './projects.ts'
import { context, type Command, type Answer, type Snapshot } from './state.ts'
import { ensure } from './settings.ts'
import { progress, projectBot } from './setup.ts'

export interface WizardHost {
  request: (cmd: Command) => Promise<Answer>
  draw: () => void
  leave: (enter: boolean) => void | Promise<void>
}
export const steps = ['模型', '项目', '管家', '规则', '确认']
export const headings = [
  '选择智能体',
  '准备迭代入口',
  '核对初始化管家',
  '调整项目规则',
  '确认本次设置',
  '迭代已就绪',
]
type Agent = { agent: string; isDefault: boolean }
type ConversationStatus = {
  state: 'needs-bot' | 'needs-skills' | 'needs-mcp' | 'ready' | 'blocked'
  bot?: { id: string; name: string }
  skillsReady: boolean
  bridgeEnabled: boolean
  bridgeReady: boolean
  registered: boolean | null
  message: string
}

/** 两个面板共用状态机。草稿留在当前面板，只有经预览确认的检查点写入 Core。 */
export class Wizard {
  host: WizardHost
  s: Snapshot
  step = 0
  form: RecordMap = {}
  edits: RecordMap = {}
  agents?: Agent[]
  catalog?: Catalog
  inventory?: Inventory
  workspaces?: Workspace[]
  roster?: Roster
  dialogue = false
  dialogueStatus?: ConversationStatus
  busy = false
  conflict = false
  error = ''
  pending?: { command: Command; text: string }
  constructor(host: WizardHost, s: Snapshot, project = s.selected, iteration = s.current) {
    this.host = host
    this.s = s
    this.choose(project, iteration)
  }
  get p() {
    return this.s.projects.find((x) => x.id === this.form.project)
  }
  get i() {
    return this.s.iterations.find((x) => x.id === this.form.iteration && x.project === this.p?.id)
  }
  get target() {
    return { ...(this.p ? { project: this.p.id } : {}), ...(this.i ? { iteration: this.i.id } : {}) }
  }
  get botTarget() {
    return this.dialogue ? { project: this.p?.id } : this.target
  }
  get offerMatches() {
    const offer = this.p?.setup?.offer
    return !!offer && offer.iteration === (this.botTarget.iteration || '')
  }
  get selectedBot() {
    return this.roster?.bots.find((row) => row.local && row.id === this.form.selected)
  }
  get values() {
    const base = context(this.s, this.p ? { project: this.p.id } : { personalOnly: true }).values
    return { ...base, ...this.edits } as RecordMap
  }
  get selectedAgent() {
    return (
      this.values['bot.agent'] ||
      this.agents?.find((a) => a.isDefault)?.agent ||
      (this.agents?.length === 1 ? this.agents[0].agent : '') ||
      ''
    )
  }
  choose(project: string, iteration = '', carry = false) {
    const before = this.p?.id
    this.form = { project, method: project ? 'connected' : 'host', iteration }
    if (!this.i) this.form.iteration = this.s.iterations.find((i) => i.project === this.p?.id)?.id || ''
    if (!carry && before !== project) {
      this.edits = {}
      this.catalog = undefined
    }
    this.roster = undefined
    this.workspaces = undefined
    this.dialogueStatus = undefined
  }
  resetBot() {
    delete this.form.selected
    delete this.form.verified
    delete this.form.cancelled
    delete this.form.newBot
  }
  change(k: string, v: string) {
    if (this.busy || this.pending) return
    this.error = ''
    if (k === 'project') this.choose(v)
    else if (k === 'method') {
      const p = this.p
      this.choose(v === 'connected' ? this.s.selected : '', v === 'connected' ? this.s.current : '', !p)
      this.form.method = v
    } else if (k.startsWith('bot.') || k.startsWith('name.') || k === 'workflow') {
      if (k === 'bot.model' && v && this.catalog && !this.values['bot.agent'])
        this.edits['bot.agent'] = this.catalog.agent
      this.edits[k] = v
      if (k === 'bot.agent') {
        this.catalog = undefined
        this.edits['bot.model'] = ''
      }
      if (k === 'bot.agent' || k === 'bot.model') this.edits['bot.effort'] = ''
    } else {
      this.form[k] = v
      if (k === 'iteration') {
        delete this.form.workspace
        this.resetBot()
      }
      if (k === 'host') delete this.form.path
    }
  }
  stale(revision: number) {
    if (!this.busy && revision > this.s.revision) {
      this.pending = undefined
      this.conflict = true
      this.host.draw()
    }
  }
  async read<T>(op: string, args: Args = {}) {
    const ans = await this.host.request({ op, args })
    if (ans.error) throw Error(ans.error)
    if (ans.state.revision !== this.s.revision) {
      this.conflict = true
      throw Error('其他入口已更新，请重新核对。')
    }
    return ans.data as T
  }
  async refreshBots() {
    this.resetBot()
    delete this.form.page
    this.roster = undefined
    this.roster = await this.read<Roster>('roster')
  }
  async refreshDialogue() {
    ensure(this.p, '请先接入本机项目')
    this.dialogueStatus = undefined
    this.dialogueStatus = await this.read<ConversationStatus>('conversationStatus', { project: this.p.id })
  }
  async loadProjects() {
    this.inventory = undefined
    this.inventory = await this.read<Inventory>('inventory')
  }
  async preview(op: string, args: Args) {
    const command = { op, args, revision: this.s.revision }
    const answer = await this.host.request(command)
    if (answer.state.revision !== this.s.revision) this.conflict = true
    if (answer.error) throw Error(answer.error)
    ensure(answer.confirm && answer.preview, '预览失效，请重新核对')
    this.pending = { command: { ...command, confirm: answer.confirm }, text: answer.preview }
  }
  async confirm() {
    const cmd = this.pending?.command
    if (!cmd) return
    this.pending = undefined
    const ans = await this.host.request(cmd)
    if (ans.error) {
      if (ans.state.revision !== this.s.revision) this.conflict = true
      throw Error(ans.error)
    }
    this.s = ans.state
    // MCP 是本机全局设置，确认后停在当前步骤，保留项目与管家的草稿。
    if (cmd.op === 'bridge') return
    if (cmd.op === 'project') {
      this.choose(this.s.selected, this.s.current, true)
      return
    }
    if (cmd.op === 'offer' || cmd.args?.action === 'cancelOffer') {
      await this.refreshBots()
      return
    }
    if (cmd.op === 'enableConversation') {
      this.edits = {}
      this.resetBot()
      return this.refreshDialogue()
    }
    if (cmd.args?.action === 'skip') return this.host.leave(false)
    if (cmd.args?.action === 'entry') {
      this.choose(this.s.selected, this.s.current, true)
      this.step = 2
      await this.refreshBots()
      return
    }
    this.step = 5
  }
  async run(action: string, value = '') {
    if (this.busy) return
    this.busy = true
    this.error = ''
    this.host.draw()
    try {
      await this.act(action, value)
    } catch (error) {
      if (this.step === 4 && !this.pending) this.step = 3
      this.error = error instanceof Error ? error.message : '操作未完成，请重试'
    } finally {
      this.busy = false
      this.host.draw()
    }
  }
  private async act(action: string, value: string): Promise<void> {
    const { form: f, p, i, target } = this
    const setup = (action: string, args: Args = {}) => this.preview('setup', { ...target, action, ...args })
    if (action === 'close') {
      this.pending = undefined
      return this.host.leave(false)
    }
    if (action === 'reload') {
      const ans = await this.host.request({ op: 'read' })
      if (ans.error) throw Error(ans.error)
      this.s = ans.state
      const selected = ans.state.projects.find((project) => project.id === p?.id)
      this.choose(
        selected?.id || this.s.selected,
        i?.id || this.s.current,
      )
      this.conflict = false
      this.edits = {}
      this.catalog = undefined
      this.inventory = undefined
      return this.act(this.dialogue && this.p ? 'dialogue' : 'start', '')
    }
    if (this.conflict) return
    if (action === 'confirm') return this.confirm()
    if (action === 'cancel') {
      this.pending = undefined
      if (this.step === 4) this.step = 3
      return
    }
    if (this.pending) return
    switch (action) {
      case 'bridge': {
        ensure(
          (this.step === 0 || this.step === 5) && (value === 'on' || value === 'off'),
          '请核对本机 MCP 开关',
        )
        const enabled = value === 'on'
        if (this.s.bridge !== enabled) return this.preview('bridge', { enabled })
        return
      }
      case 'bridgeOptions':
        f.bridgeOptions = f.bridgeOptions ? '' : 'yes'
        return
      case 'more':
        f.more = f.more ? '' : 'yes'
        return
      case 'start': {
        const state = progress(this.s, p, i)
        this.dialogue = state.offer?.iteration === ''
        if (this.offerMatches && state.offer) {
          const values = this.values
          const changed = Object.entries(state.offer.baseline ?? {}).some(
            ([key, value]) => values[key] !== value,
          )
          if (changed) this.error = '项目配置已变化，保留最近设置。请核对申请时的模型与职责。'
          else this.edits = { ...state.offer.fields }
          this.step = 2
          if (this.dialogue) await this.refreshDialogue()
          return this.refreshBots()
        }
        this.step = 0
        return this.act('agents', '')
      }
      case 'agents':
        this.agents = undefined
        this.catalog = undefined
        this.agents = await this.read<Agent[]>('agents')
        return
      case 'models': {
        this.catalog = undefined
        const agent = this.selectedAgent
        ensure(agent, '请先选定已安装的 Agent')
        const rows = await this.read<Catalog[]>('discover', { agent })
        ensure(rows.length === 1 && rows[0].agent === agent, '该 Agent 已不可用，请刷新检测')
        this.catalog = rows[0]
        return
      }
      case 'back':
        if (this.step === 2) {
          this.dialogue = false
          this.dialogueStatus = undefined
        }
        this.step = Math.max(0, this.step - 1)
        if (this.step === 2) return this.refreshBots()
        if (!this.step && !this.agents) return this.act('agents', '')
        return
      case 'project':
        this.step = 1
        if (f.method === 'host') return this.loadProjects()
        return
      case 'inventory':
        return this.loadProjects()
      case 'connect': {
        const host = f.method === 'host'
        const row = this.inventory?.projects.find((r) => r.id === f.host && r.hostId === 'local')
        ensure(!host || (row && !this.inventory?.truncated), '请先明确选择完整清单中的本机项目')
        return this.preview('project', {
          path: host ? row!.path : f.path || '',
          name: f.name || (host ? row!.name : ''),
          create: f.method === 'create',
          ...(host ? { orcaProject: row!.id } : {}),
          ...(f.preset ? { preset: f.preset } : {}),
        })
      }
      case 'versions': {
        ensure(p, '请先接入本机项目')
        this.workspaces = undefined
        delete f.workspace
        await this.loadProjects()
        ensure(!this.inventory?.truncated, '项目清单不完整，请刷新后重试')
        const inv = this.inventory!
        const matches = inv.workspaces.filter(
          (w) =>
            w.path === p.root &&
            (!w.hostId || w.hostId === 'local') &&
            (!p.orcaProject || !w.projectId || p.orcaProject === w.projectId),
        )
        const shared = inv.projects.some(
          (r) => r.path === p.root && r.hostId === 'local' && r.kind === 'folder',
        )
          ? await this.read<Workspace[]>('versions', { project: p.id })
          : []
        this.workspaces = Array.from(new Map([...matches, ...shared].map((w) => [w.id, w])).values())
        return
      }
      case 'entry':
        this.dialogue = false
        if (i && !f.workspace && i.id === this.s.current && i.project === this.s.selected) {
          this.step = 2
          return this.refreshBots()
        }
        return setup('entry', {
          version: i?.version || f.version || '',
          ...(f.workspace ? { workspace: f.workspace } : {}),
        })
      case 'dialogue':
        ensure(p?.enabled && p.host === 'local', '请先接入本机项目')
        this.dialogue = !p.setup?.offer?.iteration
        this.step = 2
        await this.refreshBots()
        if (this.dialogue) await this.refreshDialogue()
        return
      case 'dialogueStatus':
        return this.refreshDialogue()
      case 'openDialogue':
        ensure(p && this.dialogueStatus?.state === 'ready', '请先完成对话配置')
        await this.read('openConversation', { project: p.id })
        return
      case 'enableDialogue': {
        ensure(this.dialogue && this.step === 2 && p, '请先选择项目和本机管家')
        const chosen = this.selectedBot
        const existing = projectBot(this.s, p)
        ensure(chosen || (!f.selected && existing?.id), '请先选择本机管家')
        return this.preview('enableConversation', {
          project: p.id,
          ...(Object.keys(this.edits).length ? { fields: this.edits } : {}),
          ...(chosen
            ? {
                id: chosen.id,
                proof: chosen.proof,
                verified: true,
                ...(existing?.id && existing.id !== chosen.id ? { replaced: existing.id } : {}),
              }
            : {}),
        })
      }
      case 'bots':
        await this.refreshBots()
        if (this.dialogue) await this.refreshDialogue()
        return
      case 'previousBots':
        f.page = String(Math.max(0, parseInt(f.page || '0', 10) - 1))
        return
      case 'nextBots':
        f.page = String(parseInt(f.page || '0', 10) + 1)
        return
      case 'pick':
        this.resetBot()
        f.selected = value
        return
      case 'new':
        this.resetBot()
        f.newBot = 'yes'
        return
      case 'offer':
        return this.preview('offer', { ...this.botTarget, fields: this.edits })
      case 'cancelOffer':
        return this.preview('setup', {
          ...this.botTarget,
          action: 'cancelOffer',
          verified: f.cancelled === 'yes',
        })
      case 'later':
        this.resetBot()
        this.step = 3
        return
      case 'use':
        ensure(f.selected && f.verified === 'yes', '请核对完整 ID 和适用项目')
        this.step = 3
        return
      case 'finish': {
        const existing = projectBot(this.s, p)
        const chosen = this.selectedBot
        ensure(!f.selected || (chosen && f.verified === 'yes'), '请重新选择并核对本机管家')
        this.step = 4
        try {
          return await setup('finish', {
            fields: this.edits,
            ...(chosen
              ? {
                  id: chosen.id,
                  proof: chosen.proof,
                  verified: true,
                  ...(existing?.id && existing.id !== chosen.id ? { replaced: existing.id } : {}),
                }
              : {}),
          })
        } catch (e) {
          this.step = 3
          throw e
        }
      }
      case 'skip':
        return this.preview('setup', {
          action: 'skip',
          ...(p ? { project: p.id } : this.s.selected ? { project: this.s.selected } : {}),
        })
      case 'enter':
        return this.host.leave(true)
    }
  }
}
