import React from 'react'
import { useUnplacedHiddenUnread } from '@/attention/unread/hidden-unread-store'
import { ProjectUnreadChip } from './ProjectUnreadChip'

const NONE: readonly never[] = []

/** Projects section header: unread whose project has no drawn header, or all of it while the list is folded. */
export function ProjectsSectionUnreadChip(): React.JSX.Element | null {
  // Positioned above the section's full-width fold button, which would otherwise take the click.
  return (
    <span className="relative z-10 flex shrink-0 items-center empty:hidden">
      <ProjectUnreadChip entries={useUnplacedHiddenUnread() ?? NONE} />
    </span>
  )
}
