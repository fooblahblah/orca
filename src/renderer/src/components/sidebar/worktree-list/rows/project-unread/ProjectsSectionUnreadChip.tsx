import React, { useMemo } from 'react'
import { useUnplacedHiddenUnread } from '@/attention/unread/hidden-unread-store'
import { createUnreadBadgeWorktreesSelector } from '@/attention/unread/unread-badge-worktrees-selector'
import { useBotHiddenWorktreeIdentities } from '@/components/bots/use-bot-listed-worktree-identities'
import { useAppStore } from '@/store/index'
import { getWorktreeHostIdentity } from '../../../../../../../shared/worktree/host-qualified-identity'
import { ProjectUnreadChip } from './ProjectUnreadChip'

// Nothing of the list is drawn, so every badge-counted unread outside the Bots section is hidden.
function UnmountedListUnreadChip(): React.JSX.Element | null {
  const selectBadgeWorktrees = useMemo(() => createUnreadBadgeWorktreesSelector(), [])
  const badgeUnread = useAppStore(selectBadgeWorktrees)
  const botHidden = useBotHiddenWorktreeIdentities()
  const entries = useMemo(
    () =>
      badgeUnread
        .filter((worktree) => !botHidden.has(getWorktreeHostIdentity(worktree)))
        .sort((a, b) => a.lastActivityAt - b.lastActivityAt),
    [badgeUnread, botHidden]
  )
  return <ProjectUnreadChip entries={entries} />
}

/** Projects section header: unread whose project has no drawn header, or all of it while the list is folded away. */
export function ProjectsSectionUnreadChip(): React.JSX.Element | null {
  const unplaced = useUnplacedHiddenUnread()
  return unplaced ? <ProjectUnreadChip entries={unplaced} /> : <UnmountedListUnreadChip />
}
