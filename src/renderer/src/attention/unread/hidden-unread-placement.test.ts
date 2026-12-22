import { expect, it } from 'vitest'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import type { Worktree } from '../../../../shared/worktree/types'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { GroupHeaderRow, Row, WorktreeRow } from '../../../../shared/sidebar-list/row-types'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { getProjectGroupHeaderKey } from '../../../../shared/sidebar-list/sections/group-keys'
import { getWorktreeHostIdentity } from '../../../../shared/worktree/host-qualified-identity'
import {
  collectUnreadBadgeWorktrees,
  countUnreadParentsKeptByChildren,
  countUnreadWorktreesInBucket
} from './unread-badge-count'
import { placeHiddenUnread } from './hidden-unread-placement'

const repo = (id: string, projectGroupId: string | null = null): Repo => ({
  id,
  path: `/r/${id}`,
  displayName: id,
  badgeColor: '#6366f1',
  addedAt: 0,
  projectGroupId
})

const header = (key: string, r: Repo, hostId?: ExecutionHostId): GroupHeaderRow => ({
  type: 'header',
  key,
  count: 0,
  icon: { kind: 'project' },
  repo: r,
  ...(hostId ? { hostId } : {})
})

const item = (worktree: Worktree, extra: Partial<WorktreeRow> = {}): WorktreeRow => ({
  type: 'item',
  rowKey: worktree.id,
  sectionKey: 'projects',
  worktree,
  repo: undefined,
  depth: 0,
  groupDepth: 0,
  isLastLineageChild: false,
  lineageChildCount: 0,
  ...extra
})

const wt = (repoId: string, name: string, extra: Partial<Worktree> = {}): Worktree =>
  makeWorktree({ id: `${repoId}::/w/${name}`, repoId, isUnread: true, ...extra })

it('every badge-counted unread is either drawn, seen elsewhere, or placed exactly once', () => {
  const repos = [repo('A'), repo('B'), repo('C'), repo('D'), repo('E', 'G'), repo('F'), repo('H')]
  const repoMap = new Map(repos.map((r) => [r.id, r]))
  const a1 = wt('A', 'a1', { lastActivityAt: 5 })
  const a0 = wt('A', 'a0', { lastActivityAt: 1 })
  const b1 = wt('B', 'b1')
  const b2 = wt('B', 'b2')
  const c1 = wt('C', 'c1', { isUnread: false })
  const c2 = wt('C', 'c2')
  const d1 = wt('D', 'd1')
  const e1 = wt('E', 'e1')
  const f1 = wt('F', 'f1')
  const hLocal = wt('H', 'h1', { isUnread: false, hostId: 'local' })
  const hRemote = wt('H', 'h1', { hostId: 'ssh:x' })
  const buckets = {
    A: [a1, a0],
    B: [b1, b2],
    C: [c1, c2],
    D: [d1],
    E: [e1],
    F: [f1],
    H: [hLocal, hRemote]
  }
  const sources = {
    repoMap,
    visibleHostIds: null,
    defaultHostId: 'local' as const,
    hiddenOtherDevicePairings: null
  }
  const rows: Row[] = [
    header('repo:A', repoMap.get('A')!),
    header('repo:B', repoMap.get('B')!),
    item(b2),
    header('repo:C', repoMap.get('C')!),
    item(c1, {
      lineageCollapsed: true,
      lineageDescendantIdentities: [getWorktreeHostIdentity(c2)]
    }),
    { ...header(getProjectGroupHeaderKey('G'), repoMap.get('E')!), repo: undefined },
    header('repo:H', repoMap.get('H')!, 'local'),
    header('repo:H:host:ssh:x', repoMap.get('H')!, 'ssh:x')
  ]
  const badgeUnread = collectUnreadBadgeWorktrees(buckets, sources, new Map())
  const placement = placeHiddenUnread({
    rows,
    badgeUnread,
    seenElsewhere: new Set([getWorktreeHostIdentity(d1)]),
    hostOf: (worktree) => worktree.hostId ?? 'local',
    repoOf: (worktree) => repoMap.get(worktree.repoId)
  })

  expect(placement.byHeaderKey.get('repo:A')).toEqual([a0, a1])
  expect(placement.byHeaderKey.get('repo:B')).toEqual([b1])
  expect(placement.byHeaderKey.has('repo:C')).toBe(false)
  expect(placement.byHeaderKey.get(getProjectGroupHeaderKey('G'))).toEqual([e1])
  expect(placement.byHeaderKey.has('repo:H')).toBe(false)
  expect(placement.byHeaderKey.get('repo:H:host:ssh:x')).toEqual([hRemote])
  expect(placement.unplaced).toEqual([f1])

  const placed = [...placement.byHeaderKey.values()].flat().concat(placement.unplaced)
  const placedIds = placed.map(getWorktreeHostIdentity)
  expect(new Set(placedIds).size).toBe(placedIds.length)
  const drawnOrSeen = [b2, c2, d1]
  expect(drawnOrSeen.length + placed.length).toBe(badgeUnread.length)
  const badgeCount = Object.values(buckets).reduce(
    (sum, bucket) => sum + countUnreadWorktreesInBucket(bucket, sources).count,
    0
  )
  expect(badgeUnread.length).toBe(
    badgeCount + countUnreadParentsKeptByChildren([], new Map(), sources)
  )
})
