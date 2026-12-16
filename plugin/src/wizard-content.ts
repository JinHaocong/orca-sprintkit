import type { Wizard } from './wizard.ts'
import { setupLabels, botReason, projectBot, progress } from './setup.ts'
import { presets } from './settings.ts'

type Option = [string, string]
export type Control =
  | { kind: 'text' | 'warning' | 'title' | 'copy' | 'summary'; label: string }
  | { kind: 'bridge'; label: string; enabled: boolean }
  | {
      kind: 'input' | 'check' | 'select'
      key: string
      label: string
      value: string
      options?: Option[]
      hint?: string
    }
  | { kind: 'action'; key: string; label: string; value: string; primary: boolean; disabled: boolean }

const text = (label: string): Control => ({ kind: 'text', label })
const title = (label: string): Control => ({ kind: 'title', label })
const warn = (label: string): Control => ({ kind: 'warning', label })
const summary = (label: string): Control => ({ kind: 'summary', label })
const input = (key: string, label: string, value = '', hint = ''): Control => ({
  kind: 'input',
  key,
  label,
  value,
  hint,
})
const check = (key: string, label: string, value = ''): Control => ({ kind: 'check', key, label, value })
const select = (key: string, label: string, value: string, options: Option[]): Control => ({
  kind: 'select',
  key,
  label,
  value,
  options,
})
const action = (key: string, label: string, primary = false, disabled = false, value = ''): Control => ({
  kind: 'action',
  key,
  label,
  primary,
  disabled,
  value,
})
const defaultOptions = (current: string, ids: string[]): Option[] => [
  ['', '跟随默认'],
  ...Array.from(new Set([current, ...ids]))
    .filter(Boolean)
    .map((v): Option => [v, v]),
]
const edit = (w: Wizard, key: string) => input(key, setupLabels[key], w.values[key])

const bridgeScope =
  '本机全局设置。开启前先在 Orca 设置 → MCP 服务器 → 来自插件，核对智能体和工作区范围。开启后，同一系统账户下的应用可访问项目并按确认流程操作。'
const bridgePath =
  'Orca 可能向所有适用的新会话分发此服务。请核对「来自插件」的使用范围。需要 Node.js 22.13 以上，已有会话可能需要重新打开。'
function bridgeControls(w: Wizard): Control[] {
  const toggle = action('bridgeOptions', w.form.bridgeOptions ? '收起本机 MCP 设置' : '单独设置本机 MCP')
  if (!w.form.bridgeOptions) return [toggle]
  return [
    toggle,
    { kind: 'bridge', label: '启用本机 MCP', enabled: w.s.bridge },
    text(bridgeScope),
    w.s.bridge
      ? text('已开启，客户端连接状态需另行核实。' + bridgePath)
      : text('未开启。只用面板时可直接继续。'),
  ]
}

function agents(w: Wizard): Control[] {
  const { agents, catalog, values: v } = w
  const agent = v['bot.agent'],
    model = v['bot.model'],
    effort = v['bot.effort']
  const result: Control[] = [
    text('管家和新建总管可共用一个模型。沿用默认时，无需查询模型目录。'),
    agents?.length
      ? summary(
          '本机已发现 ' +
            agents.length +
            ' 个 Agent\n' +
            agents.map((x) => x.agent + (x.isDefault ? '（默认）' : '')).join('、'),
        )
      : agents
        ? warn('未发现可用 Agent。可在 Orca 设置 → Agents 检查安装或启用状态，仍可先登记迭代。')
        : text(w.busy ? '正在读取本机 Agent…' : '检测失败。可检查登录、CLI 和连接后重试，原设置保留。'),
    action('agents', '重新检测'),
    select('bot.agent', 'Agent', agent, defaultOptions(agent, agents?.map((a) => a.agent) || [])),
    action('models', '查询可用模型与强度', false, !agents?.some((a) => a.agent === w.selectedAgent)),
    text('按需查询可能打开提供方临时发现会话，不发送任务。'),
  ]
  if (agent && agents && !agents.some((a) => a.agent === agent))
    result.push(warn('原 Agent 当前不可用。保留原设置，或改选本机候选。'))
  if (catalog || model || effort) {
    if (catalog?.unavailable) result.push(warn('模型目录读取失败。请检查提供方登录与连接，或跟随默认。'))
    else if (catalog)
      result.push(
        text(catalog.note.replace('强度为候选并集，须匹配具体模型', '选择模型后，可设置它支持的推理强度。')),
      )
    result.push(select('bot.model', '模型', model, defaultOptions(model, catalog?.models || [])))
    if (model)
      result.push(
        select(
          'bot.effort',
          '推理强度',
          effort,
          defaultOptions(effort, catalog?.modelEfforts?.[model] ?? catalog?.efforts ?? []),
        ),
      )
  }
  if (w.p) result.push(text('当前查看「' + w.p.name + '」的项目配置。切换项目会重新读取其原设置。'))
  result.push(...bridgeControls(w), action('project', '下一步 · 选择项目', true))
  return result
}

function projects(w: Wizard): Control[] {
  const { p, i, s, form: f, inventory, workspaces } = w
  const enabled = s.projects.filter((x) => x.enabled && x.host === 'local')
  const options: Option[] = [
    ['host', '从 Orca 选择'],
    ['path', '接入已有目录'],
    ['create', '新建聚合工作目录'],
  ]
  if (enabled.length) options.unshift(['connected', '已接入的项目'])
  const result = [select('method', '项目来源', f.method, options)]
  if (f.method !== 'connected') {
    if (f.method === 'host') {
      const local = inventory?.projects.filter((r) => r.hostId === 'local') || []
      result.push(action('inventory', '刷新本机项目'))
      if (inventory?.truncated) result.push(warn('项目列表不完整，请刷新或按目录接入。'))
      else if (inventory && !local.length) result.push(text('本机暂无已注册项目，可改选已有目录或新建。'))
      else if (local.length) {
        result.push(
          select('host', '本机项目', f.host || '', [
            ['', '请选择项目'],
            ...local.map((r): Option => [r.id, r.name + ' · ' + r.id]),
          ]),
        )
        const selected = local.find((r) => r.id === f.host)
        if (selected) result.push(summary('本机 · ' + selected.id + '\n' + selected.path))
      }
    } else {
      result.push(
        input('path', f.method === 'create' ? '新目录绝对路径' : '已有目录绝对路径', f.path),
        text(
          f.method === 'create'
            ? '在已有父目录中创建一个空目录，不复制源码或新建分支。'
            : '只读检测所选目录和项目规则，不运行项目脚本。',
        ),
      )
    }
    result.push(
      input('name', '项目名称（可选）', f.name),
      select('preset', '新项目模板', f.preset || '', [
        ['', '继承个人偏好'],
        ...Object.keys({ ...presets, ...s.saved }).map((x): Option => [x, x]),
      ]),
      text('已接入的目录复用原记录，不替换项目配置。Standard 和 Lightweight 均无需 Matt。'),
      action('connect', '预览接入项目', true),
    )
    return result
  }
  result.push(
    select('project', '已接入项目', p?.id || '', [
      ['', '请选择项目'],
      ...enabled.map((r): Option => [r.id, r.name]),
    ]),
  )
  if (!p) return result
  const rows = s.iterations.filter((x) => x.project === p.id)
  result.push(
    summary(p.name + ' · 本机\n' + p.root + '\n' + p.id),
    action('dialogue', '使用管家对话', true),
    text('可以先启用管家，在对话里选版本。只用看板时，从下面登记版本。'),
    select('iteration', '版本入口', i?.id || '', [
      ['', '登记新版本'],
      ...rows.map((r): Option => [r.id, r.version + ' · ' + r.id]),
    ]),
  )
  if (!i) result.push(input('version', '版本号', f.version, '输入项目自己的版本号'))
  if (i?.workspace) result.push(text('保留原工作区 ' + i.workspace))
  else {
    result.push(action('versions', '查找已有版本工作区'))
    if (workspaces?.length)
      result.push(
        select('workspace', '本机工作区', f.workspace || '', [
          ['', '仅登记版本'],
          ...workspaces.map((r): Option => [r.id, r.name + ' · ' + r.id]),
        ]),
      )
    if (workspaces && !workspaces.length) result.push(text('未发现匹配的本机工作区。'))
  }
  result.push(
    text('可先只登记版本。新建工作区、建立总管需要在工作台「迭代管理」另行确认。'),
    action('entry', i && s.current === i.id && !f.workspace ? '下一步 · 核对管家' : '预览版本入口'),
  )
  return result
}

function dialogueReady(w: Wizard, name: string): Control[] {
  return [
    title('对话已配置'),
    summary(w.p!.name + ' · ' + name),
    action('openDialogue', '打开管家对话', true),
    text('在管家对话连同版本号发出一条指令。管家会询问缺项，并在变更前给你预览。'),
    summary('/new-iteration R42　新建迭代\n/import-iteration R41　接入已有迭代'),
    text('也可从 Orca 侧栏「Bots」打开原管家。已有对话未发现指令时，重新打开原会话。'),
    action('dialogueStatus', '刷新对话状态'),
  ]
}

function bots(w: Wizard): Control[] {
  const { form: f, s, roster, p, i } = w
  if (!p || (!w.dialogue && !i)) return [warn('项目或版本已变化，请返回上一步。')]
  const old = projectBot(s, p),
    offer = p.setup?.offer,
    legacy = progress(s, p, i).legacy
  const local = roster?.bots.filter((b) => b.local)
  const bound = local?.find((b) => b.id === old?.id)
  const reusable = !!bound && old?.status === '已绑定' && old.proof === bound.proof && !botReason(bound, p)
  const status = w.dialogueStatus
  if (w.dialogue && status?.state === 'ready' && status.bot && !Object.keys(w.edits).length)
    return dialogueReady(w, status.bot.name)
  const r: Control[] = [
    summary('目标项目 · ' + p.name + (w.dialogue ? '' : ' / ' + i?.version) + '\n本机 · ' + p.id + '\n' + p.root),
  ]
  if (w.dialogue) {
    r.push(text('启用时为本项目和管家配置指令 Skill，同时开启本机 MCP 桥接。'))
    if (status && status.state !== 'needs-bot' && status.state !== 'ready')
      r.push(status.state === 'blocked' ? warn(status.message) : text(status.message))
    if (status?.state === 'needs-mcp' && status.bridgeEnabled && !status.registered)
      r.push(text('到「Orca 设置 → MCP 服务器 → 来自插件」核对 sprintkit 的分发范围，再刷新。'))
    if (!status || status.state === 'blocked' || status.bridgeEnabled)
      r.push(action('dialogueStatus', '刷新对话状态'))
  }
  if (legacy)
    r.push(warn('旧版全局记录 ' + (legacy.id || legacy.status) + ' 未标明项目。保留原记录，请单独核对。'))
  if (s.pending.some((x) => x.key === 'bot'))
    r.push(warn('旧版申请结果待核对。请在「管理与验收 → 高级管理 → 本机集成与恢复」核实原记录。'))
  if (old?.id) {
    r.push(text('原记录 · ' + old.status + ' · ' + old.id))
    if (roster && !bound) r.push(warn('本机列表已找不到原 ID。核实失效后可另选新 ID，旧记录留档。'))
    if (bound && old.proof && bound.proof !== old.proof)
      r.push(warn('该 ID 的名称、用途或状态已变化，请重新核对。'))
  }
  if (offer) {
    r.push(
      title(
        offer.name +
          ' · ' +
          { copy: '待本人交接', waiting: '等待原生确认', unknown: '提议结果待核对' }[offer.phase],
      ),
    )
    if (!w.offerMatches)
      r.push(
        warn(
          '请返回选择原版本 ' +
            (s.iterations.find((row) => row.id === offer.iteration)?.version || offer.iteration) +
            ' 核对申请。',
        ),
      )
    else {
      if (offer.phase === 'copy') {
        r.push(
          text(
            '面板未发送卡片。请全选复制下文，仅发到本机有权限的 Bot 对话一次。若还没有 Bot，请先在 Orca 的 Bots 中手动新建，再回来刷新。',
          ),
          {
            kind: 'copy',
            label: offer.handoff.includes('--offer')
              ? '旧版申请已保留，请核实原卡片，未核实前勿重复提议。'
              : offer.handoff,
          },
        )
      }
      r.push(text('在原对话由本人确认 Create bot 或先编辑，再返回刷新。已提交或结果不明时勿重发。'))
    }
  } else if (!w.dialogue || !reusable)
    r.push(text('优先复用适合本项目的管家。请选择具体 Bot，核对名称和用途。'))
  if (w.dialogue && reusable && !offer && !f.selected)
    return [...r, action('enableDialogue', '启用对话', true)]
  r.push(action('bots', '刷新 Bot 列表', !!offer))
  if (!roster)
    r.push(
      text(w.busy ? '正在读取本机 Bot…' : '列表读取失败，无法确认有哪些 Bot。检查登录、CLI 和连接后刷新。'),
    )
  else {
    if (!local?.length) {
      r.push(text('本机列表中暂无 Bot。'))
      if (w.dialogue)
        r.push(text('在 Orca 侧栏「Bots → ＋」创建迭代管家，回来点「刷新 Bot 列表」。'))
    }
    if (roster.unreachable.length)
      r.push(warn('以下配对主机离线，未列出其 Bot · ' + roster.unreachable.join('、')))
    const candidates = roster.bots.filter((row) => !f.selected || (row.local && row.id === f.selected))
    const offset = f.selected
      ? 0
      : Math.min(Number.parseInt(f.page || '0', 10) * 6, Math.max(0, candidates.length - 1))
    for (const row of candidates.slice(offset, offset + 6)) {
      const reason =
        botReason(row, p) ||
        (offer && (!w.offerMatches || offer.before.includes(row.id))
          ? '申请前已有或不属于本次申请'
          : bound && bound.id !== row.id
            ? '保留原绑定'
            : '')
      r.push(
        title(row.name + ' · ' + row.host),
        text('ID　' + row.id + '\n' + (row.purpose || '未提供用途，请向所有者核实。')),
      )
      if (reason) r.push(warn(reason))
      else if (!f.selected) r.push(action('pick', '核对 ID · ' + row.id, false, false, row.id))
    }
    if (candidates.length > 6) {
      r.push(
        text(
          '候选 ' + (offset + 1) + '–' + Math.min(offset + 6, candidates.length) + ' / ' + candidates.length,
        ),
      )
      if (offset) r.push(action('previousBots', '上一页'))
      if (offset + 6 < candidates.length) r.push(action('nextBots', '下一页'))
    }
    if (f.selected && w.dialogue) {
      r.push(action('enableDialogue', '启用对话', true), action('bots', '返回列表'))
    } else if (f.selected) {
      r.push(
        check(
          'verified',
          offer ? '我已确认原生创建结果、完整 ID 与适用项目' : '我已核对完整 ID 和用途，确认适用于本项目',
          f.verified,
        ),
        action('use', '选用此管家', true, f.verified !== 'yes'),
        action('bots', '返回列表'),
      )
    } else if (
      !offer &&
      !bound &&
      !s.pending.some((x) => x.key === 'bot') &&
      s.bot.status !== '待确认' &&
      (!w.dialogue || local?.some((bot) => !bot.paused))
    ) {
      if (f.newBot)
        r.push(
          edit(w, 'name.bot'),
          edit(w, 'bot.purpose'),
          edit(w, 'bot.handoff'),
          text('仅负责初始化与交接。原生卡片经本人确认才会创建 Bot。'),
          action('offer', roster.caller ? '预览原生创建提议' : '预览交接文案', true),
        )
      else r.push(action('new', '申请新建管家', !local?.length))
    } else if (w.offerMatches || (!offer && (old || legacy)?.status === '待确认')) {
      r.push(
        check('cancelled', '已核实未提交或原生卡片已取消，未创建 Bot', f.cancelled),
        action('cancelOffer', '预览解除申请记录', false, f.cancelled !== 'yes'),
      )
    }
  }
  if (!w.dialogue) r.push(action('later', old?.id ? '保留原记录，继续' : '暂不绑定，继续'))
  return r
}

function rules(w: Wizard): Control[] {
  const p = w.p!
  const r = [
    text(
      '管家只负责初始化与交接。每版一个迭代总管 Chat，每个需求独立一个总管 Chat，执行阶段由需求总管按需派发、保留。',
    ),
    summary(
      '项目检测 · ' +
        p.report.workflow +
        ' / ' +
        p.report.status +
        '\n' +
        (p.rules || p.report.reasons.join(' · ') || '项目规则优先'),
    ),
    select('workflow', '工作流', w.values.workflow, [
      ['auto', '自动检测'],
      ['Standard', 'Standard · 内置流程'],
      ['Matt', 'Matt'],
      ['Superpowers', 'Superpowers'],
      ['custom', '自定义'],
    ]),
    text('没有 Matt 时可选 Standard。只调整本项目选择，不替换现有阶段或授权。'),
    edit(w, 'name.bot'),
    edit(w, 'bot.purpose'),
    edit(w, 'bot.handoff'),
    text('名称与职责仅用于 SprintKit 模板，不修改原生 Bot。支持 {version}、{title}、{id}、{stage}。'),
    edit(w, 'name.manager'),
    action('more', w.form.more ? '收起其他命名' : '调整其他命名'),
  ]
  if (w.form.more)
    for (const k of ['workspace', 'frontend', 'backend', 'fullstack', 'worker']) r.push(edit(w, 'name.' + k))
  r.push(action('finish', '预览并确认', true))
  return r
}

export function controls(w: Wizard): Control[] {
  if (w.conflict)
    return [
      warn('其他入口已修改记录。请重新读取后核对项目和版本，未保存的输入将丢弃。'),
      action('reload', '重读引导进度', true),
    ]
  if (w.pending) {
    const { command } = w.pending
    const info: Control[] = [summary(w.pending.text)]
    if (command.op === 'bridge') {
      info.push(text(command.args?.enabled ? bridgePath : '关闭后所有项目的本机 MCP 接入都会停用。'))
    }
    return [
      ...info,
      action('confirm', command.op === 'enableConversation' ? '确认启用对话' : '确认应用', true),
      action('cancel', '返回修改'),
    ]
  }
  if (w.step === 4) return [text('正在核对设置…')]
  if (w.step === 5) {
    const bot = projectBot(w.s, w.p)
    return [
      summary(
        w.p!.name +
          ' · ' +
          w.i!.version +
          '\n' +
          (bot?.id ? bot.status + ' · ' + bot.id : '未绑定管家，可稍后在设置中继续'),
      ),
      text('已保存。在「＋ → SprintKit」的看板中可以登记需求。'),
      text(
        '需要建立迭代总管时，请到工作台「迭代管理 → 初始化或继续交接」单独确认。此次设置没有派工。',
      ),
      ...bridgeControls(w),
      action('enter', '进入迭代', true),
    ]
  }
  const result = [agents, projects, bots, rules][w.step](w)
  if (w.step > 0) result.push(action('back', '上一步'))
  if (!w.dialogue || w.dialogueStatus?.state !== 'ready') result.push(action('skip', '跳过向导'))
  return result
}
