import { useEffect } from 'react'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { useMergeQueueStore } from '@/store/merge-queue/merge-queue-store'
import type { Repo } from '../../../../../../../shared/repository/repo-types'
import { isFolderRepo } from '../../../../../../../shared/repository/repo-kind'
import {
  MERGE_QUEUE_POLL_MS,
  type HostedMergeQueueReadResult
} from '../../../../../../../shared/source-control/merge-queue/hosted-merge-queue-types'

export function canReadMergeQueue(repo: Repo): boolean {
  return (
    Boolean(window.api?.mergeQueue) &&
    !isFolderRepo(repo) &&
    !repo.executionHostId?.startsWith('runtime:')
  )
}

export async function refreshMergeQueue(repo: Repo): Promise<void> {
  const api = window.api?.mergeQueue
  if (!api || !canReadMergeQueue(repo)) {
    return
  }
  const result: unknown = await api.read({ repoPath: repo.path, repoId: repo.id }).catch(() => null)
  // Why: a client without the handler (web fallback) answers with a default, not a result.
  if (result && typeof result === 'object' && 'status' in result) {
    useMergeQueueStore.getState().setResult(repo.id, result as HostedMergeQueueReadResult)
  }
}

type Cadence = keyof typeof MERGE_QUEUE_POLL_MS | 'off'

function cadenceFor(result: HostedMergeQueueReadResult | undefined, open: boolean): Cadence {
  if (result?.status === 'unsupported') {
    return 'off'
  }
  if (result?.status !== 'ok') {
    return 'noQueue'
  }
  const { entries, departures } = result.snapshot
  return open || departures.length > 0 || entries.some((entry) => entry.mine) ? 'active' : 'idle'
}

/** Reads this repo's queue on mount, then at a cadence set by what the last read found. */
export function useMergeQueuePolling(repo: Repo): void {
  const cadence = useMergeQueueStore((state) =>
    cadenceFor(state.byRepo[repo.id], state.openRepoId === repo.id)
  )
  const enabled = canReadMergeQueue(repo)

  useEffect(() => {
    if (enabled) {
      void refreshMergeQueue(repo)
    }
    // Why: re-read only when the repo identity changes, not on every Repo object refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, repo.id])

  useEffect(() => {
    if (!enabled || cadence === 'off') {
      return
    }
    return installWindowVisibilityInterval({
      run: () => void refreshMergeQueue(repo),
      intervalMs: MERGE_QUEUE_POLL_MS[cadence],
      slowWhileUnfocused: true
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, cadence, repo.id])
}
