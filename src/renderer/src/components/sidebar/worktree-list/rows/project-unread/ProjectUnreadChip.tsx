import React from 'react'
import { hiddenUnreadHeaderKey } from '@/attention/unread/hidden-unread-placement'
import { useHiddenUnreadForHeader } from '@/attention/unread/hidden-unread-store'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { activateWorktreeFromSidebar } from '@/lib/workspace/activation/sidebar-worktree-activation'
import { useAppStore } from '@/store/index'
import { appStoreActions } from '@/store/actions'
import { PROJECTS_SECTION_GROUP_KEY } from '../../../../../../../shared/sidebar-list/sections/group-keys'
import type { ExecutionHostId } from '../../../../../../../shared/execution-host/execution-host'
import type { Worktree } from '../../../../../../../shared/worktree/types'

const MAX_LISTED = 8

function stopHeaderGesture(event: React.SyntheticEvent<HTMLElement>): void {
  event.stopPropagation()
}

/** Dot + count for unread workspaces this header hides; a click opens the oldest one. */
export function ProjectUnreadChip({
  entries
}: {
  entries: readonly Worktree[]
}): React.JSX.Element | null {
  const t = useTranslate()
  const first = entries[0]
  if (!first) {
    return null
  }
  const label = t(
    'auto.components.sidebar.ProjectUnreadChip.hiddenUnread',
    '{{count}} unread workspaces not shown',
    { count: entries.length, defaultValue_one: '{{count}} unread workspace not shown' }
  )
  const open = (event: React.MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation()
    const hostId = first.hostId
    // Same activation as a row click (records the switch, wakes a suspended VM); the reveal follows.
    void activateWorktreeFromSidebar(first.id, hostId)
    // An explicit open unfolds Projects; ordinary reveals wait for the user to unfold it.
    if (useAppStore.getState().collapsedGroups.has(PROJECTS_SECTION_GROUP_KEY)) {
      appStoreActions.toggleCollapsedGroup(PROJECTS_SECTION_GROUP_KEY)
    }
    appStoreActions.revealWorktreeInSidebar(first.id, {
      ...(hostId ? { executionHostId: hostId } : {}),
      behavior: 'smooth',
      highlight: true,
      liftFilters: true
    })
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          data-repo-header-action=""
          data-project-unread-chip=""
          className="inline-flex shrink-0 items-center gap-1 rounded-sm px-1 text-2xs leading-4 tabular-nums text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          aria-label={t(
            'auto.components.sidebar.ProjectUnreadChip.openHiddenUnread',
            'Open hidden unread workspace'
          )}
          onPointerDown={stopHeaderGesture}
          onKeyDown={stopHeaderGesture}
          onClick={open}
        >
          <span className="size-[6px] rounded-full bg-unread" aria-hidden="true" />
          {entries.length}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6} className="max-w-72">
        <div className="space-y-1">
          <div className="font-medium">{label}</div>
          {entries.slice(0, MAX_LISTED).map((worktree) => (
            <div key={`${worktree.hostId ?? ''}\u0000${worktree.id}`} className="truncate">
              {worktree.displayName}
            </div>
          ))}
          {entries.length > MAX_LISTED ? (
            <div className="text-muted-foreground">
              {t('auto.components.sidebar.ProjectUnreadChip.more', '+{{count}} more', {
                count: entries.length - MAX_LISTED
              })}
            </div>
          ) : null}
        </div>
      </TooltipContent>
    </Tooltip>
  )
}

/** Header slot: reads only this header's entries, so other rows do not rerender on unread flips. */
export function ProjectUnreadHeaderChip({
  headerKey,
  hostId
}: {
  headerKey: string
  hostId?: ExecutionHostId
}): React.JSX.Element | null {
  return (
    <ProjectUnreadChip
      entries={useHiddenUnreadForHeader(hiddenUnreadHeaderKey(headerKey, hostId))}
    />
  )
}
