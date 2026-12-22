import { useSyncExternalStore } from 'react'
import type { Worktree } from '../../../../shared/worktree/types'
import type { HiddenUnreadPlacement } from './hidden-unread-placement'

const NONE: readonly Worktree[] = []

// Why outside the app store: placement derives from the rendered row list, and only the chips read it.
let current: HiddenUnreadPlacement | null = null
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The mounted worktree list publishes its placement; null once it unmounts. */
export function publishHiddenUnread(placement: HiddenUnreadPlacement | null): void {
  if (placement === current) {
    return
  }
  current = placement
  for (const listener of listeners) {
    listener()
  }
}

export function useHiddenUnreadForHeader(headerKey: string): readonly Worktree[] {
  return useSyncExternalStore(subscribe, () => current?.byHeaderKey.get(headerKey) ?? NONE)
}

/** Null while no worktree list is mounted, e.g. while the Projects section is folded. */
export function useUnplacedHiddenUnread(): readonly Worktree[] | null {
  return useSyncExternalStore(subscribe, () => current?.unplaced ?? null)
}
