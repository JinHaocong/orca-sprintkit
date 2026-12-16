import { fieldsText } from './words.ts'
import { allLinks, evidenceVersions } from './links.ts'
import { Report } from './report-ui.tsx'
import { References } from './intake-ui.tsx'
import { wizard, SetupPanel, Invitation, watchWizard } from './wizard-ui.tsx'
import {
  plugin,
  read,
  set,
  Stack,
  Heading,
  Text,
  Row,
  Button,
  Tabs,
  Tab,
  Separator,
  Box,
  Badge,
  Progress,
  Tree,
  CodeView,
  Callout,
  Collapsible,
  EmptyState,
  Spinner,
} from 'orca'
import {
  acceptancePercent,
  iterationFacts,
  status,
  ticketFacts,
  stageStatus,
  ticketProgress,
} from './activity.ts'
import { scopes, shortTitle } from './settings.ts'
import type { RecordMap, Template } from './domain.ts'
import { Projects, Iterations } from './projects-ui.tsx'
import { Workflow, Roles, Reports, Preferences } from './settings-ui.tsx'
import {
  setup as setupUi,
  icon,
  clip,
  jump,
  tab,
  pages,
  here,
  ticket,
  ticketOnly,
  request,
  snapshot,
  preview,
  error,
  message,
  button,
  navigate,
  select,
  field,
  value,
  loading,
  guardNavigation,
  openTicket,
  refreshForm,
  leaving,
  finishNavigation,
  results,
} from './ui.tsx'

export function setup(ctx: Parameters<typeof setupUi>[0]) {
  setupUi(ctx)
  watchWizard(ctx)
}
const conclusions = ['Mock', '真实联调', '失败', '部分通过', '阻塞', '未测', '不适用', '已验收']
const evidence: RecordMap = {
  id: '验收编号',
  expected: '预期结果',
  actual: '实际与复现步骤',
  evidence: '证据位置',
  baseline: '代码基线',
  environment: '验证环境',
  owner: '责任人',
}
const stages: RecordMap = { running: '执行中', unknown: '待核对', done: '已结束', failed: '执行失败' }
function Detail() {
  const { s, i, t, values } = here()
  if (!i || !t) return null
  const m = s.management[t.id],
    progress = ticketProgress(s, t),
    items = progress.rows
  const target = { ticket: t.id },
    job = s.assignments.filter((j) => j.ticket === t.id)
  return (
    <Stack gap="md">
      <Stack gap="sm">
        <Row justify="between" wrap>
          {!read(ticketOnly) && (
            <Button size="sm" variant="ghost" icon="collapse" onPress={() => openTicket('')}>
              概览
            </Button>
          )}
          <Badge>{progress.state}</Badge>
        </Row>
        <Heading>
          {t.externalId} · {shortTitle(t.title)}
        </Heading>
        <Text muted>
          {scopes[t.scope]} · {t.owner}
        </Text>
        <Stack>
          <Text weight="semibold">{progress.next}</Text>
          <Text muted>
            {t.source} · {t.id} · {t.aliases.join('、')}
          </Text>
          {progress.risks.map((k) => (
            <Text key={k} tone="warning">
              {k}
              {t.blocks[k] ? ' · ' + t.blocks[k] + ' 轮' : ''}
            </Text>
          ))}
          {!m.manager && i.workspace && (
            <Collapsible title="复用已有总管">{field('session', '已有会话 ID')}</Collapsible>
          )}
          <Row wrap>
            {button(
              m.manager ? '核对总管' : '建立需求总管',
              () => request('manager', { ...target, session: value('session') }),
              !m.manager,
              !i.workspace,
            )}
            {m.manager && button('进入总管', () => request('open', target))}
            {!i.workspace && button('绑定工作区', () => guardNavigation(() => navigate('迭代管理')))}
          </Row>
          <Text muted>{m.manager ? '已绑定需求总管' : '可先登记验收和关联资料'}</Text>
          {!!m.pause && <Text tone="warning">{m.pause}</Text>}
          {items.some((x) => x.stage.independent !== false && x.stage.auto) || m.automation
            ? button(m.automation ? '停止自动推进' : '授权本需求自动推进', () =>
                request('automate', { ...target, enabled: !m.automation }),
              )
            : null}
        </Stack>
      </Stack>
      {t.pendingMaterials?.map((id) => {
        const link = allLinks(i, t).find((x) => x.id === id)
        return (
          <Stack key={id}>
            <Text tone="warning">请核对新增资料「{link?.name || id}」对本需求的影响</Text>
            <Row wrap>
              {button('影响验收，安排复验', () => request('reviewImpact', { ...target, id, affected: true }))}
              {button('不影响原验收', () => request('reviewImpact', { ...target, id, affected: false }))}
            </Row>
          </Stack>
        )
      })}
      <References requirement />
      {!!t.work?.length && (
        <Collapsible title={'任务分工 · ' + t.work.length}>
          <Stack>
            {t.work.map((row) => (
              <Text key={row.externalId}>
                {row.externalId} · {row.title} · {row.owner} · {scopes[row.scope]}
                {row.description ? ' · ' + row.description : ''}
              </Text>
            ))}
          </Stack>
        </Collapsible>
      )}
      <Collapsible
        title="交付范围与输入版本"
        description={
          Object.keys(t.inputs)
            .filter((k) => !k.startsWith('ref.'))
            .join('、') || '按需追加输入版本'
        }
      >
        <Stack>
          {select('scope', '范围', scopes, t.scope)}
          {button('调整范围', () => request('scope', { ...target, scope: value('scope', t.scope) }))}
          {select('key', '资料类型', {
            prd: 'PRD',
            design: 'Figma 设计',
            contract: '接口契约',
            code: '代码基线',
            yuque: '语雀',
            galaxia: 'Galaxia',
            document: '其他文档',
          })}
          {field('ver', '版本标记（可选）', '', '完整网址请用资料链接入口')}
          {button('关联资料', () =>
            request('link', { ...target, key: value('key', 'prd'), value: value('ver') }),
          )}
          <Text>{fieldsText(t.inputs) || '暂无输入版本'}</Text>
          {!!t.inputs.contract &&
            (t.confirmedContract === t.inputs.contract ? (
              <Text muted>已确认当前契约版本，仍须通过仓库和并行冲突检查。</Text>
            ) : (
              <Stack>
                <Text muted>已登记契约，前后端并行写入前需确认版本稳定。</Text>
                {button('确认当前契约已稳定', () =>
                  request('confirmContract', { ...target, version: t.inputs.contract }),
                )}
              </Stack>
            ))}
          <Text muted>{t.changes.slice(-6).join(' · ')}</Text>
        </Stack>
      </Collapsible>
      <Collapsible title="阶段与会话" description={job.length + ' 次派工'}>
        <Stack>
          <Text muted>
            优先由需求总管本人调度。需配套 Skill。直接启动由插件以自身身份提交，宿主拒绝时停止。
          </Text>
          {field('env', '共享环境（可选）')}
          {field('data', '测试数据标识（可选）')}
          {field('note', '本次说明或返工要求')}
          {items.map((row) => {
            const { stage, last, waiting, missing, manual } = row
            return (
              <Collapsible key={stage.id} title={stage.label} description={stageStatus(s, t, row)}>
                <Stack gap="xs">
                  {!!last?.unverifiedSince && (
                    <Text tone="warning">
                      自 {new Date(last.unverifiedSince).toLocaleString()}{' '}
                      起未能确认回执。请核对原派工，勿重复提交。
                    </Text>
                  )}
                  {row.needsReview && (
                    <Text tone="warning">输入版本或前置结论已变化，请按当前范围重新核对原阶段。</Text>
                  )}
                  {(!!waiting.length || !!missing.length) && (
                    <Text muted>
                      等待{' '}
                      {[
                        ...waiting.map((id) => items.find((x) => x.stage.id === id)?.stage.label),
                        ...missing,
                      ].join('、')}
                    </Text>
                  )}
                  <Text muted>
                    {s.projects.find((p) => p.id === (m.targets[stage.id] || i.project))?.name} ·{' '}
                    {stage.independent === false ? '需求总管手工跟进' : stage.model || '继承模型'} ·{' '}
                    {stage.write ? '可写 ' + stage.paths.join('、') : '只读'}
                  </Text>
                  {stage.independent === false && (
                    <Stack gap="xs">
                      <Text muted>
                        请在原需求总管会话中跟进。登记阶段证据不会启动 Worker，产品验收须另行登记。
                      </Text>
                      {m.manager && button('打开原需求总管', () => request('open', target))}
                      {manual ? (
                        <Text>
                          {manual.at} · {manual.evidence}
                        </Text>
                      ) : (
                        <Stack gap="xs">
                          {m.manual?.some((row) => row.stage === stage.id) && (
                            <Text tone="warning">旧凭证已失效，请按当前范围重新核对。</Text>
                          )}
                          {last && last.receipt.state !== 'done' && (
                            <Text tone="warning">
                              请先核对原 Worker 回执。原任务失败时请恢复独立执行并重试。
                            </Text>
                          )}
                          {field(
                            'manual.' + t.id + '.' + stage.id,
                            '手工阶段证据',
                            '',
                            '输入实际结果和可核对的证据位置',
                            true,
                          )}
                          {button(
                            '预览登记完成',
                            () =>
                              request('manualStage', {
                                ...target,
                                stage: stage.id,
                                evidence: value('manual.' + t.id + '.' + stage.id),
                              }),
                            true,
                            !m.manager ||
                              !!waiting.length ||
                              !!missing.length ||
                              !value('manual.' + t.id + '.' + stage.id).trim() ||
                              (!!last && last.receipt.state !== 'done') ||
                              s.pending.some((r) => r.job?.ticket === t.id),
                          )}
                        </Stack>
                      )}
                    </Stack>
                  )}
                  <Row wrap>
                    {stage.independent !== false &&
                      (!last || ['done', 'failed'].includes(last.receipt.state)) &&
                      m.executor !== 'plugin' &&
                      !s.pending.some((row) => row.job?.ticket === t.id) &&
                      button(
                        last
                          ? '交由总管' + (last.receipt.state === 'failed' ? '重试' : '接续')
                          : '交由需求总管派工',
                        () =>
                          request('dispatch', {
                            ...target,
                            stage: stage.id,
                            viaManager: true,
                            follow: !!last,
                            environment: value('env'),
                            data: value('data'),
                            note: value('note'),
                          }),
                        true,
                        !m.manager || !!waiting.length || !!missing.length,
                      )}
                    {stage.independent !== false &&
                      m.executor !== 'manager' &&
                      !s.pending.some((row) => row.job?.ticket === t.id) &&
                      (!last || ['done', 'failed'].includes(last.receipt.state)) &&
                      button(
                        last?.receipt.state === 'failed' ? '重试原任务' : last ? '接续阶段' : '启动阶段',
                        () =>
                          request('dispatch', {
                            ...target,
                            stage: stage.id,
                            follow: !!last,
                            environment: value('env'),
                            data: value('data'),
                            note: value('note'),
                          }),
                        false,
                        !m.manager || !!waiting.length || !!missing.length,
                      )}
                    {last && button('进入会话', () => request('open', { ...target, job: last.id }))}
                    {last?.receipt.retained === true && <Text muted>宿主已保留会话</Text>}
                    {last?.receipt.retained === false && <Text muted>宿主未确认保留会话</Text>}
                    {last?.receipt.dispatch &&
                      button('回看记录', () => request('readWorker', { ...target, job: last.id }))}
                    {last?.receipt.state === 'done' &&
                      !last.result &&
                      button(
                        '补录证据',
                        () => request('check', { ...target, job: last.id, result: value('result') }),
                        false,
                        !value('result'),
                      )}
                    {last &&
                      ['unknown', 'running'].includes(last.receipt.state) &&
                      button('核对回执', () =>
                        request('check', {
                          ...target,
                          job: last.id,
                          dispatch: value('dispatch'),
                          result: value('result'),
                        }),
                      )}
                  </Row>
                </Stack>
              </Collapsible>
            )
          })}
          {field('dispatch', '补录待核对 Dispatch（可选）')}
          {field('result', '阶段回执证据（核对时保存）')}
          {typeof read(results).readWorker === 'string' && (
            <CodeView code={String(read(results).readWorker)} wrap />
          )}
          <Collapsible title="阶段目标仓库与回执">
            <Stack>
              {items.map(({ stage }) =>
                select(
                  'target.' + stage.id,
                  stage.label,
                  Object.fromEntries(s.projects.map((p) => [p.id, p.name])),
                  m.targets[stage.id] || i.project,
                ),
              )}
              {select(
                'provider',
                '唯一契约提供方',
                Object.fromEntries(s.projects.map((p) => [p.id, p.name])),
                m.provider || value('target.backend', m.targets.backend || i.project),
              )}
              {button('保存仓库分配', () =>
                request('targets', {
                  ...target,
                  provider: value(
                    'provider',
                    m.provider || value('target.backend', m.targets.backend || i.project),
                  ),
                  targets: Object.fromEntries(
                    items.map(({ stage }) => [
                      stage.id,
                      value('target.' + stage.id, m.targets[stage.id] || i.project),
                    ]),
                  ),
                }),
              )}
              {job.slice(-12).map((j) => (
                <Text key={j.id}>
                  {j.stage.label} · {j.unverifiedSince ? '待核对' : stages[j.receipt.state]} ·{' '}
                  {j.receipt.retained ? '已保留' : '保留状态待核对'} · {j.result || '待补证据'}
                </Text>
              ))}
              {m.manual?.slice(-12).map((record) => (
                <Text key={record.id}>
                  手工登记 · {record.label} · {record.at} · {record.evidence}
                </Text>
              ))}
            </Stack>
          </Collapsible>
        </Stack>
      </Collapsible>
      <Collapsible
        title="验收与证据"
        description={t.criteria.length + ' 项'}
        defaultOpen={t.criteria.length > 0}
      >
        <Stack>
          {!t.criteria.length && <Text muted>尚无验收记录。执行结束后仍需登记产品结论。</Text>}
          {t.criteria.slice(-30).map((c) => (
            <Collapsible
              key={c.id}
              title={c.id + ' · ' + c.result + (c.review ? ' · 需复核' : '')}
              description={c.evidence}
            >
              <Text>
                {c.expected} · {c.actual} · {c.baseline} · {c.environment} · {c.owner} · {c.evidence}
              </Text>
            </Collapsible>
          ))}
          {t.routes
            .filter((x) => !x.done)
            .map((x) => {
              const verify = x.to === 'verify'
              const wait =
                verify && t.routes.some((y) => !y.done && y.to === 'implement' && y.criterion === x.criterion)
              const possible = items.filter(
                ({ stage, last }) =>
                  stage.independent !== false &&
                  stage.reuse &&
                  last?.receipt.state === 'done' &&
                  (verify ? stage.id === 'verify' : stage.write),
              )
              return (
                <Stack key={x.criterion + x.to}>
                  <Text tone="warning">
                    {x.criterion} · {verify ? '原验收复测' : '原实现修复'} · {x.reason}
                  </Text>
                  {wait ? (
                    <Text muted>请先更新代码基线</Text>
                  ) : (
                    <Row wrap>
                      {possible.map(({ stage }) =>
                        button('交回' + stage.label, () =>
                          request('dispatch', {
                            ...target,
                            stage: stage.id,
                            follow: true,
                            viaManager: m.executor === 'manager' || (!m.executor && !!i.layered),
                            route: x.to,
                            criterion: x.criterion,
                            note: value('note'),
                          }),
                        ),
                      )}
                    </Row>
                  )}
                </Stack>
              )
            })}
          <Collapsible title="登记验收或复验">
            <Stack>
              {Object.entries(evidence).map(([k, l]) => field('ev.' + k, l, k === 'owner' ? t.owner : ''))}
              <Text muted>
                当前代码基线 · {t.inputs.code || '尚未登记'}。核对实测基线和资料修订，旧证据只归档。
              </Text>
              <Collapsible
                title="验收依赖版本"
                description={fieldsText(evidenceVersions(i, t)) || '无已登记依赖'}
              >
                {field('inputs', '指定依赖版本 JSON', JSON.stringify(evidenceVersions(i, t)))}
              </Collapsible>
              {field('eventId', '事件编号（新一轮可选填）')}
              {select('conclusion', '产品结论', Object.fromEntries(conclusions.map((x) => [x, x])), '未测')}
              {t.scope === 'fullstack' &&
                select('coverage', '本次实测范围', {
                  unspecified: '待核对，仅留证',
                  frontend: '前端',
                  backend: '后端',
                  fullstack: '前后端均有证据',
                }, 'unspecified')}
              {button(
                '保存验收证据',
                () =>
                  request('accept', {
                    ...target,
                    ...(value('eventId') ? { eventId: value('eventId') } : {}),
                    ...Object.fromEntries(
                      Object.keys(evidence).map((k) => [k, value('ev.' + k, k === 'owner' ? t.owner : '')]),
                    ),
                    versions: JSON.parse(value('inputs', JSON.stringify(evidenceVersions(i, t)))),
                    result: value('conclusion', '未测'),
                    ...(t.scope === 'fullstack' && value('coverage', 'unspecified') !== 'unspecified'
                      ? { coverage: value('coverage') }
                      : {}),
                  }),
                true,
              )}
            </Stack>
          </Collapsible>
          <Collapsible title="阻塞与交付记录">
            <Stack>
              {field('reason', '阻塞原因')}
              <Row wrap>
                {button('新增一轮', () => request('block', { ...target, reason: value('reason') }))}
                {button('解除阻塞', () =>
                  request('block', { ...target, reason: value('reason'), resolved: true }),
                )}
              </Row>
              {select('release', '环节', { 提交: '提交', 推送: '推送', 部署: '部署', 提测: '提测' })}
              {field('state', '当前状态')}
              {button('登记交付状态', () =>
                request('release', { ...target, key: value('release', '提交'), value: value('state') }),
              )}
            </Stack>
          </Collapsible>
          {['提交', '推送', '部署', '提测'].map((k) => (
            <Text key={k}>
              {k} · {t.delivery[k] || '未登记'}
            </Text>
          ))}
          <Text>验收 · {status(s, t)}</Text>
        </Stack>
      </Collapsible>
      <Collapsible title="需求进度报告">
        <Report template={values['report.ticket'] as Template} facts={ticketFacts(s, t, progress)} />
      </Collapsible>
    </Stack>
  )
}

function Desk() {
  const { s, p, i, t, values } = here()
  if (!p) return <Projects />
  if (!i)
    return (
      <EmptyState icon="calendar" title="准备第一个迭代" description="登记一个版本，开始管理需求。">
        {button('创建迭代', () => jump('迭代管理', 'new'), true)}
      </EmptyState>
    )
  if (t) return <Detail />
  const rows = s.ledger.tickets.filter((x) => x.iteration === i.id)
  const map = new Map(rows.map((t) => [t.id, ticketProgress(s, t)]))
  const lane = (r: (typeof rows)[number]) => map.get(r.id)!.state
  const accepted = rows.filter((r) => lane(r) === '已验收').length
  const pending = rows.filter((r) => lane(r) === '阻塞')
  const focus = pending[0] || rows.find((r) => lane(r) === '进行中') || rows.find((r) => lane(r) === '未开始')
  const percent = acceptancePercent(accepted, rows.length)
  const page = Math.max(0, Math.min(Math.ceil(rows.length / 30) - 1, Number(value('page', '0'))))
  const show = openTicket
  const tree = rows.slice(page * 30, page * 30 + 30).map((r) => {
    const state = lane(r)
    const children = s.assignments
      .filter((job) => job.ticket === r.id)
      .slice(-10)
      .map((job) => ({
        key: job.id,
        label: job.stage.label,
        description: job.unverifiedSince ? '待核对' : stages[job.receipt.state],
        icon: job.unverifiedSince
          ? ('warning' as const)
          : job.receipt.state === 'done'
            ? ('check' as const)
            : job.receipt.state === 'running'
              ? ('activity' as const)
              : ('warning' as const),
      }))
    return {
      key: r.id,
      label: clip(r.externalId + '  ' + shortTitle(r.title), 40),
      description: state,
      icon:
        state === '已验收'
          ? ('check' as const)
          : state === '阻塞'
            ? ('warning' as const)
            : state === '进行中'
              ? ('activity' as const)
              : ('pause' as const),
      ...(children.length ? { children } : {}),
    }
  })
  return (
    <Stack gap="md">
      <Stack gap="sm">
        <Row wrap justify="between">
          <Heading>{clip(i.version)}</Heading>
          {button('打开看板 ↗', async () => {
            const result = await plugin.request('board', {
              op: 'launch',
              revision: s.revision,
              target: { project: p.id, iteration: i.id },
            })
            if (result.error) throw Error(result.error)
            set(message, result.message || '')
          })}
          <Row gap="xs">
            <Text weight="medium">
              {accepted} / {rows.length} 已验收
            </Text>
            <Badge tone="accent">{Number(percent.toFixed(1))}%</Badge>
          </Row>
        </Row>
        <Progress label="验收进度" labelHidden value={percent} />
        <Row wrap gap="sm">
          {['进行中', '阻塞', '未开始'].map((k) => (
            <Text key={k} size="sm" muted>
              {k} {rows.filter((r) => lane(r) === k).length}
            </Text>
          ))}
        </Row>
      </Stack>
      {focus ? (
        <Box background="muted" padding="md" radius="md" gap="sm">
          <Row justify="between" wrap>
            <Text weight="semibold">{pending.length ? '待处理 · ' + pending.length : '下一步'}</Text>
            {pending.length > 0 && <Badge tone="warning">阻塞</Badge>}
          </Row>
          <Text weight="medium">
            {focus.externalId}　{shortTitle(focus.title)}
          </Text>
          <Text muted>{clip(map.get(focus.id)!.next, 90)}</Text>
          <Row wrap>{button(pending.length ? '处理阻塞' : '继续需求', () => show(focus.id), true)}</Row>
        </Box>
      ) : rows.length ? (
        <Row wrap>
          <Text>全部需求已验收</Text>
          {button('查看交付', () => show(rows[0].id), true)}
        </Row>
      ) : (
        <EmptyState icon="layers" title="迭代中还没有需求">
          {button('登记需求', () => jump('迭代管理', 'manual'), true)}
        </EmptyState>
      )}
      {!!rows.length && (
        <Stack gap="sm">
          <Row justify="between" wrap>
            <Text weight="semibold">需求　{rows.length}</Text>
            <Row gap="xs">
              {icon('upload', '导入需求', () => jump('迭代管理', 'import'))}
              {icon('add', '手工登记', () => jump('迭代管理', 'manual'))}
            </Row>
          </Row>
          <Tree
            label="需求与执行记录"
            items={tree}
            defaultExpanded={focus ? [focus.id] : []}
            onSelect={({ key }) => show(s.assignments.find((x) => x.id === key)?.ticket || key)}
            onAction={({ key }) => show(s.assignments.find((x) => x.id === key)?.ticket || key)}
          />
          {rows.length > 30 &&
            select(
              'page',
              '页码',
              Object.fromEntries(
                Array.from({ length: Math.ceil(rows.length / 30) }, (_, x) => [
                  String(x),
                  '第 ' + (x + 1) + ' 页',
                ]),
              ),
              '0',
            )}
          <Separator />
          <Collapsible title="迭代汇总">
            <Report template={values['report.iteration'] as Template} facts={iterationFacts(s, i.id)} />
          </Collapsible>
          {!!i.workspace && button('进入迭代总管', () => request('open', { iteration: i.id }))}
        </Stack>
      )}
    </Stack>
  )
}
export default function Panel() {
  if (read(wizard)) return <SetupPanel />
  if (read(leaving))
    return (
      <Callout tone="warning" title="放弃未保存的输入？">
        <Stack gap="sm">
          <Text>继续会清除本页草稿、查询结果和待确认预览。已经保存的记录不变。</Text>
          <Row wrap>
            {button('继续编辑', () => finishNavigation(false))}
            {button('放弃并继续', () => finishNavigation(true), true)}
          </Row>
        </Stack>
      </Callout>
    )
  const s = read(snapshot),
    name = read(tab),
    pending = read(preview),
    current = s.projects.find((p) => p.id === s.selected)
  const compact = read(ticketOnly)
  const Page =
    [Desk, Projects, Iterations, Roles, Workflow, Reports, Preferences][pages.indexOf(name)] || Desk
  const settings = ['偏好设置', '智能体与角色', '输出模板'].includes(name)
  const active = settings ? '偏好设置' : name === '项目管理' ? '工作台' : name
  function go(next: string) {
    guardNavigation(() => {
      if (next === '工作台') set(ticket, '')
      jump(next)
    })
  }
  return (
    <Stack gap="sm">
      {!compact && (
        <Row justify="between" gap="xs" wrap>
          <Button
            icon="folder"
            size="sm"
            variant="ghost"
            tooltip={current?.name || '项目管理'}
            onPress={() => go(name === '项目管理' ? '工作台' : '项目管理')}
          >
            {current ? clip(current.name, 13) : '项目管理'}
          </Button>
          <Row gap="xs">
            {current && icon('next', '切换项目', () => go('项目管理'))}
            {icon('refresh', '刷新数据', refreshForm)}
          </Row>
        </Row>
      )}
      {!compact && (
        <Tabs label="功能导航" value={active} onChange={go}>
          <Tab value="工作台" label="概览" />
          <Tab value="迭代管理" label="迭代" />
          <Tab value="工作流编排" label="流程" />
          <Tab value="偏好设置" label="设置" />
        </Tabs>
      )}
      {read(loading) && <Spinner label="正在读取" />}
      {!!read(error) && (
        <Callout tone="danger" title="未完成">
          <Stack gap="xs">
            <Text>{read(error)}</Text>
            <Row wrap>
              {button('重新读取', refreshForm)}
              {!compact && button('前往恢复', () => guardNavigation(() => jump('偏好设置', 'recovery')))}
            </Row>
          </Stack>
        </Callout>
      )}
      {!!read(message) && (
        <Text muted size="xs">
          {read(message)}
        </Text>
      )}
      {pending ? (
        <Stack>
          <Heading level={2}>核对本次变更</Heading>
          {pending.text.match(/[\s\S]{1,12000}/g)?.map((chunk, index) => (
            <Text key={String(index)}>{chunk}</Text>
          ))}
          <Row wrap>
            {button('确认应用', () => request(pending.command.op, {}, pending.command), true)}
            {button('取消', () => set(preview, null))}
          </Row>
        </Stack>
      ) : (
        <Stack gap="md">
          {!compact && (name === '工作台' || name === '偏好设置') && !read(error) && (
            <Invitation settings={name === '偏好设置'} />
          )}
          {settings && (
            <Row wrap gap="xs">
              {[
                ['智能体与角色', '角色'],
                ['输出模板', '模板'],
                ['偏好设置', '偏好'],
              ].map(([id, label]) => (
                <Button
                  key={id}
                  size="sm"
                  variant={name === id ? 'outline' : 'ghost'}
                  tone={name === id ? 'accent' : 'neutral'}
                  onPress={() => go(id)}
                >
                  {label}
                </Button>
              ))}
            </Row>
          )}
          {!compact && s.pending.some((row) => !row.viaManager) && (
            <Callout tone="warning" title="有待核对的宿主动作">
              {button('核对原记录', () => guardNavigation(() => jump('偏好设置', 'recovery')))}
            </Callout>
          )}
          {s.pending
            .filter(
              (row) =>
                row.viaManager &&
                row.job?.iteration === s.current &&
                (!compact || row.job?.ticket === read(ticket)),
            )
            .map((row) => (
              <Stack key={row.key}>
                <Text>
                  {row.order
                    ? {
                        waiting: '等待总管领取',
                        creating: '建 Run 结果待核对',
                        ready: '已绑定 Run，尚未派发',
                        submitted: '已领取，派发结果待核对',
                        unknown: '结果未知，请先回查',
                        refused: '已确认未执行',
                      }[row.order.phase] +
                      ' · 阶段单 ' +
                      row.order.ref
                    : '等待原需求总管回复'}{' '}
                  · {row.job!.ticket} · {row.job!.stage.label}。请勿重复提交。
                </Text>
                {button(
                  '核对总管回执',
                  () => request('collect', { ticket: row.job!.ticket, stage: row.job!.stage.id }),
                  true,
                )}
              </Stack>
            ))}
          {compact ? (
            here().t ? (
              <Detail />
            ) : (
              !read(loading) && <Text>需求或当前迭代已变化，请返回后重新选择。</Text>
            )
          ) : (
            <Page />
          )}
        </Stack>
      )}
    </Stack>
  )
}
