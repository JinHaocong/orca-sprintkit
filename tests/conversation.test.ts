import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { promisify } from "node:util";
import { Core } from "../plugin/src/core.ts";
import type { Args } from "../plugin/src/domain.ts";
import { Native } from "../plugin/src/native.ts";
import type { Inventory } from "../plugin/src/projects.ts";
import { empty } from "../plugin/src/state.ts";

const botId = "bot-demo";
const chat = (id: string) => "orca_session_id:" + id;
const steward = "bot:" + botId + "@" + chat("steward-one");
const projectId = "0009007199254740993142";
const flag = (args: string[], key: string) => args[args.indexOf(key) + 1];
const exec = promisify(execFile);

function tasks(count: number) {
  return {
    source: "fixture",
    snapshot: true,
    pages: [
      {
        page: 1,
        totalPages: 1,
        items: Array.from({ length: count }, (_, n) => ({
          externalId: "task-" + (n + 1),
          title: "测试需求 " + (n + 1),
          owner: "测试用户",
          scope: "frontend",
        })),
      },
    ],
  };
}

async function fixture(t: TestContext) {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "sprintkit-conversation-")),
  );
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = {
    id: projectId,
    name: "匿名项目",
    path: root,
    kind: "folder",
    hostId: "local",
  };
  const inventory: Inventory = {
    projects: [project],
    workspaces: [],
    truncated: false,
  };
  const values = new Map<string, unknown>();
  const events: string[] = [];
  const workspaces: Args[] = [];
  const agents: Args[] = [];
  const addWorkspace = (name: string) => {
    const row = {
      id: projectId + "::" + root + "::workspace:" + randomUUID(),
      displayName: name,
      path: root,
      branch: "",
      isMainWorktree: false,
      parentWorktreeId: null,
    };
    workspaces.push(row);
    return row.id;
  };
  const addSession = (worktreeId: string, title: string) => {
    const sessionId = "manager-" + (agents.length + 1);
    const orcaSessionId = chat(sessionId);
    agents.push({
      kind: "chat",
      state: "done",
      sessionId,
      title,
      orcaSessionId,
      worktreeId,
    });
    return orcaSessionId;
  };
  const native = new Native(async (args) => {
    const op = args.slice(0, 2).join(" ");
    events.push(op);
    assert.equal(flag(args, "--environment"), "local");
    switch (op) {
      case "bot chats":
        assert.equal(flag(args, "--bot"), botId);
        return {
          bot: "测试管家",
          chats: [
            { id: "steward-one", closed: false },
            { id: "steward-two", closed: false },
          ],
        };
      case "bot list":
        return {
          bots: [{ id: botId, name: "测试管家", specialty: "仅用于测试项目" }],
        };
      case "repo show":
        return { repo: project };
      case "worktree list":
        return { worktrees: workspaces, truncated: false };
      case "worktree create":
        addWorkspace(flag(args, "--name"));
        return { worktree: workspaces.at(-1) };
      case "agent installed":
        return { agents: [{ id: "codex", default: true }] };
      case "agent list":
        return {
          agents: agents.filter(
            (a) => "id:" + a.worktreeId === flag(args, "--worktree"),
          ),
        };
      case "agent show":
        return { agents: agents.filter((a) => a.orcaSessionId === args[2]) };
      case "agent send":
        assert.ok(agents.some((a) => a.orcaSessionId === args[2]));
        return { accepted: true, requestId: "demo-delivery-" + events.length };
      case "agent launch": {
        const handle = addSession(flag(args, "--worktree").slice(3), "未命名");
        return {
          launch: {
            outcome: {
              kind: "structured",
              handle,
              sessionId: handle.slice("orca_session_id:".length),
            },
            prompt: { outcome: "journaled" },
          },
        };
      }
      case "chat rename":
        agents.find((a) => a.sessionId === flag(args, "--session"))!.title =
          flag(args, "--name");
        return { renamed: true };
      default:
        throw Error("未授权的宿主操作 " + op);
    }
  });
  const core = new Core(
    {
      get: async (key) => structuredClone(values.get(key)),
      set: async (key, value) => {
        values.set(key, structuredClone(value));
      },
    },
    {
      inventory: async () => structuredClone(inventory),
      open: async () => "",
      notify: async () => {},
    },
    native,
  );
  const state = empty();
  state.bridge = true;
  await core.repo.save(state, "fixture", "", "匿名测试");
  function call(
    args: Args,
    actor = steward,
    receipt: { revision?: number; confirm?: string } = {},
  ) {
    return core.client(
      { op: "conversation", args, ...receipt },
      actor,
    ) as Promise<{
      preview?: string;
      error?: string;
      revision?: number;
      confirm?: string;
      data?: Args;
    }>;
  }
  async function apply(args: Args, actor = steward) {
    const before = await call(args, actor);
    assert.ok(
      before.preview && before.confirm,
      before.error ?? JSON.stringify(before.data),
    );
    const answer = await call(args, actor, {
      revision: before.revision,
      confirm: before.confirm,
    });
    assert.equal(answer.error, undefined);
    return answer;
  }
  return { core, call, apply, events, agents, addWorkspace, addSession, root };
}

test("管家按原会话预览并登记项目，确认不可跨对话、改参数或重放", async (t) => {
  const x = await fixture(t);
  const args = { command: "setup-project", orcaProject: projectId };
  assert.equal(
    (await x.call({ command: "setup-project" })).data?.missing,
    "orcaProject",
  );
  assert.match(
    (await x.call(args, "bot:" + botId + "@" + chat("outside"))).error!,
    /原 Bot|本机/,
  );
  const view = await x.call(args);
  assert.ok(view.confirm && view.preview);
  assert.equal((await x.core.repo.load()).projects.length, 0);
  const receipt = { revision: view.revision, confirm: view.confirm };
  assert.match(
    (await x.call(args, "bot:" + botId + "@" + chat("steward-two"), receipt))
      .error!,
    /预览内容/,
  );
  const [first, second] = await Promise.all([
    x.call(args, steward, receipt),
    x.call(args, steward, receipt),
  ]);
  assert.equal(first.error, undefined);
  assert.match(second.error!, /修订冲突|重新预览/);
  const final = await x.core.repo.load();
  assert.equal(final.projects.length, 1);
  assert.equal(final.projects[0].setup?.bot?.id, botId);
  assert.equal(final.iterations.length, 0);
  assert.equal(x.agents.length, 0);
  assert.match(
    (await x.core.client({ op: "read" }, steward)).error!,
    /已绑定角色/,
  );
});

test("新开版登记 20 张卡，只在点名后创建两个需求总管，没有 Worker", async (t) => {
  const x = await fixture(t);
  await x.apply({ command: "setup-project", orcaProject: projectId });
  const ask = await x.call({ command: "new-iteration" });
  assert.equal(ask.data?.missing, "version");
  const args = {
    command: "new-iteration",
    version: "R42",
    tasks: tasks(20),
    links: [{ kind: "assignment", url: "https://example.invalid/assignment" }],
  };
  const prepared = await x.call(args);
  assert.ok(prepared.confirm, prepared.error);
  assert.equal(x.events.filter((x) => x === "worktree create").length, 0);
  await x.apply(args);
  const created = await x.core.repo.load();
  const i = created.iterations[0];
  assert.equal(i.version, "R42");
  assert.equal(created.ledger.tickets.length, 20);
  assert.equal(x.agents.length, 1);
  assert.equal(
    Object.values(created.management).filter((m) => m.manager).length,
    0,
  );
  const named = created.ledger.tickets.slice(2, 4).map(({ id }) => id);
  assert.match(
    (
      await x.call(
        { command: "open-requirements", tickets: named },
        chat("other"),
      )
    ).error!,
    /唯一角色/,
  );
  const next = await x.apply(
    { command: "open-requirements", tickets: named },
    i.manager,
  );
  assert.equal(next.data?.items?.length, 2);
  const state = await x.core.repo.load();
  assert.deepEqual(
    Object.entries(state.management)
      .filter(([, m]) => m.manager)
      .map(([id]) => id)
      .sort(),
    named.sort(),
  );
  const other = state.ledger.tickets.find((t) => !named.includes(t.id))!;
  await x.apply(
    {
      command: "set-stage",
      ticket: other.id,
      stage: "analysis",
      state: "进行中",
      source: "历史对话",
      evidence: "已核对分析记录",
    },
    i.manager,
  );
  assert.equal((await x.core.repo.load()).assignments.length, 0);
  assert.equal(x.agents.length, 3);
  assert.equal(
    x.events.some((op) => op.startsWith("orchestration ")),
    false,
  );
});

test("旧版接入沿用工作区和会话 ID，链接不生成任务且禁止跨版接管", async (t) => {
  const x = await fixture(t);
  await x.apply({ command: "setup-project", orcaProject: projectId });
  const workspace = x.addWorkspace("R43");
  const session = x.addSession(workspace, "旧版总管");
  const args = { command: "import-iteration", version: "R43" };
  assert.equal((await x.call(args)).data?.missing, "workspace");
  await x.apply({
    ...args,
    workspace,
    session,
    links: [{ kind: "prd", url: "https://example.invalid/old-prd" }],
  });
  const s = await x.core.repo.load();
  assert.equal(s.iterations[0].manager, session);
  assert.equal(s.iterations[0].workspace, workspace);
  assert.equal(s.iterations[0].links?.length, 1);
  assert.equal(s.ledger.tickets.length, 0);
  assert.match(
    (await x.call({ ...args, version: "R44", workspace })).error!,
    /已绑定其他版本/,
  );
  assert.equal(x.events.includes("worktree create"), false);
  assert.equal(x.events.includes("agent launch"), false);
});

test("指令 Skill 安装包重复运行不覆盖原内容", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "sprintkit-command-install-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const install = (path: string) =>
    exec(process.execPath, ["sprintkit/scripts/install-commands.mjs", path]);
  assert.match((await install(dir)).stdout, /已安装/);
  assert.match((await install(dir)).stdout, /已核对/);
  assert.match(
    await readFile(join(dir, "new-iteration/SKILL.md"), "utf8"),
    /^---\nname: new-iteration/,
  );
  assert.match(
    await readFile(join(dir, "sprintkit-command-support/role.mjs"), "utf8"),
    /conversationCaller/,
  );
  const conflict = join(dir, "conflict");
  await mkdir(join(conflict, "import-iteration"), { recursive: true });
  await writeFile(join(conflict, "import-iteration/SKILL.md"), "用户原稿");
  await assert.rejects(install(conflict), /已有不同内容/);
  assert.equal(
    await readFile(join(conflict, "import-iteration/SKILL.md"), "utf8"),
    "用户原稿",
  );
  await assert.rejects(
    readFile(join(conflict, "setup-project/SKILL.md")),
    /ENOENT/,
  );
});
