import { execFile } from 'node:child_process'
import { createConnection } from 'node:net'
import { lstat, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// 在调用会话中使用宿主提供的身份。调用参数不能覆盖本机、身份、工作区或可执行文件。
const cli =
  process.env.ORCA_CLI_COMMAND ||
  (process.env.ORCA_DEV_REPO_ROOT
    ? 'orca-dev'
    : process.platform === 'linux' && !process.env.ORCA_TERMINAL_HANDLE
      ? 'orca-ide'
      : 'orca')
export const current = () => {
  const id = process.env.ORCA_AGENT_SESSION_ID
  return id ? (id.startsWith('orca_session_id:') ? id : 'orca_session_id:' + id) : ''
}
export async function connect(command, dir = join(homedir(), '.sprintkit'), channel = 'roles') {
  const info = await lstat(dir)
  if (!info.isDirectory() || info.mode & 0o077 || info.uid !== process.getuid?.())
    throw Error('本机通道目录权限不符')
  const name = await readFile(join(dir, channel), 'utf8')
  if (!/^ipc-[\da-f-]{12}$/.test(name)) throw Error('角色通道不可用')
  const path = join(dir, name)
  const meta = await lstat(path)
  if (!meta.isSocket() || meta.uid !== process.getuid?.()) throw Error('无法核实角色通道')
  return new Promise((resolve, reject) => {
    const socket = createConnection(path, () => socket.write(JSON.stringify(command) + '\n'))
    let body = ''
    socket.setEncoding('utf8').setTimeout(120000, () => socket.destroy(Error('等待超时')))
    socket
      .on('error', reject)
      .on('data', (chunk) => (body += chunk))
      .on('end', () => {
        try {
          resolve(JSON.parse(body))
        } catch {
          reject(Error('结果未确认'))
        }
      })
  })
}
function run(argv, body) {
  return new Promise((resolve) => {
    const child = execFile(
      cli,
      argv,
      { shell: false, timeout: 120000, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
      (error, out) => {
        try {
          const decoded = JSON.parse(out)
          if (error || decoded.ok !== true) return resolve({ ok: false, error: decoded.error })
          resolve(decoded)
        } catch {
          resolve({ ok: false })
        }
      },
    )
    child.stdin.on('error', () => {})
    child.stdin.end(body)
  })
}
async function botSelf() {
  const response = await run(['bot', 'list', '--environment', 'local', '--json'])
  const data = response.result
  const bots = data?.bots?.filter(
    (x) => x.self === true && !x.server && !x.paused && !x.disabled && !x.remote && !x.offline,
  )
  if (!response.ok || data.partial || data.truncated || data.nextCursor || bots?.length !== 1)
    throw Error('请在原本机管家会话执行')
  return 'bot:' + (bots[0].id ?? bots[0].botId)
}
export async function conversationCaller(args) {
  const chat = current()
  if (!chat) throw Error('未取得本机原会话身份，请在 Orca 原会话执行 SprintKit 指令。')
  return ['setup-project', 'new-iteration', 'import-iteration'].includes(args?.command)
    ? (await botSelf()) + '@' + chat
    : chat
}

async function conversationFromStdin() {
  let input = ''
  process.stdin.setEncoding('utf8')
  for await (const chunk of process.stdin) {
    input += chunk
    if (input.length > 512 * 1024) throw Error('请求过大，请拆分数据')
  }
  const { args, revision, confirm } = JSON.parse(input)
  const caller = await conversationCaller(args)
  return connect({ op: 'conversation', args, revision, confirm, caller }, undefined, 'endpoint')
}

export async function invoke(args, send = connect) {
  const { action, ref, section, revision, index, project, iteration, ticket, stage } = args
  if (
    !['act', 'steward', 'context', 'progress'].includes(action) ||
    ((action === 'act' || action === 'steward') && !/^[a-f0-9]{8}$/.test(ref))
  )
    throw Error('请核对动作和交接短号')
  const actor = action === 'steward' ? await botSelf() : current()
  if (!actor) throw Error('未取得本机原会话身份。请在原会话使用 SprintKit 技能。')
  const base = { actor, ref, action: action === 'steward' ? 'act' : action }
  let result = await send({
    op: 'role',
    args: { ...base, section, revision, index, project, iteration, ticket, stage },
  })
  // 每次只能领取已预览的单个动作。结果不明时只回传事实，不重试。
  for (let n = 0; result.step; n++) {
    const { argv, body } = result.step
    if (
      action !== 'act' ||
      n > 1 ||
      argv[0] !== 'orchestration' ||
      !['run-create', 'worker-start', 'send', 'worker-keep-open'].includes(argv[1]) ||
      (argv[1] === 'worker-keep-open' && n !== 1) ||
      (n === 1 && argv[1] === 'run-create') ||
      argv.some((arg) =>
        [
          '--from',
          '--on',
          '--on-client',
          '--pairing-code',
          '--terminal',
          '--retry-request',
          '--dispatch-capability',
        ].includes(arg),
      ) ||
      argv.at(-1) !== '--json' ||
      argv.at(-2) !== '--full' ||
      argv.at(-3) !== 'local' ||
      argv.at(-4) !== '--environment'
    )
      throw Error('拒绝未授权命令，请回到面板核对。')
    const envelope = await run(argv, body)
    result = await send({ op: 'role', args: { ...base, action: 'receipt', envelope } })
  }
  return result
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [, , action, arg, revision, index] = process.argv
    const result = action === 'conversation'
      ? await conversationFromStdin()
      : await invoke({
          action,
          ...(action === 'context'
            ? {
                section: arg,
                revision: revision === undefined ? undefined : parseInt(revision, 10),
                index: index === undefined ? undefined : parseInt(index, 10),
              }
            : { ref: arg }),
        })
    if (result.error) process.exitCode = 1
    console.log(result.message || result.error || JSON.stringify(result))
  } catch (e) {
    process.exitCode = 1
    console.error(
      e.message.startsWith('未取得')
        ? e.message
        : '本机角色通道不可用或结果未知。请在面板核对本版授权和原操作，勿重发。',
    )
  }
}
