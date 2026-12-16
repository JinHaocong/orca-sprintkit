import { ensure, graph, type Stage } from './settings.ts'

/** Removing a step keeps the ordering constraints between its predecessors and successors. */
export function withoutStage(all: Stage[], id: string) {
  const target = all.find((s) => s.id === id)
  ensure(target, '阶段已变化，请刷新')
  ensure(all.length > 1, '至少保留一个阶段')
  const dependants = all.filter((s) => s.deps.includes(id))
  const rows = all
    .filter((s) => s !== target)
    .map((s) => ({
      ...s,
      deps: [...new Set(s.deps.flatMap((dep) => (dep === target.id ? target.deps : [dep])))],
    }))
  graph(rows)
  return { rows, target, dependants, parents: all.filter((s) => target.deps.includes(s.id)) }
}
