import { useCallback, useEffect, useMemo } from 'react'
import { placeHiddenUnread } from '@/attention/unread/hidden-unread-placement'
import { publishHiddenUnread } from '@/attention/unread/hidden-unread-store'
import {
  createUnreadBadgeWorktreesSelector,
  UNREAD_BADGE_WORKTREE_FIELDS,
  type UnreadBadgeWorktreeInputs
} from '@/attention/unread/unread-badge-worktrees-selector'
import { useBotHiddenWorktreeIdentities } from '@/components/bots/use-bot-listed-worktree-identities'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import {
  getWorktreeExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import {
  scopeWorktreesForProjectWindow,
  type ProjectWindowScope
} from '../../../../../../shared/sidebar-list/project-window-scope'
import type { HostSectionRow } from '../../../../../../shared/sidebar-list/hosts/host-section-rows'

const NO_ROWS: readonly HostSectionRow[] = []

/** Publishes which drawn header carries each unread worktree the badge counts but the list does not draw. */
export function usePublishHiddenUnreadPlacement(args: {
  rows: readonly HostSectionRow[]
  repoMap: ReadonlyMap<string, Repo>
  defaultHostId: ExecutionHostId
  visible: boolean
  projectWindowScope: ProjectWindowScope | undefined
}): void {
  const { rows, repoMap, defaultHostId, visible, projectWindowScope } = args
  const selectBadgeWorktrees = useMemo(() => createUnreadBadgeWorktreesSelector(), [])
  const selectForHost = useCallback(
    (state: UnreadBadgeWorktreeInputs) => selectBadgeWorktrees(state, defaultHostId),
    [selectBadgeWorktrees, defaultHostId]
  )
  const badgeUnread = useAppStoreFields(UNREAD_BADGE_WORKTREE_FIELDS, selectForHost)
  const botHidden = useBotHiddenWorktreeIdentities()
  // A popped-out window surfaces only its own scope; the main window shows everything else.
  const scopedUnread = useMemo(
    () =>
      projectWindowScope
        ? scopeWorktreesForProjectWindow({
            scope: projectWindowScope,
            allWorktrees: badgeUnread,
            repoOf: (worktree) => repoMap.get(worktree.repoId),
            defaultHostId
          }).scopedWorktrees
        : badgeUnread,
    [projectWindowScope, badgeUnread, repoMap, defaultHostId]
  )
  const placement = useMemo(
    () =>
      placeHiddenUnread({
        // A folded list stays mounted but draws nothing, so its whole total goes to the Projects header.
        rows: visible ? rows : NO_ROWS,
        badgeUnread: scopedUnread,
        seenElsewhere: botHidden,
        hostOf: (worktree) =>
          getWorktreeExecutionHostId(worktree, repoMap.get(worktree.repoId), defaultHostId),
        repoOf: (worktree) => repoMap.get(worktree.repoId)
      }),
    [visible, rows, scopedUnread, botHidden, repoMap, defaultHostId]
  )
  useEffect(() => publishHiddenUnread(placement), [placement])
  useEffect(() => () => publishHiddenUnread(null), [])
}
