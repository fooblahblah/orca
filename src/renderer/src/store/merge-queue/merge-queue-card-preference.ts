// Per-device on purpose: a profile setting would need a persisted-state backfill across main and shared code.
const STORAGE_KEY = 'orca.mergeQueue.showCardPosition'

export function loadShowMergeQueueCardPosition(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== '0'
  } catch {
    return true
  }
}

export function saveShowMergeQueueCardPosition(show: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, show ? '1' : '0')
  } catch {
    // localStorage may be disabled; the switch just won't persist this session.
  }
}
