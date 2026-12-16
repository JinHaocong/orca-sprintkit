import { assert, test, mountWorker, mockHost } from 'orca/testing'
import * as main from './test-worker.ts'
import type { Answer } from './state.ts'

test('版本化配置预览、冲突与重启', async () => {
  const host = mockHost()
  const worker = await mountWorker(main, { host })
  const input = { op: 'config', args: { level: 'personal', fields: { 'name.bot': '版本助手' } }, revision: 0 }
  const preview = (await worker.request('sprintkit', input)) as Answer
  assert.ok(preview.confirm)
  assert.equal(preview.state.revision, 0)
  const answer = (await worker.request('sprintkit', { ...input, confirm: preview.confirm })) as Answer
  assert.equal(answer.state.personal['name.bot'], '版本助手')
  assert.ok(((await worker.request('sprintkit', input)) as Answer).error)
  assert.equal(worker.posts.length, 1)
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
  const again = await mountWorker(main, { host })
  const loaded = (await again.request('sprintkit', { op: 'read' })) as Answer
  assert.equal(loaded.state.personal['name.bot'], '版本助手')
  await again.deactivate()
})

import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { Args } from './domain.ts'

test('公开宿主项目列举、工作区查重、展示名与打开操作不触发建分支接口', async () => {
  const path = await mkdtemp(join(tmpdir(), 'sk-workspace-'))
  const project = { id: 'local-demo', name: '示例', path, kind: 'folder', hostId: 'local' }
  const workspace = { ...project, id: 'folder:demo', projectId: project.id, branch: null }
  const host = mockHost({
    results: {
      'project.list': { projects: [project], truncated: false },
      'workspace.list': { workspaces: [workspace], truncated: false },
      'workspace.rename': { name: 'R12' },
      'workspace.open': { opened: true },
    },
  })
  const worker = await mountWorker(main, { host })
  let revision = 0
  const execute = async (op: string, args: Args) => {
    const input = { op, args, revision }
    const preview = (await worker.request('sprintkit', input)) as Answer
    assert.ok(!preview.error, preview.error)
    if (!preview.confirm) return preview
    const result = (await worker.request('sprintkit', { ...input, confirm: preview.confirm })) as Answer
    assert.ok(!result.error, result.error)
    revision = result.state.revision
    return result
  }
  try {
    const inventory = await execute('inventory', {})
    assert.equal((inventory.data as any).workspaces[0].id, workspace.id)
    const fields = { path, workspace: workspace.id, orcaProject: project.id }
    await execute('project', fields)
    const second = await execute('project', fields)
    assert.equal(second.state.projects.length, 1)
    const created = await execute('iteration', { version: 'R12' })
    assert.equal(created.state.iterations[0].workspace, workspace.id)
    await execute('renameWorkspace', { iteration: created.state.current })
    await execute('open', { iteration: created.state.current })
    assert.deepEqual(host.callsOf('workspace.create'), [])
    assert.equal(host.callsOf('workspace.open').length, 1)
    assert.equal(host.callsOf('workspace.rename').length, 1)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
    await rm(path, { recursive: true, force: true })
  }
})
