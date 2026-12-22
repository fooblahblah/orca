import type { PairedDeviceIds } from '@/store/slices/runtime-status/paired-device-id-slot'
import { getVisibleWorkspaceHostIdSet } from '@/components/sidebar/worktree-list/listing/visible-worktree-host-scope'
import { getIndexedRepoMap } from '@/store/repos/repository-catalog-index'
import type { AppState } from '@/store/types'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { Worktree } from '../../../../shared/worktree/types'
import { listUnreadWorktreesInBucket } from './unread-badge-count'
import { samePairings } from './unread-badge-count-selector'

export const UNREAD_BADGE_WORKTREE_FIELDS = [
  'worktreesByRepo',
  'repos',
  'workspaceHostScope',
  'visibleWorkspaceHostIds',
  'hideWorkspacesFromOtherDevices',
  'pairedDeviceIdByEnvironmentId'
] as const

export type UnreadBadgeWorktreeInputs = Pick<
  AppState,
  (typeof UNREAD_BADGE_WORKTREE_FIELDS)[number]
>

const NO_UNREAD: readonly Worktree[] = []

type BucketList = { bucket: readonly Worktree[] } & ReturnType<typeof listUnreadWorktreesInBucket>

function sameList(previous: readonly Worktree[], next: readonly Worktree[]): boolean {
  return previous.length === next.length && next.every((worktree, i) => previous[i] === worktree)
}

/**
 * Unread worktree rows the dock badge counts, stable while that set is unchanged. Leaves out folder
 * rows and other devices' parents kept above a shown child: the sidebar draws those as rows.
 */
export function createUnreadBadgeWorktreesSelector(): (
  state: UnreadBadgeWorktreeInputs,
  defaultHostId: ExecutionHostId
) => readonly Worktree[] {
  let previous: { state: UnreadBadgeWorktreeInputs; defaultHostId: ExecutionHostId } | undefined
  let pairingSlot: PairedDeviceIds | null = null
  let pairings: ReadonlyMap<string, string> | null = null
  const listsByRepo = new Map<string, BucketList>()
  let result = NO_UNREAD

  return (state, defaultHostId) => {
    const prior = previous
    previous = { state, defaultHostId }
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
      prior === undefined ||
      pairingsChanged ||
      prior.defaultHostId !== defaultHostId ||
      prior.state.workspaceHostScope !== state.workspaceHostScope ||
      prior.state.visibleWorkspaceHostIds !== state.visibleWorkspaceHostIds ||
      prior.state.repos !== state.repos
    const buckets = selectWorktreesByRepo(state)
    if (!scopeStale && selectWorktreesByRepo(prior.state) === buckets) {
      return result
    }
    if (scopeStale) {
      listsByRepo.clear()
    }
    const scope = {
      repoMap: getIndexedRepoMap(state.repos),
      visibleHostIds: getVisibleWorkspaceHostIdSet(state),
      defaultHostId,
      hiddenOtherDevicePairings: pairings
    }
    const unread: Worktree[] = []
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
    }
    for (const repoId of listsByRepo.keys()) {
      if (!Object.hasOwn(buckets, repoId) || !buckets[repoId]) {
        listsByRepo.delete(repoId)
      }
    }
    if (!sameList(result, unread)) {
      result = unread.length === 0 ? NO_UNREAD : unread
    }
    return result
  }
}
