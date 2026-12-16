import { open, lstat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { extname, isAbsolute } from 'node:path'
import { ensure, plain, safe, str } from './settings.ts'
import type { Args } from './domain.ts'
import { hash } from './store.ts'

/** 用户明确选定一个本地文件。拒绝设备、目录、符号链接与过大输入。 */
export async function readSelection(path: unknown) {
  const file = str(path, '文件路径')
  ensure(isAbsolute(file), '请选择绝对文件路径')
  const meta = await lstat(file)
  ensure(meta.isFile() && meta.size <= 512 * 1024, '请选择 512 KiB 以内的普通文件')
  const descriptor = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const current = await descriptor.stat()
    ensure(current.ino === meta.ino && current.dev === meta.dev && current.isFile(), '文件已替换，请重新选择')
    const { bytesRead, buffer } = await descriptor.read(Buffer.alloc(512 * 1024 + 1), 0, 512 * 1024 + 1, 0)
    ensure(bytesRead <= 512 * 1024 && bytesRead === meta.size, '文件发生变化，请重新预览')
    const text = buffer
      .subarray(0, bytesRead)
      .toString('utf8')
      .replace(/^\uFEFF/, '')
    return { text, ext: extname(file).toLowerCase(), digest: hash(text) }
  } finally {
    await descriptor.close()
  }
}
export async function loadSource(path: unknown) {
  const { text, ext, digest } = await readSelection(path)
  let payload: Args
  if (ext === '.json') {
    const obj = JSON.parse(text)
    plain(obj)
    safe(obj)
    const { source, pages, snapshot, owner, eventId, version } = obj
    payload = { source, pages, snapshot, owner, eventId, version }
  } else {
    ensure(['.md', '.tsv'].includes(ext), '支持 JSON、Markdown 表格和 TSV 清单')
    const rows = text
      .trim()
      .split(/\r?\n/)
      .filter((row) => row.trim() && (ext !== '.md' || row.trim().startsWith('|')))
      .map((line) =>
        line
          .trim()
          .replace(/^\||\|$/g, '')
          .split(ext === '.md' ? '|' : '\t')
          .map((cell) => cell.trim()),
      )
    const head = rows.shift()
    ensure(head?.join(',') === '编号,标题,负责人,范围', '表头应依次为 编号、标题、负责人、范围')
    if (ext === '.md' && rows[0]?.every((k) => /^:?-+:?$/.test(k))) rows.shift()
    ensure(rows.length, '未发现数据行')
    const items = rows.map((row) => {
      ensure(row.length === 4, '清单应为四列')
      const [externalId, title, owner, scope] = row
      return { externalId, title, owner, scope }
    })
    payload = {
      source: ext === '.md' ? 'document' : 'list',
      snapshot: false,
      pages: [{ page: 1, totalPages: 1, items }],
    }
  }
  return { payload, digest }
}
export async function legacy(path: unknown) {
  const { text, ext, digest } = await readSelection(path)
  ensure(ext === '.md' || ext === '.txt', '请选择旧版项目卡 Markdown 或文本')
  const lines = text.split(/\r?\n/).map((v) => v.trim())
  const pick = (pattern: RegExp) =>
    lines
      .find((x) => pattern.test(x))
      ?.split(/[：:]/)
      .slice(1)
      .join(':')
      .trim() || ''
  const name = pick(/^项目简称/).split(/\s+\/\s+/)[0]
  const fields: Args = {}
  if (name) fields.name = name
  const tracker = pick(/^记录位置/),
    rules = pick(/^代码范围/),
    test = pick(/^验证入口/)
  if (tracker) fields.tracker = tracker
  if (rules) fields.rules = rules
  if (test) fields.test = test
  if (pick(/^并发/).includes('串行')) fields.serial = true
  ensure(Object.keys(fields).length, '未识别项目卡，请使用 v1.0 模板字段')
  return { fields, digest }
}
