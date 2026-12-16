import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fixture } from '../plugin/src/fixture.ts'
import { migrate } from '../plugin/src/store.ts'
import { boardView } from '../plugin/src/board-model.ts'
import { status } from '../plugin/src/activity.ts'
import { pipeline } from '../plugin/src/state.ts'
import { bookmark } from '../plugin/src/board-file.ts'

test('RC5 根目录和插件清单的原生入口指向同一命令，快捷键不替换宿主动作', () => {
  for (const location of ['../orca-plugin.json', '../plugin/orca-plugin.json']) {
    const { contributes: c } = JSON.parse(readFileSync(new URL(location, import.meta.url), 'utf8'))
    assert.deepEqual(c.commands, [{ id: 'openBoard', title: 'SprintKit · 打开看板' }])
    assert.equal(c.statusBarItems[0].command, c.commands[0].id)
    assert.equal(c.keybindings[0].command, c.commands[0].id)
    assert.equal(c.keybindings[0].key, 'Mod+Alt+Shift+B')
    assert.equal(c.customEditors[0].frame, 'isolated')
    assert.deepEqual(c.customEditors[0].extensions, [c.newFiles[0].extension])
    assert.deepEqual(c.newFiles.map((x:{title:string})=>x.title),['SprintKit'])
    assert.deepEqual(c.panels.map((x:{id:string})=>x.id),['sprintkit'])
    assert.equal(c.panels[0].icon.mode,'stroke')
    assert.ok(c.customEditors.every((x:{icon:string})=>x.icon===c.newFiles[0].icon))
    assert.match(c.newFiles[0].icon,/sprintkit-mark\.png$/)
    assert.deepEqual(c.customEditors[1].extensions,['.sprintkit-config'])
    assert.equal(c.newFiles[0].template, undefined)
    assert.equal(c.panels[0].id, 'sprintkit')
  }
})
test('RC5 只有有效产品证据决定验收，过期复核和阻塞更新看板且不篡改需求', () => {
  const s = migrate(fixture().current)
  const i = s.iterations[0]
  const t = s.ledger.tickets[0]
  const initial = structuredClone(s)
  const v = boardView(s, i)
  assert.equal(v.tickets[0].state, '已验收')
  assert.equal(v.accepted, 1)
  assert.equal(v.blocked, 1)
  assert.deepEqual(s, initial)
  t.criteria[0].review = true
  assert.equal(boardView(s, i).accepted, 0)
  t.blocks['等待复验'] = 2
  const next = boardView(s, i)
  assert.equal(next.tickets[0].state, status(s, t))
  assert.equal(next.tickets[0].question, '等待复验')
  assert.equal(next.blocked, 2)
  assert.equal(next.tickets[0].stages.length, pipeline(s, { ticket: t.id }).length)
})
test('RC5 只使用同一版本最新阶段回执，待核对不能沿用旧会话，未选卡片不复制资料', () => {
  const s = migrate(fixture().current)
  const i = s.iterations[0]
  const t = s.ledger.tickets[1]
  const job = s.assignments[0]
  const selection = { project: i.project, iteration: i.id, ticket: t.id, stage: job.stage.id }
  const read = () => boardView(s, i, selection).tickets[1]
  t.externalId = '000900719925474099312345'
  t.links = [
    { kind: 'prd', url: 'https://example.invalid/spec', name: 'PRD', read: false, id: 'spec', revision: 1 },
  ]
  assert.equal(read().number, t.externalId)
  assert.equal(boardView(s, i).tickets[1].links.length, 0)
  assert.equal(read().links.length, 1)
  job.stage = { ...job.stage, complete: '需登记证据' }
  job.result = ''
  assert.equal(read().stages[0].detail, '待补证据')
  const retry = {
    ...job,
    id: 'rework',
    receipt: { ...job.receipt, dispatch: 'next', state: 'running', session: 'new-session' },
  }
  s.assignments.push(retry)
  assert.equal(read().stages[0].session, 'new-session')
  assert.equal(read().stages[0].done, false)
  assert.equal(boardView(s, i).workers, 1)
  s.pending.push({ key: 'dispatch', action: 'dispatch', detail: '', job: retry })
  assert.equal(read().stages[0].detail, '待核对')
  assert.equal(read().stages[0].session, '')
  const old = { ...i, id: 'old' }
  assert.notEqual(bookmark(i), bookmark(old))
  assert.equal(bookmark(i), bookmark({ ...i, version: 'R13' }))
  assert.equal(boardView(s, old).tickets.length, 0)
  assert.equal(boardView(s, old).workers, 0)
})
