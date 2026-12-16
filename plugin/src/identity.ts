import type { Args } from './domain.ts'
import { ensure, plain } from './settings.ts'

/** projectId 允许宿主的 repo: 命名空间。repoId、主机设置 ID、工作区和实例 ID 各自校验。 */
export function registrationId(id: string) {
  return typeof id === 'string' && /^repo:[\w][\w.-]*$/.test(id) ? id.slice(5) : id
}

export function verifyOwner(row: Args, repoId: string) {
  ensure(
    (row.repoId === undefined || row.repoId === repoId) &&
      (row.projectId === undefined ||
        (typeof row.projectId === 'string' && registrationId(row.projectId) === repoId)) &&
      (row.projectHostSetupId === undefined || row.projectHostSetupId === repoId),
    '工作区的注册项目、项目标识或本机设置归属不符',
  )
}

export function localScope(row: Args) {
  if (row.hostScope === undefined) return
  plain(row.hostScope)
  const { hostIds, omittedHostIds } = row.hostScope
  ensure(
    Array.isArray(hostIds) &&
      hostIds.length === 1 &&
      hostIds[0] === 'local' &&
      Array.isArray(omittedHostIds) &&
      omittedHostIds.length === 0,
    '本机查询范围不完整或混入其他主机',
  )
}
