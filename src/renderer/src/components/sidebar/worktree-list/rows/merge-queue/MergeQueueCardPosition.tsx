import React from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { handleShimmerAnimationStart } from '@/components/ui/shared-animation-clock'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { observeOffscreenAnimation } from '@/lib/window-activity/offscreen-animation-pause'
import {
  selectMergeQueueResultForRepo,
  useMergeQueueStore
} from '@/store/merge-queue/merge-queue-store'
import { STALE_REVIEW_SHIMMER } from '../../../workspace-card/review/worktree-review-presentation'
import {
  findCardMergeQueuePosition,
  formatMergeQueueEta,
  mergeQueueStateLabel
} from './merge-queue-summary'

/** A card's place in its project's merge queue, read from what the project header polled. */
export function MergeQueueCardPosition({
  repoId,
  review,
  reviewStale
}: {
  repoId: string
  review: { provider: string; number: number; url?: string }
  reviewStale: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const result = useMergeQueueStore((state) => selectMergeQueueResultForRepo(state, repoId))
  const show = useMergeQueueStore((state) => state.showCardPosition)
  const position = show ? findCardMergeQueuePosition(result, review) : null
  if (!position) {
    return null
  }
  const description = [
    t('mergeQueue.cardPosition.tooltip', 'Merge queue: #{{position}} of {{total}}', {
      position: position.position,
      total: position.total
    }),
    mergeQueueStateLabel(position.state, t),
    formatMergeQueueEta(position.etaSeconds, t)
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          data-merge-queue-card-position=""
          aria-label={description}
          {...(reviewStale
            ? { ref: observeOffscreenAnimation, onAnimationStart: handleShimmerAnimationStart }
            : {})}
          className={cn(
            'shrink-0 text-2xs leading-none tabular-nums text-muted-foreground',
            position.stale && 'opacity-60',
            reviewStale && STALE_REVIEW_SHIMMER
          )}
        >
          {t('mergeQueue.cardPosition.label', '#{{position}}', { position: position.position })}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">{description}</TooltipContent>
    </Tooltip>
  )
}
