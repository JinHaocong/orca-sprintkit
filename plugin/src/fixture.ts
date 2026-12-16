import { empty, management } from './state.ts'
import { encode } from './store.ts'
import { deliver } from './delivery.ts'
import type { JsonValue } from 'orca/worker'

import { defaultFields, type Stage } from './settings.ts'
export function fixture(long = false, pendingVersion = false) {
  const s = empty()
  const report = {
    name: long ? '商城与门店一体化结算平台 · 产品及支付服务协作组' : '示例商城',
    path: './sample',
    branch: 'main',
    dirty: [],
    kind: 'repo',
    manifests: ['package.json'],
    commands: {},
    workflow: 'Standard',
    status: '已就绪',
    reasons: ['沿用现有规范'],
    missing: [],
    records: ['spec.md'],
    skills: [],
  }
  s.projects.push({
    id: 'sample',
    name: report.name,
    kind: report.kind,
    root: report.path,
    report,
    enabled: true,
    parent: '',
    rules: '',
    tracker: '',
    test: '',
    start: '',
    dependencies: [],
    contract: '',
    branch: 'main',
    serial: false,
    config: {},
    mapping: {},
    trusted: false,
    host: 'local',
    orcaProject: '',
    workspace: '',
    selector: '',
    skills: [],
  })
  s.projects.push(
    {
      ...structuredClone(s.projects[0]),
      id: 'service',
      name: '订单服务',
      root: './service',
      parent: 'sample',
      report: { ...report, path: './service', name: '订单服务' },
    },
    {
      ...structuredClone(s.projects[0]),
      id: 'portal',
      name: '商家工作台',
      root: './portal',
      report: { ...report, path: './portal', name: '商家工作台' },
      enabled: false,
    },
  )
  s.selected = 'sample'
  if (pendingVersion) {
    const p = s.projects[0]
    p.orcaProject = 'sample-folder'
    p.root = '/sample/aggregate'
    p.report = { ...p.report, kind: 'aggregate', path: p.root, branch: '' }
    p.branch = ''
    s.iterations.push({
      id: 'pending',
      version: 'R13',
      project: p.id,
      workspace: '',
      selector: '',
      manager: '',
      config: {},
    })
    s.current = 'pending'
    s.pending.push({
      key: 'shared/pending',
      action: '创建共享版本工作区',
      detail: 'R13 · 示例商城',
      shared: {
        iteration: 'pending',
        version: 'R13',
        name: 'R13',
        repoId: p.orcaProject,
        root: p.root,
        before: [],
        requestId: 'sample-request',
      },
    })
    return { current: encode(s) as unknown as JsonValue }
  }
  s.iterations.push({
    id: 'r12',
    version: 'R12',
    project: 'sample',
    workspace: '',
    selector: '',
    manager: '',
    config: {},
  })
  s.current = 'r12'
  deliver(s.ledger, 'r12', 'import', {
    source: 'manual',
    pages: [
      {
        page: 1,
        totalPages: 1,
        items: [
          '搜索体验',
          long ? '跨区域订单汇总导出与异常支付单核对及权限校验的窄栏回归测试' : '订单导出',
          '会员标签',
        ].map((title, i) => ({
          externalId: 'T0' + (i + 1),
          title,
          owner: '成员甲',
          scope: 'frontend',
        })),
      },
    ],
  })
  for (const t of s.ledger.tickets) management(s, t)
  deliver(s.ledger, 'r12', 'accept', {
    ticket: 'REQ-1',
    id: 'A01',
    owner: '成员甲',
    versions: {},
    baseline: 'B1',
    environment: '隔离测试',
    expected: '分页',
    actual: '翻页成功',
    evidence: '验收记录',
    result: '已验收',
  })
  deliver(s.ledger, 'r12', 'block', { ticket: 'REQ-2', reason: '等待接口契约' })

  const planned = defaultFields.stages as Stage[]
  for (const [index, stage] of [planned[0], planned[1], planned[3]].entries()) {
    const id = index < 2 ? 'REQ-2' : 'REQ-1'
    const row = s.ledger.tickets.find((x) => x.id === id)!
    const run = 'sample-' + id
    s.management[id].run = run
    s.assignments.push({
      id: 'demo-job-' + index,
      iteration: 'r12',
      ticket: id,
      project: 'sample',
      host: 'local',
      workspace: 'sample',
      manager: '',
      stage,
      config: {},
      versions: { prd: 'r2' },
      branch: 'main',
      root: './sample',
      data: '',
      environment: '演练',
      previous: '',
      result: '演练记录',
      at: '2026-12-15T00:00:00.000Z',
      scope: row.scope,
      source: row.source,
      externalId: row.externalId,
      receipt: {
        run,
        task: 'sample-task-' + index,
        dispatch: 'sample-dispatch-' + index,
        session: '',
        state: 'done',
      },
    })
  }
  return { current: encode(s) as unknown as JsonValue }
}
