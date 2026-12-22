import { expect, it } from 'vitest'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { createTestStore } from '@/store/testing/app-store-test-fixture'
import type { Worktree } from '../../../../shared/worktree/types'
import type { Repo } from '../../../../shared/repository/repo-types'
import type {
  FolderWorkspaceRow,
  GroupHeaderRow,
  Row,
  WorktreeRow
} from '../../../../shared/sidebar-list/row-types'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { getProjectGroupHeaderKey } from '../../../../shared/sidebar-list/sections/group-keys'
import { getWorktreeHostIdentity } from '../../../../shared/worktree/host-qualified-identity'
import { countUnreadWorktreesInBucket } from './unread-badge-count'
import { createUnreadBadgeWorktreesSelector } from './unread-badge-worktrees-selector'
import { hiddenUnreadHeaderKey, placeHiddenUnread } from './hidden-unread-placement'

const repo = (id: string, projectGroupId: string | null = null): Repo => ({
  id,
  path: `/r/${id}`,
  displayName: id,
  badgeColor: '#6366f1',
  addedAt: 0,
  projectGroupId
})

// Host-section copies of one header share its key and differ only by hostId, as the list builds them.
const header = (key: string, r: Repo | undefined, hostId?: ExecutionHostId): GroupHeaderRow => ({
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
  const repos = [
    repo('A'),
    repo('B'),
    repo('C'),
    repo('D'),
    repo('E', 'G'),
    repo('F'),
    repo('H'),
    repo('K', 'Q'),
    repo('M', 'FG')
  ]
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
  const kRemote = wt('K', 'k1', { hostId: 'ssh:x' })
  const m1 = wt('M', 'm1')
  const buckets = {
    A: [a1, a0],
    B: [b1, b2],
    C: [c1, c2],
    D: [d1],
    E: [e1],
    F: [f1],
    H: [hLocal, hRemote],
    K: [kRemote],
    M: [m1]
  }
  const folder = makeFolderWorkspace({ id: 'folder-1', projectGroupId: 'FG' })
  const folderRow: FolderWorkspaceRow = {
    type: 'folder-workspace',
    key: 'folder:folder-1',
    folderWorkspace: folder,
    projectGroup: {
      id: 'FG',
      name: 'FG',
      parentPath: '/r',
      parentGroupId: null,
      createdFrom: 'folder-scan',
      tabOrder: 0,
      isCollapsed: false,
      color: null,
      createdAt: 1,
      updatedAt: 1
    },
    depth: 0,
    groupDepth: 0,
    lineageCollapsed: true,
    lineageDescendantIdentities: [getWorktreeHostIdentity(m1)]
  }
  const rows: Row[] = [
    header('project:repo:A', repoMap.get('A')),
    header('project:repo:B', repoMap.get('B')),
    item(b2),
    header('project:repo:C', repoMap.get('C')),
    item(c1, {
      lineageCollapsed: true,
      lineageDescendantIdentities: [getWorktreeHostIdentity(c2)]
    }),
    header(getProjectGroupHeaderKey('G'), undefined),
    header('project:repo:H', repoMap.get('H'), 'local'),
    header('project:repo:H', repoMap.get('H'), 'ssh:x'),
    header(getProjectGroupHeaderKey('Q'), undefined, 'local'),
    header(getProjectGroupHeaderKey('Q'), undefined, 'ssh:x'),
    header(getProjectGroupHeaderKey('FG'), undefined),
    folderRow
  ]
  const state = {
    ...createTestStore().getState(),
    repos,
    worktreesByRepo: buckets,
    workspaceHostScope: 'all' as const,
    visibleWorkspaceHostIds: null,
    hideWorkspacesFromOtherDevices: false
  }
  const badgeUnread = createUnreadBadgeWorktreesSelector()(state, 'local')
  const placement = placeHiddenUnread({
    rows,
    badgeUnread,
    seenElsewhere: new Set([getWorktreeHostIdentity(d1)]),
    hostOf: (worktree) => worktree.hostId ?? 'local',
    repoOf: (worktree) => repoMap.get(worktree.repoId)
  })
  const at = (key: string, hostId?: ExecutionHostId) =>
    placement.byHeaderKey.get(hiddenUnreadHeaderKey(key, hostId))

  expect(at('project:repo:A')).toEqual([a0, a1])
  expect(at('project:repo:B')).toEqual([b1])
  expect(at('project:repo:C')).toBeUndefined()
  expect(at(getProjectGroupHeaderKey('G'))).toEqual([e1])
  expect(at('project:repo:H', 'local')).toBeUndefined()
  expect(at('project:repo:H', 'ssh:x')).toEqual([hRemote])
  expect(at(getProjectGroupHeaderKey('Q'), 'local')).toBeUndefined()
  expect(at(getProjectGroupHeaderKey('Q'), 'ssh:x')).toEqual([kRemote])
  expect(at(getProjectGroupHeaderKey('FG'))).toBeUndefined()
  expect(placement.unplaced).toEqual([f1])

  const placed = [...placement.byHeaderKey.values()].flat().concat(placement.unplaced)
  const placedIds = placed.map(getWorktreeHostIdentity)
  expect(new Set(placedIds).size).toBe(placedIds.length)
  const drawnOrSeen = [b2, c2, d1, m1]
  expect(drawnOrSeen.length + placed.length).toBe(badgeUnread.length)
  const badgeCount = Object.values(buckets).reduce(
    (sum, bucket) =>
      sum +
      countUnreadWorktreesInBucket(bucket, {
        ...state,
        repoMap,
        visibleHostIds: null,
        defaultHostId: 'local',
        hiddenOtherDevicePairings: null
      }).count,
    0
  )
  expect(badgeUnread.length).toBe(badgeCount)
})
