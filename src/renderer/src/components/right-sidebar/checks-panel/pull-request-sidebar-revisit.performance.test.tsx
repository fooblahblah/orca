// @vitest-environment happy-dom

/**
 * Perf contract guarding pull request sidebar revisit reads and skeleton churn.
 * scale=src/renderer/src/components/right-sidebar/checks-panel/pull-request-sidebar-revisit.performance.test.tsx@10:2,100:2
 *
 * Returning to a cached PR inside the 15s grace window must keep total details + properties
 * reads at 2 (1 cold details + 1 cold properties) across 10 and 100 leave/return cycles,
 * issue 0 extra PR card / checks / comments reads after the cold load, and commit 0 skeletons.
 */

import { act, useLayoutEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useChecksPanelModel, type ChecksPanelModel } from './ChecksPanel'
import { usePullRequestSidebarDetails } from './review-data/use-pull-request-sidebar-details'
import { useHostedReviewAccess } from './review-data/use-hosted-review-access'
import { useInlineReviewers } from './review-data/use-inline-reviewers'
import { derivePullRequestSidebarDetailsState } from './review-data/pull-request-sidebar-detail-state'
import { workItemDetailsCache } from '@/components/github-item-dialog/load-item-details/work-item-details-cache'
import { hostedReviewPropertiesCache } from '@/runtime/source-control/reviews/hosted-review-properties-client'
import { ConfirmationDialogContext } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { useAppStore } from '@/store/index'
import { getGitHubPRCacheKey } from '../../../../../shared/github/cache/github-cache-key'
import type { PRCheckDetail } from '../../../../../shared/github/checks/check-types'
import type { PRComment } from '../../../../../shared/github/comments/comment-types'
import type { PRInfo } from '../../../../../shared/github/pull-requests/pull-request-types'
import type { GitHubWorkItemDetails } from '../../../../../shared/github/work-items/work-item-types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { HostedReviewPropertiesResult } from '../../../../../shared/rpc-contract/source-control/hosted-review-params'
import type { Worktree } from '../../../../../shared/worktree/types'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const REPO: Repo = {
  id: 'repo-revisit-1',
  path: '/workspace/acme/app',
  displayName: 'app',
  badgeColor: '#000',
  addedAt: 0,
  executionHostId: 'local'
}

const PR_REPO = { host: 'github.com', owner: 'acme', repo: 'app' }
const ALWAYS_CONFIRM = async () => true

function makeWorktree(id: string, branch: string, head = 'head-1'): Worktree {
  return {
    id,
    repoId: REPO.id,
    path: `${REPO.path}/${id}`,
    head,
    branch: `refs/heads/${branch}`,
    isBare: false,
    isMainWorktree: false,
    displayName: id,
    comment: '',
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 0,
    hostId: 'local',
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null
  }
}

function makePR(number: number, overrides: Partial<PRInfo> = {}): PRInfo {
  return {
    number,
    title: `PR #${number}`,
    state: 'open',
    url: `https://github.com/acme/app/pull/${number}`,
    checksStatus: 'success',
    updatedAt: '2026-12-16T10:00:00Z',
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'CLEAN',
    headSha: `sha-${number}-v1`,
    prRepo: PR_REPO,
    ...overrides
  }
}

function makeDetails(pr: PRInfo, body = 'PR description body'): GitHubWorkItemDetails {
  return {
    body,
    comments: [],
    timelineItems: [],
    headSha: pr.headSha,
    item: {
      id: `acme/app#${pr.number}`,
      type: 'pr',
      number: pr.number,
      title: pr.title,
      state: pr.state === 'draft' ? 'open' : pr.state,
      url: pr.url,
      author: 'alex',
      updatedAt: pr.updatedAt ?? '2026-12-16T10:00:00Z',
      createdAt: '2026-12-16T09:00:00Z',
      headSha: pr.headSha,
      changedFiles: 3,
      additions: 40,
      deletions: 12,
      labels: ['bug']
    }
  }
}

const PROPERTIES_SAMPLE: HostedReviewPropertiesResult = {
  canClose: true,
  canReopen: false,
  canChangeDraft: true,
  canEditLabels: true,
  labels: [{ name: 'bug', color: 'd73a4a' }],
  canRequestReviewers: true,
  allowsMultipleReviewers: true,
  reviewers: [{ kind: 'user', login: 'rev1', avatarUrl: '', id: 11, requested: false, state: null }]
}

const CHECK_SAMPLE: PRCheckDetail[] = [
  {
    name: 'unit-tests',
    status: 'completed',
    conclusion: 'success',
    url: 'https://github.com/acme/app/runs/1'
  }
]

const COMMENT_SAMPLE: PRComment[] = [
  {
    id: 101,
    author: 'alex',
    authorAvatarUrl: '',
    body: 'Initial comment body',
    createdAt: '2026-12-16T09:00:00Z',
    url: 'https://github.com/acme/app/pull/42#issuecomment-101',
    viewerDidAuthor: true
  },
  {
    id: 102,
    author: 'sam',
    authorAvatarUrl: '',
    body: 'Second comment body',
    createdAt: '2026-12-16T09:05:00Z',
    url: 'https://github.com/acme/app/pull/42#issuecomment-102',
    viewerDidAuthor: true
  }
]

type IpcCounts = {
  prForBranch: number
  enqueuePRRefresh: number
  prChecks: number
  prComments: number
  workItemDetails: number
  hostedReviewProperties: number
}

function setupIpcHarness(options?: {
  checksDelay?: () => Promise<PRCheckDetail[]>
  commentsDelay?: () => Promise<PRComment[]>
  detailsDelay?: (args: { number: number }) => Promise<GitHubWorkItemDetails | null>
  propertiesDelay?: () => Promise<HostedReviewPropertiesResult>
  prForBranchReply?: () => Promise<PRInfo | null>
  checks?: PRCheckDetail[]
  comments?: PRComment[]
}) {
  const counts: IpcCounts = {
    prForBranch: 0,
    enqueuePRRefresh: 0,
    prChecks: 0,
    prComments: 0,
    workItemDetails: 0,
    hostedReviewProperties: 0
  }
  const checksPayload = options?.checks ?? CHECK_SAMPLE
  const commentsPayload = options?.comments ?? COMMENT_SAMPLE

  const ghApi = {
    prForBranch: vi.fn(async () => {
      counts.prForBranch += 1
      return options?.prForBranchReply ? options.prForBranchReply() : makePR(42)
    }),
    enqueuePRRefresh: vi.fn(async () => {
      counts.enqueuePRRefresh += 1
      return { kind: 'queued' as const }
    }),
    prChecks: vi.fn(async () => {
      counts.prChecks += 1
      return options?.checksDelay ? options.checksDelay() : checksPayload
    }),
    prComments: vi.fn(async () => {
      counts.prComments += 1
      return options?.commentsDelay ? options.commentsDelay() : commentsPayload
    }),
    workItemDetails: vi.fn(async (args: { number: number }) => {
      counts.workItemDetails += 1
      return options?.detailsDelay ? options.detailsDelay(args) : makeDetails(makePR(args.number))
    }),
    onWorkItemMutated: vi.fn(() => () => {}),
    updateIssueCommentBySlug: vi.fn(async () => ({ ok: true as const })),
    deleteIssueCommentBySlug: vi.fn(async () => ({ ok: true as const }))
  }

  const gitApi = {
    status: vi.fn(async () => ({
      entries: [],
      branch: 'feature-42',
      head: 'head-1',
      upstreamStatus: { hasUpstream: true, ahead: 0, behind: 0 }
    })),
    getUpstreamStatus: vi.fn(async () => ({ hasUpstream: true, ahead: 0, behind: 0 }))
  }

  const hostedReviewApi = {
    getCreationEligibility: vi.fn(async () => ({
      provider: 'github' as const,
      review: { number: 42, url: 'https://github.com/acme/app/pull/42' },
      canCreate: false,
      blockedReason: 'existing_review' as const,
      nextAction: 'open_existing_review' as const,
      reviewLookupOutcome: 'found' as const
    })),
    forBranch: vi.fn(async () => null)
  }

  const glApi = {
    updateMRReviewers: vi.fn(async () => ({ ok: true as const }))
  }

  vi.stubGlobal('api', {
    ...window.api,
    gh: { ...window.api?.gh, ...ghApi },
    gl: { ...window.api?.gl, ...glApi },
    git: { ...window.api?.git, ...gitApi },
    hostedReview: { ...window.api?.hostedReview, ...hostedReviewApi },
    runtime: {
      call: vi.fn(async ({ method }: { method: string }) => {
        if (method === 'hostedReview.properties') {
          counts.hostedReviewProperties += 1
          const result = options?.propertiesDelay
            ? await options.propertiesDelay()
            : PROPERTIES_SAMPLE
          return { id: 'prop', ok: true, result }
        }
        if (method === 'git.status') {
          return {
            id: '1',
            ok: true,
            result: {
              entries: [],
              branch: 'feature-42',
              head: 'head-1',
              upstreamStatus: { hasUpstream: true, ahead: 0, behind: 0 }
            }
          }
        }
        if (method === 'git.upstreamStatus') {
          return { id: '2', ok: true, result: { hasUpstream: true, ahead: 0, behind: 0 } }
        }
        return { id: '3', ok: true, result: null }
      })
    }
  })

  return { counts, ghApi, glApi }
}

function seedStoreForPRs(
  worktrees: Worktree[],
  prs: { branch: string; pr: PRInfo | null; fetchedAt: number }[]
): void {
  const prCache: Record<string, { data: PRInfo | null; fetchedAt: number }> = {}
  for (const { branch, pr, fetchedAt } of prs) {
    const key = getGitHubPRCacheKey(
      REPO.path,
      REPO.id,
      branch,
      null,
      null,
      REPO.executionHostId,
      true
    )
    prCache[key] = { data: pr, fetchedAt }
  }
  useAppStore.setState({
    repos: [REPO],
    worktreesByRepo: { [REPO.id]: worktrees },
    prCache,
    checksCache: {},
    commentsCache: {},
    hostedReviewCache: {},
    prRefreshStates: {}
  })
}

type Observation = {
  checksSkeletons: number
  commentsSkeletons: number
  detailsSkeletons: number
  accessSkeletons: number
  latestModel: ChecksPanelModel | null
  latestDetails: ReturnType<typeof usePullRequestSidebarDetails> | null
  latestAccess: ReturnType<typeof useHostedReviewAccess> | null
}

function makeObservation(): Observation {
  return {
    checksSkeletons: 0,
    commentsSkeletons: 0,
    detailsSkeletons: 0,
    accessSkeletons: 0,
    latestModel: null,
    latestDetails: null,
    latestAccess: null
  }
}

function PanelProbe({
  worktree,
  visible,
  observation
}: {
  worktree: Worktree
  visible: boolean
  observation: Observation
}): null {
  const model = useChecksPanelModel({
    rightSidebarOpen: visible,
    rightSidebarTab: 'checks',
    isPanelVisible: visible,
    activeWorktree: worktree,
    activeWorktreeId: worktree.id
  })
  const githubPr = model.activeReview?.provider === 'github' ? model.pr : null
  const detailsHook = usePullRequestSidebarDetails(
    model.repo,
    githubPr,
    model.isPanelVisible,
    model.prFetchedAt
  )
  const accessHook = useHostedReviewAccess(
    model.repo,
    model.activeReview,
    model.pr?.prRepo,
    model.isPanelVisible
  )
  observation.latestModel = model
  observation.latestDetails = detailsHook
  observation.latestAccess = accessHook

  const coldChecks = visible && Boolean(model.prNumber) && !model.checksLoaded && !model.checksError
  const coldComments =
    visible && Boolean(model.prNumber) && !model.commentsLoaded && !model.commentsError
  const derived = derivePullRequestSidebarDetailsState({
    isGitHub: Boolean(githubPr && model.repo),
    details: detailsHook.details,
    detailsLoading: detailsHook.loading,
    detailsError: detailsHook.error,
    reviewDecision: model.activeReview?.reviewDecision,
    checks: model.checks,
    gitLabPipelineCheck: model.gitLabPipelineCheck,
    checksLoaded: model.checksLoaded,
    checksLoading: model.checksLoading,
    coldChecks,
    checksError: model.checksError,
    commentsCount: model.comments.length,
    commentsLoaded: model.commentsLoaded,
    commentsLoading: model.commentsLoading,
    coldComments,
    commentsError: model.commentsError
  })

  const showingChecksSkeleton =
    Boolean(githubPr) && (derived.checks.status === 'loading' || model.checksLoading)
  const showingCommentsSkeleton =
    Boolean(githubPr) && (derived.activity.status === 'loading' || model.commentsLoading)
  const showingDetailsSkeleton =
    Boolean(githubPr) && (derived.description.status === 'loading' || detailsHook.loading)
  const showingAccessSkeleton = Boolean(githubPr) && accessHook.loading

  useLayoutEffect(() => {
    if (showingChecksSkeleton) {
      observation.checksSkeletons += 1
    }
    if (showingCommentsSkeleton) {
      observation.commentsSkeletons += 1
    }
    if (showingDetailsSkeleton) {
      observation.detailsSkeletons += 1
    }
    if (showingAccessSkeleton) {
      observation.accessSkeletons += 1
    }
  }, [
    showingChecksSkeleton,
    showingCommentsSkeleton,
    showingDetailsSkeleton,
    showingAccessSkeleton,
    observation
  ])
  return null
}

function renderPanelProbe(
  worktree: Worktree | null,
  observation: Observation,
  visible = true
): void {
  act(() => {
    root.render(
      <ConfirmationDialogContext.Provider value={ALWAYS_CONFIRM}>
        {worktree ? (
          <PanelProbe worktree={worktree} visible={visible} observation={observation} />
        ) : null}
      </ConfirmationDialogContext.Provider>
    )
  })
}

let container: HTMLDivElement
let root: Root
const initialStoreState = useAppStore.getState()

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-16T12:00:00Z'))
  workItemDetailsCache.clear()
  hostedReviewPropertiesCache.clear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  useAppStore.setState(initialStoreState, true)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  workItemDetailsCache.clear()
  hostedReviewPropertiesCache.clear()
  useAppStore.setState(initialStoreState, true)
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('pull request sidebar revisit caching and scale contract', () => {
  it.each([10, 100])(
    'keeps total details+properties reads at 2, 0 extra card/checks/comments reads, and 0 skeletons across %d leave/return cycles inside 15s',
    async (cycles) => {
      const addWin = vi.spyOn(window, 'addEventListener')
      const removeWin = vi.spyOn(window, 'removeEventListener')
      const addDoc = vi.spyOn(document, 'addEventListener')
      const removeDoc = vi.spyOn(document, 'removeEventListener')

      const { counts } = setupIpcHarness()
      const wtA = makeWorktree('wt-a', 'feature-42', 'head-a')
      const wtOther = makeWorktree('wt-other', 'clean-branch', 'head-other')
      const now = Date.now()
      seedStoreForPRs(
        [wtA, wtOther],
        [
          { branch: 'feature-42', pr: makePR(42), fetchedAt: now },
          { branch: 'clean-branch', pr: null, fetchedAt: now }
        ]
      )

      const obs = makeObservation()

      // Cold load PR #42 once.
      renderPanelProbe(wtA, obs)
      await act(async () => vi.advanceTimersByTimeAsync(10))
      expect(counts.prChecks).toBe(1)
      expect(counts.prComments).toBe(1)
      expect(counts.workItemDetails).toBe(1)
      expect(counts.hostedReviewProperties).toBe(1)

      // Baseline after cold load: every revisit inside 15s must add 0 reads and 0 skeletons.
      const baseline = { ...counts }
      obs.checksSkeletons = 0
      obs.commentsSkeletons = 0
      obs.detailsSkeletons = 0
      obs.accessSkeletons = 0

      for (let i = 0; i < cycles; i += 1) {
        if (i % 2 === 0) {
          // Tab switch: unmount then remount.
          renderPanelProbe(null, obs)
          await act(async () => vi.advanceTimersByTimeAsync(50))
          renderPanelProbe(wtA, obs)
          await act(async () => vi.advanceTimersByTimeAsync(50))
        } else {
          // Workspace switch: keep panel mounted, leave PR workspace, then return.
          renderPanelProbe(wtOther, obs)
          await act(async () => vi.advanceTimersByTimeAsync(50))
          renderPanelProbe(wtA, obs)
          await act(async () => vi.advanceTimersByTimeAsync(50))
        }
      }

      // Total details + properties across cold load + N / 10N cycles = 2.
      expect(counts.workItemDetails + counts.hostedReviewProperties).toBe(2)
      expect(counts.prForBranch - baseline.prForBranch).toBe(0)
      expect(counts.enqueuePRRefresh - baseline.enqueuePRRefresh).toBe(0)
      expect(counts.prChecks - baseline.prChecks).toBe(0)
      expect(counts.prComments - baseline.prComments).toBe(0)
      expect(obs.checksSkeletons).toBe(0)
      expect(obs.commentsSkeletons).toBe(0)
      expect(obs.detailsSkeletons).toBe(0)
      expect(obs.accessSkeletons).toBe(0)

      // Unmount leaves 0 pending timers and balanced window/document listeners.
      renderPanelProbe(null, obs)
      expect(vi.getTimerCount()).toBe(0)
      expect(removeWin.mock.calls.length).toBeGreaterThanOrEqual(addWin.mock.calls.length)
      expect(removeDoc.mock.calls.length).toBeGreaterThanOrEqual(addDoc.mock.calls.length)
      addWin.mockRestore()
      removeWin.mockRestore()
      addDoc.mockRestore()
      removeDoc.mockRestore()
    }
  )

  it('dedupes N overlapping mounts during a cold load to one read per source', async () => {
    const checksDeferred = Promise.withResolvers<PRCheckDetail[]>()
    const commentsDeferred = Promise.withResolvers<PRComment[]>()
    const detailsDeferred = Promise.withResolvers<GitHubWorkItemDetails | null>()
    const propsDeferred = Promise.withResolvers<HostedReviewPropertiesResult>()
    const { counts } = setupIpcHarness({
      checksDelay: () => checksDeferred.promise,
      commentsDelay: () => commentsDeferred.promise,
      detailsDelay: () => detailsDeferred.promise,
      propertiesDelay: () => propsDeferred.promise
    })
    const wt = makeWorktree('wt-overlap', 'feature-42')
    const pr = makePR(42)
    seedStoreForPRs([wt], [{ branch: 'feature-42', pr, fetchedAt: Date.now() }])

    const obs = makeObservation()
    act(() => {
      root.render(
        <ConfirmationDialogContext.Provider value={ALWAYS_CONFIRM}>
          {Array.from({ length: 10 }, (_, idx) => (
            <PanelProbe key={idx} worktree={wt} visible observation={obs} />
          ))}
        </ConfirmationDialogContext.Provider>
      )
    })
    await act(async () => vi.advanceTimersByTimeAsync(10))

    expect(counts.prChecks).toBe(1)
    expect(counts.prComments).toBe(1)
    expect(counts.workItemDetails).toBe(1)
    expect(counts.hostedReviewProperties).toBe(1)

    await act(async () => {
      checksDeferred.resolve(CHECK_SAMPLE)
      commentsDeferred.resolve(COMMENT_SAMPLE)
      detailsDeferred.resolve(makeDetails(pr))
      propsDeferred.resolve(PROPERTIES_SAMPLE)
      await Promise.resolve()
    })
    expect(counts.prChecks).toBe(1)
    expect(counts.prComments).toBe(1)
    expect(counts.workItemDetails).toBe(1)
    expect(counts.hostedReviewProperties).toBe(1)
  })

  it('skips forced conflict PR reads inside 15s and refreshes once past 15s', async () => {
    const { counts } = setupIpcHarness()
    const wt = makeWorktree('wt-conflict', 'feature-42')
    seedStoreForPRs(
      [wt],
      [
        {
          branch: 'feature-42',
          pr: makePR(42, { mergeable: 'CONFLICTING' }),
          fetchedAt: Date.now()
        }
      ]
    )
    const obs = makeObservation()

    renderPanelProbe(wt, obs)
    await act(async () => vi.advanceTimersByTimeAsync(10))
    expect(counts.prForBranch).toBe(0)

    const baselineEnqueues = counts.enqueuePRRefresh
    for (let i = 0; i < 10; i += 1) {
      renderPanelProbe(null, obs)
      await act(async () => vi.advanceTimersByTimeAsync(100))
      renderPanelProbe(wt, obs)
      await act(async () => vi.advanceTimersByTimeAsync(100))
    }
    expect(counts.prForBranch).toBe(0)
    expect(counts.enqueuePRRefresh - baselineEnqueues).toBe(0)

    renderPanelProbe(null, obs)
    await act(async () => vi.advanceTimersByTimeAsync(16_000))
    renderPanelProbe(wt, obs)
    await act(async () => vi.advanceTimersByTimeAsync(10))
    expect(counts.prForBranch).toBe(1)
  })

  it('re-reads a cached UNKNOWN mergeability PR card on return once older than 2.5s without re-reading checks, comments, details, or properties', async () => {
    const { counts } = setupIpcHarness()
    const wtUnknown = makeWorktree('wt-unknown', 'feature-unknown')
    const wtResolved = makeWorktree('wt-resolved', 'feature-resolved')
    const now = Date.now()
    seedStoreForPRs(
      [wtUnknown, wtResolved],
      [
        {
          branch: 'feature-unknown',
          pr: makePR(50, { mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN' }),
          fetchedAt: now
        },
        {
          branch: 'feature-resolved',
          pr: makePR(51, { mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' }),
          fetchedAt: now
        }
      ]
    )

    const obs = makeObservation()

    renderPanelProbe(wtUnknown, obs)
    await act(async () => vi.advanceTimersByTimeAsync(10))
    renderPanelProbe(wtResolved, obs)
    await act(async () => vi.advanceTimersByTimeAsync(10))
    renderPanelProbe(null, obs)

    const baseline = { ...counts }

    // Before 2.5s: 0 reads.
    await act(async () => vi.advanceTimersByTimeAsync(1_000))
    renderPanelProbe(wtUnknown, obs)
    await act(async () => vi.advanceTimersByTimeAsync(10))
    expect(counts.enqueuePRRefresh - baseline.enqueuePRRefresh).toBe(0)
    expect(counts.prChecks - baseline.prChecks).toBe(0)
    expect(counts.prComments - baseline.prComments).toBe(0)
    expect(counts.workItemDetails - baseline.workItemDetails).toBe(0)
    expect(counts.hostedReviewProperties - baseline.hostedReviewProperties).toBe(0)

    // Past 2.5s (at 3s, inside 15s): exactly 1 PR card read, 0 others.
    renderPanelProbe(null, obs)
    await act(async () => vi.advanceTimersByTimeAsync(2_000))
    renderPanelProbe(wtUnknown, obs)
    await act(async () => vi.advanceTimersByTimeAsync(10))
    expect(counts.enqueuePRRefresh - baseline.enqueuePRRefresh).toBe(1)
    expect(counts.prChecks - baseline.prChecks).toBe(0)
    expect(counts.prComments - baseline.prComments).toBe(0)
    expect(counts.workItemDetails - baseline.workItemDetails).toBe(0)
    expect(counts.hostedReviewProperties - baseline.hostedReviewProperties).toBe(0)

    // Resolved fresh PR at 3s: 0 reads.
    renderPanelProbe(wtResolved, obs)
    await act(async () => vi.advanceTimersByTimeAsync(10))
    expect(counts.enqueuePRRefresh - baseline.enqueuePRRefresh).toBe(1)
    expect(counts.prChecks - baseline.prChecks).toBe(0)
    expect(counts.prComments - baseline.prComments).toBe(0)
    expect(counts.workItemDetails - baseline.workItemDetails).toBe(0)
    expect(counts.hostedReviewProperties - baseline.hostedReviewProperties).toBe(0)
  })

  it('reads card+checks+comments (+3) past 15s when unchanged, and re-reads details+properties (+1/+1) without loading when PR updatedAt moves', async () => {
    const { counts } = setupIpcHarness({ checks: [], comments: [] })
    const wt = makeWorktree('wt-stale', 'feature-42')
    const prV1 = makePR(42, { updatedAt: '2026-12-16T10:00:00Z' })
    seedStoreForPRs([wt], [{ branch: 'feature-42', pr: prV1, fetchedAt: Date.now() }])

    const obs = makeObservation()

    renderPanelProbe(wt, obs)
    await act(async () => vi.advanceTimersByTimeAsync(10))
    renderPanelProbe(null, obs)

    const baseline = { ...counts }
    obs.checksSkeletons = 0
    obs.commentsSkeletons = 0
    obs.detailsSkeletons = 0
    obs.accessSkeletons = 0

    // Past 15s, PR unchanged: +3 (card + checks + comments), details +0, properties +0, 0 skeletons.
    await act(async () => vi.advanceTimersByTimeAsync(16_000))
    renderPanelProbe(wt, obs)
    await act(async () => vi.advanceTimersByTimeAsync(10))
    expect(counts.enqueuePRRefresh - baseline.enqueuePRRefresh).toBe(1)
    expect(counts.prChecks - baseline.prChecks).toBe(1)
    expect(counts.prComments - baseline.prComments).toBe(1)
    expect(counts.workItemDetails - baseline.workItemDetails).toBe(0)
    expect(counts.hostedReviewProperties - baseline.hostedReviewProperties).toBe(0)
    expect(obs.checksSkeletons).toBe(0)
    expect(obs.commentsSkeletons).toBe(0)
    expect(obs.detailsSkeletons).toBe(0)
    expect(obs.accessSkeletons).toBe(0)

    // PR card updatedAt moves: details +1, properties +1, loading never true.
    const movedBaseline = { ...counts }
    await act(async () => vi.advanceTimersByTimeAsync(1_000))
    const key = getGitHubPRCacheKey(
      REPO.path,
      REPO.id,
      'feature-42',
      null,
      null,
      REPO.executionHostId,
      true
    )
    act(() => {
      useAppStore.setState((s) => ({
        prCache: {
          ...s.prCache,
          [key]: {
            data: makePR(42, { updatedAt: '2026-12-16T10:05:00Z' }),
            fetchedAt: Date.now()
          }
        }
      }))
    })
    await act(async () => vi.advanceTimersByTimeAsync(10))

    expect(counts.workItemDetails - movedBaseline.workItemDetails).toBe(1)
    expect(counts.hostedReviewProperties - movedBaseline.hostedReviewProperties).toBe(1)
    expect(obs.detailsSkeletons).toBe(0)
    expect(obs.accessSkeletons).toBe(0)
  })

  it('persists comment edits/deletes, supports details Retry and body save with in-flight retirement, and forces details+properties on manual Refresh', async () => {
    let failDetails = true
    let inFlightSaveRead: PromiseWithResolvers<GitHubWorkItemDetails | null> | null = null
    const { counts } = setupIpcHarness({
      detailsDelay: async ({ number }) => {
        if (failDetails) {
          throw new Error('temporary details outage')
        }
        if (inFlightSaveRead) {
          const pending = inFlightSaveRead
          inFlightSaveRead = null
          return pending.promise
        }
        return makeDetails(makePR(number), 'fresh body from server')
      }
    })
    const wt = makeWorktree('wt-actions', 'feature-42')
    seedStoreForPRs([wt], [{ branch: 'feature-42', pr: makePR(42), fetchedAt: Date.now() }])

    const obs = makeObservation()

    // Cold details fails -> error reported, loading false.
    renderPanelProbe(wt, obs)
    await act(async () => vi.advanceTimersByTimeAsync(10))
    expect(obs.latestDetails?.error).toContain('temporary details outage')
    expect(obs.latestDetails?.loading).toBe(false)

    // Retry while still failing -> reports second failure (not suppressed by userAction).
    act(() => obs.latestDetails?.reloadDetails())
    await act(async () => vi.advanceTimersByTimeAsync(10))
    expect(obs.latestDetails?.error).toContain('temporary details outage')
    expect(obs.latestDetails?.loading).toBe(false)

    // Retry succeeds -> loads details.
    failDetails = false
    act(() => obs.latestDetails?.reloadDetails())
    await act(async () => vi.advanceTimersByTimeAsync(10))
    expect(obs.latestDetails?.details?.body).toBe('fresh body from server')
    expect(obs.latestDetails?.error).toBeNull()

    // Save body while a read is in flight -> retires old read and owes one begun after save.
    inFlightSaveRead = Promise.withResolvers<GitHubWorkItemDetails | null>()
    const staleInFlight = inFlightSaveRead
    await act(async () => {
      obs.latestDetails?.reloadDetails()
      await Promise.resolve()
    })
    const beforeSaveDetailsReads = counts.workItemDetails
    act(() => obs.latestDetails?.setBody('edited body saved locally'))
    expect(obs.latestDetails?.details?.body).toBe('edited body saved locally')
    // Old in-flight resolves with stale body -> must be dropped; owed replacement read runs.
    await act(async () => {
      staleInFlight.resolve(makeDetails(makePR(42), 'stale body from before save'))
      await vi.advanceTimersByTimeAsync(10)
    })
    expect(counts.workItemDetails).toBe(beforeSaveDetailsReads + 1)
    expect(obs.latestDetails?.details?.body).toBe('fresh body from server')

    // Comment edit and delete persist across unmount/remount.
    await act(async () => {
      await obs.latestModel!.handleEditComment(COMMENT_SAMPLE[0], 'Edited comment body')
      await obs.latestModel!.handleDeleteComment(COMMENT_SAMPLE[1])
    })
    renderPanelProbe(null, obs)
    await act(async () => vi.advanceTimersByTimeAsync(50))
    renderPanelProbe(wt, obs)
    await act(async () => vi.advanceTimersByTimeAsync(10))
    expect(obs.latestModel?.comments.map((c) => c.body)).toEqual(['Edited comment body'])

    // Manual Refresh forces both details and cached-properties reads.
    const refreshBaseline = { ...counts }
    await act(async () => {
      await obs.latestModel!.handleRefresh()
    })
    expect(counts.workItemDetails - refreshBaseline.workItemDetails).toBe(1)
    expect(counts.hostedReviewProperties - refreshBaseline.hostedReviewProperties).toBe(1)
  })

  it('uses live uncached hostedReview.properties reads for GitLab reviewer toggles inside 30s', async () => {
    const { counts, glApi } = setupIpcHarness()
    const target = {
      provider: 'gitlab' as const,
      number: 77,
      projectRef: { host: 'gitlab.example.com', path: 'acme/app' }
    }
    const reviewer = {
      kind: 'user' as const,
      login: 'rev1',
      avatarUrl: '',
      id: 11,
      requested: false,
      state: null
    }
    let latestToggle: ((r: typeof reviewer) => void) | null = null
    function GitLabReviewersProbe(): null {
      const state = useInlineReviewers({
        repo: REPO,
        target,
        confirmed: [reviewer],
        snapshot: [reviewer],
        canEdit: true,
        allowsMultiple: true,
        onReload: () => {}
      })
      latestToggle = state.toggle
      return null
    }

    act(() => {
      root.render(<GitLabReviewersProbe />)
    })

    // Toggle twice inside 30s -> must perform two live hostedReview.properties reads.
    await act(async () => {
      latestToggle?.(reviewer)
      await vi.advanceTimersByTimeAsync(50)
    })
    await act(async () => {
      latestToggle?.({ ...reviewer, requested: true })
      await vi.advanceTimersByTimeAsync(50)
    })

    expect(counts.hostedReviewProperties).toBe(2)
    expect(glApi.updateMRReviewers).toHaveBeenCalledTimes(2)
  })

  it('caps both module caches at 50 entries after visiting 60 PRs', async () => {
    setupIpcHarness()
    const obs = makeObservation()
    const worktrees = Array.from({ length: 60 }, (_, idx) =>
      makeWorktree(`wt-${idx + 1}`, `branch-${idx + 1}`)
    )
    const now = Date.now()
    seedStoreForPRs(
      worktrees,
      worktrees.map((_wt, idx) => ({
        branch: `branch-${idx + 1}`,
        pr: makePR(idx + 1),
        fetchedAt: now
      }))
    )

    for (const wt of worktrees) {
      renderPanelProbe(wt, obs)
      await act(async () => vi.advanceTimersByTimeAsync(5))
    }

    expect(workItemDetailsCache.size).toBe(50)
    expect(hostedReviewPropertiesCache.size).toBe(50)
  })
})
