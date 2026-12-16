import assert from "node:assert/strict";
import {
  lstat,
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
import { Core } from "../plugin/src/core.ts";
import { Native } from "../plugin/src/native.ts";
import { planConversationSkills } from "../plugin/src/conversation-skills.ts";
import type { ConversationStatus } from "../plugin/src/conversation-setup.ts";
import type { Args } from "../plugin/src/domain.ts";

const botId = "49710c60-a7ca-4445-94ec-de876d7b3a59";
const homeChat = "d31a87a6-6f27-4eb1-9cd0-3a66d8c0a91a";
const commands = [
  "setup-project",
  "new-iteration",
  "import-iteration",
  "open-requirements",
  "set-stage",
];

async function fixture(t: TestContext) {
  const home = await realpath(
    await mkdtemp(join(tmpdir(), "sprintkit-conversation-setup-")),
  );
  t.after(() => rm(home, { recursive: true, force: true }));
  const botDir = join(home, ".orca", "bots", "bot-test");
  const projectDir = join(home, "example-project");
  await mkdir(botDir, { recursive: true, mode: 0o700 });
  await mkdir(projectDir, { mode: 0o700 });
  await writeFile(
    join(botDir, "bot.json"),
    JSON.stringify({ id: botId, name: "项目测试管家" }),
  );
  const calls: string[][] = [];
  let registration: boolean | null = true;
  let duplicateHome = false;
  const bot = { id: botId, name: "项目测试管家", specialty: "仅负责初始化" };
  const native = new Native(async (args) => {
    calls.push(args);
    if (args[0] === "bot" && args[1] === "list") return { bots: [bot] };
    if (args[0] === "bot" && args[1] === "chats") {
      assert.equal(args[args.indexOf("--bot") + 1], botId);
      if (args[2] === "open") {
        assert.equal(args[3], homeChat);
        assert.ok(args.includes("--focus"));
        return { chatId: homeChat, focused: true };
      }
      const row = { id: homeChat, home: true, homeOf: "owner", closed: false };
      return { chats: duplicateHome ? [row, row] : [row] };
    }
    throw Error("unexpected host call " + args.join(" "));
  });
  const data = new Map<string, unknown>();
  const core: Core = new Core(
    {
      get: async (k) => structuredClone(data.get(k)),
      set: async (k, v) => {
        data.set(k, structuredClone(v));
      },
    },
    {
      inventory: async () => ({
        projects: [],
        workspaces: [],
        truncated: false,
      }),
      conversationSkills: (target) => planConversationSkills(target, { home }),
      mcpStatus: async () => {
        const { bridge } = await core.repo.load();
        return { enabled: bridge, ready: bridge, registered: registration };
      },
      open: async () => "",
      notify: async () => {},
    },
    native,
  );
  async function preview(op: string, args: Args) {
    return core.request({
      op,
      args,
      revision: (await core.repo.load()).revision,
    });
  }
  async function apply(op: string, args: Args) {
    const pre = await preview(op, args);
    assert.ok(pre.confirm, pre.error);
    const result = await core.request({
      op,
      args,
      confirm: pre.confirm,
      revision: pre.state.revision,
    });
    assert.equal(result.error, undefined);
    return result.state;
  }
  const s = await apply("project", { path: projectDir, name: "示例文件夹" });
  const project = s.projects[0].id;
  const candidate = (await native.roster()).bots[0];
  const args = {
    project,
    id: candidate.id,
    verified: true,
    proof: candidate.proof,
  };
  async function status() {
    const result = await core.request({
      op: "conversationStatus",
      args: { project },
    });
    assert.equal(result.error, undefined);
    return result.data as ConversationStatus;
  }
  return {
    core,
    preview,
    apply,
    status,
    args,
    project,
    projectDir,
    botDir,
    calls,
    setRegistration: (v: boolean | null) => {
      registration = v;
    },
    duplicateHome: () => {
      duplicateHome = true;
    },
  };
}

test("项目级启用对话一次确认完成管家、技能和桥接，版本留到对话创建", async (t) => {
  const x = await fixture(t);
  assert.equal((await x.status()).state, "needs-bot");
  const scope = { ...x.args, fields: { workflow: "Standard" } };
  const preview = await x.preview("enableConversation", scope);
  assert.ok(preview.confirm, preview.error);
  assert.match(preview.preview!, /本机 MCP/);
  const roots = [
    join(x.projectDir, ".agents", "skills"),
    join(x.botDir, "skills"),
  ];
  for (const root of roots) await assert.rejects(lstat(root), /ENOENT/);
  assert.equal((await x.core.repo.load()).bridge, false);

  const result = await x.core.request({
    op: "enableConversation",
    args: scope,
    confirm: preview.confirm,
    revision: preview.state.revision,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.state.bridge, true);
  assert.equal(result.state.projects[0].setup?.bot?.id, botId);
  assert.equal(result.state.projects[0].config.workflow, "Standard");
  assert.equal(result.state.iterations.length, 0);
  assert.equal(result.state.assignments.length, 0);
  for (const root of roots)
    for (const command of commands)
      assert.match(
        await readFile(join(root, command, "SKILL.md"), "utf8"),
        new RegExp("name: " + command),
      );

  const status = await x.status();
  assert.equal(status.state, "ready");
  assert.equal(status.bot?.id, botId);
  x.setRegistration(false);
  assert.equal((await x.status()).state, "needs-mcp");
  x.setRegistration(true);
  const again = await x.apply("enableConversation", { project: x.project });
  assert.equal(again.iterations.length, 0);

  const opened = await x.core.request({
    op: "openConversation",
    args: { project: x.project },
  });
  assert.equal(opened.error, undefined);
  assert.equal(opened.data, "已打开管家的主聊天");
  x.duplicateHome();
  const refused = await x.core.request({
    op: "openConversation",
    args: { project: x.project },
  });
  assert.match(refused.error!, /主聊天/);
  assert.equal(x.calls.filter((args) => args[2] === "open").length, 1);
});

test("有同名原文件时启用不覆盖内容，不开启桥接或提交管家绑定", async (t) => {
  const x = await fixture(t);
  const dir = join(x.projectDir, ".agents", "skills", "new-iteration");
  await mkdir(dir, { recursive: true });
  const original = join(dir, "SKILL.md");
  await writeFile(original, "用户已有的内容");
  const preview = await x.preview("enableConversation", x.args);
  assert.ok(preview.error);
  assert.equal(await readFile(original, "utf8"), "用户已有的内容");
  assert.equal((await x.core.repo.load()).bridge, false);
  assert.equal((await x.status()).state, "needs-bot");
  await assert.rejects(lstat(join(x.botDir, "skills")), /ENOENT/);
});
