import { defineFixture } from '../../../../../component-fixtures/component-fixture'
import type { Worktree } from '../../../../../../../shared/worktree/types'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { ProjectUnreadChip } from './ProjectUnreadChip'

const entry = (name: string): Worktree =>
  makeWorktree({ id: `repo::/w/${name}`, repoId: 'repo', displayName: name, isUnread: true })

function HeaderLike({ label, entries }: { label: string; entries: readonly Worktree[] }) {
  // Mirrors the project header's title cluster so spacing and truncation match.
  return (
    <div className="flex min-w-0 items-center gap-1.5 px-2 py-1">
      <div className="min-w-0 truncate text-[13px] leading-4 text-foreground">{label}</div>
      <ProjectUnreadChip entries={entries} />
    </div>
  )
}

export const states = defineFixture({
  width: 260,
  render: () => (
    <div className="flex flex-col gap-1 bg-sidebar py-2">
      <HeaderLike label="issue-herd" entries={[entry('main')]} />
      <HeaderLike label="orca" entries={[entry('fix-tray'), entry('merge-queue'), entry('docs')]} />
      <HeaderLike
        label="a-very-long-project-name-that-must-truncate"
        entries={[entry('feature')]}
      />
      <HeaderLike label="no-hidden-unread" entries={[]} />
    </div>
  )
})

export const tooltip = defineFixture({
  width: 260,
  render: () => (
    <div className="bg-sidebar py-2 pb-24">
      <HeaderLike label="orca" entries={[entry('fix-tray'), entry('merge-queue'), entry('docs')]} />
    </div>
  ),
  interact: async (frame) => {
    const button = frame.querySelector('button')
    button?.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }))
    button?.focus()
    await new Promise((resolve) => setTimeout(resolve, 1200))
  }
})
