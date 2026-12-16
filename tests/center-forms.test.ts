import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addField, modelChange, moveField, namePreview, parsePreset } from '../plugin/src/center-forms.ts'
import { imported, portable } from '../plugin/src/projects.ts'
import { render, reportView, templates } from '../plugin/src/reports.ts'
import { resolve, type Stage } from '../plugin/src/settings.ts'

test('配置中心按角色覆盖模型，变更智能体时同时清除不适用的模型与强度', () => {
  const app = {
    label: '个人偏好',
    values: {
      'role.risk.agent': 'old',
      'role.risk.model': 'large',
      'role.risk.effort': 'high',
      'role.analysis.model': 'small',
    },
  }
  const patch = modelChange('role.risk.', 'agent', 'new')
  const { values, sources } = resolve([app, { label: '项目', values: patch }])
  const stages = values.stages as Stage[]
  const risk = stages.find((s) => s.id === 'risk')!
  assert.deepEqual([risk.agent, risk.model, risk.effort], ['new', '', ''])
  assert.equal(sources['role.risk.effort'], '项目')
  assert.equal(stages.find((s) => s.id === 'analysis')!.model, 'small')
  assert.deepEqual(modelChange('bot.', 'model', 'small'), { 'bot.model': 'small', 'bot.effort': '' })
  assert.deepEqual(modelChange('role.joint.', 'effort', 'high'), { 'role.joint.effort': 'high' })
})

test('命名预览采用各角色实际变量，需求编号保留字符串精度', () => {
  const x = {
    version: 'R12',
    id: '0009007199254740993142',
    iteration: 'iteration-03',
    title: '商品搜索。补充说明',
    project: '商城',
    stage: '分析',
  }
  assert.equal(namePreview('worker', '{stage} {title} {id}', x), '分析 商品搜索 ' + x.id)
  assert.equal(namePreview('frontend', 'f-{version} {title}', x), 'f-R12 商品搜索')
  assert.equal(namePreview('manager', '{version} {id}', x), 'R12 iteration-03')
  assert.equal(namePreview('bot', '{title} {stage}', x), '商城 初始化')
  assert.equal(namePreview('workspace', '{title} {version}', x), '商城 R12')
  assert.throws(() => namePreview('frontend', '{unexpected}', x), /命名变量/)
})

test('模板调整保留历史字段标识，必填缺失标明待补充，示例不会污染内置模板', () => {
  const origin = structuredClone(templates.risk)
  const next = addField(origin, ' 影响端 ', 'side')
  const last = next.fields.length - 1
  assert.equal(next.fields[last].label, '影响端')
  assert.equal(next.fields[last].required, false)
  const up = moveField(next, last, 'up')
  assert.deepEqual(moveField(up, last - 1, 'down'), next)
  assert.deepEqual(moveField(up, last - 1, 'delete'), origin)
  assert.equal(moveField(origin, 0, 'up'), origin)
  assert.deepEqual(templates.risk, origin)
  assert.throws(() => addField(origin, '风险重复', 'risk'), /重复/)
  assert.throws(() => addField(origin, 'a', '__proto__'), /字段无效/)
  const minimal = { ...origin, fields: [{ key: 'impact', label: '影响范围', required: true }] }
  assert.equal(moveField(minimal, 0, 'delete'), minimal)
  assert.equal(reportView(minimal, {}).rows[0].value, '待补充')
  assert.equal(reportView(minimal, { impact: '移动端' }).rows[0].value, '移动端')
  assert.match(render(minimal, { impact: '<script>' }), /&lt;script&gt;/)
})

test('预设文件导入兼容旧版并交给 Core 验证校验和，拒绝无效文件与保留字段', () => {
  const fields = { 'name.manager': '{version} 总管' }
  const bundle = portable(fields)
  assert.deepEqual(imported(parsePreset('\uFEFF' + JSON.stringify(bundle))), fields)
  assert.deepEqual(imported(parsePreset(JSON.stringify({ schema: 1, preferences: fields }))), fields)
  assert.throws(() => imported(parsePreset(JSON.stringify({ ...bundle, checksum: 'stale' }))), /校验值/)
  for (const value of [
    '{',
    '[]',
    '{}',
    '{"schema":3,"fields":{}}',
    '{"schema":1,"preferences":{"__proto__":{}}}',
  ])
    assert.throws(() => parsePreset(value))
})
