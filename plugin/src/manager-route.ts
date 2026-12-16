import type { Start, Args } from './domain.ts'
import { ensure } from './settings.ts'

import { short } from './words.ts'
export const managerSpec = (start: Start, id: string) => '阶段单 ' + id + '\n' + start.spec
export function managerBrief(id: string, label: string, mode: string, version: string, title: string) {
  return (
    short(version) +
    ' · ' +
    short(title) +
    '。请以原需求总管身份，用 SprintKit 技能执行阶段单 ' +
    id +
    '（' +
    mode +
    ' · ' +
    short(label) +
    '）。仅此一项，核对证据后回报。工具不可用请说明缺项，结果不明先回查，勿重发。'
  )
}
export function managerProof(entries: Args[], id: string, legacyDispatch?: string) {
  const found = new Map<string, { run: string; task: string; dispatch: string }>()
  for (const entry of entries) {
    if (entry.kind !== 'message' || entry.role !== 'assistant' || typeof entry.text !== 'string') continue
    for (const line of entry.text.split(/\r?\n/)) {
      const fields = line.trim().split(/\s+/)
      if (fields.length !== 5 || fields[0] !== 'SprintKit' || fields[1] !== id) continue
      const [run, task, dispatch] = fields.slice(2)
      if (/^run_[\w-]+$/.test(run) && /^task_[\w-]+$/.test(task) && /^ctx_[\w-]+$/.test(dispatch))
        found.set([run, task, dispatch].join('/'), { run, task, dispatch })
    }
    // 旧的人工派工无插件编号。仅在面板核对原操作时接受同一条总管回复中的唯一三元组。
    if (legacyDispatch) {
      const ids = (pattern: RegExp) => [...new Set((entry.text as string).match(pattern))]
      const runs = ids(/\brun_[\w-]+\b/g),
        tasks = ids(/\btask_[\w-]+\b/g),
        dispatches = ids(/\bctx_[\w-]+\b/g)
      if (
        runs.length === 1 &&
        tasks.length === 1 &&
        dispatches.length === 1 &&
        dispatches[0] === legacyDispatch
      )
        found.set([runs[0], tasks[0], legacyDispatch].join('/'), {
          run: runs[0],
          task: tasks[0],
          dispatch: legacyDispatch,
        })
    }
  }
  ensure(found.size === 1, '原需求总管尚未给出唯一匹配的 Run、Task 和 Dispatch，请核对原会话，勿重复派工')
  return [...found.values()][0]
}
