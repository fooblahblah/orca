// Live turn-activity step tracking, deduplication, and answer work-summary resolution for Lark.
import type { ConnectorTurnActivityStep } from '../../shared/connectors/connector-turn-activity-contract'
import {
  LARK_STEP_TITLE_MAX_CHARS,
  buildStatusCard,
  clipCardChars,
  type LarkAnswerWorkSummary,
  type LarkCard2,
  type LarkCardStep
} from './lark-progress-cards'
import type { LarkStateStore } from './lark-state-store'

export type LarkTurnActivityState = {
  activityPhases?: string[]
  seenActivityPhases?: Set<string>
  seenActivityOverflow?: number
  currentActivity?: string
  planSteps?: ConnectorTurnActivityStep[]
  trailingPatchTimer?: ReturnType<typeof setTimeout>
}

export function clearTrailingPatchTimer(turn: LarkTurnActivityState): void {
  if (turn.trailingPatchTimer) {
    clearTimeout(turn.trailingPatchTimer)
    turn.trailingPatchTimer = undefined
  }
}

export function clearTurnsTimers(
  turns: Map<string, LarkTurnActivityState[]>,
  prefix?: string
): void {
  for (const [key, queue] of turns) {
    if (prefix && !key.startsWith(prefix)) {
      continue
    }
    for (const turn of queue) {
      clearTrailingPatchTimer(turn)
    }
  }
}

const MAX_TRACKED_ACTIVITY_PHASES = 20
const MAX_SEEN_ACTIVITY_PHASES = 500

/** Records a live activity event on a running turn, keeping the newest 20 phases and bounded title identity. */
export function recordLarkTurnActivity(
  state: LarkTurnActivityState,
  event: { text?: string; steps?: readonly ConnectorTurnActivityStep[] }
): void {
  const text = event.text ? clipCardChars(event.text, LARK_STEP_TITLE_MAX_CHARS) : ''
  if (text) {
    state.currentActivity = text
    const phases = (state.activityPhases ??= [])
    const seen = (state.seenActivityPhases ??= new Set(phases))
    const existingIdx = phases.indexOf(text)
    if (!seen.has(text) && existingIdx === -1) {
      if (seen.size < MAX_SEEN_ACTIVITY_PHASES) {
        seen.add(text)
      } else {
        state.seenActivityOverflow = (state.seenActivityOverflow ?? 0) + 1
      }
    }
    if (existingIdx !== -1) {
      if (existingIdx !== phases.length - 1) {
        phases.splice(existingIdx, 1)
        phases.push(text)
      }
    } else {
      phases.push(text)
      if (phases.length > MAX_TRACKED_ACTIVITY_PHASES) {
        phases.shift()
      }
    }
  }
  state.planSteps = event.steps?.length
    ? event.steps.slice(0, MAX_TRACKED_ACTIVITY_PHASES).map((step) => ({
        title: clipCardChars(step.title, LARK_STEP_TITLE_MAX_CHARS),
        status: step.status
      }))
    : undefined
}

/** Total distinct steps observed this turn without double-counting evicted titles or overlapping plan tasks. */
export function countLarkTurnSteps(
  state: LarkTurnActivityState,
  steps: readonly LarkCardStep[]
): number {
  const seen = state.seenActivityPhases
  if (!seen) {
    return steps.length
  }
  const retained = new Set(state.activityPhases ?? [])
  let extra = 0
  for (const step of steps) {
    if (!seen.has(step.title) && !retained.has(step.title)) {
      extra += 1
    }
  }
  return seen.size + (state.seenActivityOverflow ?? 0) + extra
}

/** Snapshot of completed steps and overflow count for pending-card storage or direct turn-end settlement. */
export function doneLarkTurnStepFields(state: LarkTurnActivityState): {
  steps?: LarkCardStep[]
  stepCount?: number
} {
  const steps = buildLarkTurnSteps(state, { done: true })
  if (steps.length === 0) {
    return {}
  }
  const total = countLarkTurnSteps(state, steps)
  return { steps, ...(total > steps.length ? { stepCount: total } : {}) }
}

/** Builds a deduplicated step list combining observed activity phases and plan steps (plan status wins on overlap). */
export function buildLarkTurnSteps(
  state: LarkTurnActivityState,
  options: { done: boolean }
): LarkCardStep[] {
  const steps: LarkCardStep[] = []
  const byTitle = new Map<string, LarkCardStep>()
  const current = state.currentActivity
    ? clipCardChars(state.currentActivity, LARK_STEP_TITLE_MAX_CHARS)
    : ''
  const upsert = (raw: string, status: LarkCardStep['status'], overwrite: boolean) => {
    const title = clipCardChars(raw, LARK_STEP_TITLE_MAX_CHARS)
    if (!title) {
      return
    }
    const existing = byTitle.get(title)
    if (existing) {
      if (overwrite) {
        existing.status = status
      }
      return
    }
    const entry: LarkCardStep = { title, status }
    byTitle.set(title, entry)
    steps.push(entry)
  }
  for (const raw of state.activityPhases ?? []) {
    const title = clipCardChars(raw, LARK_STEP_TITLE_MAX_CHARS)
    upsert(title, options.done || title !== current ? 'completed' : 'in_progress', false)
  }
  for (const step of state.planSteps ?? []) {
    upsert(
      step.title,
      options.done ? (step.status === 'pending' ? 'pending' : 'completed') : step.status,
      true
    )
  }
  return steps
}

function stepsEqual(a: readonly LarkCardStep[] | undefined, b: readonly LarkCardStep[]): boolean {
  return (
    (a?.length ?? 0) === b.length &&
    b.every((step, idx) => a?.[idx]?.title === step.title && a[idx]?.status === step.status)
  )
}

/** Updates persisted progress steps on a pending status card if it has not yet been patched into an answer. */
export function syncPendingStatusCardSteps(
  stateStore: Pick<LarkStateStore, 'getPendingStatusCard' | 'upsertPendingStatusCard'>,
  appId: string,
  messageId: string,
  steps: readonly LarkCardStep[],
  stepCount?: number
): void {
  const existing = stateStore.getPendingStatusCard(appId, messageId)
  const persistedCount = stepCount !== undefined && stepCount > steps.length ? stepCount : undefined
  if (
    !existing ||
    existing.patchedAnswerDeliveryId ||
    (stepsEqual(existing.steps, steps) && existing.stepCount === persistedCount)
  ) {
    return
  }
  const { steps: _oldSteps, stepCount: _oldCount, ...base } = existing
  stateStore.upsertPendingStatusCard({
    ...base,
    ...(steps.length > 0 ? { steps: steps.map((step) => ({ ...step })) } : {}),
    ...(persistedCount !== undefined ? { stepCount: persistedCount } : {})
  })
}

function buildLiveActivityCard(
  turn: LarkTurnActivityState,
  externalId: string,
  statusText?: string
): LarkCard2 {
  const liveSteps = buildLarkTurnSteps(turn, { done: false })
  return buildStatusCard({
    statusText: statusText ?? turn.currentActivity ?? 'Working…',
    steps: liveSteps,
    totalSteps: countLarkTurnSteps(turn, liveSteps),
    canStop: true,
    stopValue: { action: 'stop', externalId }
  })
}

/** Records activity, syncs persisted steps, and returns a status card to PATCH if past throttle. */
export function buildPatchedActivityCard(params: {
  turn: LarkTurnActivityState & { appId: string; statusMessageId?: string; lastPatchedAt: number }
  event: { text?: string; steps?: readonly ConnectorTurnActivityStep[] }
  externalId: string
  stateStore: Pick<LarkStateStore, 'getPendingStatusCard' | 'upsertPendingStatusCard'>
  now: number
  patchThrottleMs: number
  canPatch: boolean
}): LarkCard2 | null {
  const { turn, event, externalId, stateStore, now, patchThrottleMs, canPatch } = params
  recordLarkTurnActivity(turn, event)
  if (!turn.statusMessageId) {
    return null
  }
  const doneSteps = buildLarkTurnSteps(turn, { done: true })
  const totalSteps = countLarkTurnSteps(turn, doneSteps)
  syncPendingStatusCardSteps(stateStore, turn.appId, turn.statusMessageId, doneSteps, totalSteps)
  if (!canPatch || now - turn.lastPatchedAt < patchThrottleMs) {
    return null
  }
  turn.lastPatchedAt = now
  return buildLiveActivityCard(turn, externalId, event.text)
}

/** Patches immediately past throttle, or schedules one trailing flush at window end (no timer leak). */
export async function dispatchLarkActivityPatch<
  TTurn extends LarkTurnActivityState & {
    appId: string
    statusMessageId?: string
    lastPatchedAt: number
  },
  TClient
>(params: {
  turns: Map<string, TTurn[]>
  externalId: string
  event: { text?: string; steps?: readonly ConnectorTurnActivityStep[] }
  stateStore: Pick<LarkStateStore, 'getPendingStatusCard' | 'upsertPendingStatusCard'>
  now: () => number
  patchThrottleMs: number
  getClient: (appId: string) => TClient | null
  isWatching: () => boolean
  patchCard: (client: TClient, appId: string, messageId: string, card: LarkCard2) => Promise<void>
}): Promise<void> {
  const { turns, externalId, event, stateStore, now, patchThrottleMs, getClient, patchCard } =
    params
  const turn = turns.get(externalId)?.at(-1)
  if (!turn) {
    return
  }
  const client = getClient(turn.appId)
  const nowMs = now()
  const card = buildPatchedActivityCard({
    turn,
    event,
    externalId,
    stateStore,
    now: nowMs,
    patchThrottleMs,
    canPatch: Boolean(client)
  })
  if (card && client && turn.statusMessageId) {
    clearTrailingPatchTimer(turn)
    await patchCard(client, turn.appId, turn.statusMessageId, card)
    return
  }
  if (!client || !turn.statusMessageId || turn.trailingPatchTimer) {
    return
  }
  const delayMs = Math.max(1, patchThrottleMs - Math.max(0, nowMs - turn.lastPatchedAt))
  const timer = setTimeout(() => {
    turn.trailingPatchTimer = undefined
    const liveClient = getClient(turn.appId)
    if (
      !liveClient ||
      !turn.statusMessageId ||
      !params.isWatching() ||
      !(turns.get(externalId)?.includes(turn) ?? false)
    ) {
      return
    }
    turn.lastPatchedAt = now()
    void patchCard(
      liveClient,
      turn.appId,
      turn.statusMessageId,
      buildLiveActivityCard(turn, externalId)
    )
  }, delayMs)
  timer.unref?.()
  turn.trailingPatchTimer = timer
}

/** Resolves the folded work summary and footer text for a final answer card. */
export function resolveLarkAnswerPresentation(
  botName: string,
  fill: { outcome: string; tookMs?: number; filledAt: number },
  claimed?: { createdAt?: number; steps?: readonly LarkCardStep[]; stepCount?: number }
): { footerText: string; workSummary?: LarkAnswerWorkSummary } {
  const steps = fill.outcome === 'answered' && claimed?.steps?.length ? claimed.steps : undefined
  if (steps) {
    const derivedMs =
      claimed?.createdAt !== undefined && fill.filledAt > claimed.createdAt
        ? fill.filledAt - claimed.createdAt
        : undefined
    return {
      footerText: botName,
      workSummary: {
        steps,
        ...(claimed?.stepCount !== undefined ? { totalSteps: claimed.stepCount } : {}),
        tookMs: fill.tookMs ?? derivedMs
      }
    }
  }
  const footerText =
    fill.outcome === 'answered' && fill.tookMs !== undefined
      ? `${botName} · Took ${Math.max(1, Math.round(fill.tookMs / 1_000))}s`
      : botName
  return { footerText }
}
