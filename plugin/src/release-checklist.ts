import type { Args } from "./domain.ts";
import { ensure, plain, str } from "./settings.ts";
import type { Iteration, Snapshot } from "./state.ts";

export interface ReleaseChecklist {
  tickets: string[];
  branch: string;
  build: string;
  environment: string;
  evidence: string;
  outstanding: string;
  receipt: string;
  at: string;
  revision: number;
}

function text(value: unknown, label: string, limit: number, optional = false) {
  if (
    optional &&
    (value === undefined || (typeof value === "string" && !value.trim()))
  )
    return "";
  const normalized = str(value, label);
  ensure(normalized.length <= limit, label + "最长 " + limit + " 字符");
  return normalized;
}

function fields(value: Args) {
  const { tickets } = value;
  ensure(
    Array.isArray(tickets) && tickets.length > 0 && tickets.length <= 500,
    "请选择 1 至 500 项需求",
  );
  ensure(
    tickets.every((id) => str(id, "需求 ID") === id),
    "需求 ID 不允许首尾空白",
  );
  ensure(new Set(tickets).size === tickets.length, "提测范围含重复需求");
  const branch = text(value.branch, "分支", 256, true);
  const build = text(value.build, "构建或提交", 256, true);
  ensure(branch || build, "请填写分支或构建");
  return {
    tickets: tickets as string[],
    branch,
    build,
    environment: text(value.environment, "提测环境", 256),
    evidence: text(value.evidence, "验证证据", 2000),
    outstanding: text(value.outstanding, "已知遗留", 2000),
    receipt: text(value.receipt, "外部提测回执", 1024, true),
  };
}

/** 提测由外部系统完成，此处只确认范围并登记用户提供的回执。 */
export function planReleaseChecklist(
  s: Snapshot,
  i: Iteration,
  args: Args,
  at = new Date(),
) {
  ensure(
    args.project === i.project &&
      args.iteration === i.id &&
      !args.ticket &&
      !args.level &&
      !args.once,
    "请选择明确的项目和迭代",
  );
  const candidate = fields(args);
  const ids = new Set(candidate.tickets);
  const selected = s.ledger.tickets.filter(
    (t) => t.iteration === i.id && ids.has(t.id),
  );
  ensure(
    selected.length === candidate.tickets.length,
    "提测范围含其他迭代或已失效的需求",
  );
  const project = s.projects.find((p) => p.id === i.project);
  ensure(project, "找不到所属项目");
  const record: ReleaseChecklist = {
    ...candidate,
    tickets: selected.map((t) => t.id),
    at: at.toISOString(),
    revision: s.revision,
  };
  const previous = i.releaseChecklist;
  if (previous?.receipt && previous.receipt === record.receipt) {
    // 一个外部回执只能证明原来的提测范围和基线。
    ensure(
      JSON.stringify(fields({ ...previous })) ===
        JSON.stringify(fields({ ...record })),
      "此回执已用于原提测清单。修改范围或基线后请填写新回执",
    );
  }
  const preview = [
    project.name +
      " · " +
      i.version +
      (record.receipt ? " · 登记外部提测回执" : " · 保存提测草稿"),
    "纳入范围（" + selected.length + " 项）",
    ...selected.map((t) => "• " + t.externalId + " " + t.title),
    "分支 · " + (record.branch || "未填写"),
    "构建或提交 · " + (record.build || "未填写"),
    "提测环境 · " + record.environment,
    "验证证据 · " + record.evidence,
    "已知遗留 · " + record.outstanding,
    "外部回执 · " + (record.receipt || "待登记"),
    "此次仅保存迭代记录，不发送提测或调整需求验收状态。",
  ].join("\n");
  return { record, preview };
}

export function releaseChecklist(i: Iteration | undefined) {
  return i?.releaseChecklist;
}

export function validateReleaseChecklist(value: unknown) {
  plain(value);
  const validated = fields(value);
  for (const key of [
    "branch",
    "build",
    "environment",
    "evidence",
    "outstanding",
    "receipt",
  ] as const)
    ensure(value[key] === validated[key], "提测清单字段无效");
  ensure(
    typeof value.revision === "number" &&
      Number.isSafeInteger(value.revision) &&
      value.revision >= 0 &&
      typeof value.at === "string" &&
      Number.isFinite(Date.parse(value.at)),
    "提测清单的时间或修订无效",
  );
}
