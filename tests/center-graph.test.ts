import { test } from 'node:test'
import assert from 'node:assert/strict'
import { presets, stage, type Stage } from '../plugin/src/settings.ts'
import { arrange, dependency, reorder, wire, viewport } from '../plugin/src/center-graph.ts'

const sample = () => structuredClone(presets['Fullstack + Matt'].stages as Stage[])

test('配置中心 · 编辑器、版本和图结构隔离，失效视图事件不覆盖新画布', () => {
  const host = {}
  const root = (key?: string, parent = host) =>
    ({ dataset: { graphKey: key }, closest: () => parent }) as unknown as HTMLElement
  const stages = sample()
  const draft = (el: HTMLElement, items = stages) => viewport(el, items, arrange(items).positions)
  const first = draft(root('project-a/iteration-1'))
  first.positions.set('risk', { x: 51, y: 18 })
  first.zoom = 1.2
  const current = draft(root('project-a/iteration-1'))
  assert.equal(current.zoom, 1.2)
  first.positions.set('risk', { x: 0, y: 0 })
  assert.deepEqual(current.positions.get('risk'), { x: 51, y: 18 })
  for (const other of [
    root('project-a/iteration-2'),
    root('project-b/iteration-1'),
    root('project-a/iteration-1', {}),
    root(),
  ]) {
    const next = draft(other)
    assert.equal(next.zoom, undefined)
    assert.deepEqual(next.positions.get('risk'), { x: 227, y: 141 })
  }
  assert.equal(draft(root('project-a/iteration-1'), reorder(stages, 'frontend', 'backend')).zoom, undefined)
  draft(root()).zoom = 1.6
  assert.equal(draft(root()).zoom, undefined)
})

test('配置中心 · 全栈分支和汇合按 V1 桌面画布对齐，依赖按稳定 ID 计算', () => {
  const all = sample()
  const { width, height, positions } = arrange(all)
  assert.equal(width, 1022)
  assert.equal(height, 415)
  assert.deepEqual(
    all.map((s) => positions.get(s.id)),
    [
      { x: 26, y: 141 },
      { x: 227, y: 141 },
      { x: 428, y: 47 },
      { x: 428, y: 235 },
      { x: 629, y: 141 },
      { x: 830, y: 141 },
    ],
  )
  const backwards = arrange(all.reverse())
  assert.deepEqual(backwards.positions.get('risk'), { x: 227, y: 141 })
  assert.deepEqual(backwards.positions.get('joint'), { x: 629, y: 141 })
})

test('配置中心 · 从单节点到五十个阶段都不截断，宽图与长列表可滚动', () => {
  for (const sequence of [true, false]) {
    const all = Array.from({ length: 50 }, (_, i) =>
      stage('s' + i, '同名', i && sequence ? ['s' + (i - 1)] : []),
    )
    const { width, height, positions } = arrange(all)
    assert.equal(new Set([...positions.values()].map((p) => p.x + ',' + p.y)).size, 50)
    for (const { x, y } of positions.values())
      assert.ok(x >= 0 && y >= 0 && x + 166 <= width && y + 116 <= height - 50)
    assert.ok(sequence ? width > 9000 : height > 9000)
  }
  assert.deepEqual(arrange([stage('start', '起点')]).positions.get('start'), { x: 428, y: 141 })
})

test('配置中心 · 点击、拖线、列表编辑共用依赖校验，失败保持原草稿', () => {
  const all = sample()
  const before = structuredClone(all)
  const added = dependency(all, 'backend', 'frontend', true)
  assert.deepEqual(added.find((s) => s.id === 'frontend')!.deps, ['risk', 'backend'])
  assert.deepEqual(dependency(added, 'backend', 'frontend', false), all)
  assert.throws(() => dependency(added, 'backend', 'frontend', true), /已有|重复/)
  assert.throws(() => dependency(all, 'joint', 'risk', true), /循环/)
  assert.throws(() => dependency(all, 'risk', 'risk', true), /自身|自己/)
  assert.throws(() => dependency(all, 'gone', 'risk', true), /不存在|失效/)
  assert.throws(() => dependency(all, 'risk', 'verify', false), /不存在|失效/)
  assert.throws(
    () => dependency([...all, { ...stage('off', '已停用'), enabled: false }], 'off', 'verify', true),
    /停用/,
  )
  assert.deepEqual(all, before)
})

test('配置中心 · 顺序变更不更改依赖和输入，错误定位不可改变阶段', () => {
  const all = sample()
  const changed = reorder(all, 'backend', 'frontend')
  assert.equal(changed[2].id, 'frontend')
  assert.equal(changed[3].id, 'backend')
  assert.deepEqual(changed[4].deps, ['frontend', 'backend'])
  assert.throws(() => reorder(all, 'risk', 'missing'), /不存在|失效/)
  assert.deepEqual(all, sample())
})

test('配置中心 · 连接线支持直连、分叉、跨层、自由拖到上游列，坐标均为有限值', () => {
  const a = { x: 26, y: 141 }
  for (const b of [
    { x: 227, y: 141 },
    { x: 227, y: 47 },
    { x: 227, y: 235 },
    { x: 830, y: 141 },
    { x: 26, y: 280 },
    { x: 0, y: 141 },
  ]) {
    const d = wire(a, b)
    assert.match(d, /^M192 199/)
    assert.doesNotMatch(d, /NaN|Infinity/)
    assert.ok(d.endsWith(' ' + (b.y + 58)))
  }
})
