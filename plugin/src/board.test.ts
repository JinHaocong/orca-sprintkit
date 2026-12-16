import { assert, test, mockHost, mountWorker, mockEditorHost } from 'orca/testing'
import type { JsonValue } from 'orca/worker'
import { mkdtemp, realpath, writeFile, rm, readdir, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { migrate, encode } from './store.ts'
import { fixture } from './fixture.ts'
import { bookmark } from './board-file.ts'
import * as main from './test-worker.ts'
const target = { project: 'sample', iteration: 'r12' }
test('RC5 临时看板只读，按稳定 ID 跨标签联动，拒绝跨项目、错阶段和过期选择', async () => {
  const s = migrate(fixture().current)
  s.iterations.push({ ...s.iterations[0], id: 'second', project: 'portal' })
  const host = mockHost({ storage: { current: encode(s) as unknown as JsonValue } })
  const worker = await mountWorker(main, { host })
  try {
    const doc = mockEditorHost({ text: '' }, { readOnly: true })
    const session = await doc.orca.document!.session()
    const read = await worker.request('board', { op: 'view', document: session.value })
    assert.equal(read.view?.accepted, 1)
    assert.equal(read.view?.blocked, 1)
    const selection = { ...target, ticket: 'REQ-2', stage: 'frontend' }
    const command = { op: 'choose' as const, revision: 0, selection }
    assert.equal((await worker.request('board', command)).view?.ticket, 'REQ-2')
    assert.equal(worker.posts.at(-1)?.event, 'selection')
    assert.equal(
      (await worker.request('board', { op: 'view', document: bookmark(s.iterations[1]) })).view?.tickets
        .length,
      0,
    )
    assert.equal((await worker.request('board', { op: 'view' })).view?.iteration, 'second')
    await worker.request('board', { op: 'focus', target })
    assert.equal((await worker.request('board', { op: 'view' })).view?.stage, 'frontend')
    assert.ok((await worker.request('board', { op: 'view', document: '{"op":"dispatch"}' })).error)
    for (const patch of [
      { project: 'portal' },
      { iteration: 'second', project: 'portal' },
      { stage: 'backend' },
    ])
      assert.ok((await worker.request('board', { ...command, selection: { ...selection, ...patch } })).error)
    assert.ok((await worker.request('board', { ...command, revision: 1 })).error)
    assert.ok(String(await worker.command('openBoard')).includes('＋ → SprintKit'))
    assert.deepEqual(host.callsOf('editor.open'), [])
    assert.deepEqual(host.callsOf('workspace.open'), [])
    assert.equal(migrate(host.data().storage.current).revision, 0)
    assert.equal(doc.edits.length, 0)
    session.dispose()
  } finally {
    await worker.deactivate()
  }
})

test('RC5 入口文件需显式绑定，按版本 ID 复用，失效、越界和符号链接拒绝打开', async () => {
  const path = await realpath(await mkdtemp(join(tmpdir(), 'sk-board-')))
  const s = migrate(fixture().current),
    i = s.iterations[0],
    p = s.projects[0]
  const file = 'board.sprintkit-board',
    absolute = join(path, file)
  p.root = path
  p.orcaProject = 'sample-folder'
  i.workspace = 'folder:mock'
  i.selector = i.workspace
  const workspace = {
    id: i.workspace,
    path,
    name: 'R12',
    kind: 'folder',
    projectId: p.orcaProject,
    hostId: 'local',
    branch: null,
  }
  const host = mockHost({
    storage: { current: encode(s) as unknown as JsonValue },
    results: {
      'project.list': {
        projects: [{ id: p.orcaProject, name: p.name, path, kind: 'folder', hostId: 'local' }],
        truncated: false,
      },
      'workspace.list': { workspaces: [workspace], truncated: false },
      'workspace.open': { opened: true },
      'editor.open': { opened: true },
    },
  })
  const worker = await mountWorker(main, { host })
  try {
    const launch = { op: 'launch' as const, target }
    assert.ok((await worker.request('board', launch)).message?.includes('＋ → SprintKit'))
    assert.deepEqual(await readdir(path), [])
    await writeFile(absolute, bookmark(i) + '\n')
    await symlink(absolute, join(path, 'link.sprintkit-board'))
    const bind = (path: string) => ({ op: 'boardPath', args: { ...target, path }, revision: 0 })
    for (const invalid of ['../' + file, absolute, 'link.sprintkit-board', 'note.md'])
      assert.ok((await worker.request('boardCommand', bind(invalid))).error)
    const preview = await worker.request('boardCommand', bind(file))
    assert.ok(preview.confirm, preview.error)
    const done = await worker.request('boardCommand', { ...bind(file), confirm: preview.confirm })
    assert.equal(done.revision, 1)
    assert.equal(host.callsOf('editor.open').length, 0)
    const [a, b] = await Promise.all([worker.request('board', launch), worker.command('openBoard')])
    assert.ok(a.message?.includes('已请求打开'), a.error)
    assert.equal(b, a.message)
    assert.equal(host.callsOf('editor.open').length, 1)
    await worker.command('openBoard')
    assert.deepEqual(
      host.callsOf('editor.open'),
      [1, 2].map(() => ({ workspaceId: i.workspace, path: file })),
    )
    assert.deepEqual(host.callsOf('workspace.create'), [])
    await writeFile(absolute, bookmark({ ...i, id: 'other' }))
    assert.ok((await worker.request('board', launch)).error)
    assert.equal(host.callsOf('editor.open').length, 2)
    assert.deepEqual(host.refusals, [])
  } finally {
    await worker.deactivate()
    await rm(path, { recursive: true, force: true })
  }
})
test('RC5 修订令牌绑定原需求和阶段，变更不更新已有执行快照，不触发派工', async () => {
  const s = migrate(fixture().current)
  const host = mockHost({ storage: { current: encode(s) as unknown as JsonValue } })
  const worker = await mountWorker(main, { host })
  try {
    const cmd = {
      op: 'config',
      args: {
        ...target,
        ticket: 'REQ-2',
        level: 'ticket',
        fields: { 'role.analysis.keep': false, 'role.analysis.auto': true },
      },
      revision: 0,
    }
    const before = migrate(host.data().storage.current)
    const preview = await worker.request('boardCommand', cmd)
    assert.ok(preview.confirm, preview.error)
    const moved = await worker.request('boardCommand', {
      ...cmd,
      args: { ...cmd.args, ticket: 'REQ-3' },
      confirm: preview.confirm,
    })
    assert.ok(moved.error)
    const result = await worker.request('boardCommand', { ...cmd, confirm: preview.confirm })
    assert.equal(result.revision, 1)
    assert.ok(!('state' in result))
    const after = migrate(host.data().storage.current)
    assert.equal(after.management['REQ-2'].config['role.analysis.keep'], false)
    assert.deepEqual(after.management['REQ-3'].config, {})
    assert.deepEqual(after.assignments, before.assignments)
    assert.ok((await worker.request('boardCommand', cmd)).error)
    assert.deepEqual(host.callsOf('agent.launch'), [])
    assert.ok(
      (
        await worker.request('boardCommand', {
          op: 'period',
          args: { ...target, start: '2026-02-30', end: '2026-03-01' },
          revision: 1,
        })
      ).error,
    )
  } finally {
    await worker.deactivate()
  }
})
