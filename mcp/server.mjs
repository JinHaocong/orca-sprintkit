import { invoke, current, connect } from '../sprintkit/scripts/role.mjs'
import { createInterface } from 'node:readline'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'

const operations = [
  'context',
  'act',
  'progress',
  'steward',
  'onboarding',
  'agents',
  'roster',
  'setup',
  'versions',
  'directories',
  'skillDirectory',
  'installedSkills',
  'manifest',
  'importManifest',
  'batch',
  'initialize',
  'references',
  'renameHistory',
  'read',
  'inspectScope',
  'inventory',
  'scan',
  'detect',
  'discover',
  'effective',
  'report',
  'bots',
  'show',
  'export',
  'project',
  'children',
  'edit',
  'legacy',
  'file',
  'select',
  'bind',
  'register',
  'refresh',
  'iteration',
  'rename',
  'manager',
  'bot',
  'offer',
  'targets',
  'config',
  'savePreset',
  'import',
  'link',
  'scope',
  'block',
  'accept',
  'release',
  'open',
  'dispatch',
  'collect',
  'check',
  'record',
  'readWorker',
  'proposeBot',
  'renameWorkspace',
  'backup',
  'outbox',
  'ack',
]
const tool = {
  name: 'sprintkit',
  description:
    'SprintKit 迭代协作。绑定会话先用 context 读取自己的摘要，细项按 revision 和 section 读取 assignments、work、materials、boundary、criteria 或 stages。迭代总管用 assignments 查询本版需求及总管绑定。按当前 revision 传 args.ticket 可只读查看某条需求的 summary、work、criteria、stages 或专属 materials。省略 ticket 的 materials 是版本资料。查看单条链接时传相同范围的 index。只有获授权的本人以 act 和 ref 接续交接或阶段，管家用 steward，需求总管用 progress。用户管理入口的 read 仅返回目录，inspectScope 传 iteration 或 ticket 核对资料和任务。onboarding 查询项目引导进度，agents 与 roster 只读检测。setup 的 action 为 entry、finish、skip 或 cancelOffer。绑定须核对本机用途、完整 ID 与 proof。仅明确新建才用 offer，原生卡片待本人批准。versions 查询文件夹版本。initialize 使用 record 仅登记、shared 原目录开版本、existing 按 ID 复用，独立目录用 folder 和 dedicated:true。references 仅维护资料。用户授权新阶段后用 dispatch 和 viaManager:true 交原需求总管本人提交，回复后用 collect 传同一 ticket 和 stage 核对，不重复派工。写操作先展示 preview，获得授权后以原参数和 confirm 再调用。',
  inputSchema: {
    type: 'object',
    properties: {
      op: { type: 'string', enum: operations },
      args: { type: 'object' },
      revision: { type: 'integer', minimum: 0 },
      confirm: { type: 'string' },
    },
    required: ['op'],
    additionalProperties: false,
  },
}

export async function call(command, dir) {
  const actor = current()
  return connect(actor && command.op !== 'role' ? { ...command, caller: actor } : command, dir, 'endpoint')
}
export async function rpc(message, send = call) {
  const { id, method, params } = message
  if (id === undefined) return
  const reply = { jsonrpc: '2.0', id }
  if (method === 'initialize')
    return {
      ...reply,
      result: {
        protocolVersion: ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'].includes(
          params?.protocolVersion,
        )
          ? params.protocolVersion
          : '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'sprintkit', version: '2.3.0' },
      },
    }
  if (method === 'ping') return { ...reply, result: {} }
  if (method === 'tools/list') return { ...reply, result: { tools: [tool] } }
  if (method !== 'tools/call') return { ...reply, error: { code: -32601, message: '不支持此方法' } }
  if (params?.name !== tool.name || !operations.includes(params.arguments?.op))
    return { ...reply, error: { code: -32602, message: '操作无效' } }
  let answer
  try {
    const { op, args = {}, revision } = params.arguments
    if ('caller' in params.arguments || 'actor' in args) throw Error('身份由宿主提供')
    answer = ['context', 'act', 'progress', 'steward'].includes(op)
      ? await invoke({ ...args, action: op, revision: revision ?? args.revision }, send)
      : await send(params.arguments)
  } catch {
    answer = {
      error: '未连通或身份不可核实。原会话可用配套 Skill 核对本版授权，已提交的操作先回查，勿重复派工。',
    }
  }
  const { state, ...rest } = answer
  const result =
    params.arguments.op === 'read' ? answer : { ...rest, revision: state?.revision ?? rest.revision }
  return {
    ...reply,
    result: { content: [{ type: 'text', text: JSON.stringify(result) }], isError: !!answer.error },
  }
}
// 心跳只表示本地 stdio 客户端存活，身份与权限仍由每次请求单独核对。
export async function serve() {
  const id = randomUUID()
  let client = '',
    timer,
    sending
  function ping() {
    if (sending || !client) return
    sending = connect({ op: 'mcpPresence', args: { id, name: client } }, undefined, 'endpoint')
      .catch(() => {})
      .finally(() => {
        sending = undefined
      })
  }
  try {
    for await (const line of createInterface({ input: process.stdin })) {
      try {
        const message = JSON.parse(line)
        if (message.method === 'initialize' && message.id !== undefined && !timer) {
          const raw = message.params?.clientInfo?.name
          client = typeof raw === 'string' && /^[a-zA-Z0-9._ -]{1,64}$/.test(raw) ? raw : 'unknown'
          ping()
          timer = setInterval(ping, 10_000)
          timer.unref()
        }
        // 只重连心跳。变更命令和不确定的原生操作永不自动重发。
        if (message.method === 'tools/call') ping()
        const result = await rpc(message)
        if (result) process.stdout.write(JSON.stringify(result) + '\n')
      } catch {
        process.stdout.write(
          JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON 无效' } }) + '\n',
        )
      }
    }
  } finally {
    clearInterval(timer)
    if (client) {
      await sending
      await connect({ op: 'mcpGoodbye', args: { id } }, undefined, 'endpoint').catch(() => {})
    }
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await serve()
