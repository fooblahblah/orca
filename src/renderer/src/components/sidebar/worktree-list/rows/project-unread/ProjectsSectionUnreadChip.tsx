import React from 'react'
import { useUnplacedHiddenUnread } from '@/attention/unread/hidden-unread-store'
import { ProjectUnreadChip } from './ProjectUnreadChip'

const NONE: readonly never[] = []

/** Projects section header: unread whose project has no drawn header, or all of it while the list is folded. */
export function ProjectsSectionUnreadChip(): React.JSX.Element | null {
  return <ProjectUnreadChip entries={useUnplacedHiddenUnread() ?? NONE} />
}
