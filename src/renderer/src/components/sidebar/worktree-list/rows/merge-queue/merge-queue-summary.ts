import type {
  HostedMergeQueueEntryState,
  HostedMergeQueueReadResult
} from '../../../../../../../shared/source-control/merge-queue/hosted-merge-queue-types'
import type { Translate } from '@/i18n/use-translate'

export type MergeQueueSummary = {
  tone: 'hidden' | 'muted' | 'mine' | 'alert'
  mineCount: number
  leadPosition: number | null
  leadEtaSeconds: number | null
  total: number
  stale: boolean
}

export function summarizeMergeQueue(result?: HostedMergeQueueReadResult): MergeQueueSummary {
  const hidden: MergeQueueSummary = {
    tone: 'hidden',
    mineCount: 0,
    leadPosition: null,
    leadEtaSeconds: null,
    total: 0,
    stale: false
  }
  if (result?.status !== 'ok') {
    return hidden
  }
  const { snapshot } = result
  const mine = snapshot.entries.filter((entry) => entry.mine)
  const lead = mine[0]
  const removed = snapshot.departures.some((departure) => departure.kind === 'removed')
  const tone = removed
    ? 'alert'
    : mine.length > 0
      ? 'mine'
      : snapshot.totalCount > 0 || snapshot.departures.length > 0
        ? 'muted'
        : 'hidden'
  return {
    tone,
    mineCount: mine.length,
    leadPosition: lead?.position ?? null,
    leadEtaSeconds: lead?.etaSeconds ?? null,
    total: snapshot.totalCount,
    stale: snapshot.stale
  }
}

export function formatMergeQueueEta(seconds: number | null, t: Translate): string | null {
  if (seconds === null) {
    return null
  }
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) {
    return t('mergeQueue.etaMinutes', '~{{count}}m', { count: minutes })
  }
  return t('mergeQueue.etaHours', '~{{hours}}h {{minutes}}m', {
    hours: Math.floor(minutes / 60),
    minutes: minutes % 60
  })
}

export function mergeQueueStateLabel(state: HostedMergeQueueEntryState, t: Translate): string {
  switch (state) {
    case 'running':
      return t('mergeQueue.state.running', 'Running checks')
    case 'mergeable':
      return t('mergeQueue.state.mergeable', 'Ready to merge')
    case 'unmergeable':
      return t('mergeQueue.state.unmergeable', 'Cannot merge')
    case 'locked':
      return t('mergeQueue.state.locked', 'Locked')
    case 'waiting':
      return t('mergeQueue.state.waiting', 'Waiting')
  }
}

export type CardMergeQueuePosition = {
  position: number
  total: number
  state: HostedMergeQueueEntryState
  etaSeconds: number | null
  stale: boolean
}

/** The queue is GitHub-only, so another provider's review with the same number never matches. */
export function findCardMergeQueuePosition(
  result: HostedMergeQueueReadResult | undefined,
  review: { provider: string; number: number } | null | undefined
): CardMergeQueuePosition | null {
  if (result?.status !== 'ok' || review?.provider !== 'github') {
    return null
  }
  const { snapshot } = result
  const entry = snapshot.entries.find((candidate) => candidate.prNumber === review.number)
  return entry
    ? {
        position: entry.position,
        total: snapshot.totalCount,
        state: entry.state,
        etaSeconds: entry.etaSeconds,
        stale: snapshot.stale
      }
    : null
}
