import type { OrcaWorkerApi } from 'orca/worker'
import type { Core } from './core.ts'
import type { Snapshot, Iteration } from './state.ts'
import { ensure } from './settings.ts'
import { boardView, version, type BoardRequest, type Selection, type BoardResult } from './board-model.ts'
import { bookmark, verifyBookmark } from './board-file.ts'

/** 选择只是视图状态，不写账本。始终用迭代 ID 和项目 ID，切换版本时不改其他标签的目标。 */
export function boardHub(orca: OrcaWorkerApi, core: Core, dismissCenter?: () => void) {
  const choices = new Map<string, Selection>()
  const opening = new Map<string, Promise<string>>()
  let active = '',
    current = '',
    intent = 0,
    seq = 0
  function changed(s: Snapshot) {
    if (current !== s.current) {
      current = s.current
      active = current
      intent++
    }
  }
  function publish(i: Iteration) {
    active = i.id
    orca.panels.post('selection', { project: i.project, iteration: i.id, seq: ++seq })
  }
  async function open(s: Snapshot, i: Iteration) {
    const p = s.projects.find((p) => p.id === i.project)!
    const hint = '请切回该版本的已有标签，或点标签栏「＋ → SprintKit」。在 SprintKit 右栏 → 设置可固定入口。'
    if (!i.boardPath) {
      if (i.id !== s.current) return '请在「迭代」中先切到 ' + i.version + '。' + hint
      return p.name + ' · ' + i.version + ' 未固定入口。' + hint
    }
    const location = await verifyBookmark(s, p, i, i.boardPath, {
      repo: core.repo,
      native: core.native,
      inventory: core.host.inventory,
    })
    const latest = await core.repo.load()
    ensure(latest.revision === s.revision, '版本已更新，请重试')
    ensure(
      (await orca.host.call('workspace.open', { workspaceId: location.workspaceId })).opened,
      '工作区打开失败',
    )
    ensure((await orca.host.call('editor.open', location)).opened, '宿主未确认打开文件')
    return '已请求打开 ' + p.name + ' · ' + i.version + '。如显示源码，请切换至「SprintKit」。'
  }
  async function handle(input: BoardRequest): Promise<BoardResult> {
    try {
      const answer = await core.request({ op: 'read' })
      if (answer.error) throw Error(answer.error)
      const s = answer.state
      if (input.op !== 'view') changed(s)
      if (input.op === 'focus') {
        // 旧标签的迟到焦点不能把新版本的右栏拉回旧版本。
        if (input.revision !== undefined && input.revision !== s.revision) return { revision: s.revision }
        const i = version(s, input.target)
        intent++
        dismissCenter?.()
        if (active !== i.id) publish(i)
        return { message: '已定位版本', revision: s.revision }
      }
      if (input.op === 'choose') {
        ensure(input.revision === s.revision, '数据已更新，请刷新后重新选择')
        const x = input.selection,
          i = version(s, x)
        ensure(typeof x.ticket === 'string' && typeof x.stage === 'string', '选择标识必须为文本')
        const view = boardView(s, i, x)
        const row = view.tickets.find((t) => t.id === x.ticket)
        ensure(
          (!x.ticket && !x.stage) || (row && (!x.stage || row.stages.some((st) => st.id === x.stage))),
          '原需求或阶段已变化，请刷新',
        )
        choices.set(i.id, { project: i.project, iteration: i.id, ticket: x.ticket, stage: x.stage })
        intent++
        dismissCenter?.()
        publish(i)
        return { view }
      }
      if (input.op === 'launch') {
        ensure(input.revision === undefined || input.revision === s.revision, '版本已更新，请刷新后重试')
        const i = input.target ? version(s, input.target) : s.iterations.find((row) => row.id === s.current)
        if (!i) return { message: '请点标签栏「＋ → SprintKit」，从工作台接入项目并选择迭代。' }
        const request = ++intent
        let action = opening.get(i.id)
        if (!action) {
          action = open(s, i).finally(() => opening.delete(i.id))
          opening.set(i.id, action)
        }
        const message = await action
        if (request === intent && (i.boardPath || i.id === s.current)) publish(i)
        return { message }
      }
      ensure(input.op === 'view', '未知看板操作')
      const token = input.document?.trim()
      const i = token
        ? s.iterations.find((row) => bookmark(row) === token)
        : input.target
          ? version(s, input.target)
          : s.iterations.find((row) => row.id === (input.document === undefined && current === s.current ? active : s.current))
      ensure(!token || i, '此入口与本机迭代不匹配。请在 SprintKit 右栏 → 设置重新导出。')
      return { view: boardView(s, i, i ? choices.get(i.id) : undefined) }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }
  orca.panels.handle('board', async (input) => JSON.parse(JSON.stringify(await handle(input))))
  orca.commands.register('openBoard', async () => {
    const r = await handle({ op: 'launch' })
    return r.error ? r.error + '。可先用标签栏「＋ → SprintKit」。' : r.message
  })
  return changed
}
