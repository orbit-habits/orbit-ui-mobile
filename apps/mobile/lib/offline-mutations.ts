import { getAccountGeneration } from './session-epoch'
import { API } from '@orbit/shared/api'
import {
  removeDeletedHabitQueries, restoreDeletedHabitQueries,
  apiKeyKeys,
  calendarKeys,
  countHabitListWrites,
  gamificationKeys,
  goalKeys,
  habitKeys,
  notificationKeys,
  profileKeys,
  refetchHabitLists,
  tagKeys,
} from '@orbit/shared/query'
import type {
  ParentPromptContinuation,
  MutationEntityType,
  MutationScope,
  MutationType,
  PersistedQueuedMutation,
  QueuedMutation,
} from '@orbit/shared/types/sync'
import { mutationTypeSchema } from '@orbit/shared/types/sync'
import {
  setAiSummaryRequestSchema,
  setMascotMotionRequestSchema,
  setClockFormatRequestSchema,
  setLanguageRequestSchema,
  setMarketingEmailConsentRequestSchema,
  setNameRequestSchema,
  setProactiveAstraRequestSchema,
  setThemePreferenceRequestSchema,
  setWeekStartDayRequestSchema,
  updateTimezoneRequestSchema,
  type Profile,
} from '@orbit/shared/types/profile'
import { bulkDeleteResponseSchema, bulkLogItemRequestSchema, bulkLogResultSchema, bulkRestoreResponseSchema, bulkSkipItemRequestSchema, bulkSkipResultSchema, habitDetailSchema, reorderHabitsRequestSchema, type HabitScheduleItem } from '@orbit/shared/types/habit'
import { z } from 'zod'
import { ApiClientError, getBulkCompletionReplay, isBulkGatewayFailure, isNetworkUnavailableError, extractBackendErrorCode, findHabitInList } from '@orbit/shared/utils'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { validateResolvedHabitReferences } from './habit-update-request'
import { apiClient } from './api-client'
import { getAccountId } from './account-scope'
import { notifyBulkReplaySuccess } from './bulk-replay-events'
import { getMutationResponseSchema } from './mutation-response-schemas'
import {
  accountTimezoneDependency,
  ACCOUNT_TIMEZONE_DEPENDENCY,
  count,
  currentAccountId,
  enqueue,
  enqueueWithCompaction,
  findUnfinalizedFirstWrite,
  getAll,
  getById,
  remove,
  replaceEntityReferences,
  subscribeQueueCount,
  update,
  updateMany,
} from './offline-queue'
import { subscribeQueueClear } from './offline-queue-clear'
import { bulkDeleteRefusalId } from './bulk-delete-refusal'
import {
  JOIN_SPECS,
  buildJoinedBody,
  deriveJoinKey,
  findJoinedResult,
  joinEntryOf,
  joinedItemError,
  isJoinableType,
  joinedResultSchema,
  refusedJoinedRequest,
  segmentJoinRun,
  type JoinEntry,
  type JoinKind,
  type JoinedResult,
} from './offline-queue-join'
import { clearOfflineEntity, getResolvedEntityId, markOfflineTombstone, resolveOfflineEntity, setOfflineEntityStatus, upsertOfflineEntity } from './offline-state'
import { getCurrentConnectivity } from './offline-runtime'
import { findEarlierChanges, holdChange, releaseHeldChange, type HeldChange } from './held-changes'
import { setPendingIdempotencyKey } from './idempotency-key'
import { persistQueryCache, queryClient } from './query-client'
import { captureError } from './sentry'
import { holdsRequests, waitForRequestHold } from './session-rotation'
import { useOfflineSyncStore } from '@/stores/offline-sync-store'
export { accountTimezoneDependency, ACCOUNT_TIMEZONE_DEPENDENCY } from './offline-queue'

export { subscribeBulkReplaySuccesses } from './bulk-replay-events'

type InvalidationQueryKey = readonly unknown[]

const HABIT_LISTS_KEY = habitKeys.lists()
const SCOPE_QUERY_KEYS: Record<MutationScope, readonly InvalidationQueryKey[]> = {
  habits: [habitKeys.all, goalKeys.all, profileKeys.all, gamificationKeys.all],
  goals: [goalKeys.all, HABIT_LISTS_KEY],
  tags: [tagKeys.all, HABIT_LISTS_KEY, habitKeys.searches()],
  notifications: [notificationKeys.all],
  profile: [profileKeys.all],
  apiKeys: [apiKeyKeys.all, profileKeys.all],
  calendar: [profileKeys.all],
}

export interface QueuedMarker {
  queued: true
  queuedMutationId: string
  retained?: true
}

export class OfflineMutationPreflightError extends Error {
  constructor() {
    super('Mutation requires an active connection')
    this.name = 'OfflineMutationPreflightError'
  }
}

const AUTOMATIC_REPLAY_BLOCKED_TYPES = new Set<string>([
  'bulkCascadeDeleteHabits',
  'bulkMoveHabitParent',
])

export function isAutomaticReplayBlocked(type: string): boolean {
  return AUTOMATIC_REPLAY_BLOCKED_TYPES.has(type)
}

export function wasBulkHabitDeleteQueuedAsChildless(mutation: PersistedQueuedMutation): boolean {
  const payload = mutation.payload
  return mutation.type === 'bulkDeleteHabits' && mutation.method === 'DELETE' &&
    typeof payload === 'object' && payload !== null &&
    'queuedAsChildless' in payload && payload.queuedAsChildless === true
}

export function wasHabitDeleteQueuedAsChildless(mutation: PersistedQueuedMutation): boolean {
  const payload = mutation.payload
  return mutation.type === 'deleteHabit' && mutation.method === 'DELETE' &&
    typeof payload === 'object' && payload !== null &&
    'queuedAsChildless' in payload && payload.queuedAsChildless === true
}

export interface DroppedMutation {
  id: string
  type: string
  lastError: string | null
  mutation: PersistedQueuedMutation
  itemName?: string
}

export type OfflineReplayState = 'idle' | 'flushing' | 'waiting-on-backoff' | 'stopped-for-auth'

export interface OfflineFlushResult {
  succeeded: number
  failed: number
  remaining: number
  droppedMutations: DroppedMutation[]
  replayState: OfflineReplayState
}

type DroppedMutationListener = (dropped: DroppedMutation) => void
type FlushResultListener = (result: OfflineFlushResult) => void

const droppedMutationListeners = new Set<DroppedMutationListener>()
const flushResultListeners = new Set<FlushResultListener>()

/**
 * Subscribe to mutations dropped from the queue (permanent/validation errors or
 * retry exhaustion). Fires for EVERY flush path — the foreground flush and the
 * decoupled backoff retry — so a drop is never surfaced only when a UI-driven
 * flush happens to discover it. Returns an unsubscribe function.
 */
export function subscribeDroppedMutations(listener: DroppedMutationListener): () => void {
  droppedMutationListeners.add(listener)
  return () => {
    droppedMutationListeners.delete(listener)
  }
}

function notifyDroppedMutation(dropped: DroppedMutation): void {
  useOfflineSyncStore.getState().addDrop(dropped)
  captureError(new Error(`Offline mutation dropped: ${dropped.type}: ${dropped.lastError}`))
  for (const listener of droppedMutationListeners) listener(dropped)
}

export function subscribeFlushResults(listener: FlushResultListener): () => void {
  flushResultListeners.add(listener)
  return () => {
    flushResultListeners.delete(listener)
  }
}

function notifyFlushResult(result: OfflineFlushResult): void {
  for (const listener of flushResultListeners) listener(result)
}

export interface QueuedMutationBuildOptions {
  idempotencyKey?: string
  parentPromptContinuation?: ParentPromptContinuation
  type: MutationType
  scope: MutationScope
  endpoint: string
  method: 'POST' | 'PUT' | 'DELETE'
  payload: unknown
  entityType?: MutationEntityType
  dedupeKey?: string | null
  targetEntityId?: string | null
  clientEntityId?: string | null
  dependsOn?: string[]
  maxRetries?: number
  intent?: 'log' | 'unlog'
}

let queuedMutationSequence = 0
const compactedCreatesByDeleteId = new Map<string, {
  mutation: PersistedQueuedMutation
  accountId: string | null
}>()

export function discardCompactedCreateForUndo(mutationId: string): void {
  compactedCreatesByDeleteId.delete(mutationId)
}

export function clearCompactedCreatesForUndo(): void {
  compactedCreatesByDeleteId.clear()
}

subscribeQueueClear(clearCompactedCreatesForUndo)

export function isQueuedResult(value: unknown): value is QueuedMarker {
  return (
    typeof value === 'object' &&
    value !== null &&
    'queued' in value &&
    (value as { queued?: boolean }).queued === true
  )
}

function cancelUnsentMutation(mutation: PersistedQueuedMutation): Promise<'cancelled' | 'uncertain'> {
  remove(mutation.id)
  const outcome = mutation.retries > 0 ? 'uncertain' : 'cancelled'
  if (mutation.type.startsWith('delete') && mutation.entityType && mutation.targetEntityId) {
    return markOfflineTombstone(mutation.entityType, mutation.targetEntityId, false)
      .then(() => outcome)
  }
  return Promise.resolve(outcome)
}

export function cancelQueuedDeleteForUndo(
  mutationId: string,
): Promise<'cancelled' | 'replayed' | 'dropped' | 'uncertain'> {
  const mutation = getById(mutationId)
  if (!mutation) {
    const retained = compactedCreatesByDeleteId.get(mutationId)
    if (!retained) return Promise.resolve('replayed')
    compactedCreatesByDeleteId.delete(mutationId)
    if (retained.accountId !== getAccountId()) return Promise.resolve('replayed')
    const compactedCreate = retained.mutation
    enqueue({ ...compactedCreate, type: mutationTypeSchema.parse(compactedCreate.type) })
    if (compactedCreate.entityType && compactedCreate.clientEntityId) {
      return markOfflineTombstone(
        compactedCreate.entityType,
        compactedCreate.clientEntityId,
        false,
      ).then(() => 'cancelled')
    }
    return Promise.resolve('cancelled')
  }
  return cancelQueuedMutationForUndo(mutation)
}

export function cancelQueuedSkipForUndo(
  mutationId: string,
): Promise<'cancelled' | 'replayed' | 'dropped' | 'uncertain'> {
  const mutation = getById(mutationId)
  return mutation ? cancelQueuedMutationForUndo(mutation) : Promise.resolve('replayed')
}

export async function executeSkipUndo(mutation: Pick<PersistedQueuedMutation, 'endpoint' | 'id'>): Promise<void> {
  try {
    await apiClient<void>(mutation.endpoint, { method: 'POST', idempotencyKey: mutation.id })
  } catch (error) {
    // WHY: a cancelled skip may never reach the API, so SKIP_NOT_FOUND means that nothing is left to undo: https://github.com/thomasluizon/orbit-tickets/issues/1053
    if (extractBackendErrorCode(error) !== 'SKIP_NOT_FOUND') throw error
  }
}

function cancelQueuedMutationForUndo(
  mutation: PersistedQueuedMutation,
): Promise<'cancelled' | 'replayed' | 'dropped' | 'uncertain'> {
  if (mutation.status !== 'syncing') return cancelUnsentMutation(mutation)

  return new Promise((resolve) => {
    const unsubscribe = subscribeFlushResults((result) => {
      const current = getById(mutation.id)
      if (current?.status === 'syncing') return
      unsubscribe()
      if (current) {
        void cancelUnsentMutation(current).then(resolve)
        return
      }
      if (result.droppedMutations.some((dropped) => dropped.id === mutation.id)) {
        resolve('dropped')
      } else {
        resolve('replayed')
      }
    })
  })
}

export function createTempEntityId(entityType: MutationEntityType): string {
  return nextQueuedIdentifier(`offline-${entityType}`)
}

export function buildQueuedMutation({
  idempotencyKey,
  parentPromptContinuation,
  type,
  scope,
  endpoint,
  method,
  payload,
  entityType,
  dedupeKey = null,
  targetEntityId = null,
  clientEntityId = null,
  dependsOn = [],
  maxRetries = 3,
  intent,
}: QueuedMutationBuildOptions): QueuedMutation {
  return {
    ...(parentPromptContinuation ? { parentPromptContinuation } : {}),
    id: idempotencyKey ?? nextQueuedIdentifier('offline-mutation'),
    timestamp: Date.now(),
    type,
    scope,
    endpoint,
    method,
    payload,
    retries: 0,
    maxRetries,
    entityType,
    status: 'pending',
    dedupeKey,
    targetEntityId,
    clientEntityId,
    dependsOn,
    lastError: null,
    ...(intent ? { intent } : {}),
  }
}

export async function runQueuedMutation<TResult, TQueuedResult = TResult | QueuedMarker>({
  mutation,
  execute,
  queuedResult,
  queuedResultFactory,
  isCurrent,
  manualRetry = false,
}: {
  mutation: QueuedMutationBuildOptions
  execute: (resolvedMutation: QueuedMutation) => Promise<TResult>
  isCurrent?: () => boolean
  manualRetry?: boolean
  queuedResult?: TResult
  queuedResultFactory?: (mutationId: string, retained: boolean) => TQueuedResult
}): Promise<TResult | TQueuedResult> {
  const builtMutation = buildQueuedMutation(mutation)

  return queueOrExecute<TResult, TResult | TQueuedResult>({
    mutation: builtMutation,
    execute,
    isCurrent,
    manualRetry,
    queuedResult,
    queuedResultFactory:
      queuedResultFactory ??
      (queuedResult === undefined
        ? (mutationId, retained) => createQueuedAck(mutationId, retained) as TResult | TQueuedResult
        : undefined),
  })
}

export function createQueuedAck(mutationId: string, retained = false): QueuedMarker {
  const marker: QueuedMarker = {
    queued: true,
    queuedMutationId: mutationId,
  }

  if (retained) marker.retained = true
  return marker
}

export function withQueuedMarker<T extends Record<string, unknown>>(
  value: T,
  mutationId: string,
): T & QueuedMarker {
  return {
    ...value,
    queued: true,
    queuedMutationId: mutationId,
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown offline sync error'
}

function nextQueuedIdentifier(prefix: string): string {
  queuedMutationSequence += 1
  return `${prefix}-${Date.now()}-${queuedMutationSequence.toString(36)}`
}

function getPayloadOfflineReferences(value: unknown, referenceField = false): string[] {
  if (typeof value === 'string') return referenceField && value.startsWith('offline-') ? [value] : []
  if (Array.isArray(value)) return value.flatMap((entry) => getPayloadOfflineReferences(entry, referenceField))
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, entry]) =>
      getPayloadOfflineReferences(entry, key === 'id' || key.endsWith('Id') || key.endsWith('Ids')),
    )
  }
  return []
}

function getPendingOfflineDependencies(mutation: PersistedQueuedMutation): string[] {
  return [
    mutation.targetEntityId ?? '',
    ...(mutation.dependsOn ?? []),
    ...mutation.endpoint.split('/'),
    ...getPayloadOfflineReferences(mutation.payload),
  ].filter((id) => id.startsWith('offline-'))
}

function releaseAccountTimezoneDependencies(timezoneMutationId: string): void {
  const dependency = accountTimezoneDependency(timezoneMutationId)
  for (const queued of getAll()) {
    if (!queued.dependsOn?.includes(dependency)) continue
    update(queued.id, { dependsOn: queued.dependsOn.filter((entry) => entry !== dependency) })
  }
}

export function hasPendingOfflineDependencies(mutation: PersistedQueuedMutation): boolean {
  return getPendingOfflineDependencies(mutation).length > 0
}

function replaceIdInValue(value: unknown, oldId: string, newId: string): unknown {
  if (value === oldId) return newId

  if (Array.isArray(value)) {
    return value.map((entry) => replaceIdInValue(entry, oldId, newId))
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
        key,
        replaceIdInValue(entry, oldId, newId),
      ]),
    )
  }

  if (typeof value === 'string' && value.includes(oldId)) {
    return value.split(oldId).join(newId)
  }

  return value
}

function rewriteMutationIdReferences<T extends PersistedQueuedMutation>(mutation: T, oldId: string, newId: string): T {
  return {
    ...mutation,
    endpoint: mutation.endpoint.includes(oldId)
      ? mutation.endpoint.split(oldId).join(newId)
      : mutation.endpoint,
    payload: replaceIdInValue(mutation.payload, oldId, newId),
    targetEntityId: mutation.targetEntityId === oldId ? newId : mutation.targetEntityId,
    clientEntityId: mutation.clientEntityId === oldId ? newId : mutation.clientEntityId,
    dependsOn: mutation.dependsOn?.map((id) => (id === oldId ? newId : id)) ?? [],
  }
}

async function resolveMutationReferences<T extends PersistedQueuedMutation>(mutation: T): Promise<T> {
  let resolved = mutation
  const entityTypes: MutationEntityType[] = ['habit', 'goal', 'tag', 'notification', 'profile', 'apiKey']
  for (const id of new Set(getPendingOfflineDependencies(mutation))) {
    const entityType = entityTypes.find((type) => id.startsWith(`offline-${type}-`))
      ?? (id === mutation.targetEntityId ? mutation.entityType : undefined)
    if (!entityType) continue
    const serverId = await getResolvedEntityId(entityType, id)
    if (serverId !== id) resolved = rewriteMutationIdReferences(resolved, id, serverId)
  }
  return resolved
}

const BACKOFF_BASE_DELAY_MS = 2_000
const BACKOFF_MAX_DELAY_MS = 60_000
const DEPENDENCY_MAX_AGE_MS = 24 * 60 * 60 * 1000
const RECOVERY_KEY = '@orbit/offline-queue-recovery-310'

let installedQueueRecovered = false

function describeDroppedMutation(mutation: PersistedQueuedMutation, lastError: string): DroppedMutation {
  const dropped: DroppedMutation = { id: mutation.id, type: mutation.type, lastError, mutation }
  if (mutation.entityType === 'habit' && mutation.targetEntityId) {
    for (const [, habits] of queryClient.getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })) {
      const habit = habits && findHabitInList(habits, mutation.targetEntityId)
      if (habit) {
        dropped.itemName = habit.title
        break
      }
    }
  }
  return dropped
}

async function recoverInstalledQueue(): Promise<void> {
  if (installedQueueRecovered) return
  let marker: string | null = null
  try {
    marker = await AsyncStorage.getItem(RECOVERY_KEY)
  } catch (error) {
    captureError(error)
  }
  if (marker === '1') {
    installedQueueRecovered = true
    return
  }
  for (const mutation of getAll()) {
    if (mutation.status === 'syncing') update(mutation.id, { status: 'failed' })
  }
  installedQueueRecovered = true
  try {
    await AsyncStorage.setItem(RECOVERY_KEY, '1')
  } catch (error) {
    captureError(error)
  }
}

type ReplayControlState =
  | { status: 'idle'; backoffAttempt: number }
  | { status: 'flushing'; backoffAttempt: number; cancelled: boolean }
  | { status: 'waiting-on-backoff'; backoffAttempt: number; timer: ReturnType<typeof setTimeout> }
  | { status: 'stopped-for-auth' }

type ReplayStateListener = (state: OfflineReplayState) => void

let replayControlState: ReplayControlState = { status: 'idle', backoffAttempt: 0 }
const replayStateListeners = new Set<ReplayStateListener>()

function setReplayControlState(state: ReplayControlState): void {
  replayControlState = state
  for (const listener of replayStateListeners) listener(state.status)
}

export function getReplayState(): OfflineReplayState {
  return replayControlState.status
}

export function subscribeReplayState(listener: ReplayStateListener): () => void {
  replayStateListeners.add(listener)
  listener(replayControlState.status)
  return () => {
    replayStateListeners.delete(listener)
  }
}

export function canAutoFlush(): boolean {
  return replayControlState.status === 'idle'
}

function computeBackoffDelay(attempt: number): number {
  return Math.min(BACKOFF_BASE_DELAY_MS * 2 ** attempt, BACKOFF_MAX_DELAY_MS)
}

function getBackoffAttempt(): number {
  return replayControlState.status === 'stopped-for-auth'
    ? 0
    : replayControlState.backoffAttempt
}

function wasFlushCancelled(): boolean {
  return replayControlState.status === 'flushing' && replayControlState.cancelled
}

/**
 * Cancels any scheduled offline-queue retry and resets backoff state. Call when
 * the session is torn down or replaced so a pending retry never fires against a
 * cleared queue or a different account.
 */
export function cancelScheduledFlush(): void {
  if (replayControlState.status === 'waiting-on-backoff') {
    clearTimeout(replayControlState.timer)
  }
  if (replayControlState.status === 'flushing') {
    setReplayControlState({ ...replayControlState, cancelled: true })
    return
  }
  setReplayControlState({ status: 'idle', backoffAttempt: 0 })
}

/** A good token refresh proves the session and the network, so the replay starts now and not at the end of a backoff. */
export function resumeOfflineReplay(): void {
  if (replayControlState.status === 'stopped-for-auth') {
    setReplayControlState({ status: 'idle', backoffAttempt: 0 })
  } else if (replayControlState.status === 'waiting-on-backoff') {
    void flushQueuedMutations().catch(reportReplayError)
  }
}

function ownsBackoffTimer(timer: ReturnType<typeof setTimeout>): boolean {
  return replayControlState.status === 'waiting-on-backoff' && replayControlState.timer === timer
}

function scheduleBackoffFlush(replaceTimer?: ReturnType<typeof setTimeout>): void {
  if (
    replayControlState.status === 'waiting-on-backoff' &&
    replayControlState.timer !== replaceTimer
  ) return

  const backoffAttempt = getBackoffAttempt()
  const delay = computeBackoffDelay(backoffAttempt)
  const nextBackoffAttempt = Math.min(backoffAttempt + 1, 5)
  const timer = setTimeout(() => {
    if (!ownsBackoffTimer(timer)) return
    void (async () => {
      if (count() === 0) {
        cancelScheduledFlush()
        return
      }
      const isOnline = await getCurrentConnectivity()
      if (!ownsBackoffTimer(timer)) return
      if (!isOnline) {
        scheduleBackoffFlush(timer)
        return
      }
      await flushQueuedMutations()
    })().catch(reportReplayError)
  }, delay)
  setReplayControlState({
    status: 'waiting-on-backoff',
    backoffAttempt: nextBackoffAttempt,
    timer,
  })
}

function reportReplayError(error: unknown): void {
  if (!isNetworkUnavailableError(error)) captureError(error)
}

function isTransientNetworkError(error: unknown, endpoint: string): boolean {
  // WHY: Queue retries retain their broader transport policy: https://github.com/thomasluizon/orbit-tickets/issues/1980.
  if ((endpoint === API.habits.bulkLog || endpoint === API.habits.bulkSkip) && isBulkGatewayFailure(error)) return true
  if (error instanceof TypeError || isNetworkUnavailableError(error)) return true
  if (!(error instanceof Error)) return false

  const message = error.message.toLowerCase()
  return (
    message.includes('network request failed') ||
    message.includes('network error') ||
    message.includes('failed to fetch') ||
    message.includes('fetch failed') ||
    message.includes('load failed') ||
    message.includes('timed out')
  )
}

function isAuthRefreshNetworkError(error: unknown): boolean {
  return error instanceof TypeError && error.name === 'AuthRefreshNetworkError'
}

function isProDenial(error: unknown): boolean {
  return error instanceof ApiClientError && error.status === 403 && error.code === 'PAY_GATE'
}

function shouldDropMutation(error: unknown, nextRetries: number, maxRetries: number): boolean {
  if (isProDenial(error)) return true
  if (!(error instanceof Error)) return nextRetries >= maxRetries

  const message = error.message.toLowerCase()
  if (nextRetries >= maxRetries) return true

  return (error instanceof ApiClientError && [400, 404, 409, 410].includes(error.status)) || message.includes('validation')
}

function shouldStopFlushing(error: unknown): boolean {
  if (isProDenial(error)) return false
  if (error instanceof ApiClientError && (error.status === 401 || error.status === 403)) return true
  if (!(error instanceof Error)) return false

  const message = error.message.toLowerCase()
  return message.includes('unauthorized') || message.includes('forbidden')
}

const MUTATION_SCOPES = {
  createHabit: 'habits', updateHabit: 'habits', deleteHabit: 'habits', restoreHabit: 'habits',
  logHabit: 'habits', skipHabit: 'habits', undoSkipHabit: 'habits', reorderHabits: 'habits', updateChecklist: 'habits',
  duplicateHabit: 'habits', moveHabitParent: 'habits', createSubHabit: 'habits',
  bulkCreateHabits: 'habits', bulkDeleteHabits: 'habits', bulkCascadeDeleteHabits: 'habits',
  bulkRestoreHabits: 'habits', bulkLogHabits: 'habits', bulkSkipHabits: 'habits', bulkMoveHabitParent: 'habits',
  createGoal: 'goals', updateGoal: 'goals', deleteGoal: 'goals', restoreGoal: 'goals',
  updateGoalProgress: 'goals', updateGoalStatus: 'goals', reorderGoals: 'goals', linkGoalHabits: 'goals',
  createTag: 'tags', updateTag: 'tags', deleteTag: 'tags', restoreTag: 'tags', assignTags: 'tags',
  markNotificationRead: 'notifications', markAllNotificationsRead: 'notifications',
  deleteNotification: 'notifications', deleteAllNotifications: 'notifications',
  createApiKey: 'apiKeys', deleteApiKey: 'apiKeys', dismissCalendarPrompt: 'calendar',
  setName: 'profile', setLanguage: 'profile', setWeekStartDay: 'profile', setClockFormat: 'profile', setColorScheme: 'profile',
  setThemePreference: 'profile', setTimeZone: 'profile', setAiSummary: 'profile', setMascotMotion: 'profile',
  setProactiveAstra: 'profile', setMarketingConsent: 'profile', completeOnboarding: 'profile',
  dismissImportPrompt: 'profile', resetProfile: 'profile',
} satisfies Record<MutationType, MutationScope>

export function getMutationScope(type: string): MutationScope | undefined {
  const parsed = mutationTypeSchema.safeParse(type)
  if (!parsed.success) return undefined
  return MUTATION_SCOPES[parsed.data]
}

async function markQueuedMutation(mutation: QueuedMutation): Promise<string> {
  const { id: queuedMutationId, compactedCreate } = enqueueWithCompaction(mutation)
  if (compactedCreate && (mutation.type === 'deleteHabit' || mutation.type === 'deleteGoal')) {
    compactedCreatesByDeleteId.set(mutation.id, {
      mutation: compactedCreate,
      accountId: getAccountId(),
    })
  }

  if (mutation.entityType && mutation.clientEntityId) {
    await upsertOfflineEntity({
      entityType: mutation.entityType,
      tempId: mutation.clientEntityId,
      serverId: null,
      status: mutation.status ?? 'pending',
      tombstone: false,
      updatedAt: Date.now(),
      lastError: mutation.lastError ?? null,
    })
  }

  if (mutation.entityType && mutation.targetEntityId && mutation.type.startsWith('delete')) {
    await markOfflineTombstone(mutation.entityType, mutation.targetEntityId, true)
  }

  await persistQueryCache({ discardHabitSearches: mutation.scope === 'habits' || mutation.scope === 'tags' })
  return queuedMutationId
}

const TURN_WAIT_MS = 10_000

const bulkTargetsSchema = z.object({
  habitIds: z.array(z.string()).catch([]),
  items: z.array(z.object({ habitId: z.string() })).catch([]),
})

function getOrderedTargets(mutation: PersistedQueuedMutation): string[] {
  const bulk = bulkTargetsSchema.safeParse(mutation.payload)
  return [
    mutation.targetEntityId,
    mutation.clientEntityId,
    mutation.dedupeKey,
    mutation.method === 'PUT' ? mutation.endpoint : null,
    ...(bulk.success ? [...bulk.data.habitIds, ...bulk.data.items.map((item) => item.habitId)] : []),
  ].filter((target): target is string => typeof target === 'string')
}

function hasDeliverableRowAhead(targets: readonly string[]): boolean {
  const rows = getAll()
  return rows.some((row) =>
    getOrderedTargets(row).some((target) => targets.includes(target)) &&
    getPendingOfflineDependencies(row).every((id) =>
      id.startsWith(`${ACCOUNT_TIMEZONE_DEPENDENCY}:`) || rows.some((other) => other.clientEntityId === id)))
}

function waitForReplayStep(timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    let subscribed = false
    const end = () => {
      if (!subscribed) return
      clearTimeout(timer)
      unsubscribeCount()
      unsubscribeState()
      resolve()
    }
    const timer = setTimeout(end, timeoutMs)
    const unsubscribeCount = subscribeQueueCount(end)
    const unsubscribeState = subscribeReplayState(end)
    subscribed = true
  })
}

type Turn = 'send' | 'queue'

async function waitForRowsAhead(targets: readonly string[], deadline: number): Promise<Turn> {
  let replayed = false
  while (hasDeliverableRowAhead(targets)) {
    const { status } = replayControlState
    if (status === 'stopped-for-auth') return 'send'
    const timeLeft = deadline - Date.now()
    if (timeLeft <= 0 || (replayed && status === 'waiting-on-backoff')) return 'queue'
    const step = waitForReplayStep(timeLeft)
    if (status !== 'flushing') void flushQueuedMutations().catch(reportReplayError)
    replayed = true
    await step
  }
  return 'send'
}

async function endsBefore(deadline: number, ends: Promise<void>[]): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      Promise.all(ends).then(() => true),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), Math.max(0, deadline - Date.now()))
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

async function waitForTurn(mutation: QueuedMutation, change: HeldChange): Promise<Turn> {
  const targets = getOrderedTargets(mutation)
  const earlier = findEarlierChanges(targets)
  if (earlier.length === 0 && !holdsRequests() && !hasDeliverableRowAhead(targets)) return 'send'

  change.waitingFor = targets
  await waitForRequestHold()
  const deadline = Date.now() + TURN_WAIT_MS
  if (earlier.length > 0 && !(await endsBefore(deadline, earlier))) return 'queue'
  return waitForRowsAhead(targets, deadline)
}

interface ChangeOwner {
  ownsSession: () => boolean
  assertCurrent: () => void
}

function captureOwner(isCurrent: (() => boolean) | undefined): ChangeOwner {
  const accountId = currentAccountId()
  const ownsSession = () => accountId !== null && currentAccountId() === accountId
  return {
    ownsSession,
    assertCurrent: () => {
      if (isCurrent?.() === false || (accountId !== null && !ownsSession())) throw new Error('Mutation owner changed')
    },
  }
}

function isSaved(change: HeldChange): boolean {
  return change.saved !== null
}

function toFailedAttempt(mutation: QueuedMutation, error: unknown): QueuedMutation {
  return {
    ...mutation,
    retries: mutation.type === 'skipHabit' ? mutation.retries + 1 : mutation.retries,
    status: 'failed',
    lastError: getErrorMessage(error),
  }
}

type Delivery<TOnlineResult> =
  | { status: 'sent'; result: TOnlineResult }
  | { status: 'queue'; mutation: QueuedMutation }

async function sendInTurn<TOnlineResult>(
  mutation: QueuedMutation,
  change: HeldChange,
  owner: ChangeOwner,
  { execute, manualRetry }: { execute: (mutation: QueuedMutation) => Promise<TOnlineResult>; manualRetry: boolean },
): Promise<Delivery<TOnlineResult>> {
  const replayBlocked = isAutomaticReplayBlocked(mutation.type)
  try {
    const turn = await waitForTurn(mutation, change)
    if (isSaved(change)) return { status: 'queue', mutation }
    owner.assertCurrent()
    if (turn === 'queue' && !replayBlocked) return { status: 'queue', mutation }

    releaseHeldChange(change)
    setPendingIdempotencyKey(mutation.id)
    const result = await execute(mutation)
    if (mutation.type === 'setTimeZone') releaseAccountTimezoneDependencies(mutation.id)
    return { status: 'sent', result }
  } catch (error: unknown) {
    if (isSaved(change)) return { status: 'queue', mutation }
    if (manualRetry || replayBlocked || !isTransientNetworkError(error, mutation.endpoint)) throw error
    owner.assertCurrent()
    return { status: 'queue', mutation: toFailedAttempt(mutation, error) }
  } finally {
    setPendingIdempotencyKey(null)
  }
}

async function queueHeldChange(change: HeldChange, mutation: QueuedMutation): Promise<{ id: string; retained: boolean }> {
  releaseHeldChange(change)
  if (change.saved) return { id: await change.saved, retained: false }
  const firstWrite = findUnfinalizedFirstWrite(mutation)
  if (firstWrite) return { id: firstWrite.id, retained: true }
  return { id: await markQueuedMutation(mutation), retained: false }
}

export async function queueOrExecute<TOnlineResult, TQueuedResult>({
  mutation,
  execute,
  queuedResult,
  queuedResultFactory,
  isCurrent,
  manualRetry = false,
}: {
  mutation: QueuedMutation
  execute: (resolvedMutation: QueuedMutation) => Promise<TOnlineResult>
  queuedResult?: TQueuedResult
  queuedResultFactory?: (mutationId: string, retained: boolean) => TQueuedResult
  isCurrent?: () => boolean
  manualRetry?: boolean
}): Promise<TOnlineResult | TQueuedResult> {
  const owner = captureOwner(isCurrent)
  const replayBlocked = isAutomaticReplayBlocked(mutation.type)
  const change = holdChange(() => owner.ownsSession() && !replayBlocked ? markQueuedMutation(mutation) : null)
  const queueChange = async (queued: QueuedMutation): Promise<TQueuedResult> => {
    const { id, retained } = await queueHeldChange(change, queued)
    return queuedResultFactory?.(id, retained) ?? queuedResult as TQueuedResult
  }

  try {
    const [resolvedMutation, online] = await Promise.all([
      resolveMutationReferences(mutation),
      getCurrentConnectivity(),
    ])
    if (isSaved(change)) return await queueChange(resolvedMutation)
    owner.assertCurrent()
    const canGoOut = online && !hasPendingOfflineDependencies(resolvedMutation)
    if (!canGoOut && replayBlocked) throw new OfflineMutationPreflightError()
    if (!canGoOut || findUnfinalizedFirstWrite(resolvedMutation)) return await queueChange(resolvedMutation)

    const delivery = await sendInTurn(resolvedMutation, change, owner, { execute, manualRetry })
    return delivery.status === 'sent' ? delivery.result : await queueChange(delivery.mutation)
  } finally {
    change.end()
  }
}

function extractCreatedEntityId(response: unknown): string | null {
  if (!response || typeof response !== 'object') return null

  if ('id' in response && typeof response.id === 'string') {
    return response.id
  }

  return null
}

function serializeMutationPayload(payload: unknown): string | undefined {
  return payload === undefined || payload === null ? undefined : JSON.stringify(payload)
}

async function reportBulkReplaySuccess(
  mutation: PersistedQueuedMutation,
  response: unknown,
  accountId: string | null,
): Promise<void> {
  if (mutation.type !== 'bulkLogHabits' && mutation.type !== 'bulkSkipHabits') return
  const itemSchema = mutation.type === 'bulkLogHabits'
    ? bulkLogItemRequestSchema
    : bulkSkipItemRequestSchema
  const payload = z.object({ items: z.array(itemSchema) }).parse(mutation.payload)
  const results = mutation.type === 'bulkLogHabits'
    ? bulkLogResultSchema.parse(response).results
    : bulkSkipResultSchema.parse(response).results
  const items = results.flatMap((result) => {
    const item = payload.items[result.index]
    return result.status === 'Success' && item?.habitId === result.habitId ? [item] : []
  })
  const continuation = mutation.parentPromptContinuation
  if (continuation?.length && items.length === payload.items.length && accountId === getAccountId()) {
    const mode = continuation[0]!.mode
    const nextModeIndex = continuation.findIndex((item) => item.mode !== mode)
    const batchEnd = nextModeIndex < 0 ? continuation.length : nextModeIndex
    const nextBatch = continuation.slice(0, batchEnd)
    const nextMutation = buildQueuedMutation({
      type: mode === 'log' ? 'bulkLogHabits' : 'bulkSkipHabits',
      scope: 'habits', method: 'POST',
      endpoint: mode === 'log' ? API.habits.bulkLog : API.habits.bulkSkip,
      payload: { items: nextBatch.map(({ habitId, date }) => ({ habitId, date })) },
      parentPromptContinuation: continuation.slice(batchEnd),
    })
    enqueue({ ...nextMutation, id: `${mutation.id}:parent-continuation` })
  }
  if (items.length > 0) {
    await notifyBulkReplaySuccess({ mutationId: mutation.id, type: mutation.type, items }, accountId)
  }
}

function addTouchedScope(
  touchedScopes: Set<MutationScope>,
  mutation: PersistedQueuedMutation,
): void {
  const scope = mutation.scope ?? getMutationScope(mutation.type)
  if (scope) touchedScopes.add(scope)
}

async function clearCreatedOfflineEntity(
  mutation: PersistedQueuedMutation,
  response: unknown,
): Promise<void> {
  if (!mutation.entityType || !mutation.clientEntityId) return

  const serverId = extractCreatedEntityId(response)
  if (serverId && serverId !== mutation.clientEntityId) {
    await resolveOfflineEntity(mutation.entityType, mutation.clientEntityId, serverId)
    replaceEntityReferences(mutation.clientEntityId, serverId)
    return
  }

  await clearOfflineEntity(mutation.entityType, mutation.clientEntityId)
}

async function clearDeletedOfflineEntity(mutation: PersistedQueuedMutation): Promise<void> {
  if (!mutation.entityType || !mutation.targetEntityId || !mutation.type.startsWith('delete')) {
    return
  }

  await clearOfflineEntity(mutation.entityType, mutation.targetEntityId)
}

function getSuccessfulProfilePatch(mutation: PersistedQueuedMutation): Partial<Profile> | null {
  switch (mutation.type) {
    case 'setName': return setNameRequestSchema.parse(mutation.payload)
    case 'setLanguage': return setLanguageRequestSchema.parse(mutation.payload)
    case 'setWeekStartDay': return setWeekStartDayRequestSchema.parse(mutation.payload)
    case 'setClockFormat': return setClockFormatRequestSchema.parse(mutation.payload)
    case 'setThemePreference': return setThemePreferenceRequestSchema.parse(mutation.payload)
    case 'setTimeZone': return updateTimezoneRequestSchema.parse(mutation.payload)
    case 'setAiSummary': return { aiSummaryEnabled: setAiSummaryRequestSchema.parse(mutation.payload).enabled }
    case 'setMascotMotion': return { mascotMotionEnabled: setMascotMotionRequestSchema.parse(mutation.payload).enabled }
    case 'setProactiveAstra': return { proactiveAstraEnabled: setProactiveAstraRequestSchema.parse(mutation.payload).enabled }
    case 'setMarketingConsent': return { marketingEmailConsent: setMarketingEmailConsentRequestSchema.parse(mutation.payload).enabled }
    default: return null
  }
}

function applySuccessfulProfileMutation(mutation: PersistedQueuedMutation): void {
  const patch = getSuccessfulProfilePatch(mutation)
  if (!patch) return
  queryClient.setQueryData<Profile>(profileKeys.detail(), (profile) =>
    profile ? { ...profile, ...patch } : profile,
  )
}

async function applyBulkDeleteResults(response: unknown): Promise<void> {
  const deleted = bulkDeleteResponseSchema.safeParse(response)
  for (const item of deleted.success ? deleted.data.results : []) {
    if (item.status === 'Success') await removeDeletedHabitQueries(queryClient, item.habitId)
  }
}

function applyBulkRestoreResults(response: unknown): void {
  const restored = bulkRestoreResponseSchema.safeParse(response)
  for (const item of restored.success ? restored.data.results : []) {
    if (item.status === 'Success') restoreDeletedHabitQueries(queryClient, item.habitId)
  }
}

async function applyBulkHabitResults(mutation: PersistedQueuedMutation, response: unknown): Promise<void> {
  if (mutation.type === 'bulkDeleteHabits') await applyBulkDeleteResults(response)
  else if (mutation.type === 'bulkRestoreHabits') applyBulkRestoreResults(response)
}

async function applySingleHabitDeleteOrRestore(mutation: PersistedQueuedMutation): Promise<void> {
  if (!mutation.targetEntityId) return
  if (mutation.type === 'deleteHabit' && mutation.method === 'DELETE') {
    await removeDeletedHabitQueries(queryClient, mutation.targetEntityId)
  } else if (mutation.type === 'restoreHabit') {
    restoreDeletedHabitQueries(queryClient, mutation.targetEntityId)
  }
}

async function finalizeSuccessfulFlush(
  mutation: PersistedQueuedMutation,
  response: unknown,
  touchedScopes: Set<MutationScope>,
): Promise<void> {
  await applyBulkHabitResults(mutation, response)
  await applySingleHabitDeleteOrRestore(mutation)
  addTouchedScope(touchedScopes, mutation)
  applySuccessfulProfileMutation(mutation)
  if (mutation.type === 'setTimeZone') {
    releaseAccountTimezoneDependencies(mutation.id)
    await queryClient.cancelQueries({ queryKey: calendarKeys.all })
    await queryClient.invalidateQueries({ queryKey: calendarKeys.all })
  }
  await clearCreatedOfflineEntity(mutation, response)
  await clearDeletedOfflineEntity(mutation)
  remove(mutation.id)
}

async function markMutationSyncing(mutation: PersistedQueuedMutation): Promise<void> {
  update(mutation.id, { status: 'syncing', lastError: null })

  if (mutation.entityType && mutation.clientEntityId) {
    await setOfflineEntityStatus(mutation.entityType, mutation.clientEntityId, 'syncing')
  }
}

type FlushStopReason = 'network' | 'auth' | null

async function handleFlushFailure(
  mutation: PersistedQueuedMutation,
  error: unknown,
  touchedScopes: Set<MutationScope>,
): Promise<{
  incrementFailed: boolean
  stopReason: FlushStopReason
  dropped: DroppedMutation | null
}> {
  const lastError = getErrorMessage(error)
  if (shouldStopFlushing(error)) {
    update(mutation.id, { status: 'failed', lastError })
    if (mutation.entityType && mutation.clientEntityId) {
      await setOfflineEntityStatus(mutation.entityType, mutation.clientEntityId, 'failed', lastError)
    }
    return { incrementFailed: true, stopReason: 'auth', dropped: null }
  }
  const transientNetworkFailure = isTransientNetworkError(error, mutation.endpoint)
  const nextRetries = isAuthRefreshNetworkError(error) ? mutation.retries : mutation.retries + 1
  const dropMutation = shouldDropMutation(error, nextRetries, mutation.maxRetries)
  let dropped: DroppedMutation | null = null

  if (dropMutation) {
    remove(mutation.id)
    addTouchedScope(touchedScopes, mutation)

    if (mutation.entityType && mutation.clientEntityId) {
      await clearOfflineEntity(mutation.entityType, mutation.clientEntityId)
    }

    dropped = describeDroppedMutation(mutation, lastError)
  } else {
    update(mutation.id, {
      retries: nextRetries,
      status: 'failed',
      lastError,
    })

    if (mutation.entityType && mutation.clientEntityId) {
      await setOfflineEntityStatus(
        mutation.entityType,
        mutation.clientEntityId,
        'failed',
        lastError,
      )
    }
  }

  return {
    incrementFailed: !transientNetworkFailure || dropped !== null,
    stopReason: transientNetworkFailure ? 'network' : null,
    dropped,
  }
}

async function dropQueuedMutation(
  mutation: PersistedQueuedMutation,
  lastError: string,
  touchedScopes: Set<MutationScope>,
): Promise<DroppedMutation> {
  remove(mutation.id)
  addTouchedScope(touchedScopes, mutation)

  if (mutation.entityType && mutation.clientEntityId) {
    await clearOfflineEntity(mutation.entityType, mutation.clientEntityId)
  }

  return describeDroppedMutation(mutation, lastError)
}

function invalidateScopeKey(queryKey: readonly unknown[]): Promise<void> {
  if (queryKey !== habitKeys.all && queryKey !== HABIT_LISTS_KEY) return queryClient.invalidateQueries({ queryKey })
  const refetch = refetchHabitLists(queryClient, queryKey === habitKeys.all ? { queryKey: habitKeys.all } : {})
  return countHabitListWrites(queryClient) === 0 ? refetch : Promise.resolve()
}

async function invalidateTouchedScopes(scopes: Set<MutationScope>): Promise<void> {
  if (scopes.has('profile')) {
    await queryClient.invalidateQueries({ queryKey: profileKeys.all })
    await queryClient.invalidateQueries({ queryKey: gamificationKeys.all, refetchType: 'none' })
  }

  const invalidations: Promise<void>[] = []
  for (const scope of scopes) {
    if (scope === 'profile') continue
    for (const queryKey of SCOPE_QUERY_KEYS[scope]) invalidations.push(invalidateScopeKey(queryKey))
  }
  await Promise.all(invalidations)
}

type FlushStepResult = {
  failedDelta: number
  stopReason: FlushStopReason
  succeededDelta: number
  dropped: DroppedMutation | null
}

function getExpiredOrphanDependencies(
  mutation: PersistedQueuedMutation,
  dependencies: string[],
): string[] {
  if (Date.now() - mutation.timestamp < DEPENDENCY_MAX_AGE_MS) return []
  const producers = getAll().filter((queued) => queued.id !== mutation.id && queued.clientEntityId)
  return dependencies.filter(
    (id) => !id.startsWith(`${ACCOUNT_TIMEZONE_DEPENDENCY}:`) && !producers.some((producer) => producer.clientEntityId === id),
  )
}

function removeOrphanReorderPositions(
  mutation: PersistedQueuedMutation,
  orphans: string[],
): PersistedQueuedMutation {
  if (mutation.type !== 'reorderHabits' || !orphans.every((id) => id.startsWith('offline-habit-'))) {
    return mutation
  }
  const parsed = reorderHabitsRequestSchema.safeParse(mutation.payload)
  if (!parsed.success) return mutation
  const positions = parsed.data.positions.filter((position) => !orphans.includes(position.habitId))
  if (positions.length === 0 || positions.length === parsed.data.positions.length) return mutation

  const updated = { ...mutation, payload: { positions } }
  update(mutation.id, { payload: updated.payload })
  captureError(new Error(`Offline mutation reorderHabits: pruned orphan positions (${parsed.data.positions.length - positions.length})`))
  return updated
}

async function prepareQueuedMutationFlush(
  currentMutation: PersistedQueuedMutation,
  pendingDependencies: string[],
  touchedScopes: Set<MutationScope>,
): Promise<
  | { mutation: PersistedQueuedMutation; step?: never }
  | { step: FlushStepResult; mutation?: never }
> {
  let mutation = currentMutation
  let dependencies = pendingDependencies

  if (dependencies.length > 0) {
    const orphans = getExpiredOrphanDependencies(mutation, dependencies)
    if (orphans.length > 0) {
      mutation = removeOrphanReorderPositions(mutation, orphans)
      dependencies = getPendingOfflineDependencies(mutation)
      if (orphans.some((id) => dependencies.includes(id))) {
        const dropped = await dropQueuedMutation(
          mutation,
          mutation.type === 'reorderHabits'
            ? 'No resolvable habit positions remain in reorder'
            : 'Unresolved dependency after 24 hours',
          touchedScopes,
        )
        return { step: { failedDelta: 1, stopReason: null, succeededDelta: 0, dropped } }
      }
    }
    if (dependencies.length > 0) {
      update(mutation.id, { status: 'pending', lastError: null })
      return { step: { failedDelta: 0, stopReason: null, succeededDelta: 0, dropped: null } }
    }
  }
  return { mutation }
}

async function refuseQueuedCascadeDelete(
  mutation: PersistedQueuedMutation,
  touchedScopes: Set<MutationScope>,
): Promise<DroppedMutation | null> {
  const habit = await apiClient(mutation.endpoint, { method: 'GET' }, habitDetailSchema)
  if (habit.children.length === 0) return null

  await clearDeletedOfflineEntity(mutation)
  const dropped = await dropQueuedMutation(
    mutation,
    'Deferred childless deletion refused because the habit has sub-habits',
    touchedScopes,
  )
  return { ...dropped, itemName: habit.title }
}

async function planDeferredBulkDelete(
  mutation: PersistedQueuedMutation,
): Promise<{ habitIds: string[]; refused: DroppedMutation[]; goneIds: string[] }> {
  const { habitIds } = z.object({ habitIds: z.array(z.string()) }).parse(mutation.payload)
  const keep: string[] = []
  const refused: DroppedMutation[] = []
  const goneIds: string[] = []
  for (const habitId of habitIds) {
    try {
      const habit = await apiClient(API.habits.get(habitId), { method: 'GET' }, habitDetailSchema)
      if (habit.children.length === 0) {
        keep.push(habitId)
        continue
      }
      refused.push({
        ...describeDroppedMutation(
          { ...mutation, id: bulkDeleteRefusalId(mutation.id, habitId), type: 'deleteHabit', endpoint: API.habits.delete(habitId), targetEntityId: habitId, payload: { queuedAsChildless: true } },
          'Deferred childless deletion refused because the habit has sub-habits',
        ),
        itemName: habit.title,
      })
    } catch (error) {
      if (!(error instanceof ApiClientError && error.status === 404 && error.code === 'HABIT_NOT_FOUND')) throw error
      goneIds.push(habitId)
    }
  }
  return { habitIds: keep, refused, goneIds }
}

async function deliverDeferredBulkDelete(
  mutation: PersistedQueuedMutation,
  touchedScopes: Set<MutationScope>,
): Promise<FlushStepResult> {
  const plan = await planDeferredBulkDelete(mutation)
  for (const refusal of plan.refused.slice(1)) notifyDroppedMutation(refusal)
  const dropped = plan.refused[0] ?? null
  const failedDelta = dropped ? 1 : 0
  for (const habitId of plan.goneIds) await removeDeletedHabitQueries(queryClient, habitId)
  if (plan.habitIds.length === 0) {
    remove(mutation.id)
    addTouchedScope(touchedScopes, mutation)
    return { failedDelta, stopReason: null, succeededDelta: dropped ? 0 : 1, dropped }
  }
  const response = await apiClient<unknown>(
    mutation.endpoint,
    { method: 'DELETE', body: JSON.stringify({ habitIds: plan.habitIds }), idempotencyKey: mutation.id },
    getMutationResponseSchema(mutation.type),
  )
  await finalizeSuccessfulFlush(mutation, response, touchedScopes)
  return { failedDelta, stopReason: null, succeededDelta: 1, dropped }
}

async function deliverQueuedMutation(
  mutation: PersistedQueuedMutation,
  touchedScopes: Set<MutationScope>,
  accountId: string | null,
): Promise<FlushStepResult> {
  validateResolvedHabitReferences(mutation.type, mutation.payload)
  if (wasBulkHabitDeleteQueuedAsChildless(mutation)) return deliverDeferredBulkDelete(mutation, touchedScopes)
  if (wasHabitDeleteQueuedAsChildless(mutation)) {
    const dropped = await refuseQueuedCascadeDelete(mutation, touchedScopes)
    if (dropped) return { failedDelta: 1, stopReason: null, succeededDelta: 0, dropped }
  }
  const response = mutation.type === 'undoSkipHabit' ? await executeSkipUndo(mutation) : await apiClient<unknown>(
    mutation.endpoint,
    {
      method: mutation.method,
      body: wasHabitDeleteQueuedAsChildless(mutation) ? undefined : serializeMutationPayload(mutation.payload),
      idempotencyKey: mutation.id,
    },
    getMutationResponseSchema(mutation.type),
  )

  await reportBulkReplaySuccess(mutation, response, accountId)
  if (accountId === getAccountId() && (mutation.type === 'bulkLogHabits' || mutation.type === 'bulkSkipHabits')) {
    getBulkCompletionReplay(queryClient, getAccountGeneration(), mutation.type === 'bulkLogHabits' ? 'log' : 'skip').resolve(mutation.id)
  }
  await finalizeSuccessfulFlush(mutation, response, touchedScopes)
  return { failedDelta: 0, stopReason: null, succeededDelta: 1, dropped: null }
}

async function processQueuedMutationFlush(
  originalMutation: PersistedQueuedMutation,
  touchedScopes: Set<MutationScope>,
): Promise<FlushStepResult> {
  const currentMutation = getById(originalMutation.id)
  if (!currentMutation) {
    return { failedDelta: 0, stopReason: null, succeededDelta: 0, dropped: null }
  }

  if (currentMutation.type === 'setColorScheme') {
    remove(currentMutation.id)
    return { failedDelta: 0, stopReason: null, succeededDelta: 0, dropped: null }
  }

  if (isAutomaticReplayBlocked(currentMutation.type)) {
    const dropped = await dropQueuedMutation(
      currentMutation,
      'Automatic replay is blocked for this mutation while offline',
      touchedScopes,
    )
    return { failedDelta: 1, stopReason: null, succeededDelta: 0, dropped }
  }
  const accountId = getAccountId()

  let mutation = await resolveMutationReferences(currentMutation)
  const dependencies = getPendingOfflineDependencies(mutation)
  if (dependencies.length > 0) {
    const prepared = await prepareQueuedMutationFlush(mutation, dependencies, touchedScopes)
    if (prepared.step) return prepared.step
    mutation = prepared.mutation
  }

  if (!getById(mutation.id)) {
    return { failedDelta: 0, stopReason: null, succeededDelta: 0, dropped: null }
  }

  await markMutationSyncing(mutation)

  try {
    return await deliverQueuedMutation(mutation, touchedScopes, accountId)
  } catch (error: unknown) {
    if (
      mutation.type === 'deleteHabit' && mutation.method === 'DELETE' &&
      error instanceof ApiClientError && error.status === 404 && error.code === 'HABIT_NOT_FOUND'
    ) {
      await finalizeSuccessfulFlush(mutation, undefined, touchedScopes)
      return { failedDelta: 0, stopReason: null, succeededDelta: 1, dropped: null }
    }
    const failure = await handleFlushFailure(mutation, error, touchedScopes)
    return {
      failedDelta: failure.incrementFailed ? 1 : 0,
      stopReason: failure.stopReason,
      succeededDelta: 0,
      dropped: failure.dropped,
    }
  }
}

type FlushOutcome = {
  succeeded: number
  failed: number
  remaining: number
  stopReason: FlushStopReason
  droppedMutations: DroppedMutation[]
}

type FlushTotals = { succeeded: number; failed: number; stopReason: FlushStopReason; dropped: DroppedMutation[]; notified: number }

function emptyTotals(): FlushTotals {
  return { succeeded: 0, failed: 0, stopReason: null, dropped: [], notified: 0 }
}

function addStep(totals: FlushTotals, step: FlushStepResult): void {
  totals.succeeded += step.succeededDelta
  totals.failed += step.failedDelta
  if (step.dropped) totals.dropped.push(step.dropped)
  totals.stopReason ??= step.stopReason
}

function notifyNewDrops(totals: FlushTotals): void {
  for (const dropped of totals.dropped.slice(totals.notified)) notifyDroppedMutation(dropped)
  totals.notified = totals.dropped.length
}

const unavailableJoinKinds = new Set<JoinKind>()

async function takeJoinableRun(
  pending: PersistedQueuedMutation[],
  start: number,
): Promise<{ segments: JoinEntry[][]; consumed: number } | null> {
  const live = new Map(getAll().map((mutation) => [mutation.id, mutation]))
  const entries: JoinEntry[] = []
  let index = start
  for (; index < pending.length; index += 1) {
    const current = live.get(pending[index]!.id)
    if (!current) continue
    if (!isJoinableType(current.type)) break
    const resolved = await resolveMutationReferences(current)
    const entry = getPendingOfflineDependencies(resolved).length === 0 ? joinEntryOf(resolved, unavailableJoinKinds) : null
    if (!entry || (entries.length > 0 && entry.kind !== entries[0]!.kind)) break
    entries.push(entry)
  }
  return entries.length < 2 ? null : { segments: segmentJoinRun(entries), consumed: index - start }
}

async function replayAsSingles(
  members: PersistedQueuedMutation[],
  touchedScopes: Set<MutationScope>,
): Promise<FlushTotals> {
  const totals = emptyTotals()
  for (const member of members) {
    addStep(totals, await processQueuedMutationFlush(member, touchedScopes))
    if (totals.stopReason) break
  }
  return totals
}

async function failJoinedRequest(
  kind: JoinKind,
  members: PersistedQueuedMutation[],
  error: unknown,
  touchedScopes: Set<MutationScope>,
): Promise<FlushTotals> {
  const refusedStatus = refusedJoinedRequest(error)
  if (refusedStatus !== null) {
    if (refusedStatus === 404 || refusedStatus === 405) unavailableJoinKinds.add(kind)
    updateMany(members.map((member) => member.id), { status: 'pending', joinKey: undefined })
    return replayAsSingles(members, touchedScopes)
  }
  const totals = emptyTotals()
  for (const member of members) {
    const failure = await handleFlushFailure({ ...member, endpoint: JOIN_SPECS[kind].endpoint }, error, touchedScopes)
    addStep(totals, {
      failedDelta: failure.incrementFailed ? 1 : 0, stopReason: failure.stopReason, succeededDelta: 0, dropped: failure.dropped,
    })
  }
  return totals
}

async function processJoinedRequest(
  segment: JoinEntry[],
  touchedScopes: Set<MutationScope>,
): Promise<FlushTotals> {
  const kind = segment[0]!.kind
  const spec = JOIN_SPECS[kind]
  const members = segment.map((entry) => entry.mutation)
  const joinKey = deriveJoinKey(kind, members.map((member) => member.id))
  updateMany(members.map((member) => member.id), { status: 'syncing', lastError: null, joinKey })

  let response: JoinedResult | undefined
  try {
    response = await apiClient(spec.endpoint, {
      method: spec.method,
      body: buildJoinedBody(kind, segment.map((entry) => entry.item)),
      idempotencyKey: joinKey,
    }, joinedResultSchema)
  } catch (error: unknown) {
    return failJoinedRequest(kind, members, error, touchedScopes)
  }

  const totals = emptyTotals()
  const unanswered: PersistedQueuedMutation[] = []
  for (const [index, entry] of segment.entries()) {
    const result = findJoinedResult(response, index, entry.item)
    if (!result) {
      unanswered.push(entry.mutation)
    } else if (result.status === 'Success' || spec.failureIsSuccess(result)) {
      await finalizeSuccessfulFlush(entry.mutation, undefined, touchedScopes)
      totals.succeeded += 1
    } else {
      const failure = await handleFlushFailure(entry.mutation, joinedItemError(result), touchedScopes)
      addStep(totals, {
        failedDelta: failure.incrementFailed ? 1 : 0, stopReason: failure.stopReason, succeededDelta: 0, dropped: failure.dropped,
      })
    }
  }
  if (unanswered.length > 0) {
    updateMany(unanswered.map((member) => member.id), { status: 'pending', joinKey: undefined })
    const rest = await replayAsSingles(unanswered, touchedScopes)
    totals.succeeded += rest.succeeded
    totals.failed += rest.failed
    totals.dropped.push(...rest.dropped)
    totals.stopReason ??= rest.stopReason
  }
  return totals
}

async function flushPendingFrom(
  pending: PersistedQueuedMutation[],
  index: number,
  totals: FlushTotals,
  touchedScopes: Set<MutationScope>,
): Promise<number> {
  const run = isJoinableType(pending[index]!.type) ? await takeJoinableRun(pending, index) : null
  if (!run) {
    addStep(totals, await processQueuedMutationFlush(pending[index]!, touchedScopes))
    notifyNewDrops(totals)
    return index + 1
  }
  for (const segment of run.segments) {
    if (segment.length < 2) {
      addStep(totals, await processQueuedMutationFlush(segment[0]!.mutation, touchedScopes))
    } else {
      const joined = await processJoinedRequest(segment, touchedScopes)
      totals.succeeded += joined.succeeded
      totals.failed += joined.failed
      totals.dropped.push(...joined.dropped)
      totals.stopReason ??= joined.stopReason
    }
    notifyNewDrops(totals)
    if (totals.stopReason) break
  }
  return index + run.consumed
}

async function runQueueFlush(): Promise<FlushOutcome> {
  const totals = emptyTotals()
  const touchedScopes = new Set<MutationScope>()
  const mutations = getAll()
  const pending = [...mutations]
  for (const mutation of mutations) {
    const dependencyIndex = pending.reduce((latest, entry, index) =>
      entry.type === 'setTimeZone' && mutation.dependsOn?.includes(accountTimezoneDependency(entry.id))
        ? Math.max(latest, index) : latest, -1)
    const currentIndex = pending.indexOf(mutation)
    if (dependencyIndex <= currentIndex) continue
    pending.splice(currentIndex, 1)
    pending.splice(dependencyIndex, 0, mutation)
  }

  let index = 0
  while (index < pending.length && !totals.stopReason) {
    index = await flushPendingFrom(pending, index, totals, touchedScopes)
  }
  const droppedMutations = totals.dropped

  await invalidateTouchedScopes(touchedScopes)
  await persistQueryCache()

  return { succeeded: totals.succeeded, failed: totals.failed, remaining: count(), stopReason: totals.stopReason, droppedMutations }
}

export async function flushQueuedMutations(): Promise<OfflineFlushResult> {
  if (replayControlState.status === 'flushing') {
    return {
      succeeded: 0,
      failed: 0,
      remaining: count(),
      droppedMutations: [],
      replayState: 'flushing',
    }
  }

  if (replayControlState.status === 'waiting-on-backoff') {
    clearTimeout(replayControlState.timer)
  }
  const backoffAttempt = getBackoffAttempt()
  setReplayControlState({ status: 'flushing', backoffAttempt, cancelled: false })
  let outcome: FlushOutcome
  try {
    if (!installedQueueRecovered) await recoverInstalledQueue()
    outcome = await runQueueFlush()
  } catch (error: unknown) {
    if (wasFlushCancelled()) {
      setReplayControlState({ status: 'idle', backoffAttempt: 0 })
    } else if (count() > 0) {
      scheduleBackoffFlush()
    } else {
      setReplayControlState({ status: 'idle', backoffAttempt: 0 })
    }
    throw error
  }

  const drained = outcome.succeeded + outcome.droppedMutations.length
  if (wasFlushCancelled()) {
    setReplayControlState({ status: 'idle', backoffAttempt: 0 })
  } else if (outcome.stopReason === 'auth') {
    setReplayControlState({ status: 'stopped-for-auth' })
  } else if (outcome.remaining > 0 && (outcome.stopReason === 'network' || drained === 0)) {
    scheduleBackoffFlush()
  } else {
    setReplayControlState({ status: 'idle', backoffAttempt: 0 })
  }

  const result: OfflineFlushResult = {
    succeeded: outcome.succeeded,
    failed: outcome.failed,
    remaining: outcome.remaining,
    droppedMutations: outcome.droppedMutations,
    replayState: replayControlState.status,
  }
  notifyFlushResult(result)
  return result
}
