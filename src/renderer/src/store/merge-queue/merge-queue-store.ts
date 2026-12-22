import { create } from 'zustand'
import type { HostedMergeQueueReadResult } from '../../../../shared/source-control/merge-queue/hosted-merge-queue-types'
import {
  loadShowMergeQueueCardPosition,
  saveShowMergeQueueCardPosition
} from './merge-queue-card-preference'

// Why standalone: keeps the feature additive (no app-store slice) so it rebases onto release tags cleanly.
export type MergeQueueStore = {
  byRepo: Record<string, HostedMergeQueueReadResult>
  /** Each host copy of a project points at the copy its header read the queue through. */
  sourceRepoIdByRepoId: Record<string, string>
  /** Mounted pollers per repo; cards trust a queue only while something keeps reading it. */
  pollingCountByRepoId: Record<string, number>
  openRepoId: string | null
  showCardPosition: boolean
  setResult: (repoId: string, result: HostedMergeQueueReadResult) => void
  setOpen: (repoId: string | null) => void
  linkRepos: (sourceRepoId: string, repoIds: readonly string[]) => void
  setShowCardPosition: (show: boolean) => void
  startPolling: (repoId: string) => void
  stopPolling: (repoId: string) => void
}

export const useMergeQueueStore = create<MergeQueueStore>((set) => ({
  byRepo: {},
  sourceRepoIdByRepoId: {},
  pollingCountByRepoId: {},
  openRepoId: null,
  showCardPosition: loadShowMergeQueueCardPosition(),
  setResult: (repoId, result) =>
    set((state) => ({ byRepo: { ...state.byRepo, [repoId]: result } })),
  setOpen: (repoId) => set({ openRepoId: repoId }),
  linkRepos: (sourceRepoId, repoIds) =>
    set((state) => {
      const stale = repoIds.filter((id) => state.sourceRepoIdByRepoId[id] !== sourceRepoId)
      if (stale.length === 0) {
        return state
      }
      const next = { ...state.sourceRepoIdByRepoId }
      for (const id of stale) {
        next[id] = sourceRepoId
      }
      return { sourceRepoIdByRepoId: next }
    }),
  setShowCardPosition: (show) => {
    saveShowMergeQueueCardPosition(show)
    set({ showCardPosition: show })
  },
  startPolling: (repoId) =>
    set((state) => ({
      pollingCountByRepoId: {
        ...state.pollingCountByRepoId,
        [repoId]: (state.pollingCountByRepoId[repoId] ?? 0) + 1
      }
    })),
  stopPolling: (repoId) =>
    set((state) => {
      const { [repoId]: count = 0, ...rest } = state.pollingCountByRepoId
      return { pollingCountByRepoId: count > 1 ? { ...rest, [repoId]: count - 1 } : rest }
    })
}))

export function selectMergeQueueResultForRepo(
  state: MergeQueueStore,
  repoId: string
): HostedMergeQueueReadResult | undefined {
  const sourceRepoId = state.sourceRepoIdByRepoId[repoId] ?? repoId
  // Why: a queue nobody polls (e.g. not grouped by project) would keep a merged PR's position.
  return state.pollingCountByRepoId[sourceRepoId] ? state.byRepo[sourceRepoId] : undefined
}
