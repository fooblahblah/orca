import type { PairedDeviceIds } from '@/store/slices/runtime-status/paired-device-id-slot'
import { getVisibleWorkspaceHostIdSet } from '@/components/sidebar/worktree-list/listing/visible-worktree-host-scope'
import { getIndexedRepoMap } from '@/store/repos/repository-catalog-index'
import type { AppState } from '@/store/types'
import { selectSidebarChildrenByParentIdentity } from '@/store/slices/worktrees/metadata/cross-store-lineage-parents'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { getSettingsFocusedExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { Worktree } from '../../../../shared/worktree/types'
import { listUnreadParentsKeptByChildren, listUnreadWorktreesInBucket } from './unread-badge-count'
import { sameHostScope, samePairings } from './unread-badge-count-selector'
import { isLineageMetadataInvalidated } from './unread-badge-lineage-invalidation'

const NO_UNREAD: readonly Worktree[] = []

type BucketList = {
  bucket: readonly Worktree[]
} & ReturnType<typeof listUnreadWorktreesInBucket>

function sameList(previous: readonly Worktree[], next: readonly Worktree[]): boolean {
  return previous.length === next.length && next.every((worktree, i) => previous[i] === worktree)
}

/** The worktrees the dock badge counts (folder rows aside), stable while that set is unchanged. */
export function createUnreadBadgeWorktreesSelector(): (state: AppState) => readonly Worktree[] {
  let previousState: AppState | undefined
  let pairingSlot: PairedDeviceIds | null = null
  let pairings: ReadonlyMap<string, string> | null = null
  const listsByRepo = new Map<string, BucketList>()
  let hasOwnedElsewhere = false
  let result = NO_UNREAD

  return (state) => {
    const previous = previousState
    previousState = state
    const statePairingSlot = state.hideWorkspacesFromOtherDevices
      ? state.pairedDeviceIdByEnvironmentId
      : null
    let pairingsChanged = false
    if (statePairingSlot !== pairingSlot) {
      const next = statePairingSlot?.resolve() ?? null
      pairingsChanged = !samePairings(pairings, next)
      pairingSlot = statePairingSlot
      pairings = next
    }
    const scopeStale =
      previous === undefined ||
      pairingsChanged ||
      !sameHostScope(previous, state) ||
      previous.repos !== state.repos
    const buckets = selectWorktreesByRepo(state)
    // Kept parents depend on lineage shape, which can change without touching the buckets.
    const lineageStale =
      hasOwnedElsewhere &&
      previous !== undefined &&
      isLineageMetadataInvalidated(
        previous,
        state,
        selectFolderWorkspaces(previous),
        selectFolderWorkspaces(state)
      )
    if (
      !scopeStale &&
      !lineageStale &&
      previous !== undefined &&
      selectWorktreesByRepo(previous) === buckets
    ) {
      return result
    }
    if (scopeStale) {
      listsByRepo.clear()
    }
    const scope = {
      repoMap: getIndexedRepoMap(state.repos),
      visibleHostIds: getVisibleWorkspaceHostIdSet(state),
      defaultHostId: getSettingsFocusedExecutionHostId(state.settings),
      hiddenOtherDevicePairings: pairings
    }
    const unread: Worktree[] = []
    const ownedElsewhere: Worktree[] = []
    for (const repoId in buckets) {
      const bucket = Object.hasOwn(buckets, repoId) ? buckets[repoId] : undefined
      if (!bucket) {
        continue
      }
      let cached = listsByRepo.get(repoId)
      if (cached?.bucket !== bucket) {
        cached = { bucket, ...listUnreadWorktreesInBucket(bucket, scope) }
        listsByRepo.set(repoId, cached)
      }
      unread.push(...cached.worktrees)
      ownedElsewhere.push(...cached.ownedElsewhere)
    }
    for (const repoId of listsByRepo.keys()) {
      if (!Object.hasOwn(buckets, repoId) || !buckets[repoId]) {
        listsByRepo.delete(repoId)
      }
    }
    hasOwnedElsewhere = ownedElsewhere.length > 0
    const next = hasOwnedElsewhere
      ? unread.concat(
          listUnreadParentsKeptByChildren(
            ownedElsewhere,
            selectSidebarChildrenByParentIdentity(state, state.runtimeStatusByEnvironmentId),
            scope
          )
        )
      : unread
    if (!sameList(result, next)) {
      result = next.length === 0 ? NO_UNREAD : next
    }
    return result
  }
}
