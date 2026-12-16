import { realpath, stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { short } from './words.ts'
import type { Args, RecordMap, Roster } from './domain.ts'
import { sameName } from './folder-cli.ts'
import { configure, refreshProject, selector, textMap } from './projects.ts'
import { botReason, projectBot, setupLabels } from './setup.ts'
import { ensure, formatName, str, validate } from './settings.ts'
import { context, type Project, type Snapshot, type Iteration, type Setup } from './state.ts'
import { hash } from './store.ts'
import { attachVersion, resolveWorkspace, sharedId, type Environment } from './versions.ts'

function settings(a: Args) {
  const fields = textMap(a.fields ?? {})
  for (const [key, value] of Object.entries(fields)) {
    ensure(Object.hasOwn(setupLabels, key), '向导不支持修改 ' + key)
    ensure(value.length <= 500 && !/[\p{Cc}]/u.test(value), '请使用 500 字以内的单行设置')
    if (!['bot.agent', 'bot.model', 'bot.effort'].includes(key)) str(value, setupLabels[key])
  }
  validate(fields)
  return fields
}

const setupFor = (p: Project): Setup => (p.setup ??= { root: p.root, status: 'active' })
const scope = (p: Project) => '本机 · ' + p.name + ' · ' + p.id + '\n' + p.root
const offerScope = (i?: Iteration) => i?.id ?? ''
const scoped = (p: Project, i?: Iteration) => !i || p.id === i.project
const localIds = (roster: Roster) =>
  roster.bots
    .filter((b) => b.local)
    .map((b) => b.id)
    .sort()

async function requireLocalDirectory(p: Project) {
  ensure(isAbsolute(p.root) && (await realpath(p.root).catch(() => '')) === p.root, '请重新核对原项目目录')
  ensure((await stat(p.root)).isDirectory(), '请选用本机项目目录')
}

function proposed(s: Snapshot, p: Project, i: Iteration | undefined, fields: RecordMap, env: Environment) {
  const { values } = context(s, { project: p.id, once: fields })
  const name = formatName(String(values['name.bot']), {
    version: i?.version ?? '',
    title: p.name,
    id: i?.id ?? p.id,
    stage: '初始化',
  })
  ensure(name.length <= 64, '原生 Bot 名称最长 64 字')
  const purpose =
    '[SprintKit 项目 ' +
    p.id +
    '] 仅负责「' +
    p.name +
    '」的初始化与交接，不接管需求或派工。' +
    [values['bot.purpose'], values['bot.dedupe'], values['bot.reuse'], values['bot.handoff']]
      .map((v) => String(v).replace(/。+$/, ''))
      .join('。')
  const choice = {
    agent: String(values['bot.agent']),
    model: String(values['bot.model']),
    effort: String(values['bot.effort']),
  }
  env.native.proposal(name, purpose, choice)
  const handoff =
    '请在本机核对「' +
    short(p.name) +
    '」是否已有合适的初始化管家。仅在无同名、无待确认申请且有权限时，提议创建「' +
    short(name) +
    '」，只负责版本入口与交接。' +
    '在用途开头注明 [SprintKit 项目 ' + p.id + ']。' +
    (choice.agent || choice.model || choice.effort ? '先按向导核实我选定的模型偏好，无法核实就暂停。' : '') +
    '由我确认原生卡片并回向导绑定。不要派工、改已有 Bot 或重复提议。'
  return { name, purpose, choice, handoff }
}

export function proposal(s: Snapshot, p: Project | undefined, i: Iteration | undefined, env: Environment) {
  ensure(p?.enabled && p.host === 'local' && scoped(p, i), '请先选择已启用的本机项目')
  const offer = p.setup?.offer
  if (offer) {
    ensure(
      offer.iteration === offerScope(i) && offer.phase === 'copy',
      '已记录其他范围或原生提议，请先核对，勿重发',
    )
    return offer.handoff.includes('--offer') ? '旧版申请已保留，请在原卡片核对，勿重发。' : offer.handoff
  }
  return proposed(s, p, i, {}, env).handoff
}

export async function planOffer(
  s: Snapshot,
  p: Project | undefined,
  i: Iteration | undefined,
  a: Args,
  env: Environment,
) {
  ensure(
    p?.enabled &&
      p.host === 'local' &&
      scoped(p, i) &&
      !a.ticket &&
      !a.once &&
      !a.level &&
      a.project === p.id &&
      a.iteration === i?.id,
    '请指定本机项目及对应范围',
  )
  if (!i) await requireLocalDirectory(p)
  const setup = setupFor(p)
  const existing = projectBot(s, p)
  ensure(
    !setup.offer &&
      !s.pending.some((x) => x.key === 'bot') &&
      s.bot.status !== '待确认' &&
      existing?.status !== '待确认',
    '已有待核对提议，请刷新原生卡片，勿重发',
  )
  const fields = settings(a)
  const { name, purpose, choice, handoff } = proposed(s, p, i, fields, env)
  const roster = await env.native.roster()
  const before = localIds(roster)
  ensure(!existing?.id || !before.includes(existing.id), '已有本机管家，请先核对原绑定')
  ensure(
    !roster.bots.some((b) => b.local && sameName(b.name, name)),
    '本机已有同名 Bot，请核对用途，或为新管家另取名称',
  )
  ensure(
    !s.projects.some((q) => q.setup?.offer && sameName(q.setup.offer.name, name)),
    '其他项目已有同名申请，请核实后另取名称',
  )
  const direct = !!roster.caller
  const detail = [
    scope(p),
    i ? i.version + ' · ' + i.id : '关联本机项目，版本稍后在管家对话内建立。',
    direct
      ? '从本机 Bot ' + roster.caller + ' 提交一张原生卡片，须本人批准。'
      : '当前没有可核实的 Bot 聊天上下文。仅在本项目保存待交接文案，不发送或创建。',
    name + ' · ' + short(purpose.replace(/^\[SprintKit 项目 [^\]]+\]\s*/, ''), 100),
    '按已选偏好提交。确认后仍需刷新、核对并绑定。',
  ].join('\n')
  const run = async () => {
    const base = context(s, { project: p.id }).values
    const baseline = Object.fromEntries(Object.keys(fields).map((k) => [k, String(base[k])]))
    const offer: NonNullable<Setup['offer']> = {
      name,
      before,
      phase: direct ? 'unknown' : 'copy',
      handoff: direct ? '' : handoff,
      fields,
      baseline,
      iteration: offerScope(i),
    }
    setup.offer = offer
    setup.status = 'active'
    if (!direct) return handoff
    // 在调用前记下原清单。超时、进程退出或最终写入失败都只能复查，不能重发。
    await env.repo.save(s, 'pending', p.id, '待核对管家卡片 · ' + name)
    await env.native.offer(name, purpose, choice)
    offer.phase = 'waiting'
    return '已提议，请由本人确认原生卡片，再刷新列表。'
  }
  return { detail, run, proof: hash([before, choice, purpose, roster.caller]) }
}

async function bind(s: Snapshot, p: Project, i: Iteration | undefined, a: Args, env: Environment) {
  const roster = await env.native.roster()
  const bot = roster.bots.find((b) => b.id === a.id && b.local)
  ensure(bot, '未找到该本机 Bot，不能凭同名或远端身份绑定')
  const reason = botReason(bot, p)
  ensure(!reason, reason)
  ensure(
    !s.projects.some((q) => q.id !== p.id && projectBot(s, q)?.id === bot.id),
    '此 Bot 已用于其他项目，请保留原管家绑定',
  )
  if (roster.bots.some((b) => b !== bot && (b.id === bot.id || sameName(b.name, bot.name)))) {
    ensure(a.verified === true && a.proof === bot.proof, '同名或跨主机候选，请核对本机 Bot 的完整 ID 和用途')
  }
  ensure(!a.proof || a.proof === bot.proof, 'Bot 用途、名称或身份已变化，请刷新后重新核对')
  const setup = setupFor(p),
    old = projectBot(s, p)
  if (setup.offer) {
    ensure(
      setup.offer.iteration === offerScope(i) &&
        a.verified === true &&
        a.proof === bot.proof &&
        a.bind !== false &&
        !setup.offer.before.includes(bot.id),
      '请核对原申请范围与本人确认后新增的本机 Bot ID',
    )
  }
  if (old?.status === '已绑定') ensure(a.bind !== false, '原管家已绑定，不能用核对操作解除')
  if (old?.id && old.id !== bot.id) {
    ensure(
      a.replaced === old.id && !localIds(roster).includes(old.id),
      '原绑定仍存在或未核对失效 ID，禁止覆盖',
    )
    ;(setup.history ??= []).push(old)
  }
  setup.bot = {
    id: bot.id,
    name: bot.name,
    proof: bot.proof,
    status: a.bind === false ? '已创建' : '已绑定',
    project: p.id,
    root: p.root,
  }
  if (s.bot.status === '待确认' && !s.bot.project) ensure(a.verified === true, '请先核实旧提议归属和实际结果')
  if (s.bot.project === p.id || (!s.bot.id && (!s.bot.project || s.bot.status === '未绑定')))
    s.bot = setup.bot
  delete setup.offer
  return [
    setup.bot.status === '已绑定' ? '绑定本机 Bot' : '仅核对已创建',
    bot.name,
    bot.id,
    bot.purpose || '用途未提供，请人工核对',
    old?.id && old.id !== bot.id ? '原失效 ID 留档 ' + old.id : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

async function entry(s: Snapshot, p: Project, i: Iteration | undefined, a: Args, env: Environment) {
  const version = str(a.version, '版本号')
  const matches = s.iterations.filter((x) => x.project === p.id && x.version === version)
  ensure(
    matches.length <= 1 && (!matches.length || matches[0] === i) && (!i || i.version === version),
    '已有版本请按完整 ID 选择，不能更名或重复登记',
  )
  const row: Iteration = i ?? {
    id: hash([p.id, version]).slice(0, 32),
    version,
    project: p.id,
    workspace: '',
    selector: '',
    manager: '',
    config: {},
  }
  if (!i) {
    ensure(!s.iterations.some((x) => x.id === row.id), '原版本已改名，请按原 ID 核对')
    s.iterations.push(row)
  }
  if (a.workspace) {
    ensure(
      !row.workspace &&
        !row.manager &&
        !s.assignments.some((j) => j.iteration === row.id) &&
        !s.ledger.tickets.some((t) => t.iteration === row.id && s.management[t.id].manager),
      '已有版本绑定或会话，请保留原入口',
    )
    const w = await resolveWorkspace(s, p, row, str(a.workspace, '工作区'), env)
    if (sharedId(w.id)) attachVersion(s, p, row, w)
    else {
      row.workspace = w.id
      row.selector = selector(w)
    }
  }
  s.selected = p.id
  s.current = row.id
  return [
    scope(p),
    (i ? '选择已有' : '仅登记') + '版本 ' + version + ' · ' + row.id,
    row.workspace ? (a.workspace ? '绑定' : '保留') + '工作区 ' + row.workspace : '暂不绑定工作区',
    '仅切换本机当前迭代。不建立 Chat、不发送消息。',
  ].join('\n')
}

export async function planSetup(
  s: Snapshot,
  p: Project | undefined,
  i: Iteration | undefined,
  a: Args,
  env: Environment,
) {
  ensure(!a.ticket && !a.once && !a.level && (p ? a.project === p.id : !a.project), '请明确引导的项目范围')
  if (a.action === 'skip') {
    if (p) setupFor(p).status = 'skipped'
    else s.welcomeSkipped = true
    return '跳过' + (p ? scope(p) : '首次使用引导') + '。保留已确认内容，未保存的输入会丢弃。可从设置重开。'
  }
  ensure(
    p?.enabled && p.host === 'local' && scoped(p, i) && a.iteration === i?.id,
    '请指定已启用的本机项目及对应范围',
  )
  if (a.action === 'entry') return entry(s, p, i, a, env)
  if (a.action === 'cancelOffer') {
    const setup = setupFor(p)
    if (!setup.offer && s.bot.status === '待确认' && (!s.bot.project || p.id === s.bot.project)) {
      ensure(a.verified === true && !s.bot.id, '请独立核实原生卡片未创建管家')
      const roster = await env.native.roster()
      s.bot = { id: '', status: '未绑定' }
      return (
        '已人工核实旧版全局提议已取消。仅解除待确认状态。本机现有 ID ' + (localIds(roster).join('、') || '无')
      )
    }
    ensure(
      setup.offer && setup.offer.iteration === offerScope(i) && a.verified === true,
      '请先核对原申请范围、原卡片和创建结果',
    )
    const roster = await env.native.roster()
    const added = roster.bots.filter((b) => b.local && !setup.offer!.before.includes(b.id))
    ensure(!added.some((b) => sameName(b.name, setup.offer!.name)), '发现同名新增 Bot，请核对原卡片和 ID')
    delete setup.offer
    return (
      '已人工核实原卡片未提交或已取消。仅清除本项目申请记录，不撤销宿主操作。其他新增 ID ' +
      (added.map((x) => x.id).join('、') || '无')
    )
  }
  ensure(a.action === 'finish', '请选择要确认的引导步骤')
  if (!i) await requireLocalDirectory(p)
  const fields = settings(a)
  const lines = [scope(p), i ? '进入 ' + i.version + ' · ' + i.id : '完成项目设置，版本在管家对话内建立。']
  if (a.id) {
    ensure(a.proof && a.verified === true, '请先核对本机 Bot 的用途、项目和完整 ID')
    lines.push(await bind(s, p, i, a, env))
  } else {
    const old = projectBot(s, p)
    lines.push(
      p.setup?.offer ? '保留待核对申请，暂不绑定' : old?.id ? '保留原管家记录 ' + old.id : '暂不绑定 Bot',
    )
  }
  if (Object.keys(fields).length) {
    configure(s, { level: 'project', project: p.id, fields })
    if (fields.workflow) {
      const trusted = p.trusted
      await refreshProject(s, p)
      if (trusted && !p.trusted) lines.push('检测到命令变化，原有命令信任将撤销。')
    }
    lines.push('写入本项目，未覆盖这些字段的下级跟随。已有迭代或需求覆盖、运行快照与个人偏好保持原值。')
    for (const [k, v] of Object.entries(fields))
      lines.push(
        setupLabels[k] + ' · ' + (v || '跟随默认') + (i && Object.hasOwn(i.config, k) ? '（本版另有覆盖）' : ''),
      )
  } else lines.push('沿用原配置与模板')
  const values = context(s, { project: p.id }).values
  if (['bot.agent', 'bot.model', 'bot.effort'].some((key) => Object.hasOwn(fields, key))) {
    env.native.validateChoice({
      agent: String(values['bot.agent']),
      model: String(values['bot.model']),
      effort: String(values['bot.effort']),
    })
  }
  lines.push(
    '工作流 ' +
      (values.workflow === 'auto' ? '自动检测 · ' + p.report.workflow : values.workflow) +
      ' · ' +
      p.report.status +
      '。保存项目设置与已核实的绑定，保留原会话与派工记录。',
  )
  if (i) s.current = i.id
  else if (s.selected !== p.id) s.current = ''
  s.selected = p.id
  setupFor(p).status = 'done'
  return lines.join('\n')
}

export async function planBot(
  s: Snapshot,
  p: Project | undefined,
  i: Iteration | undefined,
  a: Args,
  env: Environment,
) {
  ensure(p?.enabled && p.host === 'local' && scoped(p, i) && !a.ticket && !a.once && !a.level, '请选择本机项目')
  return scope(p) + '\n' + (await bind(s, p, i, { ...a, bind: a.bind === true }, env))
}
