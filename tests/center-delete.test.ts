import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { stage, presets, defaultFields } from '../plugin/src/settings.ts'
import { renderGraph, canvasDelete } from '../plugin/src/center-graph.ts'
import { canRemovePreset, renderForms } from '../plugin/src/center-forms.ts'
import { stageRemoval } from '../plugin/src/center-ui.ts'
import { showDetail } from '../plugin/src/center-detail.ts'

const stages = [stage('a', '同名'), stage('b', '同名', ['a'])]
const noop = () => {}

test('阶段删除 · 最后一个、已消失或重复 ID 均禁止操作，同名角色按 ID 区分', () => {
  assert.ok(stageRemoval(stages, 'a').allowed)
  assert.equal(stageRemoval(stages.slice(1), 'b').allowed, false)
  assert.equal(stageRemoval(stages, 'gone').allowed, false)
  assert.equal(stageRemoval([...stages, stages[0]], 'a').allowed, false)
  assert.match(stageRemoval(stages.slice(1), 'b').title, /保留/)
})

function keyboard(key: string, opts: Partial<KeyboardEvent> = {}, focused = true, editable = false) {
  const target = { matches: () => focused, closest: () => (editable ? {} : null) }
  let stopped = false,
    prevented = false
  const event = {
    key,
    target,
    currentTarget: target,
    preventDefault: () => {
      prevented = true
    },
    stopPropagation: () => {
      stopped = true
    },
    ...opts,
  } as unknown as KeyboardEvent
  const handled = canvasDelete(event)
  assert.equal(stopped, handled)
  assert.equal(prevented, handled)
  return handled
}
test('阶段删除 · 快捷键仅响应画布焦点，跳过输入、组合键、冒泡和长按', () => {
  for (const key of ['Delete', 'Backspace']) {
    assert.equal(keyboard(key), true)
    for (const e of [
      { repeat: true },
      { altKey: true },
      { isComposing: true },
      { defaultPrevented: true },
      { shiftKey: true },
      { ctrlKey: true },
      { metaKey: true },
      { target: new EventTarget() },
    ])
      assert.equal(keyboard(key, e), false)
    assert.equal(keyboard(key, {}, false), false)
    assert.equal(keyboard(key, {}, true, true), false)
  }
  assert.equal(keyboard('Escape'), false)
})

// 仅记录实际渲染入口构造的按钮和回调。鼠标命中、焦点样式和布局由隔离编辑器复拍核验。
function controls(t: TestContext) {
  const nodes: MockNode[] = []
  class MockNode {
    tag: string
    className = ''
    textContent = ''
    disabled = false
    innerHTML = ''
    isConnected = true
    style = {}
    dataset = { graphKey: 'R12' }
    classList = { toggle: noop, add: noop, remove: noop }
    data = new Map<string, string>()
    constructor(tag: string) {
      this.tag = tag
      nodes.push(this)
    }
    onclick: () => void = noop
    onkeydown: (e: KeyboardEvent) => void = noop
    press(key: string) {
      this.onkeydown({
        key,
        currentTarget: this,
        target: this,
        preventDefault: noop,
        stopPropagation: noop,
      } as unknown as KeyboardEvent)
    }
    matches() {
      return this.tag === 'g' || this.className === 'skg-select'
    }
    append(...children: unknown[]) {
      for (const c of children) if (typeof c === 'string') this.textContent += c
    }
    replaceChildren(...children: unknown[]) {
      this.textContent = ''
      this.append(...children)
    }
    setAttribute(k: string, v: string) {
      this.data.set(k, v)
    }
    contains() {
      return true
    }
    closest() {
      return null
    }
    querySelectorAll() {
      return []
    }
    querySelector() {
      return null
    }
    removeAttribute = noop
    addEventListener = noop
    insertAdjacentHTML = noop
  }
  const root = new MockNode('main')
  const dom = {
    createElement: (tag: string) => new MockNode(tag),
    createElementNS: (_: string, tag: string) => new MockNode(tag),
  }
  for (const [k, value] of Object.entries({ document: dom, Option: class {} })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, k)
    Object.defineProperty(globalThis, k, { value, configurable: true })
    t.after(() => {
      if (original) Object.defineProperty(globalThis, k, original)
      else Reflect.deleteProperty(globalThis, k)
    })
  }
  return {
    root: root as unknown as HTMLElement,
    nodes,
    buttons: (cls: string) => nodes.filter((n) => n.tag === 'button' && n.className.split(' ').includes(cls)),
  }
}
test('阶段删除 · 节点快捷键走确认，依赖快捷键只展示移除操作，确认后仅改草稿的边', (t) => {
  const { root, buttons, nodes } = controls(t)
  const ids: string[] = []
  const drafts: (typeof stages)[] = []
  renderGraph(
    root,
    stages,
    'a',
    false,
    noop,
    (rows) => drafts.push(rows),
    (error) => assert.fail(error),
    (id) => ids.push(id),
  )
  buttons('skg-select')[0].press('Backspace')
  assert.deepEqual(ids, ['a'])
  const edge = nodes.find((n) => n.tag === 'g')!
  edge.press('Delete')
  assert.equal(drafts.length, 0)
  const detach = buttons('skg-detach')[0]
  assert.equal(detach.textContent, '移除依赖')
  detach.onclick()
  assert.deepEqual(
    drafts[0].map((s) => [s.id, s.deps]),
    [
      ['a', []],
      ['b', []],
    ],
  )
  assert.deepEqual(stages[1].deps, ['a'])
  assert.deepEqual(ids, ['a'])
})

for (const list of [false, true])
  test('阶段删除 · ' + (list ? '列表' : '画布') + '按钮只请求目标 ID，切换范围后旧操作失效', (t) => {
    const { root, buttons, nodes } = controls(t)
    const ids: string[] = []
    const edits: unknown[] = []
    const errors: string[] = []
    const draw = (rows: typeof stages) =>
      renderGraph(
        root,
        rows,
        'a',
        list,
        noop,
        (r) => edits.push(r),
        (msg) => errors.push(msg),
        (id) => ids.push(id),
      )
    draw(stages)
    const del = buttons('skg-remove')
    assert.equal(del.length, 2)
    assert.match(del[1].textContent, /删除阶段/)
    del[1].onclick()
    assert.deepEqual(ids, ['b'])
    assert.deepEqual(edits, [])
    root.dataset.graphKey = 'R13'
    del[0].onclick()
    assert.deepEqual(ids, ['b'])
    nodes.length = 0
    draw(stages.slice(0, 1))
    const last = buttons('skg-remove')[0]
    assert.equal(last.disabled, true)
    last.onclick()
    assert.deepEqual(ids, ['b'])
    assert.match(errors[0], /保留/)
  })

test('阶段删除 · 侧栏分开启用和删除，只有最后一项时删除禁用', (t) => {
  const { root, nodes } = controls(t)
  for (const labels of [stages, stages.slice(0, 1)]) {
    showDetail(
      root,
      {
        id: 'view',
        scope: { level: 'personal' },
        revision: 0,
        stage: stages[0],
        labels,
        title: '个人偏好',
        hierarchy: [],
        duration: 'day',
        catalog: [],
        customized: false,
      },
      noop,
    )
    const html = nodes.at(-1)!.innerHTML
    assert.match(html, /data-cmd="enabled"[^>]*role="switch"/)
    assert.match(html, /data-cmd="remove"[^>]*><svg[^]*?<\/svg>删除阶段<\/button>/)
    assert.equal(/data-cmd="remove"[^>]*disabled/.test(html), labels.length === 1)
  }
})

test('预设删除 · 只向已保存的自定义项提供删除，内置项与失效名称不可删除', (t) => {
  const { root, buttons } = controls(t)
  const saved: Record<string, Record<string, unknown>> = { '我的 <模板>': {}, Standard: {} }
  for (const name of Object.keys(presets)) assert.equal(canRemovePreset(saved, name), false)
  assert.equal(canRemovePreset(saved, 'missing'), false)
  const removed: string[] = []
  renderForms(root, 'presets', {
    values: defaultFields,
    sources: {},
    saved,
    catalog: [],
    change: noop,
    restore: noop,
    discover: noop,
    preset: noop,
    saveAs: noop,
    transfer: noop,
    fail: noop,
    removePreset: (name) => removed.push(name),
  })
  const del = buttons('cf-delete-preset')
  assert.equal(del.length, 1)
  assert.equal(del[0].textContent, '删除预设')
  del[0].onclick()
  delete saved['我的 <模板>']
  del[0].onclick()
  assert.deepEqual(removed, ['我的 <模板>'])
})
