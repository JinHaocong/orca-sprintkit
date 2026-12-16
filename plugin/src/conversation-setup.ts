import type { Args } from "./domain.ts";
import { stewardFor } from "./initialize.ts";
import { planSetup } from "./onboarding.ts";
import type { ManagerMcpStatus } from "./role-access.ts";
import { ensure } from "./settings.ts";
import { projectBot } from "./setup.ts";
import type { Iteration, Project, Snapshot } from "./state.ts";
import { hash } from "./store.ts";
import type { Environment } from "./versions.ts";
import { planConversationSkills } from "./conversation-skills.ts";

export type PrepareConversationSkills = typeof planConversationSkills;

export type ConversationStatus = {
  state: "needs-bot" | "needs-skills" | "needs-mcp" | "ready" | "blocked";
  bot?: { id: string; name: string };
  skillsReady: boolean;
  bridgeEnabled: boolean;
  bridgeReady: boolean;
  registered: boolean | null;
  message: string;
};

export function conversationProject(p: Project | undefined, args: Args) {
  ensure(
    p?.enabled &&
      p.host === "local" &&
      args.project === p.id &&
      !args.ticket &&
      !args.once &&
      !args.level,
    "请选择明确的本机项目",
  );
  return p;
}

export async function verifiedConversationBot(
  s: Snapshot,
  p: Project,
  env: Environment,
) {
  const id = projectBot(s, p)?.id;
  ensure(
    id && !s.projects.some((q) => q.id !== p.id && projectBot(s, q)?.id === id),
    "管家尚未唯一绑定本项目，请核对原记录",
  );
  return stewardFor(s, p, env);
}

export async function conversationStatus(
  s: Snapshot,
  p: Project,
  env: Environment,
  prepare: PrepareConversationSkills,
): Promise<ConversationStatus> {
  const base = {
    bridgeEnabled: s.bridge,
    skillsReady: false,
    bridgeReady: false,
    registered: null,
  };
  const bot = projectBot(s, p);
  if (!bot?.id)
    return {
      ...base,
      state: "needs-bot",
      message: "请先创建或选择本项目的迭代管家。",
    };
  const identity = {
    ...base,
    bot: { id: bot.id, name: bot.name || "迭代管家" },
  };
  let ready: boolean;
  try {
    const botId = await verifiedConversationBot(s, p, env);
    ready = (await prepare({ projectRoot: p.root, botId })).ready;
  } catch (e) {
    return {
      ...identity,
      state: "blocked",
      message: e instanceof Error ? e.message : "无法核实本机 Skill。",
    };
  }
  const mcp: ManagerMcpStatus | undefined = await env
    .mcpStatus?.(true)
    .catch(() => undefined);
  const status = {
    ...identity,
    skillsReady: ready,
    bridgeReady: !!(s.bridge && mcp?.ready),
    registered: mcp?.registered ?? null,
  };
  if (!ready)
    return {
      ...status,
      state: "needs-skills",
      message: "本项目和管家的配套 Skill 尚未装齐。",
    };
  if (!status.bridgeReady || status.registered !== true)
    return {
      ...status,
      state: "needs-mcp",
      message: s.bridge
        ? "Skill 已就位。请刷新本机桥接并核对 Orca「设置 → MCP 服务器 → 来自插件」。"
        : "Skill 已就位。请启用本机 MCP 桥接。",
    };
  return {
    ...status,
    state: "ready",
    message: "项目和管家的 Skill、本机桥接均已就位。进入管家对话即可开始。",
  };
}

export async function planEnableConversation(
  s: Snapshot,
  p: Project,
  i: Iteration | undefined,
  args: Args,
  env: Environment,
  prepare: PrepareConversationSkills,
) {
  ensure(args.id || projectBot(s, p)?.id, "请先创建或选择本项目的迭代管家");
  if (!args.id) await verifiedConversationBot(s, p, env);
  const before = s.bridge;
  const onboarding = await planSetup(
    s,
    p,
    i,
    { ...args, action: "finish", bind: true },
    env,
  );
  const bot = projectBot(s, p);
  ensure(bot?.id && bot.proof, "未能核实本项目的原管家");
  const plan = await prepare({ projectRoot: p.root, botId: bot.id });
  s.bridge = true;
  return {
    detail: [
      onboarding,
      ...plan.preview,
      before
        ? "沿用已开启的本机 MCP 桥接。"
        : "启用本机 MCP 桥接，适用于本机所有 SprintKit 项目。同一系统账户下的客户端可以连接。",
      "本次设置只建立对话入口。版本、分工和派工由你在后续对话中分别确认。",
    ].join("\n"),
    proof: hash([p.id, bot.id, bot.proof, plan.proof]),
    run: plan.run,
  };
}
