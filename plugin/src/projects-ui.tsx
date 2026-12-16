import { Intake, ManagerReadiness, References, PickDirectory, ProjectTools, roleNames } from './intake-ui.tsx'
import {
  read,
  Stack,
  Text,
  Row,
  Heading,
  Select,
  Collapsible,
  CodeView,
  Callout,
  List,
  ListItem,
  Separator,
} from 'orca'
import { presets, scopes } from './settings.ts'
import type { Inventory } from './projects.ts'
import type { Detection, RecordMap } from './domain.ts'
import {
  here,
  guardNavigation,
  icon,
  clip,
  entry,
  jump,
  request,
  field,
  select,
  button,
  toggle,
  value,
  put,
  opts,
  words,
  results,
} from './ui.tsx'

export function Projects() {
  const { s, p } = here()
  const inventory = read(results).inventory as Inventory | undefined
  const registered = inventory?.projects.filter((row) => row.hostId === 'local') || []
  const selected = registered.find((row) => row.id === value('orcaProject'))
  const available =
    inventory?.workspaces.filter(
      (w) => (!w.hostId || w.hostId === 'local') && (!selected || w.projectId === selected.id),
    ) || []
  const source = value('method', 'path'),
    existing = source === 'host'
  const workspace = available.find((w) => w.id === value('workspace'))
  const path = existing ? workspace?.path || selected?.path || '' : value('path')
  const entries = (read(results).scan as Detection[] | undefined) || []
  const preview = read(results).detect as Detection | undefined
  const labels: RecordMap = {
    name: '项目名',
    kind: '类型',
    root: '源码根目录',
    parent: '所属伞仓 ID',
    rules: '项目规范',
    tracker: '跟踪器',
    test: '测试入口',
    start: '启动命令',
    contract: '契约唯一来源',
    branch: '允许的现有分支',
  }
  return (
    <Stack gap="md">
      {p ? (
        <Stack gap="sm">
          <Row justify="between" wrap>
            <Text weight="semibold">项目　{s.projects.length}</Text>
            {icon('refresh', '重新检测当前项目', () => request('refresh', { project: p.id }))}
          </Row>
          <List label="已接入的项目">
            {s.projects.map((row) => (
              <ListItem
                key={row.id}
                icon={row.enabled ? (row.parent ? 'branch' : 'folder') : 'pause'}
                current={row.id === p.id}
                title={clip(row.name, 34)}
                description={[
                  row.enabled ? '启用' : '已暂停',
                  row.report.branch || '目录',
                  row.report.status,
                ].join('  ·  ')}
                onPress={() =>
                  row.id === p.id
                    ? put('showPath', value('showPath') === 'yes' ? '' : 'yes')
                    : guardNavigation(() => request('select', { project: row.id }))
                }
              />
            ))}
          </List>
          <Separator />
          <Row wrap justify="between">
            <Text weight="semibold">{clip(p.name, 18)}</Text>
            {button('管理迭代', () => guardNavigation(() => jump('迭代管理')), true)}
          </Row>
        </Stack>
      ) : (
        <Stack gap="xs">
          <Heading>接入第一个项目</Heading>
          <Text muted>选择已有工作区或目录，也可新建聚合目录。</Text>
        </Stack>
      )}
      <Collapsible title={p ? '添加项目' : '选择项目入口'} defaultOpen={!p}>
        <Stack gap="sm">
          {select('method', '来源', {
            path: '已有本地目录',
            host: '已有 Orca 项目与工作区',
            create: '新建聚合目录',
            preset: '导入预设后接入',
          })}
          {existing ? (
            <Stack>
              {button('读取 Orca 项目与工作区', () => request('inventory'))}
              {inventory?.truncated && <Callout tone="warning">列表不完整，请核对目标 ID</Callout>}
              {inventory && (
                <Text muted>
                  {registered.length} 个本机项目 · {available.length} 个可选工作区
                </Text>
              )}
              {!!registered.length && (
                <Select
                  label="选择已有项目"
                  value={selected?.id || '-'}
                  options={opts({
                    '-': '全部本机项目',
                    ...Object.fromEntries(registered.slice(0, 499).map((x) => [x.id, x.name + ' · ' + x.id])),
                  })}
                  onChange={(v) => {
                    put('orcaProject', v)
                    put('workspace', '-')
                  }}
                />
              )}
              {available.length > 0 &&
                select(
                  'workspace',
                  '选择已有工作区',
                  {
                    '-': '仅接入项目，稍后选择版本',
                    ...Object.fromEntries(
                      available.map((w) => [
                        w.id,
                        (inventory?.projects.find((x) => x.id === w.projectId)?.name || '文件夹') +
                          ' / ' +
                          w.name +
                          ' · ' +
                          w.id,
                      ]),
                    ),
                  },
                  '-',
                )}
              {!!path && <Text>{path}</Text>}
            </Stack>
          ) : (
            field('path', '磁盘目录', '', '输入绝对路径')
          )}
          {source === 'path' && <PickDirectory />}
          {field('alias', '名称（可选）', '', '默认沿用目录名')}
          {select(
            'preset',
            '工作流预设',
            {
              '-': '继承个人偏好',
              ...Object.fromEntries([...Object.keys(presets), ...Object.keys(s.saved)].map((x) => [x, x])),
            },
            '-',
          )}
          {source === 'preset' && (
            <Stack>
              {field('bundle', '粘贴预设 JSON', '', '从另一台设备导出', true)}
              {button('预览并导入个人偏好', () =>
                request('config', { level: 'personal', bundle: JSON.parse(value('bundle')) }),
              )}
            </Stack>
          )}
          <Row wrap>
            {button(
              source === 'create' ? '新建并接入' : '接入项目',
              () =>
                request('project', {
                  path,
                  name: value('alias'),
                  create: source === 'create',
                  ...(selected && existing ? { orcaProject: selected.id } : {}),
                  ...(workspace && existing ? { workspace: workspace.id } : {}),
                  ...(value('preset', '-') !== '-' ? { preset: value('preset') } : {}),
                }),
              true,
              !path,
            )}
            {source !== 'create' && button('检查目录', () => request('detect', { path }), false, !path)}
            {source !== 'create' && button('扫描伞仓', () => request('scan', { path }), false, !path)}
          </Row>
          {preview && (
            <Text>
              {preview.path} · {preview.kind} · {preview.status} · {preview.manifests.join('、')}
            </Text>
          )}
          {entries.slice(0, 64).map((x) => (
            <Stack gap="xs" key={x.path}>
              {toggle('child.' + x.path, x.name)}
              <Text muted>{x.path}</Text>
            </Stack>
          ))}
          {entries.length > 0 &&
            button('接入选中的子仓', () =>
              request('children', {
                path,
                paths: entries.filter((x) => value('child.' + x.path) === 'true').map((x) => x.path),
              }),
            )}
          {read(results).scan !== undefined && !entries.length && (
            <Text muted>未发现子仓，可直接接入当前目录。</Text>
          )}
        </Stack>
      </Collapsible>
      <ProjectTools />
      {p && (
        <Stack gap="sm">
          <Collapsible
            title="目录与工作区"
            open={value('showPath') === 'yes'}
            onChange={(open) => put('showPath', open ? 'yes' : '')}
          >
            <Stack>
              <Text>{p.name}</Text>
              <Text>角色 · {roleNames[p.role || 'shared']}</Text>
              <Text>磁盘目录 · {p.root}</Text>
              <Text>Orca 项目 · {p.orcaProject || '未绑定'}</Text>
              <Text>版本工作区 · {p.workspace || '未绑定'}</Text>
              <Text>源码仓 · {p.report.path}</Text>
              <Text muted>稳定 ID · {p.id}</Text>
              <Row wrap>
                {button(p.enabled ? '暂停' : '启用', () =>
                  request('edit', { project: p.id, fields: { enabled: !p.enabled } }),
                )}
                {button('注册为文件夹', () => request('register', { project: p.id }))}
              </Row>
            </Stack>
          </Collapsible>
          <Collapsible
            title={'工作流 · ' + p.report.workflow}
            description={p.report.status + ' · ' + (p.trusted ? '命令已信任' : '未信任命令')}
          >
            <Stack>
              <Text weight="semibold">{p.report.status}</Text>
              <Text>{p.report.reasons.join(' · ') || '未检测到显式声明'}</Text>
              {!!p.report.missing.length && <Text tone="warning">缺失 · {p.report.missing.join('、')}</Text>}
              <Text muted>已有记录 · {p.report.records.join('、') || '未发现'}</Text>
              <Text muted>清单 · {p.report.manifests.join('、') || '未发现'}</Text>
              <CodeView code={JSON.stringify(p.report.commands, null, 2)} wrap />
              {button(p.trusted ? '撤销命令信任' : '核对并信任命令', () =>
                request('trust', { project: p.id, value: !p.trusted }),
              )}
            </Stack>
          </Collapsible>
          <Collapsible title="编辑项目与分支约束">
            <Stack>
              {Object.entries(labels).map(([k, l]) => field('p.' + k, l, String(p[k as keyof typeof p])))}
              {field('deps', '依赖项目 ID（逗号分隔）', p.dependencies.join(','))}
              {field('skills', '已核实技能（逗号分隔）', p.skills.join(','))}
              {field('map', '自定义工作流映射 JSON', JSON.stringify(p.mapping))}
              {toggle('serial', '强制串行', p.serial)}
              {button(
                '保存项目',
                () =>
                  request('edit', {
                    project: p.id,
                    fields: {
                      ...Object.fromEntries(
                        Object.keys(labels).map((k) => [k, value('p.' + k, String(p[k as keyof typeof p]))]),
                      ),
                      serial: value('serial', String(p.serial)) === 'true',
                      skills: words(value('skills', p.skills.join(','))),
                      dependencies: words(value('deps', p.dependencies.join(','))),
                      mapping: JSON.parse(value('map', JSON.stringify(p.mapping))),
                    },
                  }),
                true,
              )}
            </Stack>
          </Collapsible>
          <Collapsible title="迁移 v1.0 项目卡">
            <Stack>
              {field('legacy', '已填写的项目卡绝对路径')}
              {button('预览项目卡', () => request('legacy', { project: p.id, path: value('legacy') }))}
            </Stack>
          </Collapsible>
        </Stack>
      )}
    </Stack>
  )
}
export function Iterations() {
  const { s, p, i } = here()
  const inventory = read(results).inventory as Inventory | undefined
  const available = inventory?.workspaces.filter((w) => !w.hostId || w.hostId === 'local') || []
  const iterations = s.iterations.filter((x) => x.project === p?.id)
  return (
    <Stack gap="md">
      {!p ? (
        button('先接入项目', () => jump('项目管理'))
      ) : (
        <Stack>
          {i && (
            <Stack gap="xs">
              <Row wrap justify="between">
                <Heading>{clip(i.version)}</Heading>
                <Row gap="xs">
                  {icon('upload', '导入清单', () => put('importOpen', 'yes'))}
                  {icon('add', '新增需求', () => put('manualOpen', 'yes'))}
                </Row>
              </Row>
              <Text muted>
                {s.ledger.tickets.filter((r) => r.iteration === i.id).length} 个需求 ·{' '}
                {i.workspace ? '工作区已绑定' : '工作区待绑定'}
              </Text>
              {iterations.length > 1 && (
                <Collapsible title="切换迭代">
                  <List label="已有迭代">
                    {iterations.map((row) => (
                      <ListItem
                        key={row.id}
                        title={clip(row.version)}
                        current={i.id === row.id}
                        icon="calendar"
                        onPress={() =>
                          row.id === i.id
                            ? undefined
                            : guardNavigation(() => request('select', { iteration: row.id }))
                        }
                      />
                    ))}
                  </List>
                </Collapsible>
              )}
              <Separator />
            </Stack>
          )}
          <Intake />
          {i && (
            <Stack>
              <References />
              <Collapsible title="版本更名">
                <Stack>
                  {field('rename', '新版本号', i.version)}
                  {button('更名', () =>
                    request('rename', { iteration: i.id, version: value('rename', i.version) }),
                  )}
                </Stack>
              </Collapsible>
            </Stack>
          )}
          {i && (
            <Stack gap="md">
              <Collapsible title="迭代总管" description={i.manager ? '已绑定' : '工作区和管理会话'}>
                <Stack>
                  <Text muted>工作区 · {i.workspace || '待绑定，可先导入需求'}</Text>
                  <Row wrap>
                    {button('读取工作区', () => request('inventory'))}
                    {i.workspace && button('进入会话', () => request('open', { iteration: i.id }))}
                  </Row>
                  {!!i.workspace &&
                    !i.workspace.includes('::workspace:') &&
                    button('预览工作区命名', () => request('renameWorkspace', { iteration: i.id }))}
                  {!!available.length && (
                    <Stack>
                      {select(
                        'bind',
                        '版本工作区',
                        {
                          '-': '请选择',
                          ...Object.fromEntries(available.map((w) => [w.id, w.name + ' · ' + w.id])),
                        },
                        '-',
                      )}
                      {button('绑定到迭代', () =>
                        request('bind', { iteration: i.id, workspace: value('bind') }),
                      )}
                    </Stack>
                  )}
                  <Text>{i.manager || '尚未建立总管'}</Text>
                  <ManagerReadiness target={i} />
                  {!i.manager && field('manager', '已有 Orca 会话 ID（可选）')}
                  {button(
                    i.manager ? '核对总管' : '创建或复用总管',
                    () => request('manager', { iteration: i.id, session: value('manager') }),
                    false,
                    !i.workspace,
                  )}
                </Stack>
              </Collapsible>
              <Collapsible
                title="手工登记"
                open={value('manualOpen', read(entry) === 'manual' ? 'yes' : '') === 'yes'}
                onChange={(open) => put('manualOpen', open ? 'yes' : '')}
              >
                <Stack>
                  {field('number', '稳定编号', '', '如 T01')}
                  {field('title', '需求标题')}
                  {field('owner', '负责人')}
                  {select('scope', '交付范围', scopes, 'fullstack')}
                  {button(
                    '登记需求',
                    () =>
                      request('import', {
                        iteration: i.id,
                        source: 'manual',
                        pages: [
                          {
                            page: 1,
                            totalPages: 1,
                            items: [
                              {
                                externalId: value('number'),
                                title: value('title'),
                                owner: value('owner'),
                                scope: value('scope', 'fullstack'),
                              },
                            ],
                          },
                        ],
                      }),
                    true,
                  )}
                </Stack>
              </Collapsible>
              <Collapsible
                title="导入清单与分页对账"
                open={value('importOpen', read(entry) === 'import' ? 'yes' : '') === 'yes'}
                onChange={(open) => put('importOpen', open ? 'yes' : '')}
              >
                <Stack>
                  <Text muted>粘贴导出的 JSON。核对完整分页和筛选后再确认，链接登记不会读取网页。</Text>
                  {field('import', '来源数据', '', '含 source、pages 的完整对象', true)}
                  {button('预览对账', () =>
                    request('import', { ...JSON.parse(value('import')), iteration: i.id }),
                  )}
                  {field('sourceFile', '本地文件路径', '', 'JSON、Markdown 或 TSV')}
                  {button('预览文件导入', () =>
                    request('file', { iteration: i.id, path: value('sourceFile') }),
                  )}
                  <CodeView
                    code={JSON.stringify(
                      {
                        source: 'board',
                        pages: [
                          {
                            page: 1,
                            totalPages: 1,
                            items: [{ externalId: 'T02', owner: '成员甲', title: '筛选', scope: 'frontend' }],
                          },
                        ],
                      },
                      null,
                      2,
                    )}
                    wrap
                  />
                </Stack>
              </Collapsible>
            </Stack>
          )}
        </Stack>
      )}
    </Stack>
  )
}
