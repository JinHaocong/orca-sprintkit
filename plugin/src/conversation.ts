import { realpath } from "node:fs/promises";
import type { Args, Ticket } from "./domain.ts";
import { initialize, planManagerBatch, stewardFor } from "./initialize.ts";
import { planBot } from "./onboarding.ts";
import { addProject, selector } from "./projects.ts";
import { hasAccess } from "./role-access.ts";
import { calibrateStage } from "./scheduler.ts";
import { ensure, plain, str } from "./settings.ts";
import { botReason, projectBot } from "./setup.ts";
import {
  context,
  find,
  pipeline,
  type Project,
  type Snapshot,
} from "./state.ts";
import { hash } from "./store.ts";
import { resolveWorkspace, type Environment } from "./versions.ts";
import { clean, short } from "./words.ts";

const commands = {
  "setup-project": ["project", "orcaProject"],
  "new-iteration": ["project", "version", "links", "tasks"],
  "import-iteration": [
    "project",
    "version",
    "workspace",
    "session",
    "links",
    "tasks",
  ],
  "open-requirements": ["project", "iteration", "tickets", "bindings"],
  "set-stage": [
    "project",
    "iteration",
    "ticket",
    "stage",
    "state",
    "source",
    "evidence",
  ],
};
type Name = keyof typeof commands;
type ConversationPlan = {
  detail?: string;
  proof?: string;
  target?: string;
  data?: unknown;
  run?: () => Promise<unknown>;
};

const chatPattern = /^orca_session_id:[\w][\w.-]*$/;
const stewardPattern = /^bot:([\w][\w.-]*)@(orca_session_id:[\w][\w.-]*)$/;

export function isConversationActor(actor: string) {
  return chatPattern.test(actor) || stewardPattern.test(actor);
}
function missing(field: string, question: string, options?: unknown[]) {
  return {
    data: { missing: field, question, ...(options?.length ? { options } : {}) },
  };
}

async function setupProject(
  s: Snapshot,
  a: Args,
  botId: string,
  assigned: Project | undefined,
  env: Environment,
): Promise<ConversationPlan> {
  if (assigned) {
    ensure(!a.project || a.project === assigned.id, "当前管家已绑定其他项目");
    ensure(
      !a.orcaProject || a.orcaProject === assigned.orcaProject,
      "当前管家已绑定其他项目",
    );
    ensure(
      (await stewardFor(s, assigned, env)) === botId,
      "原管家绑定需要核对",
    );
    return {
      data: {
        project: assigned.id,
        name: assigned.name,
        workspaceProject: assigned.orcaProject,
        message:
          "本项目已绑定当前管家，可直接运行 /new-iteration 或 /import-iteration。",
      },
    };
  }
  const inv = await env.inventory();
  ensure(!inv.truncated, "Orca 项目列表不完整，请刷新后重试");
  const eligible = inv.projects.filter(
    (p) => p.hostId === "local" && p.kind === "folder",
  );
  const requested = a.project
    ? find(s.projects, a.project, "SprintKit 项目")
    : undefined;
  if (!a.orcaProject && !requested?.orcaProject)
    return missing(
      "orcaProject",
      "这位管家负责 Orca 中的哪个本机文件夹项目？",
      eligible.slice(0, 30).map(({ id, name }) => ({ id, name })),
    );
  const rows = eligible.filter(
    (p) => p.id === (a.orcaProject || requested?.orcaProject),
  );
  ensure(rows.length === 1, "请从 Orca 选择唯一的本机文件夹项目 ID");
  const source = rows[0];
  const root = await realpath(source.path);
  ensure(
    !requested || requested.root === root,
    "SprintKit 项目与本机目录不匹配",
  );
  const current = s.projects.filter(
    (p) => p.root === root || p.orcaProject === source.id,
  );
  ensure(current.length <= 1, "目录已登记多个项目，请先在面板核对");
  const prior = current[0];
  ensure(
    !prior ||
      (prior.root === root &&
        prior.enabled &&
        prior.host === "local" &&
        (!prior.orcaProject || prior.orcaProject === source.id)),
    "已有项目的目录、主机或 Orca 项目 ID 不匹配",
  );
  ensure(
    !prior || (!projectBot(s, prior)?.id && !prior.setup?.offer),
    "已有管家或原生申请待核对，请保留原绑定",
  );
  ensure(
    s.bot.project || (s.bot.id !== botId && s.bot.status !== "待确认"),
    "旧版全局管家归属尚未核实，请先从向导恢复",
  );
  const roster = await env.native.roster();
  const bots = roster.bots.filter((b) => b.local && b.id === botId);
  ensure(bots.length === 1 && !bots[0].paused, "当前本机 Bot 不可用");
  if (!prior) await addProject(s, { path: root, name: source.name }, false);
  const p = prior ?? s.projects.find((q) => q.root === root)!;
  // 新项目的标识必须在预览和确认时一致，恢复已有项目时沿用已保存标识。
  if (!prior) {
    p.id = hash(["conversation-project", source.id, root]).slice(0, 32);
    ensure(
      !s.projects.some((q) => q !== p && q.id === p.id),
      "项目 ID 冲突，请核对原记录",
    );
  }
  p.orcaProject = source.id;
  const bot = bots[0];
  ensure(!botReason(bot, p), "该 Bot 的用途与当前项目不符");
  const detail = await planBot(
    s,
    p,
    undefined,
    {
      id: bot.id,
      bind: true,
      verified: true,
      proof: bot.proof,
    },
    env,
  );
  p.setup!.status = "done";
  return {
    detail: [
      prior ? "复用已接入项目" : "接入已有 Orca 文件夹项目",
      detail,
      "只登记项目与管家。下一步从此 Bot 开版。",
    ].join("\n"),
    proof: hash([source.id, root, p.id, bot.proof, p.report]),
    target: p.id,
    data: { project: p.id, name: p.name },
  };
}

async function enterIteration(
  s: Snapshot,
  p: Project,
  a: Args,
  importing: boolean,
  env: Environment,
): Promise<ConversationPlan> {
  if (!a.version)
    return missing(
      "version",
      "请输入要" + (importing ? "接入" : "新建") + "的版本号。",
    );
  const version = str(a.version, "版本号");
  ensure(
    version === a.version && version.length <= 80 && !/[\p{Cc}]/u.test(version),
    "版本号无效",
  );
  const matches = s.iterations.filter(
    (i) => i.project === p.id && i.version === version,
  );
  ensure(matches.length <= 1, "有同名版本，请从看板按原 ID 核对");
  const previous = matches[0];
  if (a.workspace)
    ensure(
      !previous?.workspace || previous.workspace === a.workspace,
      "已登记的原工作区不能替换",
    );
  if (a.session)
    ensure(
      !previous?.manager || previous.manager === a.session,
      "已登记的迭代总管不能替换",
    );
  const workspace =
    previous?.workspace || (a.workspace ? str(a.workspace, "工作区 ID") : "");
  if (importing && !workspace) {
    const inv = await env.inventory();
    ensure(!inv.truncated, "Orca 工作区列表不完整，请刷新后重试");
    return missing(
      "workspace",
      "请选择原 Orca 工作区，按完整 ID 核对。已登记的版本会自动沿用原 ID。",
      inv.workspaces
        .filter(
          (w) =>
            (!w.hostId || w.hostId === "local") &&
            w.path === p.root &&
            (!w.projectId || w.projectId === p.orcaProject) &&
            !s.iterations.some((i) => i !== previous && i.workspace === w.id),
        )
        .slice(0, 30)
        .map(({ id, name }) => ({ id, name })),
    );
  }
  ensure(
    !workspace ||
      !s.iterations.some((i) => i !== previous && i.workspace === workspace),
    "该原工作区已绑定其他版本",
  );
  const tasks = a.tasks;
  if (tasks !== undefined) plain(tasks);
  const reuse = !!previous?.manager;
  if (reuse) {
    const w = await resolveWorkspace(s, p, previous, workspace, env);
    ensure(previous.selector === selector(w), "原工作区选择器已变化");
    ensure(
      (await env.native.show(previous.manager, w.id)) === previous.manager,
      "原迭代总管归属未核实",
    );
  }
  const plan = await initialize(
    s,
    p,
    {
      project: p.id,
      version,
      ...(previous ? { iteration: previous.id } : {}),
      mode: reuse ? "record" : workspace ? "existing" : "shared",
      ...(workspace && !reuse ? { workspace } : {}),
      ...(a.session && !reuse
        ? { bindings: { iteration: str(a.session, "迭代总管会话 ID") } }
        : {}),
      ...(tasks !== undefined ? { tasks: { ...tasks, snapshot: false } } : {}),
      ...(a.links !== undefined ? { links: a.links } : {}),
      createRequirements: false,
      delegate: !reuse,
    },
    env,
  );
  return {
    detail: [
      plan.detail,
      ...(reuse
        ? ["原工作区与迭代总管已核实。仅增量登记，保留原角色授权。"]
        : []),
      "需求只登记到看板。需要开始时，由本版迭代总管使用 /open-requirements 点名开会话。",
    ].join("\n"),
    target: plan.iteration.id,
    proof: hash([plan.proof, workspace, previous?.manager, p.id, version]),
    data: { project: p.id, iteration: plan.iteration.id, version },
    run: plan.run,
  };
}

export function planCalibration(s: Snapshot, a: Args, editor: string) {
  const { p, i, t } = context(s, a);
  ensure(
    p?.enabled &&
      p.host === "local" &&
      i &&
      t &&
      a.project === p.id &&
      a.iteration === i.id &&
      a.ticket === t.id &&
      !a.once &&
      !a.level,
    "请明确选择本机项目、版本、需求和阶段",
  );
  const { stage, record, unchanged, automationRevoked } = calibrateStage(
    s,
    a,
    editor,
  );
  const data = { stage: stage.id, state: record.state, unchanged };
  return {
    detail: unchanged
      ? undefined
      : [
          "校准阶段 · " + i.version + " · " + t.id + " " + short(t.title),
          stage.label + " · " + record.state,
          "来源 " + clean(record.source) + " · 依据 " + clean(record.evidence),
          "保留原生回执和验收记录。" +
            (automationRevoked ? "暂停原自动推进，需重新授权。" : "") +
            "本次没有派工。",
        ].join("\n"),
    proof: hash([
      record.stage,
      record.state,
      record.source,
      record.evidence,
      record.basis,
      record.editor,
    ]),
    target: t.id,
    data,
  };
}

async function managerConversation(
  s: Snapshot,
  a: Args,
  actor: string,
  command: Name,
  env: Environment,
): Promise<ConversationPlan> {
  ensure(chatPattern.test(actor), "请在原迭代总管或需求总管会话执行");
  const role = [
    ...s.iterations
      .filter((i) => i.manager === actor)
      .map((i) => ({ i, t: undefined as Ticket | undefined })),
    ...(command === "set-stage"
      ? s.ledger.tickets
          .filter((t) => s.management[t.id].manager === actor)
          .map((t) => ({ i: find(s.iterations, t.iteration, "版本"), t }))
      : []),
  ];
  ensure(role.length === 1, "未核实唯一角色，请用原迭代总管或需求总管会话");
  const { i, t } = role[0];
  const p = find(s.projects, i.project, "项目");
  ensure(
    p.enabled && p.host === "local" && hasAccess(i),
    "本版角色授权未开启或已到期，请在面板核对",
  );
  ensure(!a.project || a.project === p.id, "不能跨项目操作");
  ensure(!a.iteration || a.iteration === i.id, "不能跨迭代操作");
  const w = await resolveWorkspace(s, p, i, i.workspace, env);
  ensure(
    i.selector === selector(w) &&
      (await env.native.show(actor, w.id)) === actor,
    "原会话归属无法核实",
  );
  const list = () =>
    s.ledger.tickets
      .filter((row) => row.iteration === i.id)
      .map(({ id, title }) => ({
        id,
        title,
        managerBound: !!s.management[id].manager,
      }));
  if (command === "open-requirements") {
    if (!a.tickets)
      return missing(
        "tickets",
        "这次要开哪几条需求？请点名或选择稳定需求 ID。",
        list(),
      );
    const plan = await planManagerBatch(s, i, a, env);
    return {
      detail: plan.detail,
      proof: plan.proof,
      target: i.id,
      data: plan.items,
      run: plan.run,
    };
  }
  ensure(!t || !a.ticket || a.ticket === t.id, "需求总管只能校准本需求");
  if (!t && !a.ticket) return missing("ticket", "要校准哪一条需求？", list());
  const ticket = t ?? find(s.ledger.tickets, a.ticket, "需求");
  ensure(ticket.iteration === i.id, "需求与本迭代不匹配");
  if (!a.stage)
    return missing(
      "stage",
      "要校准哪个阶段？",
      pipeline(s, { ticket: ticket.id }).map(({ stage }) => ({
        id: stage.id,
        label: stage.label,
      })),
    );
  if (!a.state)
    return missing(
      "state",
      "请提供实际状态：未开始、进行中、待核对或已核实完成。",
    );
  if (!a.source) return missing("source", "这项历史进度来自哪里？");
  if (!a.evidence) return missing("evidence", "请提供可复核的依据。");
  return planCalibration(
    s,
    { ...a, project: p.id, iteration: i.id, ticket: ticket.id },
    actor,
  );
}

export async function planConversation(
  s: Snapshot,
  a: Args,
  actor: string,
  env: Environment,
): Promise<ConversationPlan> {
  const name = a.command as Name;
  ensure(
    typeof name === "string" && Object.hasOwn(commands, name),
    "未知 SprintKit 指令",
  );
  ensure(
    Object.keys(a).every(
      (key) => key === "command" || commands[name].includes(key),
    ),
    "指令含不支持的字段，请核对参数",
  );
  if (name === "open-requirements" || name === "set-stage")
    return managerConversation(s, a, actor, name, env);

  const [, botId, session] = actor.match(stewardPattern) ?? [];
  ensure(botId && session, "请在本机迭代管家的原 Orca Bot 会话执行");
  ensure(
    (await env.native.verifyBotChat(botId, session)) === session,
    "无法核实原 Bot 会话",
  );
  const assigned = s.projects.filter((p) => projectBot(s, p)?.id === botId);
  ensure(assigned.length <= 1, "该管家存在多个项目绑定，请先核对");
  const { selected, current } = s;
  const p = assigned[0];
  let plan: ConversationPlan;
  if (name === "setup-project") plan = await setupProject(s, a, botId, p, env);
  else {
    if (!p)
      return {
        data: {
          missing: "project",
          question: "请先在此管家运行 /setup-project。",
        },
      };
    ensure(
      p.enabled && p.host === "local" && (!a.project || a.project === p.id),
      "管家只可处理已绑定项目",
    );
    ensure((await stewardFor(s, p, env)) === botId, "无法核实本机原管家绑定");
    plan = await enterIteration(s, p, a, name === "import-iteration", env);
  }
  s.selected =
    selected || (name === "setup-project" && plan.detail ? plan.target! : "");
  s.current = current;
  return plan;
}
