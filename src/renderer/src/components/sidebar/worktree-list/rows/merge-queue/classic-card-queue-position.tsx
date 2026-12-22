import React from 'react'
import { getReadonlyWorkspaceAttachments } from '../../../../../../../shared/workspace-attachments/workspace-attachments'
import type { WorktreeCardController } from '../../../workspace-card/controller/use-worktree-card-controller'
import { getWorktreeCardTitleReview } from '../../../workspace-card/review/worktree-card-title-review'
import { MergeQueueCardPosition } from './MergeQueueCardPosition'

/** Classic cards draw the PR in their badge row; the position goes right before it. */
export function renderClassicCardQueuePosition(card: WorktreeCardController): React.ReactNode {
  if (card.newCardStyle || card.compactLine || !card.repo || !card.showPR) {
    return null
  }
  const reviewItems = getReadonlyWorkspaceAttachments(card.worktree).filter(
    (item) => item.type !== 'issue'
  )
  // Several linked reviews draw a stack with no single PR to place.
  const review =
    reviewItems.length === 0
      ? card.metaReview
      : reviewItems.length === 1
        ? getWorktreeCardTitleReview(reviewItems, card.referenceDetails, card.metaReview)
        : null
  return review ? (
    <MergeQueueCardPosition repoId={card.repo.id} review={review} reviewStale={false} />
  ) : null
}
