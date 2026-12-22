import { useEffect, useMemo } from 'react'
import { placeHiddenUnread } from '@/attention/unread/hidden-unread-placement'
import { publishHiddenUnread } from '@/attention/unread/hidden-unread-store'
import { createUnreadBadgeWorktreesSelector } from '@/attention/unread/unread-badge-worktrees-selector'
import { useBotHiddenWorktreeIdentities } from '@/components/bots/use-bot-listed-worktree-identities'
import { useAppStore } from '@/store/index'
import {
  getWorktreeExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { HostSectionRow } from '../../../../../../shared/sidebar-list/hosts/host-section-rows'

/** Publishes which drawn header carries each unread worktree the badge counts but the list does not draw. */
export function usePublishHiddenUnreadPlacement(args: {
  rows: readonly HostSectionRow[]
  repoMap: ReadonlyMap<string, Repo>
  defaultHostId: ExecutionHostId
  visible: boolean
}): void {
  const { rows, repoMap, defaultHostId, visible } = args
  const selectBadgeWorktrees = useMemo(() => createUnreadBadgeWorktreesSelector(), [])
  const badgeUnread = useAppStore(selectBadgeWorktrees)
  const botHidden = useBotHiddenWorktreeIdentities()
  const placement = useMemo(
    () =>
      placeHiddenUnread({
        rows,
        badgeUnread,
        seenElsewhere: botHidden,
        hostOf: (worktree) =>
          getWorktreeExecutionHostId(worktree, repoMap.get(worktree.repoId), defaultHostId),
        repoOf: (worktree) => repoMap.get(worktree.repoId)
      }),
    [rows, badgeUnread, botHidden, repoMap, defaultHostId]
  )
  // A folded list stays mounted; publishing nothing hands the whole total to the Projects header.
  useEffect(() => publishHiddenUnread(visible ? placement : null), [placement, visible])
  useEffect(() => () => publishHiddenUnread(null), [])
}
