import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { GroupHeaderRow } from '../../../../shared/sidebar-list/row-types'
import type { HostSectionRow } from '../../../../shared/sidebar-list/hosts/host-section-rows'
import { getProjectGroupHeaderKey } from '../../../../shared/sidebar-list/sections/group-keys'
import { lineageIdentities } from '../../../../shared/sidebar-list/worktree-lineage-range'
import {
  getWorktreeHostIdentity,
  type HostScopedWorktreeKey
} from '../../../../shared/worktree/host-qualified-identity'
import type { Worktree } from '../../../../shared/worktree/types'

export type HiddenUnreadPlacement = {
  byHeaderKey: ReadonlyMap<string, readonly Worktree[]>
  /** Hidden unread whose project has no drawn header; the Projects section header carries these. */
  unplaced: readonly Worktree[]
}

export const NO_HIDDEN_UNREAD: HiddenUnreadPlacement = { byHeaderKey: new Map(), unplaced: [] }

function seenIdentities(
  rows: readonly HostSectionRow[],
  seenElsewhere: ReadonlySet<string>
): Set<string> {
  const seen = new Set<string>(seenElsewhere)
  for (const row of rows) {
    if (row.type === 'item') {
      seen.add(getWorktreeHostIdentity(row.worktree))
    } else if (row.type !== 'folder-workspace') {
      continue
    }
    // A collapsed lineage rolls its children's unread into the drawn parent's dot.
    if (row.lineageCollapsed && row.lineageDescendantIdentities) {
      for (const identity of lineageIdentities(row.lineageDescendantIdentities)) {
        seen.add(identity)
      }
    }
  }
  return seen
}

/** Badge-counted unread minus what the sidebar draws, placed on the nearest drawn header. */
export function placeHiddenUnread(args: {
  rows: readonly HostSectionRow[]
  badgeUnread: readonly Worktree[]
  seenElsewhere: ReadonlySet<HostScopedWorktreeKey | string>
  hostOf: (worktree: Worktree) => ExecutionHostId
  repoOf: (worktree: Worktree) => Repo | undefined
}): HiddenUnreadPlacement {
  if (args.badgeUnread.length === 0) {
    return NO_HIDDEN_UNREAD
  }
  const seen = seenIdentities(args.rows, args.seenElsewhere)
  const hidden = args.badgeUnread.filter((worktree) => !seen.has(getWorktreeHostIdentity(worktree)))
  if (hidden.length === 0) {
    return NO_HIDDEN_UNREAD
  }
  const projectHeaders = new Map<string, GroupHeaderRow[]>()
  const groupHeaders = new Map<string, GroupHeaderRow[]>()
  for (const row of args.rows) {
    if (row.type !== 'header') {
      continue
    }
    const index = row.repo ? projectHeaders : groupHeaders
    const indexKey = row.repo ? row.repo.id : row.key
    const list = index.get(indexKey)
    if (list) {
      list.push(row)
    } else {
      index.set(indexKey, [row])
    }
  }
  const byHeaderKey = new Map<string, Worktree[]>()
  const unplaced: Worktree[] = []
  for (const worktree of hidden) {
    const hostId = args.hostOf(worktree)
    const onHost = (row: GroupHeaderRow): boolean => row.hostId === hostId
    const projectCopies = projectHeaders.get(worktree.repoId)
    const groupId = args.repoOf(worktree)?.projectGroupId
    const groupCopies = groupId ? groupHeaders.get(getProjectGroupHeaderKey(groupId)) : undefined
    // Host-section copies share a key; the count belongs on the copy for the worktree's host.
    const target =
      projectCopies?.find(onHost) ??
      projectCopies?.find((row) => row.hostId === undefined) ??
      groupCopies?.find(onHost) ??
      groupCopies?.[0]
    if (!target) {
      unplaced.push(worktree)
      continue
    }
    const key = hiddenUnreadHeaderKey(target.key, target.hostId)
    const list = byHeaderKey.get(key)
    if (list) {
      list.push(worktree)
    } else {
      byHeaderKey.set(key, [worktree])
    }
  }
  const byOldest = (a: Worktree, b: Worktree): number => a.lastActivityAt - b.lastActivityAt
  for (const list of byHeaderKey.values()) {
    list.sort(byOldest)
  }
  unplaced.sort(byOldest)
  return { byHeaderKey, unplaced }
}

/** One drawn header occurrence: host-section copies of a header share `key`. */
export function hiddenUnreadHeaderKey(key: string, hostId?: ExecutionHostId): string {
  return hostId ? `${key}\u0000${hostId}` : key
}
