import {
  lstat,
  mkdir,
  readFile,
  rmdir,
  unlink,
  writeFile,
} from "node:fs/promises";
import { isAbsolute, join } from "node:path";

const commands = [
  "setup-project",
  "new-iteration",
  "import-iteration",
  "open-requirements",
  "set-stage",
];
const support = "sprintkit-command-support";
const files = [
  ...commands.map((name) => ({ dir: name, name: "SKILL.md" })),
  { dir: support, name: "conversation.md" },
  {
    dir: support,
    name: "role.mjs",
    source: new URL("./role.mjs", import.meta.url),
  },
];
const info = (path) =>
  lstat(path).catch((error) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });

async function install(destination) {
  if (!destination || !isAbsolute(destination))
    throw Error("请传入 Orca 当前目标 Bot 或项目的 Skills 目录绝对路径");
  const root = await info(destination);
  if (!root?.isDirectory() || root.isSymbolicLink())
    throw Error("请先从 Orca 打开或建立目标 Skills 目录");
  const directories = [...commands, support].map((dir) =>
    join(destination, dir),
  );
  const absent = new Set();
  for (const dir of directories) {
    const existing = await info(dir);
    if (!existing) absent.add(dir);
    else if (!existing.isDirectory() || existing.isSymbolicLink())
      throw Error("目标不是普通目录 " + dir);
  }
  const additions = [];
  for (const file of files) {
    const folder = join(destination, file.dir);
    const output = join(folder, file.name);
    const input =
      file.source ??
      new URL("../commands/" + file.dir + "/" + file.name, import.meta.url);
    const contents = await readFile(input);
    const existing = await info(output);
    if (existing) {
      if (
        !existing.isFile() ||
        existing.isSymbolicLink() ||
        !contents.equals(await readFile(output))
      )
        throw Error("已有不同内容，请先核对或备份原文件 " + output);
    } else {
      if (!absent.has(folder))
        throw Error("已有同名目录，请切换到无冲突的 Skills 目录 " + folder);
      additions.push({ output, contents });
    }
  }
  const written = [];
  const created = [];
  try {
    for (const dir of absent) {
      await mkdir(dir, { mode: 0o700 });
      created.push(dir);
    }
    for (const { output, contents } of additions) {
      await writeFile(output, contents, { flag: "wx", mode: 0o600 });
      written.push(output);
    }
  } catch (error) {
    for (const path of written.reverse()) await unlink(path).catch(() => {});
    for (const path of created.reverse()) await rmdir(path).catch(() => {});
    throw error;
  }
  return additions.length;
}

try {
  const count = await install(process.argv[2]);
  console.log(
    (count ? "已安装" : "已核对") +
      " SprintKit 英文指令。回 Orca 刷新技能或打开新会话。",
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
