import { defineCheck } from 'orca/testing'
import { fixture } from './fixture'
import { migrate, encode } from './store'
import type { JsonValue } from 'orca/worker'
const sample = migrate(fixture().current)
const owner = sample.projects[0]
sample.bot = { id: 'sample-bound', status: '已绑定', project: owner.id, root: owner.root }
const bound = { current: encode(structuredClone(sample)) as unknown as JsonValue }
sample.bot = { id: '', status: '未绑定' }
owner.setup = { root: owner.root, status: 'skipped' }
const skipped = { current: encode(sample) as unknown as JsonValue }
export default defineCheck({
  fresh: {},
  setupBound: { storage: bound },
  setupSkipped: { storage: skipped },
  reopen: { storage: skipped, persisted: { plugin: { view: '偏好设置' } } },
  long: { storage: fixture(true) },
  iteration: { storage: fixture() },
  workflow: { storage: fixture(), persisted: { plugin: { view: '工作流编排' } } },
  projects: { storage: fixture(), persisted: { plugin: { view: '项目管理' } } },
  roles: { storage: fixture(), persisted: { plugin: { view: '智能体与角色' } } },
  template: { storage: fixture(), persisted: { plugin: { view: '输出模板' } } },
  preferences: { storage: fixture(), persisted: { plugin: { view: '偏好设置' } } },
  import: { storage: fixture(), persisted: { plugin: { view: '迭代管理' } } },
  shared: { storage: fixture(false, true), persisted: { plugin: { view: '迭代管理' } } },
  recovery: { storage: fixture(false, true), persisted: { plugin: { view: '偏好设置' } } },
  damaged: { storage: { current: { schema: 2, checksum: 'corrupt' } } },
})
