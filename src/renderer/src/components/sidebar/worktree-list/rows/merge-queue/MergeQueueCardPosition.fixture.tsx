import { defineFixture } from '../../../../../component-fixtures/component-fixture'
import { useMergeQueueStore } from '@/store/merge-queue/merge-queue-store'
import type {
  HostedMergeQueueEntry,
  HostedMergeQueueSnapshot
} from '../../../../../../../shared/source-control/merge-queue/hosted-merge-queue-types'
import { MergeQueueCardPosition } from './MergeQueueCardPosition'

function entry(
  position: number,
  prNumber: number,
  overrides: Partial<HostedMergeQueueEntry> = {}
): HostedMergeQueueEntry {
  return {
    prNumber,
    title: `PR ${prNumber}`,
    url: `https://github.com/org/app/pull/${prNumber}`,
    author: 'me',
    position,
    state: 'waiting',
    etaSeconds: null,
    enqueuedAt: '2026-12-22T10:00:00Z',
    mine: true,
    testCommitSha: null,
    checks: 'pending',
    ...overrides
  }
}

function snapshot(stale = false): HostedMergeQueueSnapshot {
  const entries = [
    entry(1, 4539),
    entry(2, 4537, { state: 'running', etaSeconds: 49 * 60 }),
    entry(3, 4542)
  ]
  return {
    branch: 'main',
    queueUrl: null,
    totalCount: entries.length,
    entries,
    departures: [],
    readAt: 0,
    stale
  }
}

function seed({ stale = false, show = true } = {}): void {
  useMergeQueueStore.setState({
    byRepo: { 'local-copy': { status: 'ok', snapshot: snapshot(stale) } },
    sourceRepoIdByRepoId: { 'ssh-copy': 'local-copy' },
    showCardPosition: show,
    pollingCountByRepoId: { 'local-copy': 1 }
  })
}

const github = (number: number, repo = 'org/app') => ({
  provider: 'github',
  number,
  url: `https://github.com/${repo}/pull/${number}`
})

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 text-[12px]">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex min-w-8 items-center justify-end gap-1">{children}</span>
    </div>
  )
}

function Cases({ reviewStale = false }: { reviewStale?: boolean }) {
  return (
    <div className="flex flex-col gap-1.5 bg-worktree-sidebar p-2">
      <Row label="queued #4537">
        <MergeQueueCardPosition
          repoId="local-copy"
          review={github(4537)}
          reviewStale={reviewStale}
        />
      </Row>
      <Row label="not queued #9999">
        <MergeQueueCardPosition repoId="local-copy" review={github(9999)} reviewStale={false} />
      </Row>
      <Row label="GitLab !2">
        <MergeQueueCardPosition
          repoId="local-copy"
          review={{ provider: 'gitlab', number: 2 }}
          reviewStale={false}
        />
      </Row>
      <Row label="org/lib #4537">
        <MergeQueueCardPosition
          repoId="local-copy"
          review={github(4537, 'org/lib')}
          reviewStale={false}
        />
      </Row>
      <Row label="ssh copy #4539">
        <MergeQueueCardPosition repoId="ssh-copy" review={github(4539)} reviewStale={false} />
      </Row>
    </div>
  )
}

export const states = defineFixture({ width: 240, setup: () => seed(), render: () => <Cases /> })

export const staleSnapshot = defineFixture({
  width: 240,
  setup: () => seed({ stale: true }),
  render: () => <Cases />
})

export const staleReview = defineFixture({
  width: 240,
  setup: () => seed(),
  render: () => <Cases reviewStale />
})

// No header is polling this queue (e.g. not grouped by project), so its snapshot may be stale.
export const notPolled = defineFixture({
  width: 240,
  setup: () => {
    seed()
    useMergeQueueStore.setState({ pollingCountByRepoId: {} })
  },
  render: () => <Cases />
})

export const switchedOff = defineFixture({
  width: 240,
  setup: () => seed({ show: false }),
  render: () => <Cases />
})

export const tooltip = defineFixture({
  width: 320,
  setup: () => seed(),
  render: () => (
    <div className="bg-worktree-sidebar p-2 pb-10">
      <MergeQueueCardPosition repoId="local-copy" review={github(4537)} reviewStale={false} />
    </div>
  ),
  interact: async (frame) => {
    const trigger = frame.querySelector('[data-merge-queue-card-position]')
    trigger?.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }))
    trigger?.dispatchEvent(new FocusEvent('focus'))
    await new Promise((resolve) => setTimeout(resolve, 800))
  }
})
