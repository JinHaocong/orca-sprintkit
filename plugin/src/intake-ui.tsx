import { projectBot } from './setup.ts'
import { duration, managerReadiness, roleDurations, type ManagerMcpStatus } from './role-access.ts'
import { read, Stack, Row, Text, Collapsible, Select, Button, Checkbox, CodeView, shell } from 'orca'
import { button, field, here, request, value, select, put, toggle, results, clip } from './ui.tsx'
import { kinds, allLinks } from './links.ts'
import type { Inventory, Workspace } from './projects.ts'
import { context, type Iteration } from './state.ts'
import type { directory, projectManifest, skillFolder } from './manifest.ts'

export function References({ requirement = false }: { requirement?: boolean }) {
  const { i, t } = here()
  if (!i || (requirement && !t)) return null
  const owner = requirement ? t : undefined
  const rows = allLinks(i, owner)
  const target = owner ? { ticket: owner.id } : { iteration: i.id }
  const local = owner ? rows.filter((r) => !i.links?.some((x) => x.id === r.id)) : i.links || []
  const inherited = owner ? i.links || [] : []
  const save = (items: unknown[]) =>
    request('references', { ...target, items, handoff: value('share', 'true') === 'true' })
  return (
    <Collapsible
      title={'资料链接 · ' + rows.length}
      description={
        rows.length ? rows.filter((x) => !x.read).length + ' 条待分析' : '任务分工、文档、设计与契约'
      }
    >
      <Stack gap="sm">
        {toggle('share', '同步给已绑定的相关总管', true)}
        {[...inherited, ...local].map((link) => (
          <Stack key={link.id} gap="xs">
            <Row wrap justify="between">
              <Button
                size="sm"
                variant="ghost"
                icon="open-external"
                tooltip={link.url.slice(0, 500)}
                onPress={async () => {
                  const result = await shell.openExternal(link.url)
                  put(
                    'openResult',
                    result.opened ? '已请求宿主打开，内容仍待核实' : '未打开，请复制地址手动查看',
                  )
                }}
              >
                {clip(link.name, 22)}
              </Button>
              <Text muted size="xs">
                {link.read ? '已查阅' : '待分析'}
              </Text>
            </Row>
            <Collapsible title={inherited.includes(link) ? '继承自迭代 · 查看地址' : '查看与编辑'}>
              <Stack>
                <CodeView code={link.url} wrap />
                {!inherited.includes(link) && (
                  <Stack>
                    {field('refname.' + link.id, '资料名称', link.name)}
                    {field('refurl.' + link.id, '完整链接', link.url)}
                    <Row wrap>
                      {button(
                        '保存链接',
                        () =>
                          save([
                            {
                              id: link.id,
                              name: value('refname.' + link.id, link.name),
                              url: value('refurl.' + link.id, link.url),
                            },
                          ]),
                        true,
                      )}
                      {(owner ? here().s.management[owner.id].manager : i.manager) &&
                        (!owner || !['galaxia', 'assignment', 'yuque'].includes(link.kind)) &&
                        button('单独交给总管', () => request('material', { ...target, id: link.id }))}
                      {button('撤回资料', () => save([{ id: link.id, remove: true }]))}
                      {button('同址有更新', () => save([{ id: link.id, updated: true }]))}
                      {button(link.read ? '标为待分析' : '标记已查阅', () =>
                        save([{ id: link.id, read: !link.read }]),
                      )}
                    </Row>
                  </Stack>
                )}
              </Stack>
            </Collapsible>
          </Stack>
        ))}
        {!!value('openResult') && <Text muted>{value('openResult')}</Text>}
        {select('refType', '资料类型', kinds, requirement ? 'prd' : 'galaxia')}
        {field('refName', '显示名称（可选）')}
        {field('refUrl', '资料地址', '', 'HTTP / HTTPS')}
        {button(
          '添加链接',
          () =>
            save([
              {
                kind: value('refType', requirement ? 'prd' : 'galaxia'),
                name: value('refName'),
                url: value('refUrl'),
              },
            ]),
          true,
          !value('refUrl'),
        )}
      </Stack>
    </Collapsible>
  )
}

export function ManagerReadiness({ target }: { target?: Iteration }) {
  const { s } = here()
  const mcp = read(results).mcpStatus as ManagerMcpStatus | undefined
  return (
    <Collapsible title="会话读取检查">
      <Stack gap="xs">
        {managerReadiness(s.bridge, target, mcp).map((line) => (
          <Text muted key={line}>
            {line}
          </Text>
        ))}
        {button(mcp ? '重新检查读取条件' : '检查读取条件', () => request('mcpStatus'))}
      </Stack>
    </Collapsible>
  )
}

export function Intake() {
  const { s, p, i } = here()
  if (!p) return null
  const version = value('version', i?.version || '')
  const target = s.iterations.find((row) => row.project === p.id && row.version === version.trim())
  // 输入版本号时只切换草稿的命名空间，不能把旧版的链接、分工或会话映射带到新版。
  const scopeKey = 'init:' + JSON.stringify([p.id, target?.id ?? '', version.trim()]) + '.'
  const mode = value(scopeKey + 'mode', target?.workspace ? 'existing' : 'record')
  const pending = s.pending.find((x) => x.shared && x.shared.iteration === target?.id)?.shared
  const settings = context(s, target ? { iteration: target.id } : { project: p.id }).values
  const access = duration(settings.roleDuration)
  const sourceLabels = { galaxia: 'Galaxia 个人任务链接（可选）', yuque: '语雀看板链接（可选）' }
  const sourceKeys = Object.keys(sourceLabels) as (keyof typeof sourceLabels)[]
  if (settings.taskSource === 'yuque') sourceKeys.reverse()
  const list =
    (read(results).inventory as Inventory | undefined)?.workspaces.filter(
      (w) => (!w.hostId || w.hostId === 'local') && w.path === (target?.versionPath || p.root),
    ) || []
  const versions = (read(results).versions as Workspace[] | undefined)?.filter(
    (w) => w.path === p.root && w.id.includes('::workspace:'),
  )
  const workspaces = [...new Map([...list, ...(versions || [])].map((w) => [w.id, w])).values()]
  const source = value(scopeKey + 'source', 'links')
  const bot = projectBot(s, p)
  const route =
    bot?.status === '已绑定' && bot.proof && !target?.manager
      ? 'steward'
      : target?.layered
        ? 'iteration'
        : 'plugin'
  const routed = value(scopeKey + 'handover', route)
  const bindingKey = scopeKey + 'reuse.'
  const candidates = [
    ...(!target?.manager ? [['iteration', '迭代总管']] : []),
    ...s.ledger.tickets
      .filter((row) => row.iteration === target?.id && !s.management[row.id].manager)
      .map((row) => [row.id, row.id + ' · ' + clip(row.title, 28)]),
  ]
  const choice = value(bindingKey + 'choice', candidates[0]?.[0] ?? '')
  const selected = candidates.find(([id]) => id === choice)
  const bindings = Object.fromEntries(
    candidates.flatMap(([id]) => {
      const address = value(bindingKey + id).trim()
      if (!address) return []
      return [[id, address.startsWith('orca_session_id:') ? address : 'orca_session_id:' + address]]
    }),
  )
  const advanced = value(bindingKey + 'advanced') === 'true'
  const init = () => {
    const links = Object.entries(kinds)
      .filter(([k]) => value(scopeKey + 'init.' + k))
      .map(([kind]) => ({ kind, url: value(scopeKey + 'init.' + kind) }))
    const workspace = value(scopeKey + 'init-workspace', '-')
    const tasks =
      source === 'text'
        ? {
            source: 'manual',
            pages: [
              {
                page: 1,
                totalPages: 1,
                items: value(scopeKey + 'tasks.' + source)
                  .trim()
                  .split('\n')
                  .map((line) => {
                    const [externalId, title, owner, scope, requirementId, requirementTitle, ...description] =
                      line.split('|').map((x) => x.trim())
                    return {
                      externalId,
                      title,
                      owner,
                      scope: scope || 'fullstack',
                      ...(requirementId ? { requirementId } : {}),
                      ...(requirementTitle ? { requirementTitle } : {}),
                      ...(description.join('|') ? { description: description.join('|') } : {}),
                    }
                  }),
              },
            ],
          }
        : source === 'json'
          ? JSON.parse(value(scopeKey + 'tasks.' + source))
          : null
    return request('initialize', {
      project: p.id,
      version,
      mode,
      ...(mode !== 'record' ? { delegate: routed !== 'plugin', steward: routed === 'steward' } : {}),
      ...(links.length ? { links } : {}),
      ...(workspace !== '-' && mode === 'existing' ? { workspace } : {}),
      ...(tasks ? { tasks } : {}),
      ...(source === 'file' ? { file: value(scopeKey + 'taskfile') } : {}),
      ...(mode === 'folder' ? { dedicated: true } : {}),
      ...(mode === 'shared' && pending?.requestId && value(scopeKey + 'replay.' + target?.id) === 'true'
        ? { replay: true }
        : {}),
      ...(mode !== 'record' && value(scopeKey + 'managers')
        ? { createManagers: value(scopeKey + 'managers') === 'true' }
        : {}),
      ...(mode === 'record'
        ? {}
        : advanced
          ? { bindings: JSON.parse(value(bindingKey + 'json') || '{}') }
          : Object.keys(bindings).length
            ? { bindings }
            : {}),
    })
  }
  return (
    <Collapsible title={i ? '初始化或继续交接' : '初始化迭代'} defaultOpen={!i}>
      <Stack gap="sm">
        {field('version', '版本号', i?.version || '', '例如 R12')}
        {i && version.trim() !== i.version && (
          <Text muted>
            已切换填写目标。不同版本的分工、资料和会话映射分别暂存，提交前改回原版本号可继续填写。
          </Text>
        )}
        {settings.taskSource === 'manual' && (
          <Text muted>
            首选手工分工。在「任务数据」选择「手工分工清单」，每行登记一条任务。仅放链接也可以稍后再补。
          </Text>
        )}
        {sourceKeys.map((k) => field(scopeKey + 'init.' + k, sourceLabels[k]))}
        <Collapsible title="更多资料">
          <Stack>
            {Object.entries(kinds)
              .slice(2)
              .map(([k, label]) => field(scopeKey + 'init.' + k, label + '链接'))}
          </Stack>
        </Collapsible>
        {select(scopeKey + 'source', '任务数据', {
          links: '仅登记链接或沿用已有需求',
          text: '手工分工清单',
          file: '文件路径',
          json: '粘贴任务 JSON',
        })}
        {source === 'text' &&
          field(
            scopeKey + 'tasks.' + source,
            '每行一条任务',
            '',
            '编号 | 短标题 | 负责人 | frontend / backend | 需求编号 | 需求名称 | 任务说明',
            true,
          )}
        {source === 'json' &&
          field(scopeKey + 'tasks.' + source, '来源分页数据', '', '含 source、pages 的对象', true)}
        {source === 'file' && field(scopeKey + 'taskfile', '任务文件绝对路径')}
        {select(
          scopeKey + 'mode',
          '工作区与交接',
          {
            record: '仅登记本地迭代',
            shared: '新建或找回版本工作区（共享原目录）',
            existing: '复用指定工作区并交接',
            folder: '独立版本目录（另注册项目）',
          },
          mode,
        )}
        {mode === 'shared' && (
          <Stack gap="xs">
            <Text>
              {p.name} · {p.orcaProject || '先核对或注册普通文件夹'} · {p.root}
            </Text>
            <Text muted>
              本机文件夹项目各版本使用独立 ID，共用源码和未提交改动。不会新建分支、复制文件或运行 setup。
            </Text>
            {target?.workspace && <Text>已绑定 · {target.workspace}</Text>}
            {!!pending?.requestId &&
              !pending.receiptId &&
              !pending.invalid &&
              toggle(scopeKey + 'replay.' + target?.id, '仅回放原请求 ' + pending.requestId)}
          </Stack>
        )}
        {(mode === 'shared' || mode === 'existing') && !target?.versionPath && (
          <Stack gap="xs">
            {button('核对文件夹版本', () => request('versions', { project: p.id }))}
            {versions && <Text muted>本机已核实 {versions.length} 个版本。复用旧版本请按完整 ID 选择。</Text>}
            {versions?.map((w) => (
              <Text key={w.id}>
                {w.name} · {w.id}
              </Text>
            ))}
          </Stack>
        )}
        {mode === 'folder' && (
          <Stack>
            <Text muted>将创建普通子目录并单独注册文件夹项目。没有可核对的宿主工作区时会保留进度。</Text>
          </Stack>
        )}
        {mode === 'existing' && (
          <Stack>
            {button('选择工作区', () => request('inventory'))}
            {!!workspaces.length &&
              select(
                scopeKey + 'init-workspace',
                '指定已有工作区',
                {
                  '-': '沿用原绑定',
                  ...Object.fromEntries(workspaces.slice(0, 499).map((w) => [w.id, w.name + ' · ' + w.id])),
                },
                '-',
              )}
          </Stack>
        )}
        {mode !== 'record' && (
          <Stack gap="xs">
            <ManagerReadiness target={target} />
            {select(
              scopeKey + 'handover',
              '交接方式',
              {
                plugin: '插件代办管理会话',
                iteration: '迭代总管本人确认分工',
                ...(bot?.status === '已绑定' && !target?.manager
                  ? { steward: '管家建版本，迭代总管接手分工' }
                  : {}),
              },
              route,
            )}
            <Text muted>
              {routed === 'plugin'
                ? '不依赖 Bot 或 MCP。仅建管理会话，阶段另行授权。'
                : '需配套 SprintKit 技能。确认后为本版开启 ' +
                  roleDurations[access] +
                  '本机角色通道，不开启 MCP。'}
            </Text>
            {target?.delegation && target.delegation.status !== 'done' && (
              <Text tone="warning">
                待{target.delegation.kind === 'bot' ? '原管家' : '迭代总管'}核对交接 {target.delegation.ref}
                。请勿重复投递。
              </Text>
            )}
          </Stack>
        )}
        {target && (
          <Stack gap="xs">
            <Text muted>
              {target.rolesEnded
                ? '本版角色协作已结束。重新开放不会恢复此前授权。'
                : target.roleUntil && target.roleUntil > Date.now()
                  ? '当前授权 · ' + roleDurations[target.roleMode ?? 'day']
                  : '本版角色通道未授权或已过期'}
            </Text>
            <Row wrap>
              {target.rolesEnded
                ? button('重新开放角色协作', () =>
                    request('authorizeRoles', { iteration: target.id, enabled: false, reopen: true }),
                  )
                : access !== 'once' &&
                  button(
                    access === 'day' ? '授权角色读取一天' : '授权角色读取 · ' + roleDurations[access],
                    () => request('authorizeRoles', { iteration: target.id, enabled: true }),
                  )}
              {!!target.roleUntil &&
                button('撤销角色授权', () =>
                  request('authorizeRoles', { iteration: target.id, enabled: false }),
                )}
              {!target.rolesEnded &&
                button('结束本版角色协作', () =>
                  request('authorizeRoles', { iteration: target.id, enabled: false, end: true }),
                )}
            </Row>
          </Stack>
        )}
        {mode !== 'record' &&
          (settings['bot.reuse'] === '仅复用' ? (
            <Text muted>当前偏好只复用已核实的总管</Text>
          ) : (
            toggle(
              scopeKey + 'managers',
              '按需创建总管（可能消耗模型额度）',
              settings['bot.autoCreate'] === true,
            )
          ))}
        {mode !== 'record' && (
          <Collapsible title="复用已有总管（可选）">
            <Stack>
              <Text muted>已绑定的会话会自动复用。只填写核实过的原会话 ID，留空沿用创建策略。</Text>
              {toggle(bindingKey + 'advanced', '高级方式 · 批量映射 JSON')}
              {advanced ? (
                <Stack>
                  <Text muted>本次仅采用下方映射。用 iteration 或内部需求编号对应完整会话地址。</Text>
                  {field(bindingKey + 'json', '会话映射 JSON', '', '{}', true)}
                </Stack>
              ) : candidates.length ? (
                <Stack>
                  {select(
                    bindingKey + 'choice',
                    '选择未绑定的总管',
                    Object.fromEntries(candidates),
                    selected?.[0] ?? candidates[0][0],
                  )}
                  {selected &&
                    field(bindingKey + selected[0], '原会话 ID', '', '支持原始 ID 或 orca_session_id 地址')}
                  {candidates
                    .filter(([key]) => bindings[key])
                    .map(([key, label]) => (
                      <Row key={key} wrap>
                        <Text>
                          {label} · {clip(bindings[key], 32)}
                        </Text>
                        {button('清除 ' + label, () => put(bindingKey + key, ''))}
                      </Row>
                    ))}
                  <Text muted>可切换填写多个总管。新需求可先仅登记分工，再按需求选择会话。</Text>
                </Stack>
              ) : (
                <Text muted>当前版本已有总管。新需求可先仅登记分工。</Text>
              )}
            </Stack>
          </Collapsible>
        )}
        {button(i ? '预览初始化与交接' : '创建或找回', init, true, !value('version', i?.version || ''))}
        <Text muted>仅在主动点击时打开链接。没有实际分工时不会生成需求。阶段按需派发。</Text>
        {s.pending.some((x) => !x.viaManager) && (
          <Text tone="warning">上次操作待核对，请先查看设置中的恢复入口。</Text>
        )}
      </Stack>
    </Collapsible>
  )
}

export function PickDirectory() {
  const data = read(results).directories as Awaited<ReturnType<typeof directory>> | undefined
  return (
    <Stack gap="xs">
      {button('选择下级目录', () => request('directories', { path: value('path') }), false, !value('path'))}
      {data && (
        <Select
          label="可选目录"
          value="-"
          options={[
            { value: '-', label: '请选择' },
            ...data.dirs.map((row) => ({ value: row.path, label: row.name })),
          ]}
          onChange={(path) => {
            if (path !== '-') put('path', path)
          }}
        />
      )}
      {data?.more && <Text muted>仅列前 200 个目录，其他目录可手动输入。</Text>}
    </Stack>
  )
}
export const roleNames = { frontend: '前端', backend: '后端', fullstack: '全栈', shared: '共享或未确定' }
export function ProjectTools() {
  const { s, p } = here()
  const info = read(results).manifest as Awaited<ReturnType<typeof projectManifest>> | undefined
  const discovered = read(results).skillDirectory as Awaited<ReturnType<typeof skillFolder>> | undefined
  const installed = read(results).installedSkills as string[] | undefined
  return (
    <Stack>
      <Collapsible title="导入 projects.json">
        <Stack>
          {field('manifest', '项目清单绝对路径')}
          {button('只读清单', () => request('manifest', { path: value('manifest') }))}
          {info && (
            <Stack>
              <Text>{info.root}</Text>
              {info.projects.map((row) => (
                <Stack key={row.key} gap="xs">
                  <Checkbox
                    label={row.name}
                    description={
                      roleNames[row.role] +
                      ' · ' +
                      row.workflow +
                      (row.enabled ? '' : ' · 暂停') +
                      (row.mattSetupPending ? ' · 待配置' : '')
                    }
                    checked={value('manifest.' + row.key) === 'yes'}
                    onChange={(on) => put('manifest.' + row.key, on ? 'yes' : '')}
                  />
                  <Text muted>{row.sourcePath}</Text>
                </Stack>
              ))}
              {button(
                '预览选定项目',
                () =>
                  request('importManifest', {
                    path: value('manifest'),
                    digest: info.digest,
                    selected: info.projects
                      .filter((row) => value('manifest.' + row.key) === 'yes')
                      .map((row) => row.key),
                  }),
                true,
              )}
            </Stack>
          )}
        </Stack>
      </Collapsible>
      {p && (
        <Collapsible title="批量配置项目">
          <Stack>
            {s.projects.map((x) => toggle('batch.' + x.id, x.name))}
            {select('batchRole', '角色', { '-': '保持原值', ...roleNames }, '-')}
            {select(
              'batchWorkflow',
              '工作流',
              {
                '-': '保持原值',
                auto: '自动',
                Standard: '标准',
                Matt: 'Matt',
                Superpowers: 'Superpowers',
                custom: '自定义',
              },
              '-',
            )}
            {select('batchState', '启用状态', { '-': '保持原值', on: '启用', off: '暂停' }, '-')}
            {button('核对批量变更', () =>
              request('batch', {
                projects: s.projects.filter((x) => value('batch.' + x.id) === 'true').map((x) => x.id),
                fields: {
                  ...(value('batchRole', '-') !== '-' ? { role: value('batchRole') } : {}),
                  ...(value('batchWorkflow', '-') !== '-' ? { workflow: value('batchWorkflow') } : {}),
                  ...(value('batchState', '-') !== '-' ? { enabled: value('batchState') === 'on' } : {}),
                },
              }),
            )}
          </Stack>
        </Collapsible>
      )}
      {p && (
        <Collapsible title="技能来源与可用性" description={p.mattSetupPending ? 'Matt 待配置' : '按需核实'}>
          <Stack>
            <Text muted>
              目录只验证文件存在；安装目录只说明宿主可发现。请在目标 Agent 核实能调用后再登记。
            </Text>
            {field('skillsPath', '待检查的技能目录', p.skillsPath || '')}
            {button('检查选定技能目录', () =>
              request('skillDirectory', { path: value('skillsPath', p.skillsPath || '') }),
            )}
            {discovered && <Text>静态文件 · {discovered.names.join('、') || '无'}</Text>}
            {button('查询宿主已安装技能', () => request('installedSkills'))}
            {installed && <Text>宿主发现 · {installed.join('、') || '无'}</Text>}
            {field('verified', '已核实可调用的技能', p.skills.join(','))}
            {toggle('setupPending', 'Matt 仍待配置', !!p.mattSetupPending)}
            {button('保存核实结果', () =>
              request('edit', {
                project: p.id,
                fields: {
                  skillsPath: value('skillsPath', p.skillsPath || ''),
                  skills: value('verified', p.skills.join(','))
                    .split(/[,，]/)
                    .map((x) => x.trim())
                    .filter(Boolean),
                  mattSetupPending: value('setupPending', String(!!p.mattSetupPending)) === 'true',
                },
              }),
            )}
          </Stack>
        </Collapsible>
      )}
    </Stack>
  )
}
