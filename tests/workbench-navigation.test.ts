import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../plugin/src/fixture.ts'
import { migrate } from '../plugin/src/store.ts'
import { boardHub } from '../plugin/src/board-hub.ts'
import { boardRead, mountBoard } from '../plugin/src/board.ts'
import { boardView, type BoardRequest, type BoardResult } from '../plugin/src/board-model.ts'
import { bookmark } from '../plugin/src/board-file.ts'

function setup(sameProject = false) {
  const state = migrate(fixture().current)
  const old = state.iterations[0]
  const second = {
    ...old,
    id: '0009012345678901234567',
    version: 'R13',
    project: sameProject ? old.project : 'service',
  }
  state.iterations.push(second)
  const original = { project: old.project, iteration: old.id }
  const next = { project: second.project, iteration: second.id }
  const events: unknown[] = []
  let request!: (input: BoardRequest) => Promise<BoardResult>
  const host = {
    panels: {
      handle: (name: string, fn: typeof request) => {
        assert.equal(name, 'board')
        request = fn
      },
      post: (key: string, value: unknown) => events.push([key, value]),
    },
    commands: { register() {} },
  }
  const hub = boardHub(
    host as unknown as Parameters<typeof boardHub>[0],
    { request: async () => ({ state }) } as unknown as Parameters<typeof boardHub>[1],
  )
  hub(state)
  function switchTo(project: string, iteration: string) {
    state.selected = project
    state.current = iteration
    state.revision++
    hub(state)
  }
  return { state, old, original, next, request, events, switchTo }
}
test('临时看板刷新跟随管理版本，固定文件仍显示原版本，迟到的焦点不夺回右栏', async () => {
  const { state, old, original, next, request, events, switchTo } = setup()
  const document = bookmark(old)
  assert.equal((await request(boardRead(document))).view?.iteration, old.id)
  switchTo(next.project, next.iteration)
  assert.equal((await request(boardRead('', original))).view?.iteration, next.iteration)
  assert.equal((await request(boardRead('  ', original))).view?.iteration, next.iteration)
  assert.equal((await request(boardRead(document, original))).view?.iteration, original.iteration)
  assert.equal((await request({ op: 'focus', revision: 0, target: original })).revision, 1)
  assert.equal((await request({ op: 'view' })).view?.iteration, next.iteration)
  assert.equal(events.length, 0)
  await request({ op: 'focus', target: original, revision: 1 })
  assert.equal((await request({ op: 'view' })).view?.iteration, original.iteration)
  assert.equal((await request(boardRead(''))).view?.iteration, next.iteration)
  assert.equal((await request({ op: 'view' })).view?.iteration, original.iteration)
  switchTo('portal', '')
  const result = (await request(boardRead(''))).view!
  assert.equal(result.iteration, '')
  assert.equal(result.currentProject, state.selected)
  assert.equal(result.tickets.length, 0)
  assert.equal((await request(boardRead(document, original))).view?.iteration, original.iteration)
})
test('分工入口只投影当前迭代的分工链接，优先来源排前，同址精确去重并保留参数与锚点', () => {
  const { state, old } = setup()
  const url = 'https://example.invalid/tasks?owner=0001&page=03'
  const link = (kind: string, id: string, address = url) => ({
    kind,
    id,
    url: address,
    name: kind,
    read: false,
    revision: 1,
  })
  assert.deepEqual(boardView(state, old).assignments, [])
  for (const kind of ['galaxia', 'yuque', 'assignment']) {
    old.links = [link(kind, 'only')]
    assert.equal(boardView(state, old).assignments[0].url, url)
  }
  old.links = [
    link('prd', 'ignore', url + '-prd'),
    link('assignment', 'same'),
    link('yuque', 'y', url + '#A'),
    link('galaxia', 'g'),
    link('assignment', 'd', url + '#B'),
  ]
  const before = structuredClone(old.links)
  const pick = () => boardView(state, old).assignments.map((l) => l.id)
  assert.deepEqual(pick(), ['g', 'd', 'y'])
  old.config.taskSource = 'manual'
  assert.deepEqual(pick(), ['same', 'd', 'y'])
  old.config.taskSource = 'yuque'
  assert.deepEqual(pick(), ['y', 'same', 'd'])
  assert.deepEqual(boardView(state, state.iterations[1]).assignments, [])
  assert.deepEqual(old.links, before)
})

// Exercise the editor's actual subscriptions in memory. No file, native host or browser is opened.
function frame(t: TestContext, sameProject = false) {
  const x = setup(sameProject)
  let focused = true
  const handlers = new Map<string, (event: unknown) => unknown>()
  const docListener = (key: string, fn: (event: unknown) => unknown) => handlers.set(key, fn)
  const input = { value: '', oninput: () => {} }
  const groups = { innerHTML: '' },
    root = {
      innerHTML: '',
      querySelector: (selector: string) => (selector === 'input' ? input : groups),
      querySelectorAll: () => [],
    }
  const container = { querySelector: (s: string) => (s === 'main' ? root : null) }
  const el = { close() {} }
  const mock = {
    document: {
      head: { append() {} },
      createElement: () => ({}),
      getElementById: () => ({}),
      addEventListener: docListener,
      querySelector: () => el,
      activeElement: null,
      hasFocus: () => focused,
    },
    window: { addEventListener: docListener },
    HTMLButtonElement: class {},
    orca: {
      plugin: {
        on: docListener,
        request: (name: string, msg: BoardRequest) => {
          assert.equal(name, 'board')
          return x.request(msg)
        },
      },
    },
  }
  for (const [key, value] of Object.entries(mock)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old)
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  const desk = mountBoard(container as unknown as HTMLElement, () => {})
  const trigger = async (name: string, event: unknown = {}) => {
    handlers.get(name)!(event)
    await new Promise<void>((ok) => setImmediate(ok))
  }
  const setFocus = (value: boolean) => (focused = value)
  return { ...x, desk, input, root, trigger, setFocus }
}
test('临时看板在当前标签收到 changed 时立即切换并清理筛选，重新聚焦仍是新版本', async (t) => {
  const { state, next, switchTo, desk, input, root, trigger } = frame(t)
  await desk.start({ value: '', onReplace() {} })
  await desk.show()
  assert.match(root.innerHTML, /data-action="versions"[^>]*>R12/)
  input.value = '查旧版本'
  input.oninput()
  state.revision++
  await trigger('changed', { revision: state.revision })
  assert.ok(root.innerHTML.includes('查旧版本'))
  switchTo(next.project, next.iteration)
  await trigger('changed', { revision: state.revision })
  assert.equal(desk.current()?.iteration, next.iteration)
  assert.match(root.innerHTML, /data-action="versions"[^>]*>R13/)
  assert.ok(!root.innerHTML.includes('查旧版本'))
  await trigger('focus')
  assert.equal(desk.current()?.iteration, next.iteration)
})
test('固定标签不会因其他地方切换版本而切换，替换为临时文档才跟随', async (t) => {
  const { state, old, next, switchTo, desk, root, trigger } = frame(t)
  let replace!: (v: string) => void
  await desk.start({
    value: bookmark(old),
    onReplace(fn) {
      replace = fn
    },
  })
  await desk.show()
  assert.match(root.innerHTML, /固定入口/)
  assert.doesNotMatch(root.innerHTML, /data-action="versions"/)
  switchTo(next.project, next.iteration)
  await trigger('changed', { revision: state.revision })
  assert.equal(desk.current()?.iteration, old.id)
  assert.equal(desk.current()?.current, next.iteration)
  replace('')
  await new Promise<void>((ok) => setImmediate(ok))
  assert.equal(desk.current()?.iteration, next.iteration)
  assert.equal(desk.fixed(), false)
  assert.match(root.innerHTML, /data-action="versions"[^>]*>R13/)
})
test('同一文件夹的后台固定标签首次加载及刷新都不会改右栏，聚焦后可恢复原需求', async (t) => {
  const { state, old, original, next, desk, events, request, switchTo, trigger, setFocus } = frame(t, true)
  const selection = { ...original, ticket: 'REQ-2', stage: 'frontend' }
  await request({ op: 'choose', selection, revision: state.revision })
  switchTo(next.project, next.iteration)
  assert.equal(next.project, original.project)
  setFocus(false)
  await desk.start({ value: bookmark(old), onReplace() {} })
  await desk.show()
  state.revision++
  await trigger('changed', { revision: state.revision })
  assert.equal(desk.current()?.iteration, old.id)
  assert.equal((await request({ op: 'view' })).view?.iteration, next.iteration)
  assert.equal(events.length, 1)
  setFocus(true)
  await trigger('focus')
  const active = (await request({ op: 'view' })).view
  assert.equal(active?.iteration, original.iteration)
  assert.equal(active?.ticket, selection.ticket)
  assert.equal(active?.stage, selection.stage)
  assert.equal(events.length, 2)
})
