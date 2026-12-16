import type { ReferenceLink, Ticket, RecordMap } from './domain.ts'
import type { Snapshot, Iteration } from './state.ts'
import { ensure, plain, str } from './settings.ts'
import { linkInput } from './delivery.ts'

export const kinds: RecordMap = {
  galaxia: 'Galaxia 个人任务',
  yuque: '语雀看板',
  assignment: '任务分工',
  prd: 'PRD',
  document: '文档',
  design: 'Figma 设计',
  contract: '接口契约',
  other: '其他资料',
}

/** 只解析做校验，保留输入串本身，避免重排签名参数、改写百分号或丢失前导零。 */
export function address(value: unknown) {
  const text = str(value, '资料链接')
  ensure(
    /^https?:\/\//i.test(text) && !/[\s\\\u0000-\u001f]/.test(text) && text.length <= 8192,
    '请输入完整 HTTP 或 HTTPS 链接',
  )
  let url: URL
  try {
    url = new URL(text)
  } catch {
    throw Error('链接格式错误')
  }
  ensure(url.hostname && !url.username && !url.password, '链接不得包含登录凭证')
  for (const key of url.searchParams.keys())
    ensure(
      !/^(?:access_token|refresh_token|token|secret|signature|password|api_key|authorization|credential)$/i.test(
        key,
      ),
      '请移除登录凭证，改用普通分享链接',
    )
  return text
}
export function allLinks(i: Iteration, t?: Ticket) {
  const links = [...(i.links || []), ...(t?.links || [])]
  if (t)
    for (const [key, v] of Object.entries(t.inputs)) {
      if (!/^https?:\/\//i.test(v) || links.some((x) => x.url === v || x.id === 'legacy-' + key)) continue
      try {
        links.push({
          id: 'legacy-' + key,
          kind: key,
          name: kinds[key] || key,
          url: address(v),
          revision: 1,
          read: false,
        })
      } catch {
        /* 旧的非链接版本仍由输入记录显示 */
      }
    }
  return links
}
export function handoffLinks(i: Iteration, t?: Ticket) {
  return allLinks(i, t).map((x) => ({
    id: x.id,
    kind: x.kind,
    name: x.name,
    url: x.url,
    revision: x.revision,
    status: x.read ? '已查阅' : '待分析',
  }))
}
const token = (r: ReferenceLink) => r.id + '@' + r.revision
const assignmentKinds = ['galaxia', 'yuque', 'assignment']
export const isAssignment = (kind: string) => assignmentKinds.includes(kind)
export function assignmentKeys(i: Iteration, t: Ticket) {
  return new Set([
    ...assignmentKinds,
    ...allLinks(i, t)
      .filter((x) => isAssignment(x.kind))
      .map((x) => 'ref.' + x.id),
  ])
}
/** 分工入口不代表产品验收版本。手动填写的具体依赖仍可单独保留。 */
export function evidenceVersions(i: Iteration, t: Ticket) {
  const ignore = assignmentKeys(i, t)
  return Object.fromEntries(Object.entries(t.inputs).filter(([k]) => !ignore.has(k)))
}
export function syncInputs(_s: Snapshot, i: Iteration, t: Ticket) {
  const links = allLinks(i, t)
  for (const r of links) {
    if (r.id.startsWith('legacy-') && r.revision === 1 && !t.links?.some((x) => x.id === r.id)) continue
    const revision = token(r)
    const key = 'ref.' + r.id
    if (t.inputs[key] !== revision) {
      const covered = t.criteria.some(
        (c) =>
          Object.hasOwn(c.versions, key) ||
          (c.versions[r.kind] && c.versions[r.kind] === 'ref:' + t.inputs[key]),
      )
      if (
        !covered &&
        ['prd', 'design', 'document', 'contract'].includes(r.kind) &&
        t.criteria.some((c) => c.result === '已验收' && !c.review) &&
        !t.pendingMaterials?.includes(r.id)
      )
        (t.pendingMaterials ??= []).push(r.id)
      linkInput(t, key, revision, r.kind)
    }
    const primary = links.filter((x) => x.kind === r.kind).at(-1)
    if (
      primary === r &&
      (!t.inputs[r.kind] || t.inputs[r.kind].startsWith('ref:') || r.id.startsWith('legacy-')) &&
      t.inputs[r.kind] !== 'ref:' + revision
    )
      linkInput(t, r.kind, 'ref:' + revision, r.kind)
  }
}
export function changeLinks(s: Snapshot, i: Iteration, t: Ticket | undefined, items: unknown) {
  ensure(Array.isArray(items) && items.length > 0 && items.length <= 80, '一次请提供 1 至 80 条资料')
  const owner = t || i
  const links = (owner.links ??= [])
  const changes: string[] = []
  for (const raw of items) {
    plain(raw)
    ensure(
      Object.keys(raw).every((k) => ['id', 'kind', 'name', 'url', 'updated', 'read', 'remove'].includes(k)),
      '存在不支持的链接字段',
    )
    for (const key of ['updated', 'read', 'remove'])
      if (Object.hasOwn(raw, key)) ensure(typeof raw[key] === 'boolean', '更新与已读标记须为布尔值')
    const id = raw.id === undefined ? '' : str(raw.id, '资料 ID')
    const kind = raw.kind === undefined ? '' : str(raw.kind, '类型')
    const url = raw.url === undefined ? '' : address(raw.url)
    let old = id
      ? links.find((x) => x.id === id)
      : links.find((x) => x.kind === (kind || 'other') && x.url === url)
    if (!old && t && id.startsWith('legacy-')) {
      old = allLinks(i, t).find((r) => r.id === id)
      if (old) links.push({ ...old })
      old = links.find((x) => x.id === id)
    }
    if (raw.remove === true) {
      ensure(id && Object.keys(raw).length === 2, '请仅指定要撤回的资料编号')
      if (!old && owner.removedLinks?.includes(id)) continue
      ensure(old, '资料 ID 不属于该范围')
      links.splice(links.indexOf(old), 1)
      ;(owner.removedLinks ??= []).push(id)
      for (const row of t ? [t] : s.ledger.tickets.filter((x) => x.iteration === i.id)) {
        if (row.pendingMaterials) row.pendingMaterials = row.pendingMaterials.filter((x) => x !== id)
        const keys = ['ref.' + id]
        if (
          row.inputs[old.kind] === 'ref:' + token(old) ||
          (id.startsWith('legacy-') && row.inputs[old.kind] === old.url)
        )
          keys.push(old.kind)
        for (const key of keys)
          if (Object.hasOwn(row.inputs, key)) {
            linkInput(row, key, '已撤回', old.kind)
            delete row.inputs[key]
          }
      }
      changes.push('撤回' + old.name)
      continue
    }
    ensure(!id || old, '资料 ID 不属于该范围')
    const category = kind || old?.kind || 'other'
    ensure(Object.hasOwn(kinds, category) || old?.kind === category, '未知资料类型，请选其他并填名称')
    ensure(!old || category === old.kind, '编辑时请保留原类型，变更类型请另行新增')
    const name = raw.name ? str(raw.name, '名称') : old?.name || kinds[category]
    ensure(name && name.length <= 160 && !name.includes('\n'), '名称最长 160 字')
    ensure(old || url, '新增资料需要链接')
    const prefix = t ? 'T' + t.id + '-' : 'I' + i.id + '-'
    const changed = !!old && (raw.updated === true || (!!url && old.url !== url))
    const next: ReferenceLink = {
      id: old?.id || prefix + String(links.length + (owner.removedLinks?.length || 0) + 1),
      kind: category,
      name,
      url: url || old!.url,
      revision: old ? old.revision + (changed ? 1 : 0) : 1,
      read: changed ? false : raw.read === undefined ? (old?.read ?? false) : raw.read === true,
    }
    if (old && JSON.stringify(old) === JSON.stringify(next)) continue
    if (old) Object.assign(old, next)
    else links.push(next)
    changes.push(name + ' · ' + (next.read ? '已查阅' : '待分析') + ' · 第 ' + next.revision + ' 次登记')
  }
  ensure(links.length <= 120, '该范围最多登记 120 条资料')
  for (const row of t ? [t] : s.ledger.tickets.filter((x) => x.iteration === i.id)) syncInputs(s, i, row)
  return changes
}
