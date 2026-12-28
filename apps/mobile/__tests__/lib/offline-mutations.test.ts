import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { useBulkLogHabits } from '@/hooks/use-bulk-log-habits'
import { useBulkSkipHabits } from '@/hooks/use-bulk-skip-habits'
import { useParentPromptQueue } from '@/components/habits/use-parent-prompt-queue'
import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest'
import type {
  MutationType,
  PersistedQueuedMutation,
  QueuedMutation,
} from '@orbit/shared/types/sync'
import { logHabitResponseSchema } from '@orbit/shared/types/habit'
import { calendarKeys, habitKeys, profileKeys } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import { ApiClientError, createApiClientError } from '@orbit/shared/utils'
import { QueryClient, QueryObserver, QueryClientProvider } from '@tanstack/react-query'
import { FetchError } from '../../../../node_modules/expo/build/winter/fetch/FetchErrors.js'
import { CodedError } from '../../../../node_modules/expo-modules-core/build/errors/CodedError.js'

import {
  buildQueuedMutation,
  accountTimezoneDependency,
  canAutoFlush,
  cancelQueuedDeleteForUndo,
  cancelQueuedSkipForUndo,
  executeSkipUndo,
  cancelScheduledFlush,
  createQueuedAck,
  createTempEntityId,
  flushQueuedMutations,
  getReplayState,
  getMutationScope,
  isAutomaticReplayBlocked,
  isQueuedResult,
  OfflineMutationPreflightError,
  queueOrExecute,
  resumeOfflineReplay,
  runQueuedMutation,
  subscribeDroppedMutations,
  subscribeBulkReplaySuccesses,
  subscribeFlushResults,
  subscribeReplayState,
  withQueuedMarker,
} from '@/lib/offline-mutations'
import { captureError } from '@/lib/sentry'
import { useOfflineSyncStore } from '@/stores/offline-sync-store'
import { queuedHabitUpdateRequestSchema } from '@/lib/habit-update-request'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { consumePendingIdempotencyKey } from '@/lib/idempotency-key'

vi.mock('expo-crypto', async () => ({ randomUUID: (await import('node:crypto')).randomUUID }))
vi.mock('@/lib/orbit-widget', () => ({ syncWidgetData: async () => {} }))

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
const transientTransportFailures = [
  new TypeError('Network request failed'),
  new TypeError('x is not a function'),
  ...[
    'java.net.UnknownHostException: Unable to resolve host "example.invalid": No address associated with hostname',
    'java.net.SocketTimeoutException: timeout',
    'java.net.ConnectException: Failed to connect',
    'javax.net.ssl.SSLHandshakeException: Connection closed',
    'java.net.SocketException: Connection reset',
    'java.io.InterruptedIOException: timeout',
    'java.io.IOException: unexpected end of stream',
    'okhttp3.internal.http2.StreamResetException: stream was reset: REFUSED_STREAM',
  ].map((message) => FetchError.createFromError(new CodedError('ERR_UNEXPECTED', message))),
  ...[
    'Request: NETWORK REQUEST FAILED',
    'A network error occurred',
    'Request: FAILED TO FETCH',
    'Request: FETCH FAILED',
    'Request: LOAD FAILED',
    'The request TIMED OUT',
  ].map((message) => new Error(message)),
]
vi.setSystemTime(PINNED_TEST_TIME)
beforeEach(() => vi.setSystemTime(PINNED_TEST_TIME))
afterEach(() => vi.useRealTimers())

const mocks = vi.hoisted(() => {
  const queued: PersistedQueuedMutation[] = []
  const resolvedIds = new Map<string, string>()
  let online = false
  let accountId = 'test-account'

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

  const enqueue = vi.fn((mutation: QueuedMutation) => {
    queued.push(mutation)
    return mutation.id
  })

  const getAll = vi.fn(() => [...queued])
  const getById = vi.fn((id: string) => queued.find((mutation) => mutation.id === id) ?? null)
  const findUnfinalizedFirstWrite = vi.fn((mutation: QueuedMutation) =>
    mutation.type === 'logHabit' && mutation.dedupeKey
      ? queued.find((queuedMutation) =>
          queuedMutation.type === mutation.type &&
          queuedMutation.dedupeKey === mutation.dedupeKey,
        ) ?? null
      : null,
  )
  const count = vi.fn(() => queued.length)

  const remove = vi.fn((id: string) => {
    const index = queued.findIndex((mutation) => mutation.id === id)
    if (index >= 0) queued.splice(index, 1)
  })

  const update = vi.fn((id: string, patch: Partial<PersistedQueuedMutation>) => {
    const mutation = queued.find((entry) => entry.id === id)
    if (!mutation) return
    Object.assign(mutation, patch)
  })

  const replaceEntityReferences = vi.fn((oldId: string, newId: string) => {
    for (const mutation of queued) {
      mutation.endpoint = mutation.endpoint.includes(oldId)
        ? mutation.endpoint.split(oldId).join(newId)
        : mutation.endpoint
      mutation.payload = replaceIdInValue(mutation.payload, oldId, newId)
      mutation.targetEntityId =
        mutation.targetEntityId === oldId ? newId : mutation.targetEntityId
      mutation.clientEntityId =
        mutation.clientEntityId === oldId ? newId : mutation.clientEntityId
      mutation.dependsOn = mutation.dependsOn?.map((id) => (id === oldId ? newId : id)) ?? []
    }
  })

  const upsertOfflineEntity = vi.fn(() => Promise.resolve())
  const setOfflineEntityStatus = vi.fn(() => Promise.resolve())
  const clearOfflineEntity = vi.fn(() => Promise.resolve())
  const markOfflineTombstone = vi.fn(() => Promise.resolve())
  const resolveOfflineEntity = vi.fn((_entityType: string, oldId: string, newId: string) => {
    resolvedIds.set(oldId, newId)
    return Promise.resolve()
  })
  const getResolvedEntityId = vi.fn((_entityType: string, id: string) =>
    Promise.resolve(resolvedIds.get(id) ?? id),
  )

  const persistQueryCache = vi.fn(() => Promise.resolve())
  const cancelQueries = vi.fn(() => Promise.resolve())
  const invalidateQueries = vi.fn((_filters?: { queryKey?: readonly unknown[]; refetchType?: 'none' }) => Promise.resolve())
  const setQueryData = vi.fn()

  const apiClient = vi.fn((endpoint: string, _options?: { idempotencyKey?: string }): Promise<unknown> => {
    if (endpoint === '/api/habits') {
      return Promise.resolve({ id: 'habit-1' })
    }

    return Promise.resolve(null)
  })

  const getCurrentConnectivity = vi.fn(() => Promise.resolve(online))
  const captureError = vi.fn()

  return {
    queued,
    resolvedIds,
    setOnline(value: boolean) {
      online = value
    },
    setAccountId(value: string) {
      accountId = value
    },
    getAccountId: () => accountId,
    enqueue,
    getAll,
    getById,
    findUnfinalizedFirstWrite,
    count,
    remove,
    update,
    replaceEntityReferences,
    upsertOfflineEntity,
    setOfflineEntityStatus,
    clearOfflineEntity,
    markOfflineTombstone,
    resolveOfflineEntity,
    getResolvedEntityId,
    persistQueryCache,
    cancelQueries,
    invalidateQueries,
    setQueryData,
    apiClient,
    getCurrentConnectivity,
    captureError,
  }
})

vi.mock('@/lib/api-client', () => ({
  apiClient: mocks.apiClient,
}))

vi.mock('@/lib/account-scope', () => ({ getAccountId: mocks.getAccountId }))

vi.mock('@/lib/offline-queue', () => ({
  ACCOUNT_TIMEZONE_DEPENDENCY: 'offline-account-timezone',
  accountTimezoneDependency: (timezoneMutationId: string) => `offline-account-timezone:${timezoneMutationId}`,
  enqueue: mocks.enqueue,
  enqueueWithCompaction: (mutation: Parameters<typeof mocks.enqueue>[0]) => ({
    id: mocks.enqueue(mutation), compactedCreate: null,
  }),
  getAll: mocks.getAll,
  getById: mocks.getById,
  findUnfinalizedFirstWrite: mocks.findUnfinalizedFirstWrite,
  count: mocks.count,
  queueCounts: (all: number = mocks.count()) => ({ all, notice: all, sending: 0, replayable: all }),
  storeBeforeSend: () => {},
  endTapSend: () => {},
  isTapSending: () => false,
  tapSendEnd: () => null,
  remove: mocks.remove,
  update: mocks.update,
  replaceEntityReferences: mocks.replaceEntityReferences,
  subscribeQueueClear: () => () => {},
}))

vi.mock('@/lib/offline-state', () => ({
  upsertOfflineEntity: mocks.upsertOfflineEntity,
  setOfflineEntityStatus: mocks.setOfflineEntityStatus,
  clearOfflineEntity: mocks.clearOfflineEntity,
  markOfflineTombstone: mocks.markOfflineTombstone,
  resolveOfflineEntity: mocks.resolveOfflineEntity,
  getResolvedEntityId: mocks.getResolvedEntityId,
}))

vi.mock('@/lib/offline-runtime', () => ({
  getCurrentConnectivity: mocks.getCurrentConnectivity,
}))

vi.mock('@/lib/query-client', () => ({
  persistQueryCache: mocks.persistQueryCache,
  queryClient: {
    setQueryDefaults: vi.fn(),
    removeQueries: vi.fn(),
    getQueryData: vi.fn(),
    setQueriesData: vi.fn(),
    cancelQueries: mocks.cancelQueries,
    invalidateQueries: mocks.invalidateQueries,
    isMutating: vi.fn(() => 0),
    setQueryData: mocks.setQueryData,
    getQueriesData: vi.fn(() => []),
  },
}))

vi.mock('@/lib/sentry', () => ({
  captureError: mocks.captureError,
}))

const nativeSetImmediate = setImmediate

async function waitForCapturedError(maximumMacrotasks = 20): Promise<void> {
  for (let tick = 0; tick < maximumMacrotasks; tick += 1) {
    if (mocks.captureError.mock.calls.length > 0) return
    await new Promise<void>((resolve) => nativeSetImmediate(resolve))
    await vi.advanceTimersByTimeAsync(1)
  }
}

describe('offline mutations', () => {
  it('queues one atomic habit draft and resolves a separately created tag before replay', async () => {
    const tagId = '11111111-1111-4111-8111-111111111111'
    const payload = queuedHabitUpdateRequestSchema.parse({ title: 'Read', description: '', isBadHabit: false,
      tagIds: ['offline-tag-1'], goalIds: [], checklistItems: [{ text: 'Second', isChecked: false }, { text: 'First', isChecked: true }] })
    expect(mocks.queued).toHaveLength(0)
    const outcome = await performQueuedApiMutation({ type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit-1'), method: 'PUT', payload, entityType: 'habit', targetEntityId: 'habit-1' })
    expect(isQueuedResult(outcome)).toBe(true)
    expect(mocks.queued).toHaveLength(1)
    expect(mocks.queued[0]!.payload).toEqual(payload)
    expect(mocks.apiClient).not.toHaveBeenCalled()
    mocks.resolvedIds.set('offline-tag-1', tagId)
    mocks.setOnline(true)
    await flushQueuedMutations()
    expect(mocks.queued).toHaveLength(0)
    expect(mocks.apiClient).toHaveBeenCalledExactlyOnceWith(API.habits.update('habit-1'), expect.objectContaining({ method: 'PUT', body: JSON.stringify({ ...payload, tagIds: [tagId] }) }), undefined)
  })

  it('retains an unresolved parent without network submission, then resolves it with the same atomic update', async () => {
    const parentId = '22222222-2222-4222-8222-222222222222'
    const payload = queuedHabitUpdateRequestSchema.parse({ title: 'Read', isBadHabit: false, parentId: 'offline-habit-destination', clearParent: false })
    await performQueuedApiMutation({ type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit-1'), method: 'PUT', payload, entityType: 'habit', targetEntityId: 'habit-1', dependsOn: ['offline-habit-destination'] })
    mocks.setOnline(true)
    await flushQueuedMutations()
    expect(mocks.apiClient).not.toHaveBeenCalled()
    expect(mocks.queued).toHaveLength(1)
    mocks.resolvedIds.set('offline-habit-destination', parentId)
    await flushQueuedMutations()
    expect(mocks.apiClient).toHaveBeenCalledExactlyOnceWith(API.habits.update('habit-1'), expect.objectContaining({ method: 'PUT', body: JSON.stringify({ ...payload, parentId }) }), undefined)
    expect(mocks.queued).toHaveLength(0)
  })

  beforeEach(() => {
    mocks.queued.length = 0
    mocks.resolvedIds.clear()
    mocks.setOnline(false)
    mocks.setAccountId('test-account')

    mocks.enqueue.mockClear()
    mocks.getAll.mockClear()
    mocks.getById.mockClear()
    mocks.findUnfinalizedFirstWrite.mockClear()
    mocks.count.mockClear()
    mocks.remove.mockClear()
    mocks.update.mockClear()
    mocks.replaceEntityReferences.mockClear()
    mocks.upsertOfflineEntity.mockClear()
    mocks.setOfflineEntityStatus.mockClear()
    mocks.clearOfflineEntity.mockClear()
    mocks.markOfflineTombstone.mockClear()
    mocks.resolveOfflineEntity.mockClear()
    mocks.getResolvedEntityId.mockClear()
    mocks.persistQueryCache.mockClear()
    mocks.cancelQueries.mockClear()
    mocks.invalidateQueries.mockClear()
    mocks.setQueryData.mockClear()
    mocks.apiClient.mockReset()
    mocks.apiClient.mockImplementation((endpoint: string) =>
      Promise.resolve(endpoint === '/api/habits' ? { id: 'habit-1' } : null),
    )
    mocks.getCurrentConnectivity.mockClear()
    mocks.captureError.mockClear()
    useOfflineSyncStore.setState({ drops: [] })
    cancelScheduledFlush()
  })

  it.each([
    { name: 'first child', habitId: 'first', before: 0, after: 0 },
    { name: 'last child', habitId: 'second', before: 0, after: 1 },
    { name: 'undo child', habitId: 'first', before: 1, after: 0 },
  ])('reconciles the API parent slip after replaying $name on a later day', async (scenario) => {
    const date = '2026-09-12'
    const parentSlip = { id: 'parent-slip', date, value: 1, createdAtUtc: '2026-09-12T09:00:00Z' }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
    const readParentLogs = vi.fn(() => Promise.resolve(scenario.after ? [parentSlip] : []))
    const observer = new QueryObserver(client, {
      queryKey: habitKeys.logs('parent'), queryFn: readParentLogs,
      initialData: scenario.before ? [parentSlip] : [], staleTime: Infinity,
    })
    const unsubscribe = observer.subscribe(() => {})
    mocks.invalidateQueries.mockImplementation((filters) => client.invalidateQueries(filters))
    try {
      const result = await performQueuedApiMutation({
        type: 'logHabit', scope: 'habits', endpoint: API.habits.log(scenario.habitId), method: 'POST',
        payload: { date }, entityType: 'habit', targetEntityId: scenario.habitId,
        dedupeKey: `habit-toggle:${scenario.habitId}:${date}`,
      })
      expect(result).toMatchObject({ queued: true })
      expect(mocks.apiClient).not.toHaveBeenCalled()
      expect(readParentLogs).not.toHaveBeenCalled()
      const mutation = mocks.queued[0]!
      vi.setSystemTime(new Date('2026-09-13T09:00:00Z'))
      mocks.setOnline(true)
      mocks.apiClient.mockResolvedValueOnce({ logId: 'child-log', isFirstCompletionToday: false, currentStreak: 0 })
      await flushQueuedMutations()
      expect(mocks.apiClient).toHaveBeenCalledExactlyOnceWith(API.habits.log(scenario.habitId),
        expect.objectContaining({ body: JSON.stringify({ date }), idempotencyKey: mutation.id }), expect.anything())
      expect(readParentLogs).toHaveBeenCalledTimes(1)
      expect(client.getQueryData(habitKeys.logs('parent'))).toEqual(scenario.after ? [parentSlip] : [])
      expect(mocks.queued).toHaveLength(0)
      expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: habitKeys.all })
      expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: profileKeys.all })
    } finally {
      unsubscribe()
      client.clear()
      mocks.invalidateQueries.mockImplementation(() => Promise.resolve())
    }
  })

  it('queues a deterministic mutation while offline instead of throwing a network error', async () => {
    const mutation = buildQueuedMutation({
      type: 'createHabit',
      scope: 'habits',
      endpoint: '/api/habits',
      method: 'POST',
      payload: { title: 'Read' },
      entityType: 'habit',
      clientEntityId: 'offline-habit-1',
    })

    const queuedAck = { queued: true as const }
    const result = await queueOrExecute({
      mutation,
      execute: () => Promise.reject(new Error('should not execute while offline')),
      queuedResult: queuedAck,
    })

    expect(result).toBe(queuedAck)
    expect(mocks.enqueue).toHaveBeenCalledTimes(1)
    expect(mocks.queued).toHaveLength(1)
    expect(mocks.queued[0]?.clientEntityId).toBe('offline-habit-1')
    expect(mocks.upsertOfflineEntity).toHaveBeenCalledTimes(1)
    expect(mocks.persistQueryCache).toHaveBeenCalledTimes(1)
  })

  it('queues a habit while an account timezone write is pending, even after reconnection', async () => {
    const timezone = buildQueuedMutation({
      type: 'setTimeZone', scope: 'profile', endpoint: API.profile.timezone,
      method: 'PUT', payload: { timeZone: 'America/Sao_Paulo' },
    })
    mocks.queued.push(timezone)
    mocks.setOnline(true)
    const execute = vi.fn(() => Promise.resolve({ id: 'habit-1' }))

    const result = await queueOrExecute({
      mutation: buildQueuedMutation({
        type: 'createHabit', scope: 'habits', endpoint: API.habits.create,
        method: 'POST', payload: { title: 'Walk' }, entityType: 'habit', clientEntityId: 'offline-habit-1',
        dependsOn: [accountTimezoneDependency(timezone.id)],
      }),
      execute,
      queuedResultFactory: createQueuedAck,
    })

    expect(isQueuedResult(result)).toBe(true)
    expect(execute).not.toHaveBeenCalled()
    expect(mocks.queued.map((mutation) => mutation.type)).toEqual(['setTimeZone', 'createHabit'])
    expect(mocks.queued[1]?.dependsOn).toEqual([accountTimezoneDependency(timezone.id)])
  })

  it('keeps an older unrelated habit ahead of a later timezone write', async () => {
    await queueOrExecute({
      mutation: buildQueuedMutation({
        type: 'createHabit', scope: 'habits', endpoint: API.habits.create,
        method: 'POST', payload: { title: 'Walk' }, entityType: 'habit', clientEntityId: 'offline-habit-1',
      }),
      execute: vi.fn(),
      queuedResultFactory: createQueuedAck,
    })
    mocks.queued.push(buildQueuedMutation({
      type: 'setTimeZone', scope: 'profile', endpoint: API.profile.timezone,
      method: 'PUT', payload: { timeZone: 'America/Sao_Paulo' },
    }))
    mocks.setOnline(true)

    await flushQueuedMutations()

    expect(mocks.apiClient.mock.calls.map(([endpoint]) => endpoint)).toEqual([API.habits.create, API.profile.timezone])
    expect(mocks.queued).toHaveLength(0)
  })

  it('discards a persisted scheme mutation without sending it', async () => {
    mocks.queued.push(buildQueuedMutation({
      type: 'setColorScheme', scope: 'profile', endpoint: '/api/profile/color-scheme',
      method: 'PUT', payload: { colorScheme: 'rose' },
    }))
    mocks.setOnline(true)

    const result = await flushQueuedMutations()

    expect(mocks.apiClient).not.toHaveBeenCalled()
    expect(mocks.queued).toHaveLength(0)
    expect(result.remaining).toBe(0)
  })

  it('keeps a dependent habit queued when its account timezone is rejected, then replays after a successful retry', async () => {
    const timezone = buildQueuedMutation({
      type: 'setTimeZone', scope: 'profile', endpoint: API.profile.timezone,
      method: 'PUT', payload: { timeZone: 'America/Sao_Paulo' },
    })
    mocks.queued.push(timezone)
    await queueOrExecute({
      mutation: buildQueuedMutation({
        type: 'createHabit', scope: 'habits', endpoint: API.habits.create,
        method: 'POST', payload: { title: 'Walk' }, entityType: 'habit', clientEntityId: 'offline-habit-1',
        dependsOn: [accountTimezoneDependency(timezone.id)],
      }),
      execute: vi.fn(),
      queuedResultFactory: createQueuedAck,
    })
    mocks.setOnline(true)
    mocks.apiClient.mockRejectedValueOnce(new Error('400 validation failed'))

    const result = await flushQueuedMutations()

    expect(mocks.apiClient).toHaveBeenCalledTimes(1)
    expect(result.droppedMutations.map((mutation) => mutation.type)).toEqual(['setTimeZone'])
    expect(mocks.queued.map((mutation) => mutation.type)).toEqual(['createHabit'])

    vi.setSystemTime(new Date(PINNED_TEST_TIME.getTime() + 25 * 60 * 60 * 1000))
    await flushQueuedMutations()
    expect(mocks.queued.map((mutation) => mutation.type)).toEqual(['createHabit'])

    mocks.queued.push(timezone)
    await flushQueuedMutations()

    expect(mocks.apiClient.mock.calls.map(([endpoint]) => endpoint)).toEqual([
      API.profile.timezone, API.profile.timezone, API.habits.create,
    ])
    expect(mocks.queued).toHaveLength(0)
  })

  it('preserves an older unrelated habit write when a later timezone write is rejected', async () => {
    mocks.queued.push(buildQueuedMutation({
      type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit-old'),
      method: 'PUT', payload: { title: 'Read' },
    }))
    mocks.queued.push(buildQueuedMutation({
      type: 'setTimeZone', scope: 'profile', endpoint: API.profile.timezone,
      method: 'PUT', payload: { timeZone: 'America/Sao_Paulo' },
    }))
    mocks.setOnline(true)
    mocks.apiClient.mockResolvedValueOnce(null)
    mocks.apiClient.mockRejectedValueOnce(new Error('400 validation failed'))

    const result = await flushQueuedMutations()

    expect(result.droppedMutations.map((mutation) => mutation.type)).toEqual(['setTimeZone'])
    expect(mocks.apiClient.mock.calls.map(([endpoint]) => endpoint)).toEqual([
      API.habits.update('habit-old'), API.profile.timezone,
    ])
  })

  it('executes an unrelated habit edit while a timezone write waits', async () => {
    mocks.queued.push(buildQueuedMutation({
      type: 'setTimeZone', scope: 'profile', endpoint: API.profile.timezone,
      method: 'PUT', payload: { timeZone: 'America/Sao_Paulo' },
    }))
    mocks.setOnline(true)
    const execute = vi.fn(() => Promise.resolve())

    await queueOrExecute({
      mutation: buildQueuedMutation({
        type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit-old'),
        method: 'PUT', payload: { title: 'Read' },
      }),
      execute,
    })

    expect(execute).toHaveBeenCalledOnce()
    expect(mocks.queued.map((mutation) => mutation.type)).toEqual(['setTimeZone'])
  })

  it('replays an unrelated habit delete after a queued timezone is rejected', async () => {
    mocks.queued.push(buildQueuedMutation({
      type: 'setTimeZone', scope: 'profile', endpoint: API.profile.timezone,
      method: 'PUT', payload: { timeZone: 'America/Sao_Paulo' },
    }))
    mocks.queued.push(buildQueuedMutation({
      type: 'deleteHabit', scope: 'habits', endpoint: API.habits.delete('habit-old'),
      method: 'DELETE', payload: undefined,
    }))
    mocks.setOnline(true)
    mocks.apiClient.mockRejectedValueOnce(new Error('400 validation failed'))

    const result = await flushQueuedMutations()

    expect(result.droppedMutations.map((mutation) => mutation.type)).toEqual(['setTimeZone'])
    expect(mocks.apiClient.mock.calls.map(([endpoint]) => endpoint)).toEqual([
      API.profile.timezone, API.habits.delete('habit-old'),
    ])
    expect(mocks.queued).toHaveLength(0)
  })

  it('refreshes the returning profile after replaying a habit delete', async () => {
    mocks.queued.push(buildQueuedMutation({
      type: 'deleteHabit', scope: 'habits', endpoint: API.habits.delete('habit-old'),
      method: 'DELETE', payload: undefined,
    }))
    mocks.setOnline(true)

    await flushQueuedMutations()

    expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: profileKeys.all })
  })

  it('allows a replay-blocked bulk action online while a timezone write waits', async () => {
    mocks.queued.push(buildQueuedMutation({
      type: 'setTimeZone', scope: 'profile', endpoint: API.profile.timezone,
      method: 'PUT', payload: { timeZone: 'America/Sao_Paulo' },
    }))
    mocks.setOnline(true)
    const execute = vi.fn(() => Promise.resolve())

    await queueOrExecute({
      mutation: buildQueuedMutation({
        type: 'bulkSkipHabits', scope: 'habits', endpoint: '/api/habits/bulk-skip',
        method: 'POST', payload: { habitIds: ['habit-old'] },
      }),
      execute,
    })

    expect(execute).toHaveBeenCalledOnce()
  })

  it.each([
    [true, 'resetProfile'], [false, 'resetProfile'],
    [true, 'skipHabit'], [false, 'skipHabit'],
    [true, 'undoSkipHabit'], [false, 'undoSkipHabit'],
  ] as const)('does not send or queue an old mutation after connectivity resolves (online: %s, type: %s)', async (online, type) => {
    let finishConnectivity!: (value: boolean) => void
    mocks.getCurrentConnectivity.mockImplementationOnce(() => new Promise((resolve) => {
      finishConnectivity = resolve
    }))
    let current = true
    const execute = vi.fn(() => Promise.resolve(null))
    const pending = type === 'resetProfile' ? queueOrExecute({
      mutation: buildQueuedMutation({
        type, scope: 'profile', endpoint: API.profile.reset, method: 'POST', payload: undefined,
      }),
      execute,
      queuedResult: { queued: true as const },
      isCurrent: () => current,
    }) : performQueuedApiMutation({
      type, scope: 'habits', method: 'POST', payload: undefined,
      endpoint: type === 'skipHabit' ? API.habits.skip('habit-1') : API.habits.undoSkip('habit-1', '11111111-1111-4111-8111-111111111111'),
      execute, isCurrent: () => current,
    })

    current = false
    finishConnectivity(online)
    await expect(pending).rejects.toThrow('Mutation owner changed')
    expect(execute).not.toHaveBeenCalled()
    expect(mocks.enqueue).not.toHaveBeenCalled()
  })

  it('invalidates search pages after replaying an offline tag rename', async () => {
    const mutation = buildQueuedMutation({ type: 'updateTag', scope: 'tags', endpoint: API.tags.update('tag-1'), method: 'PUT', payload: { name: 'Focus', color: '#00ff00' } })
    await queueOrExecute({ mutation, execute: vi.fn(), queuedResult: { queued: true as const } })
    mocks.setOnline(true)
    await flushQueuedMutations()
    expect(mocks.queued).toHaveLength(0)
    expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: habitKeys.searches() })
  })

  it('builds the queued result from the retained durable mutation id', async () => {
    const mutation = buildQueuedMutation({
      type: 'logHabit',
      scope: 'habits',
      endpoint: '/api/habits/habit-1/log',
      method: 'POST',
      payload: { date: '2026-08-29' },
      dedupeKey: 'habit-toggle:habit-1:2026-08-29',
      targetEntityId: 'habit-1',
    })
    mocks.enqueue.mockImplementationOnce((queuedMutation) => {
      mocks.queued.push(queuedMutation)
      return 'persisted-log'
    })

    const result = await queueOrExecute({
      mutation,
      execute: () => Promise.reject(new Error('should not execute while offline')),
      queuedResultFactory: createQueuedAck,
    })

    expect(result).toEqual({
      queued: true,
      queuedMutationId: 'persisted-log',
    })
  })

  it('marks a coalesced online toggle as a retained acknowledgement', async () => {
    mocks.setOnline(true)
    const retainedMutation = buildQueuedMutation({
      type: 'logHabit',
      scope: 'habits',
      endpoint: '/api/habits/habit-1/log',
      method: 'POST',
      payload: { date: '2026-08-29' },
      dedupeKey: 'habit-toggle:habit-1:2026-08-29',
      targetEntityId: 'habit-1',
    })
    retainedMutation.status = 'syncing'
    mocks.queued.push(retainedMutation)
    const execute = vi.fn(() => Promise.resolve(null))

    const result = await queueOrExecute({
      mutation: buildQueuedMutation({
        type: 'logHabit',
        scope: 'habits',
        endpoint: '/api/habits/habit-1/log',
        method: 'POST',
        payload: { date: '2026-08-29' },
        dedupeKey: 'habit-toggle:habit-1:2026-08-29',
        targetEntityId: 'habit-1',
      }),
      execute,
      queuedResultFactory: createQueuedAck,
    })

    expect(result).toEqual({
      queued: true,
      queuedMutationId: retainedMutation.id,
      retained: true,
    })
    expect(execute).not.toHaveBeenCalled()
    expect(mocks.enqueue).not.toHaveBeenCalled()
    expect(mocks.queued).toEqual([retainedMutation])
  })

  it.each([
    ['bulkCascadeDeleteHabits', '/api/habits/habit-1', 'DELETE'],
    ['bulkMoveHabitParent', '/api/habits/bulk/parent', 'POST'],
  ] as const)('refuses offline %s without persisting it', async (type, endpoint, method) => {
    const execute = vi.fn(() => Promise.resolve(null))

    await expect(queueOrExecute({
      mutation: buildQueuedMutation({
        type,
        scope: 'habits',
        endpoint,
        method,
        payload: { habitIds: ['habit-1'] },
      }),
      execute,
      queuedResult: { queued: true as const },
    })).rejects.toBeInstanceOf(OfflineMutationPreflightError)

    expect(execute).not.toHaveBeenCalled()
    expect(isAutomaticReplayBlocked(type)).toBe(true)
    expect(mocks.enqueue).not.toHaveBeenCalled()
    expect(mocks.queued).toEqual([])
    expect(mocks.persistQueryCache).not.toHaveBeenCalled()
  })

  it('attaches the mutation id as the idempotency key when flushing a queued mutation', async () => {
    mocks.setOnline(true)
    const mutation = buildQueuedMutation({
      type: 'createHabit',
      scope: 'habits',
      endpoint: '/api/habits',
      method: 'POST',
      payload: { title: 'Read' },
    })
    mocks.queued.push(mutation)

    await flushQueuedMutations()

    expect(mocks.apiClient).toHaveBeenCalledWith(
      '/api/habits',
      expect.objectContaining({ idempotencyKey: mutation.id }),
      undefined,
    )
  })

  it.each([502, 503, 504])('does not queue gateway %i for an unprotected POST', async status => {
    mocks.setOnline(true)
    await expect(runQueuedMutation({
      mutation: {
        type: 'duplicateHabit', scope: 'habits', method: 'POST',
        endpoint: API.habits.duplicate('00000000-0000-4000-8000-000000000001'), payload: null,
        entityType: 'habit', targetEntityId: '00000000-0000-4000-8000-000000000001',
      },
      execute: () => Promise.reject(createApiClientError(status, null, 'Gateway unavailable')),
    })).rejects.toMatchObject({ status })
    expect(mocks.queued).toEqual([])
  })

  it.each(['bulkLogHabits', 'bulkSkipHabits'] as const)(
    'replays %s with its original key and reports only validated successes',
    async (type) => {
      const request = {
        type,
        scope: 'habits' as const,
        endpoint: `/api/habits/bulk/${type === 'bulkLogHabits' ? 'log' : 'skip'}`,
        method: 'POST' as const,
        payload: { items: [
          { habitId: 'accepted', date: '2026-09-25' },
          { habitId: 'rejected', date: '2026-09-25' },
        ] },
      }
      const queuedAck = await runQueuedMutation({
        mutation: request,
        execute: () => Promise.reject(new Error('should stay offline')),
      })
      expect(queuedAck).toMatchObject({ queued: true })
      const mutation = mocks.queued[0]!
      mocks.setOnline(true)
      mocks.apiClient.mockResolvedValue({ results: [
        { index: 0, status: 'Success', habitId: 'accepted', logId: null, error: null },
        { index: 1, status: 'Failed', habitId: 'rejected', logId: null, error: 'Rejected' },
      ] })
      const listener = vi.fn(() => true)
      const unsubscribe = subscribeBulkReplaySuccesses(listener)

      await flushQueuedMutations()
      unsubscribe()

      expect(mocks.apiClient).toHaveBeenCalledWith(
        mutation.endpoint,
        expect.objectContaining({ idempotencyKey: mutation.id }),
        expect.anything(),
      )
      expect(listener).toHaveBeenCalledWith({
        mutationId: mutation.id,
        type,
        items: [{ habitId: 'accepted', date: '2026-09-25' }],
      })
      expect(mocks.queued).toHaveLength(0)
    },
  )

  it.each(['log', 'skip'] as const)('recovers the selected parent %s chain after losing an online response', async mode => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const date = '2026-09-12'
    const root = createMockHabit({ id: 'root', scheduledDates: [date], hasSubHabits: true })
    const parent = createMockHabit({ id: 'parent', parentId: root.id, scheduledDates: [date], hasSubHabits: true })
    const leaf = createMockHabit({ id: 'leaf', parentId: parent.id, scheduledDates: [date], isCompleted: mode === 'log' })
    const sibling = createMockHabit({ id: 'sibling', parentId: root.id, scheduledDates: [date], isCompleted: true })
    const habitsById = new Map([root, parent, leaf, sibling].map(habit => [habit.id, habit]))
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
    let queue!: ReturnType<typeof useParentPromptQueue>
    let tree: ReactTestRenderer | undefined
    const showError = vi.fn()
    function Owner() {
      const bulkLog = useBulkLogHabits()
      const bulkSkip = useBulkSkipHabits()
      queue = useParentPromptQueue({
        selectedDateStr: date, selectedDate: new Date(`${date}T12:00:00Z`),
        profile: createMockProfile({ timeZone: 'UTC' }), accountTimeZone: 'UTC',
        settlementDateIsReadOnly: () => false, habitsById,
        getChildren: (id: string) => [...habitsById.values()].filter(habit => habit.parentId === id),
        visibility: { isRelevantToday: () => true, isDueOnSelectedDate: () => true },
        view: 'today', habitsQuery: { dataUpdatedAt: 1, refetch: async () => {} },
        markRecentlyCompleted: vi.fn(), clearRecentlyCompleted: vi.fn(), showError, t: (key: string) => key,
        bulkLog, bulkSkip, skipMutation: { mutateAsync: () => Promise.resolve({ skipId: 'skip' }) },
        logMutateAsync: async () => {}, refetch: async () => {},
      } as unknown as Parameters<typeof useParentPromptQueue>[0])
      return null
    }
    const requests: { key: string; body: string }[] = []
    const replay = new Map<string, { results: { index: number; habitId: string; status: string; logId: string | null; error: null }[] }>()
    const settled: string[] = []
    let lost = true
    mocks.setOnline(true)
    mocks.apiClient.mockImplementation((_endpoint, options) => {
      const request = options as { idempotencyKey: string; body: string }
      requests.push({ key: request.idempotencyKey, body: request.body })
      const { items } = JSON.parse(request.body) as { items: { habitId: string }[] }
      if (!replay.has(request.idempotencyKey)) replay.set(request.idempotencyKey, {
        results: items.map(({ habitId }, index) => ({ index, habitId, status: 'Success', logId: habitId, error: null })),
      })
      if (lost) return Promise.reject(new TypeError('Network request failed'))
      return Promise.resolve(replay.get(request.idempotencyKey))
    })
    const unsubscribe = subscribeBulkReplaySuccesses(success => { settled.push(...success.items.map(item => item.habitId)); return true })
    try {
      await act(() => { tree = create(React.createElement(QueryClientProvider, { client }, React.createElement(Owner))) })
      await act(async () => {
        if (mode === 'skip') await queue.skipFromRow(leaf)
        else queue.checkAndPromptParentLog(leaf.id)
      })
      expect(queue.parentPrompt?.ancestors.map(({ habit, mode }) => [habit.id, mode])).toEqual([
        ['parent', mode], ['root', 'log'],
      ])
      await act(() => queue.selectParentAncestor(1, true))
      await act(() => queue.confirmParentSettlement())
      expect(mocks.queued).toHaveLength(1)
      expect(mocks.queued[0]?.id).toBe(requests[0]?.key)
      if (mode === 'skip') expect(mocks.queued[0]?.parentPromptContinuation).toEqual([{ habitId: root.id, date, mode: 'log' }])
      lost = false
      await act(async () => { await flushQueuedMutations(); await flushQueuedMutations() })
      expect(requests[1]).toEqual(requests[0])
      expect([...replay.values()].flatMap(response => response.results.map(item => item.habitId)).sort((left, right) => left.localeCompare(right))).toEqual(['parent', 'root'])
      expect(settled.sort((left, right) => left.localeCompare(right))).toEqual(['parent', 'root'])
      expect(mocks.queued).toEqual([])
      expect(queue.parentPrompt).toBeNull()
    } finally {
      unsubscribe()
      cancelScheduledFlush()
      await act(() => tree?.unmount())
      client.clear()
      vi.unstubAllGlobals()
    }
  })

  it.each(['Success', 'Failed'] as const)('retains a selected mixed-chain suffix until its first queued batch replays with %s', async (status) => {
    const parentPromptContinuation = [{ habitId: 'root', date: '2026-09-12', mode: 'log' as const }]
    await runQueuedMutation({
      mutation: { type: 'bulkSkipHabits', scope: 'habits',
        parentPromptContinuation, endpoint: API.habits.bulkSkip, method: 'POST',
        payload: { items: [{ habitId: 'parent', date: '2026-09-12' }] } },
      execute: () => Promise.reject(new Error('should stay offline')),
    })
    expect(mocks.queued[0]).toMatchObject({ parentPromptContinuation })
    mocks.setOnline(true)
    mocks.apiClient.mockResolvedValueOnce({ results: [{ index: 0, habitId: 'parent', status, error: status === 'Failed' ? 'Rejected' : null }] })
    mocks.apiClient.mockResolvedValue({ results: [{ index: 0, habitId: 'root', status: 'Success', logId: null, error: null }] })
    await flushQueuedMutations()
    await flushQueuedMutations()
    expect(mocks.apiClient.mock.calls.map(([endpoint]) => endpoint)).toEqual(status === 'Success' ? [API.habits.bulkSkip, API.habits.bulkLog] : [API.habits.bulkSkip])
    if (status === 'Success') expect(mocks.apiClient).toHaveBeenLastCalledWith(API.habits.bulkLog,
      expect.objectContaining({ body: JSON.stringify({ items: [{ habitId: 'root', date: '2026-09-12' }] }) }), expect.anything())
    expect(mocks.queued).toHaveLength(0)
  })

  it('sends an old stored bulk item that has the removed suppressParentSettlement field', async () => {
    mocks.setOnline(true)
    const oldItem = { ...buildQueuedMutation({
      type: 'bulkSkipHabits', scope: 'habits', endpoint: '/api/habits/bulk/skip',
      method: 'POST', payload: { items: [{ habitId: 'child', date: '2026-09-25' }] },
    }), suppressParentSettlement: true } as ReturnType<typeof buildQueuedMutation>
    mocks.queued.push(oldItem)
    mocks.apiClient.mockResolvedValue({ results: [{ index: 0, status: 'Success', habitId: 'child', logId: null, error: null }] })
    const listener = vi.fn(() => true)
    const unsubscribe = subscribeBulkReplaySuccesses(listener)
    await flushQueuedMutations()
    unsubscribe()
    expect(listener).toHaveBeenCalledWith({
      mutationId: oldItem.id, type: 'bulkSkipHabits', items: [{ habitId: 'child', date: '2026-09-25' }],
    })
    expect(mocks.queued).toHaveLength(0)
  })

  it('binds an in-flight bulk response to the account that began its flush', async () => {
    mocks.setOnline(true)
    mocks.queued.push(buildQueuedMutation({
      type: 'bulkLogHabits', scope: 'habits', endpoint: '/api/habits/bulk/log',
      method: 'POST', payload: { items: [{ habitId: 'child', date: '2026-09-25' }] },
    }))
    let finishResponse!: (value: unknown) => void
    mocks.apiClient.mockImplementation(() => new Promise((resolve) => { finishResponse = resolve }))
    const flush = flushQueuedMutations()
    await vi.waitFor(() => expect(mocks.apiClient).toHaveBeenCalledTimes(1))
    mocks.setAccountId('account-b')
    const listenerB = vi.fn(() => true)
    const unsubscribeB = subscribeBulkReplaySuccesses(listenerB)
    await new Promise((resolve) => setTimeout(resolve, 10))
    finishResponse({ results: [{
      index: 0, status: 'Success', habitId: 'child', logId: null, error: null,
    }] })
    await flush
    expect(listenerB).not.toHaveBeenCalled()
    unsubscribeB()
  })

  it.each((['bulkLogHabits', 'bulkSkipHabits'] as const).flatMap(type => [undefined, 502, 503, 504].map(status => ({ type, status }))))(
    'reuses the $type key after the first response is lost with status $status',
    async ({ type, status }) => {
      mocks.setOnline(true)
      const serverWrites = new Set<string>()
      let firstKey: string | null = null
      const result = await runQueuedMutation({
        mutation: {
          type, scope: 'habits', method: 'POST',
          endpoint: `/api/habits/bulk/${type === 'bulkLogHabits' ? 'log' : 'skip'}`,
          payload: { items: [{ habitId: 'child', date: '2026-09-25' }] },
        },
        execute: () => {
          firstKey = consumePendingIdempotencyKey()
          if (firstKey) serverWrites.add(firstKey)
          return Promise.reject(status === undefined ? new TypeError('Network request failed') : createApiClientError(status, null, 'Gateway unavailable'))
        },
      })
      expect(result).toMatchObject({ queued: true })
      expect(mocks.queued).toHaveLength(1)
      const queuedId = mocks.queued[0]!.id
      mocks.apiClient.mockImplementation((_endpoint: string, options?: { idempotencyKey?: string }) => {
        if (options?.idempotencyKey) serverWrites.add(options.idempotencyKey)
        return Promise.resolve({ results: [{
          index: 0, status: 'Success', habitId: 'child', logId: null, error: null,
        }] })
      })

      await flushQueuedMutations()

      expect(firstKey).toBe(queuedId)
      expect(mocks.apiClient).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ idempotencyKey: queuedId }),
        expect.anything(),
      )
      expect(serverWrites.size).toBe(1)
      expect(mocks.queued).toHaveLength(0)
    },
  )

  it('cancels an unsent skip without calling the API or creating a tombstone', async () => {
    const mutation = buildQueuedMutation({ type: 'skipHabit', scope: 'habits', endpoint: API.habits.skip('habit-1'), method: 'POST', payload: { skipId: '11111111-1111-4111-8111-111111111111' }, entityType: 'habit', targetEntityId: 'habit-1' })
    mocks.queued.push(mutation)
    expect(await cancelQueuedSkipForUndo(mutation.id)).toBe('cancelled')
    mocks.setOnline(true)
    await flushQueuedMutations()
    expect(mocks.apiClient).not.toHaveBeenCalled()
    expect(mocks.markOfflineTombstone).not.toHaveBeenCalled()
  })

  it('marks a skip with a lost response as uncertain before cancelling it', async () => {
    mocks.setOnline(true)
    const execute = vi.fn(() => Promise.reject(new TypeError('Network request failed')))
    const result = await runQueuedMutation({ mutation: { type: 'skipHabit', scope: 'habits', endpoint: API.habits.skip('habit-1'), method: 'POST', payload: { skipId: '11111111-1111-4111-8111-111111111111' } }, execute })
    expect(isQueuedResult(result)).toBe(true)
    const queued = mocks.queued[0]!
    expect(queued.retries).toBe(1)
    expect(await cancelQueuedSkipForUndo(queued.id)).toBe('uncertain')
  })

  it('waits for a replaying skip to finish before calling the undo endpoint', async () => {
    const mutation = buildQueuedMutation({ type: 'skipHabit', scope: 'habits', endpoint: API.habits.skip('habit-1'), method: 'POST', payload: { skipId: '11111111-1111-4111-8111-111111111111' } })
    mocks.queued.push(mutation)
    mocks.setOnline(true)
    let finish!: () => void
    mocks.apiClient.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve(undefined) }))
    const flushing = flushQueuedMutations()
    await vi.waitFor(() => expect(mocks.apiClient).toHaveBeenCalledTimes(1))
    let settled = false
    const undo = cancelQueuedSkipForUndo(mutation.id).then((outcome) => { settled = true; return outcome })
    await Promise.resolve()
    expect(settled).toBe(false)
    finish()
    await flushing
    expect(await undo).toBe('replayed')
    await executeSkipUndo({ id: 'undo', endpoint: API.habits.undoSkip('habit-1', '11111111-1111-4111-8111-111111111111') })
    expect(mocks.apiClient.mock.calls.map(([endpoint]) => endpoint)).toEqual([mutation.endpoint, API.habits.undoSkip('habit-1', '11111111-1111-4111-8111-111111111111')])
  })

  it('accepts a missing receipt after cancellation but propagates undo conflicts', async () => {
    const mutation = { id: 'undo', endpoint: API.habits.undoSkip('habit-1', '11111111-1111-4111-8111-111111111111') }
    mocks.apiClient.mockRejectedValueOnce(createApiClientError(404, { error: 'Skip not found', errorCode: 'SKIP_NOT_FOUND' }, 'Skip not found'))
    await expect(executeSkipUndo(mutation)).resolves.toBeUndefined()
    mocks.apiClient.mockRejectedValueOnce(createApiClientError(409, { error: 'Habit changed', errorCode: 'SKIP_UNDO_CONFLICT' }, 'Habit changed'))
    await expect(executeSkipUndo(mutation)).rejects.toThrow('Habit changed')
  })

  it('replays a queued undo with the same endpoint and treats a missing receipt as settled', async () => {
    const mutation = buildQueuedMutation({ type: 'undoSkipHabit', scope: 'habits', endpoint: API.habits.undoSkip('habit-1', '11111111-1111-4111-8111-111111111111'), method: 'POST', payload: undefined })
    mocks.queued.push(mutation)
    mocks.setOnline(true)
    mocks.apiClient.mockRejectedValueOnce(createApiClientError(404, { error: 'Skip not found', errorCode: 'SKIP_NOT_FOUND' }, 'Skip not found'))
    const result = await flushQueuedMutations()
    expect(result).toMatchObject({ succeeded: 1, failed: 0, remaining: 0 })
    expect(mocks.apiClient).toHaveBeenCalledWith(mutation.endpoint, { method: 'POST', idempotencyKey: mutation.id })
  })

  it('removes an offline bulk delete before reconnect so replay cannot delete the undone habits', async () => {
    const mutation = buildQueuedMutation({
      type: 'bulkDeleteHabits',
      scope: 'habits',
      endpoint: '/api/habits/bulk',
      method: 'DELETE',
      payload: { habitIds: ['parent', 'child'] },
    })
    mocks.queued.push(mutation)

    expect(await cancelQueuedDeleteForUndo(mutation.id)).toBe('cancelled')
    mocks.setOnline(true)
    await flushQueuedMutations()

    expect(mocks.queued).toHaveLength(0)
    expect(mocks.apiClient).not.toHaveBeenCalled()
  })

  it.each([
    ['deleteHabit', 'habit', '/api/habits/habit-1', 'habit-1'],
    ['deleteGoal', 'goal', '/api/goals/goal-1', 'goal-1'],
    ['bulkDeleteHabits', undefined, '/api/habits/bulk', undefined],
  ] as const)('settles a failed %s Undo offline without waiting for replay', async (
    type, entityType, endpoint, targetEntityId,
  ) => {
    const mutation = buildQueuedMutation({
      type,
      scope: type === 'deleteGoal' ? 'goals' : 'habits',
      endpoint,
      method: 'DELETE',
      payload: type === 'bulkDeleteHabits' ? { habitIds: ['parent', 'child'] } : null,
      entityType,
      targetEntityId,
    })
    mutation.status = 'failed'
    mutation.retries = 1
    mocks.queued.push(mutation)

    expect(await Promise.race([
      cancelQueuedDeleteForUndo(mutation.id),
      new Promise<'pending'>((resolve) => setTimeout(() => resolve('pending'), 0)),
    ])).toBe('uncertain')
    expect(mocks.queued).toHaveLength(0)
    if (entityType !== undefined) {
      expect(mocks.markOfflineTombstone).toHaveBeenCalledWith(entityType, targetEntityId, false)
    }
  })

  it.each([
    ['deleteHabit', 'habit', '/api/habits/habit-1', 'habit-1'],
    ['deleteGoal', 'goal', '/api/goals/goal-1', 'goal-1'],
  ] as const)('clears the offline tombstone when cancelling %s', async (
    type, entityType, endpoint, targetEntityId,
  ) => {
    const mutation = buildQueuedMutation({
      type,
      scope: entityType === 'habit' ? 'habits' : 'goals',
      endpoint,
      method: 'DELETE',
      payload: null,
      entityType,
      targetEntityId,
    })
    mocks.queued.push(mutation)

    expect(await cancelQueuedDeleteForUndo(mutation.id)).toBe('cancelled')
    expect(mocks.markOfflineTombstone).toHaveBeenCalledWith(entityType, targetEntityId, false)
    mocks.setOnline(true)
    await flushQueuedMutations()
    expect(mocks.apiClient).not.toHaveBeenCalled()
  })

  it('waits for an in-flight bulk delete before letting Undo restore', async () => {
    const mutation = buildQueuedMutation({
      type: 'bulkDeleteHabits',
      scope: 'habits',
      endpoint: '/api/habits/bulk',
      method: 'DELETE',
      payload: { habitIds: ['habit-1'] },
    })
    mocks.queued.push(mutation)
    mocks.setOnline(true)
    let finishDelete!: () => void
    mocks.apiClient.mockImplementation(() => new Promise((resolve) => {
      finishDelete = () => resolve(null)
    }))

    const flush = flushQueuedMutations()
    await vi.waitFor(() => expect(mocks.apiClient).toHaveBeenCalledTimes(1))
    const undo = cancelQueuedDeleteForUndo(mutation.id)
    expect(mocks.getById(mutation.id)?.status).toBe('syncing')
    finishDelete()
    await flush
    expect(await undo).toBe('replayed')
    expect(mocks.queued).toHaveLength(0)
  })

  it('settles Undo when an in-flight delete fails after the user taps it', async () => {
    const mutation = buildQueuedMutation({
      type: 'deleteHabit',
      scope: 'habits',
      endpoint: '/api/habits/habit-1',
      method: 'DELETE',
      payload: null,
      entityType: 'habit',
      targetEntityId: 'habit-1',
    })
    mocks.queued.push(mutation)
    mocks.setOnline(true)
    let failDelete!: () => void
    mocks.apiClient.mockImplementation(() => new Promise((_resolve, reject) => {
      failDelete = () => reject(new TypeError('Network request failed'))
    }))

    const flush = flushQueuedMutations()
    await vi.waitFor(() => expect(mocks.apiClient).toHaveBeenCalledTimes(1))
    const undo = cancelQueuedDeleteForUndo(mutation.id)
    failDelete()
    await flush
    expect(await Promise.race([
      undo,
      new Promise<'pending'>((resolve) => setTimeout(() => resolve('pending'), 0)),
    ])).toBe('uncertain')
    expect(mocks.queued).toHaveLength(0)
    expect(mocks.markOfflineTombstone).toHaveBeenCalledWith('habit', 'habit-1', false)
  })

  it('does not replay a bulk delete cancelled during replay preparation', async () => {
    const mutation = buildQueuedMutation({
      type: 'bulkDeleteHabits',
      scope: 'habits',
      endpoint: '/api/habits/bulk',
      method: 'DELETE',
      payload: { habitIds: ['habit-1'] },
    })
    mocks.queued.push(mutation)
    mocks.setOnline(true)

    const flush = flushQueuedMutations()
    expect(await cancelQueuedDeleteForUndo(mutation.id)).toBe('cancelled')
    await flush
    expect(mocks.apiClient).not.toHaveBeenCalled()
  })

  it('forwards the registered response schema when flushing a schema-backed mutation', async () => {
    mocks.setOnline(true)
    const mutation = buildQueuedMutation({
      type: 'logHabit',
      scope: 'habits',
      endpoint: '/api/habits/habit-1/log',
      method: 'POST',
      payload: undefined,
      entityType: 'habit',
      targetEntityId: 'habit-1',
    })
    mocks.queued.push(mutation)

    await flushQueuedMutations()

    expect(mocks.apiClient).toHaveBeenCalledWith(
      '/api/habits/habit-1/log',
      expect.objectContaining({ method: 'POST', idempotencyKey: mutation.id }),
      logHabitResponseSchema,
    )
  })

  it('exposes the mutation id as the pending idempotency key during an online execute', async () => {
    mocks.setOnline(true)
    const mutation = buildQueuedMutation({
      type: 'createTag',
      scope: 'tags',
      endpoint: '/api/tags',
      method: 'POST',
      payload: { name: 'Focus' },
    })

    let keyDuringExecute: string | null = null
    await queueOrExecute({
      mutation,
      execute: () => {
        keyDuringExecute = consumePendingIdempotencyKey()
        return Promise.resolve({ id: 'tag-1' })
      },
      queuedResult: { queued: true as const },
    })

    expect(keyDuringExecute).toBe(mutation.id)
  })

  it('clears the pending idempotency key after the online execute settles so it cannot leak', async () => {
    mocks.setOnline(true)
    const mutation = buildQueuedMutation({
      type: 'createTag',
      scope: 'tags',
      endpoint: '/api/tags',
      method: 'POST',
      payload: { name: 'Focus' },
    })

    await queueOrExecute({
      mutation,
      execute: () => Promise.resolve({ id: 'tag-1' }),
      queuedResult: { queued: true as const },
    })

    expect(consumePendingIdempotencyKey()).toBeNull()
  })

  it('returns a queued marker by default when runQueuedMutation defers execution', async () => {
    mocks.setOnline(false)

    const result = await runQueuedMutation({
      mutation: {
        type: 'setLanguage',
        scope: 'profile',
        endpoint: '/api/profile/language',
        method: 'PUT',
        payload: { language: 'en' },
        dedupeKey: 'profile-language',
      },
      execute: () => Promise.resolve(undefined),
    })

    expect(result).toMatchObject({
      queued: true,
      queuedMutationId: expect.any(String),
    })
    expect(mocks.enqueue).toHaveBeenCalledTimes(1)
  })

  it('queues while online when the target entity still points at an unresolved temp id', async () => {
    mocks.setOnline(true)

    const mutation = buildQueuedMutation({
      type: 'updateHabit',
      scope: 'habits',
      endpoint: '/api/habits/offline-habit-1',
      method: 'PUT',
      payload: { title: 'Read later' },
      entityType: 'habit',
      targetEntityId: 'offline-habit-1',
    })

    const execute = vi.fn(() => Promise.resolve({ ok: true }))
    const queuedAck = { queued: true as const }

    const result = await queueOrExecute({
      mutation,
      execute,
      queuedResult: queuedAck,
    })

    expect(result).toBe(queuedAck)
    expect(execute).not.toHaveBeenCalled()
    expect(mocks.enqueue).toHaveBeenCalledTimes(1)
    expect(mocks.persistQueryCache).toHaveBeenCalledTimes(1)
  })

  it('executes create mutations online when only the client entity id is temporary', async () => {
    mocks.setOnline(true)

    const mutation = buildQueuedMutation({
      type: 'createHabit',
      scope: 'habits',
      endpoint: '/api/habits',
      method: 'POST',
      payload: { title: 'Read' },
      entityType: 'habit',
      clientEntityId: 'offline-habit-1',
    })

    const execute = vi.fn(() => Promise.resolve({ id: 'habit-1' }))

    const result = await queueOrExecute({
      mutation,
      execute,
      queuedResult: { queued: true as const },
    })

    expect(result).toEqual({ id: 'habit-1' })
    expect(execute).toHaveBeenCalledTimes(1)
    expect(mocks.enqueue).not.toHaveBeenCalled()
  })

  it('queues while online when payload references still point at unresolved temp ids', async () => {
    mocks.setOnline(true)

    const mutation = buildQueuedMutation({
      type: 'assignTags',
      scope: 'tags',
      endpoint: '/api/habits/habit-1/tags',
      method: 'PUT',
      payload: { tagIds: ['offline-tag-1'] },
      targetEntityId: 'habit-1',
      dependsOn: ['offline-tag-1'],
    })

    const execute = vi.fn(() => Promise.resolve({ ok: true }))
    const queuedAck = { queued: true as const }

    const result = await queueOrExecute({
      mutation,
      execute,
      queuedResult: queuedAck,
    })

    expect(result).toBe(queuedAck)
    expect(execute).not.toHaveBeenCalled()
    expect(mocks.enqueue).toHaveBeenCalledTimes(1)
  })

  it('rethrows non-transient execution errors instead of queueing them', async () => {
    mocks.setOnline(true)

    const mutation = buildQueuedMutation({
      type: 'updateHabit',
      scope: 'habits',
      endpoint: '/api/habits/habit-1',
      method: 'PUT',
      payload: { title: 'Read later' },
      entityType: 'habit',
      targetEntityId: 'habit-1',
    })

    await expect(queueOrExecute({
      mutation,
      execute: () => Promise.reject(new Error('Validation failed')),
      queuedResult: { queued: true as const },
    })).rejects.toThrow('Validation failed')

    expect(mocks.enqueue).not.toHaveBeenCalled()
    expect(mocks.persistQueryCache).not.toHaveBeenCalled()
  })

  it('flushes queued creates and rewrites later dependent mutations with the resolved server id', async () => {
    mocks.setOnline(true)

    mocks.queued.push(
      buildQueuedMutation({
        type: 'createHabit',
        scope: 'habits',
        endpoint: '/api/habits',
        method: 'POST',
        payload: { title: 'Read' },
        entityType: 'habit',
        clientEntityId: 'offline-habit-1',
      }),
      buildQueuedMutation({
        type: 'updateHabit',
        scope: 'habits',
        endpoint: '/api/habits/offline-habit-1',
        method: 'PUT',
        payload: { title: 'Read later', relatedHabitId: 'offline-habit-1' },
        entityType: 'habit',
        targetEntityId: 'offline-habit-1',
      }),
    )

    const result = await flushQueuedMutations()

    expect(result).toEqual({
      succeeded: 2,
      failed: 0,
      remaining: 0,
      droppedMutations: [],
      replayState: 'idle',
    })

    expect(mocks.apiClient).toHaveBeenNthCalledWith(1, '/api/habits', {
      method: 'POST',
      body: JSON.stringify({ title: 'Read' }),
      idempotencyKey: expect.any(String),
    }, undefined)
    expect(mocks.apiClient).toHaveBeenNthCalledWith(2, '/api/habits/habit-1', {
      method: 'PUT',
      body: JSON.stringify({ title: 'Read later', relatedHabitId: 'habit-1' }),
      idempotencyKey: expect.any(String),
    }, undefined)

    expect(mocks.resolveOfflineEntity).toHaveBeenCalledWith('habit', 'offline-habit-1', 'habit-1')
    expect(mocks.replaceEntityReferences).toHaveBeenCalledWith('offline-habit-1', 'habit-1')
    expect(mocks.remove).toHaveBeenCalledTimes(2)
    expect(mocks.invalidateQueries).toHaveBeenCalled()
  })

  it('replays a persisted reorder after its producer completed before the queue rewrite', async () => {
    mocks.setOnline(true)
    mocks.replaceEntityReferences.mockImplementationOnce(() => {})
    mocks.getResolvedEntityId.mockImplementationOnce((_entityType, id) => Promise.resolve(id))
    mocks.queued.push(
      buildQueuedMutation({
        type: 'createHabit',
        scope: 'habits',
        endpoint: '/api/habits',
        method: 'POST',
        payload: { title: 'Read' },
        entityType: 'habit',
        clientEntityId: 'offline-habit-1',
      }),
      buildQueuedMutation({
        type: 'reorderHabits',
        scope: 'habits',
        endpoint: '/api/habits/reorder',
        method: 'PUT',
        payload: { positions: [{ habitId: 'offline-habit-1', position: 0 }] },
        dedupeKey: 'habits:reorder',
      }),
    )

    await flushQueuedMutations()
    expect(mocks.queued).toHaveLength(1)
    const persisted = JSON.parse(JSON.stringify(mocks.queued)) as PersistedQueuedMutation[]
    persisted[0]!.timestamp = Date.now() - 24 * 60 * 60 * 1000 - 1
    mocks.queued.splice(0, mocks.queued.length, ...persisted)

    const result = await flushQueuedMutations()

    expect(result.droppedMutations).toEqual([])
    expect(result.remaining).toBe(0)
    expect(mocks.apiClient).toHaveBeenCalledTimes(2)
    expect(mocks.apiClient).toHaveBeenLastCalledWith('/api/habits/reorder', {
      method: 'PUT',
      body: JSON.stringify({ positions: [{ habitId: 'habit-1', position: 0 }] }),
      idempotencyKey: expect.any(String),
    }, undefined)
  })

  it('flushes payload-only dependencies after earlier offline ids are rewritten', async () => {
    mocks.setOnline(true)
    mocks.apiClient.mockImplementation((endpoint: string) => {
      if (endpoint === '/api/tags') {
        return Promise.resolve({ id: 'tag-1' })
      }

      return Promise.resolve(null)
    })

    mocks.queued.push(
      buildQueuedMutation({
        type: 'createTag',
        scope: 'tags',
        endpoint: '/api/tags',
        method: 'POST',
        payload: { name: 'Focus', color: '#00ff00' },
        entityType: 'tag',
        clientEntityId: 'offline-tag-1',
      }),
      buildQueuedMutation({
        type: 'assignTags',
        scope: 'tags',
        endpoint: '/api/habits/habit-1/tags',
        method: 'PUT',
        payload: { tagIds: ['offline-tag-1'] },
        targetEntityId: 'habit-1',
        dependsOn: ['offline-tag-1'],
      }),
    )

    const result = await flushQueuedMutations()

    expect(result).toEqual({
      succeeded: 2,
      failed: 0,
      remaining: 0,
      droppedMutations: [],
      replayState: 'idle',
    })
    expect(mocks.apiClient).toHaveBeenNthCalledWith(1, '/api/tags', {
      method: 'POST',
      body: JSON.stringify({ name: 'Focus', color: '#00ff00' }),
      idempotencyKey: expect.any(String),
    }, undefined)
    expect(mocks.apiClient).toHaveBeenNthCalledWith(2, '/api/habits/habit-1/tags', {
      method: 'PUT',
      body: JSON.stringify({ tagIds: ['tag-1'] }),
      idempotencyKey: expect.any(String),
    }, undefined)
  })

  it('reports a Pro denial and continues replaying unrelated mutations without retrying the denial', async () => {
    vi.useFakeTimers()
    mocks.setOnline(true)
    const denied = buildQueuedMutation({
      type: 'createApiKey', scope: 'apiKeys', endpoint: '/api/api-keys',
      method: 'POST', payload: { name: 'Integration' },
    })
    const unrelated = buildQueuedMutation({
      type: 'updateHabit', scope: 'habits', endpoint: '/api/habits/habit-1',
      method: 'PUT', payload: { title: 'Read' },
    })
    mocks.queued.push(denied, unrelated)
    mocks.apiClient.mockRejectedValueOnce(createApiClientError(403, {
      error: 'This feature requires a Pro subscription.', errorCode: 'PAY_GATE',
    }, 'Forbidden'))
    const droppedListener = vi.fn()
    const unsubscribe = subscribeDroppedMutations(droppedListener)

    try {
      const result = await flushQueuedMutations()
      await vi.advanceTimersByTimeAsync(60_000)

      expect(result).toMatchObject({ succeeded: 1, failed: 1, remaining: 0, replayState: 'idle' })
      expect(result.droppedMutations).toMatchObject([{ id: denied.id, type: 'createApiKey' }])
      expect(droppedListener).toHaveBeenCalledExactlyOnceWith(result.droppedMutations[0])
      expect(useOfflineSyncStore.getState().drops).toEqual([result.droppedMutations[0]])
      expect(mocks.apiClient).toHaveBeenCalledTimes(2)
      expect(mocks.apiClient).toHaveBeenLastCalledWith(unrelated.endpoint, {
        method: 'PUT', body: JSON.stringify(unrelated.payload), idempotencyKey: unrelated.id,
      }, undefined)
      expect(mocks.queued).toEqual([])
      expect(canAutoFlush()).toBe(true)
    } finally {
      unsubscribe()
      cancelScheduledFlush()
      vi.useRealTimers()
    }
  })

  it.each([400, 404, 409, 410].flatMap((status) => [
    { status, message: `${status} rejected` }, { status, message: 'Write rejected' },
  ]))('drops replayed writes by status $status with message $message and continues', async ({ status, message }) => {
    mocks.setOnline(true)
    const update = buildQueuedMutation({ type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit'),
      method: 'PUT', payload: { title: 'Changed' } })
    const create = buildQueuedMutation({ type: 'createHabit', scope: 'habits', endpoint: API.habits.create,
      method: 'POST', payload: { title: 'New' }, entityType: 'habit', clientEntityId: 'offline-habit-conflict' })
    const next = buildQueuedMutation({ type: 'setName', scope: 'profile', endpoint: API.profile.name,
      method: 'PUT', payload: { name: 'Next' } })
    mocks.queued.push(update, create, next)
    mocks.apiClient.mockRejectedValueOnce(createApiClientError(status, null, message))
      .mockRejectedValueOnce(createApiClientError(status, null, message))
    const result = await flushQueuedMutations()
    expect(result).toMatchObject({ succeeded: 1, remaining: 0 })
    expect(result.droppedMutations).toMatchObject([
      { id: update.id, lastError: message }, { id: create.id, lastError: message },
    ])
    expect(mocks.clearOfflineEntity).toHaveBeenCalledWith('habit', 'offline-habit-conflict')
    expect(mocks.queued).toEqual([])
    expect(mocks.apiClient).toHaveBeenLastCalledWith(next.endpoint,
      expect.objectContaining({ idempotencyKey: next.id }), undefined)
  })

  it('keeps a transient error that mentions a status number queued', async () => {
    mocks.setOnline(true)
    const mutation = buildQueuedMutation({ type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit'),
      method: 'PUT', payload: { title: 'Changed' } })
    mocks.queued.push(mutation)
    mocks.apiClient.mockRejectedValueOnce(new Error('Connection lost after 400 milliseconds'))
    const result = await flushQueuedMutations()
    expect(result.droppedMutations).toEqual([])
    expect(mocks.queued).toMatchObject([{ id: mutation.id, retries: 1 }])
  })

  it.each([401, 403])('retains the queue on an HTTP %s session failure', async (status) => {
    mocks.setOnline(true)
    const mutation = buildQueuedMutation({
      type: 'updateHabit', scope: 'habits', endpoint: '/api/habits/habit-1',
      method: 'PUT', payload: { title: 'Read' },
    })
    mocks.queued.push(mutation, { ...mutation, id: 'unrelated' })
    mocks.apiClient.mockRejectedValueOnce(createApiClientError(status, null, 'Session expired'))

    const result = await flushQueuedMutations()

    expect(result).toMatchObject({ succeeded: 0, failed: 1, remaining: 2, replayState: 'stopped-for-auth' })
    expect(result.droppedMutations).toEqual([])
    expect(mocks.apiClient).toHaveBeenCalledTimes(1)
    expect(mocks.remove).not.toHaveBeenCalled()
    expect(canAutoFlush()).toBe(false)
  })

  it('stops flushing on unauthorized errors and leaves the remaining queue intact', async () => {
    vi.useFakeTimers()
    mocks.setOnline(true)
    mocks.apiClient.mockRejectedValue(new Error('Unauthorized'))

    const firstMutation = {
      ...buildQueuedMutation({
        type: 'updateHabit',
        scope: 'habits',
        endpoint: '/api/habits/habit-1',
        method: 'PUT',
        payload: { title: 'Blocked' },
        entityType: 'habit',
        targetEntityId: 'habit-1',
      }),
      id: 'update-1',
    }

    const secondMutation = {
      ...buildQueuedMutation({
        type: 'updateHabit',
        scope: 'habits',
        endpoint: '/api/habits/habit-2',
        method: 'PUT',
        payload: { title: 'Still queued' },
        entityType: 'habit',
        targetEntityId: 'habit-2',
      }),
      id: 'update-2',
    }

    mocks.queued.push(
      firstMutation,
      secondMutation,
    )

    const result = await flushQueuedMutations()

    expect(result).toEqual({
      succeeded: 0,
      failed: 1,
      remaining: 2,
      droppedMutations: [],
      replayState: 'stopped-for-auth',
    })
    expect(mocks.apiClient).toHaveBeenCalledTimes(1)
    expect(mocks.update).toHaveBeenCalledWith(firstMutation.id, {
      status: 'failed',
      lastError: 'Unauthorized',
    })
    expect(firstMutation.retries).toBe(0)
    expect(mocks.remove).not.toHaveBeenCalled()
    const queuedAfterStop = structuredClone(mocks.queued)
    try {
      await vi.advanceTimersByTimeAsync(60_000)
      expect(mocks.apiClient).toHaveBeenCalledTimes(1)
      expect(mocks.queued).toEqual(queuedAfterStop)
      expect(vi.getTimerCount()).toBe(0)
      expect(getReplayState()).toBe('stopped-for-auth')
      expect(canAutoFlush()).toBe(false)
    } finally {
      cancelScheduledFlush()
      vi.useRealTimers()
    }
  })

  it('reopens retained work after the authenticated session recovers', async () => {
    mocks.setOnline(true)
    mocks.apiClient
      .mockRejectedValueOnce(new Error('Forbidden'))
      .mockResolvedValueOnce(null)
    mocks.queued.push({
      ...buildQueuedMutation({
        type: 'updateHabit',
        scope: 'habits',
        endpoint: '/api/habits/habit-1',
        method: 'PUT',
        payload: { title: 'Retained' },
      }),
      id: 'retained-auth-row',
    })

    const stopped = await flushQueuedMutations()
    expect(stopped.replayState).toBe('stopped-for-auth')
    expect(getReplayState()).toBe('stopped-for-auth')
    expect(canAutoFlush()).toBe(false)

    resumeOfflineReplay()
    expect(canAutoFlush()).toBe(true)
    const resumed = await flushQueuedMutations()

    expect(resumed.replayState).toBe('idle')
    expect(mocks.apiClient).toHaveBeenCalledTimes(2)
    expect(mocks.queued).toHaveLength(0)
  })

  it('serializes concurrent flushes and honors cancellation through completion', async () => {
    mocks.setOnline(true)
    let resolveDelivery: ((value: null) => void) | undefined
    mocks.apiClient.mockImplementationOnce(
      () => new Promise<null>((resolve) => {
        resolveDelivery = resolve
      }),
    )
    mocks.queued.push({
      ...buildQueuedMutation({
        type: 'updateHabit',
        scope: 'habits',
        endpoint: '/api/habits/habit-1',
        method: 'PUT',
        payload: { title: 'One delivery' },
      }),
      id: 'single-flight',
    })

    const activeFlush = flushQueuedMutations()
    await Promise.resolve()
    const concurrentResult = await flushQueuedMutations()

    expect(concurrentResult.replayState).toBe('flushing')
    expect(mocks.apiClient).toHaveBeenCalledTimes(1)

    cancelScheduledFlush()
    resolveDelivery?.(null)
    const completedResult = await activeFlush

    expect(completedResult.replayState).toBe('idle')
    expect(canAutoFlush()).toBe(true)
  })

  it('keeps a cancelled rejected flush idle with retained work', async () => {
    mocks.setOnline(true)
    mocks.apiClient.mockRejectedValueOnce(new Error('Network request failed'))
    let rejectPersistence: ((error: Error) => void) | undefined
    mocks.persistQueryCache.mockImplementationOnce(
      () => new Promise<void>((_resolve, reject) => {
        rejectPersistence = reject
      }),
    )
    mocks.queued.push({
      ...buildQueuedMutation({
        type: 'updateHabit',
        scope: 'habits',
        endpoint: '/api/habits/habit-1',
        method: 'PUT',
        payload: { title: 'Retained' },
      }),
      id: 'cancelled-rejection',
    })

    const activeFlush = flushQueuedMutations()
    await new Promise<void>((resolve) => nativeSetImmediate(resolve))
    cancelScheduledFlush()
    rejectPersistence?.(new Error('Queue persistence failed'))

    await expect(activeFlush).rejects.toThrow('Queue persistence failed')
    expect(mocks.queued).toHaveLength(1)
    expect(canAutoFlush()).toBe(true)
  })

  it('drops a validation-rejected mutation, keeps flushing the rest, and reports the dropped one', async () => {
    mocks.setOnline(true)
    mocks.apiClient.mockImplementation((endpoint: string) => {
      if (endpoint === '/api/habits/habit-bad') {
        return Promise.reject(new Error('400 validation failed'))
      }
      return Promise.resolve({ id: 'habit-good' })
    })

    const droppedCandidate = {
      ...buildQueuedMutation({
        type: 'updateHabit',
        scope: 'habits',
        endpoint: '/api/habits/habit-bad',
        method: 'PUT',
        payload: { title: 'Rejected' },
        entityType: 'habit',
        clientEntityId: 'offline-habit-bad',
      }),
      id: 'update-bad',
    }

    const survivor = {
      ...buildQueuedMutation({
        type: 'updateHabit',
        scope: 'habits',
        endpoint: '/api/habits/habit-good',
        method: 'PUT',
        payload: { title: 'Accepted' },
        entityType: 'habit',
        targetEntityId: 'habit-good',
      }),
      id: 'update-good',
    }

    mocks.queued.push(droppedCandidate, survivor)

    const result = await flushQueuedMutations()

    expect(result).toMatchObject({
      succeeded: 1,
      failed: 1,
      remaining: 0,
      droppedMutations: [
        { id: 'update-bad', type: 'updateHabit', lastError: '400 validation failed', mutation: droppedCandidate },
      ],
      replayState: 'idle',
    })

    expect(mocks.apiClient).toHaveBeenNthCalledWith(
      1,
      '/api/habits/habit-bad',
      expect.objectContaining({ method: 'PUT' }),
      undefined,
    )
    expect(mocks.apiClient).toHaveBeenNthCalledWith(
      2,
      '/api/habits/habit-good',
      expect.objectContaining({ method: 'PUT' }),
      undefined,
    )

    expect(mocks.remove).toHaveBeenCalledWith('update-bad')
    expect(mocks.remove).toHaveBeenCalledWith('update-good')
    expect(mocks.clearOfflineEntity).toHaveBeenCalledWith('habit', 'offline-habit-bad')
    expect(mocks.queued).toHaveLength(0)
  })

  it('replays a retired persisted operation without current-scope invalidation', async () => {
    mocks.setOnline(true)
    const retiredType = ['delete', 'User', 'Fact'].join('')
    const endpoint = ['/api/user', '-facts/retired'].join('')
    mocks.queued.push({
      id: 'retired-operation',
      timestamp: Date.now(),
      type: retiredType,
      endpoint,
      method: 'DELETE',
      payload: null,
      retries: 0,
      maxRetries: 3,
      status: 'pending',
      dependsOn: [],
    })

    const result = await flushQueuedMutations()

    expect(mocks.apiClient).toHaveBeenCalledWith(
      endpoint,
      expect.objectContaining({ method: 'DELETE' }),
      undefined,
    )
    expect(mocks.invalidateQueries).not.toHaveBeenCalled()
    expect(result).toEqual({
      succeeded: 1,
      failed: 0,
      remaining: 0,
      droppedMutations: [],
      replayState: 'idle',
    })
  })

  it('refreshes calendar events after the queued timezone write reaches the server', async () => {
    mocks.setOnline(true)
    let settleTimezoneWrite!: () => void
    mocks.apiClient.mockReturnValueOnce(new Promise((resolve) => {
      settleTimezoneWrite = () => resolve(null)
    }))
    mocks.queued.push(buildQueuedMutation({
      type: 'setTimeZone',
      scope: 'profile',
      endpoint: '/api/profile/timezone',
      method: 'PUT',
      payload: { timeZone: 'Pacific/Kiritimati' },
    }))

    const flush = flushQueuedMutations()
    await vi.waitFor(() => expect(mocks.apiClient).toHaveBeenCalledTimes(1))
    expect(mocks.invalidateQueries).not.toHaveBeenCalled()
    settleTimezoneWrite()
    await flush

    expect(mocks.cancelQueries).toHaveBeenCalledWith({ queryKey: calendarKeys.all })
    expect(mocks.invalidateQueries.mock.calls).toEqual([
      [{ queryKey: calendarKeys.all }],
      [{ queryKey: ['profile'] }],
      [{ queryKey: ['gamification'], refetchType: 'none' }],
    ])
    expect(mocks.setQueryData).toHaveBeenCalledWith(['profile', 'detail'], expect.any(Function))
  })

  it.each([
    ['setName', API.profile.name, { name: 'New name' }, { name: 'Old name' }, { name: 'New name' }],
    ['setLanguage', API.profile.language, { language: 'pt-BR' }, { language: 'en' }, { language: 'pt-BR' }],
    ['setWeekStartDay', API.profile.weekStartDay, { weekStartDay: 1 }, { weekStartDay: 0 }, { weekStartDay: 1 }],
    ['setClockFormat', API.profile.clockFormat, { uses24HourClock: false }, { uses24HourClock: true }, { uses24HourClock: false }],
    ['setThemePreference', API.profile.themePreference, { themePreference: 'dark' }, { themePreference: 'light' }, { themePreference: 'dark' }],
    ['setTimeZone', API.profile.timezone, { timeZone: 'Pacific/Kiritimati' }, { timeZone: 'UTC' }, { timeZone: 'Pacific/Kiritimati' }],
    ['setAiSummary', API.profile.aiSummary, { enabled: true }, { aiSummaryEnabled: false }, { aiSummaryEnabled: true }],
    ['setProactiveAi', API.profile.proactiveAi, { enabled: true }, { proactiveAiEnabled: false }, { proactiveAiEnabled: true }],
    ['setMascotMotion', API.profile.mascotMotion, { enabled: false }, { mascotMotionEnabled: true }, { mascotMotionEnabled: false }],
    ['setMarketingConsent', API.profile.marketingConsent, { enabled: true }, { marketingEmailConsent: false }, { marketingEmailConsent: true }],
  ] as const)('reconciles %s after a stale reconnect profile refetch', async (type, endpoint, payload, staleFields, expectedFields) => {
    let cachedProfile: Record<string, unknown> = { name: 'Existing name', ...expectedFields }
    mocks.setQueryData.mockImplementation((_key, updater: (profile: Record<string, unknown>) => Record<string, unknown>) => {
      cachedProfile = updater(cachedProfile)
    })
    mocks.setOnline(true)
    let completeWrite!: () => void
    mocks.apiClient.mockReturnValueOnce(new Promise((resolve) => {
      completeWrite = () => resolve(null)
    }))
    mocks.queued.push(buildQueuedMutation({
      type,
      scope: 'profile',
      endpoint,
      method: 'PUT',
      payload,
    }))

    const flush = flushQueuedMutations()
    await vi.waitFor(() => expect(mocks.apiClient).toHaveBeenCalledTimes(1))
    cachedProfile = { ...cachedProfile, ...staleFields }
    expect(cachedProfile).toMatchObject(staleFields)
    completeWrite()
    await flush

    expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: profileKeys.all })
    expect(cachedProfile).toMatchObject(expectedFields)
  })

  it('keeps a replayed clock choice after late reconnect data and a failed final refetch', async () => {
    const profileClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    profileClient.setQueryData(profileKeys.detail(), { uses24HourClock: false })
    mocks.setQueryData.mockImplementation((key, updater) => profileClient.setQueryData(key, updater))
    mocks.invalidateQueries.mockImplementation((filters) => profileClient.invalidateQueries(filters))

    let completeLateGet!: (profile: { uses24HourClock: boolean }) => void
    const lateGet = new Promise<{ uses24HourClock: boolean }>((resolve) => {
      completeLateGet = resolve
    })
    const fetchProfile = vi.fn()
      .mockResolvedValueOnce({ uses24HourClock: true })
      .mockReturnValueOnce(lateGet)
      .mockRejectedValueOnce(new Error('Profile refetch failed'))
    const observer = new QueryObserver(profileClient, {
      queryKey: profileKeys.detail(),
      queryFn: fetchProfile,
    })
    const unsubscribe = observer.subscribe(() => undefined)

    try {
      await vi.waitFor(() => expect(profileClient.getQueryData(profileKeys.detail())).toEqual({ uses24HourClock: true }))
      void observer.refetch()
      await vi.waitFor(() => expect(fetchProfile).toHaveBeenCalledTimes(2))

      mocks.setOnline(true)
      let completeWrite!: () => void
      mocks.apiClient.mockReturnValueOnce(new Promise((resolve) => {
        completeWrite = () => resolve(null)
      }))
      mocks.queued.push(buildQueuedMutation({
        type: 'setClockFormat',
        scope: 'profile',
        endpoint: API.profile.clockFormat,
        method: 'PUT',
        payload: { uses24HourClock: false },
      }))

      const flush = flushQueuedMutations()
      await vi.waitFor(() => expect(mocks.apiClient).toHaveBeenCalledTimes(1))
      completeWrite()
      await flush
      await vi.waitFor(() => expect(observer.getCurrentResult().isError).toBe(true))
      completeLateGet({ uses24HourClock: true })
      await new Promise<void>((resolve) => nativeSetImmediate(resolve))

      expect(fetchProfile).toHaveBeenCalledTimes(3)
      expect(profileClient.getQueryData(profileKeys.detail())).toEqual({ uses24HourClock: false })
    } finally {
      unsubscribe()
      profileClient.clear()
    }
  })

  it('drops a rejected retired operation without classifying it as a current scope', async () => {
    mocks.setOnline(true)
    mocks.apiClient.mockRejectedValue(new Error('400 validation failed'))
    const retiredType = ['bulkDelete', 'User', 'Facts'].join('')
    mocks.queued.push({
      id: 'retired-rejected-operation',
      timestamp: Date.now(),
      type: retiredType,
      endpoint: ['/api/user', '-facts/bulk'].join(''),
      method: 'DELETE',
      payload: null,
      retries: 0,
      maxRetries: 3,
      status: 'pending',
      dependsOn: [],
    })

    const result = await flushQueuedMutations()

    expect(getMutationScope(retiredType)).toBeUndefined()
    expect(mocks.invalidateQueries).not.toHaveBeenCalled()
    expect(result.droppedMutations).toMatchObject([
      {
        id: 'retired-rejected-operation',
        type: retiredType,
        lastError: '400 validation failed',
      },
    ])
  })

  it('notifies subscribers on every dropped mutation and stops after unsubscribe', async () => {
    mocks.setOnline(true)
    mocks.apiClient.mockImplementation(() =>
      Promise.reject(new Error('400 validation failed')),
    )

    const dropped: { id: string; type: string }[] = []
    const unsubscribe = subscribeDroppedMutations((drop) => {
      dropped.push({ id: drop.id, type: drop.type })
    })

    mocks.queued.push({
      ...buildQueuedMutation({
        type: 'updateHabit',
        scope: 'habits',
        endpoint: '/api/habits/habit-bad',
        method: 'PUT',
        payload: { title: 'Rejected' },
        entityType: 'habit',
        clientEntityId: 'offline-habit-bad',
      }),
      id: 'notify-bad',
    })

    await flushQueuedMutations()

    expect(dropped).toEqual([{ id: 'notify-bad', type: 'updateHabit' }])

    unsubscribe()
    dropped.length = 0
    mocks.queued.push({
      ...buildQueuedMutation({
        type: 'updateHabit',
        scope: 'habits',
        endpoint: '/api/habits/habit-bad-2',
        method: 'PUT',
        payload: { title: 'Rejected again' },
        entityType: 'habit',
        clientEntityId: 'offline-habit-bad-2',
      }),
      id: 'notify-bad-2',
    })

    await flushQueuedMutations()

    expect(dropped).toEqual([])
  })

  it('publishes each completed flush result only to current subscribers', async () => {
    mocks.setOnline(true)
    const results: { succeeded: number; remaining: number }[] = []
    const unsubscribe = subscribeFlushResults((result) => {
      results.push({ succeeded: result.succeeded, remaining: result.remaining })
    })
    mocks.queued.push(buildQueuedMutation({
      type: 'updateHabit',
      scope: 'habits',
      endpoint: '/api/habits/habit-1',
      method: 'PUT',
      payload: { title: 'First' },
    }))

    await flushQueuedMutations()

    expect(results).toEqual([{ succeeded: 1, remaining: 0 }])
    unsubscribe()
    mocks.queued.push(buildQueuedMutation({
      type: 'updateHabit',
      scope: 'habits',
      endpoint: '/api/habits/habit-2',
      method: 'PUT',
      payload: { title: 'Second' },
    }))

    await flushQueuedMutations()

    expect(results).toEqual([{ succeeded: 1, remaining: 0 }])
  })

  it('rewrites nested array, object, and substring references when a temp id resolves online', async () => {
    mocks.setOnline(true)
    mocks.resolvedIds.set('offline-habit-1', 'habit-1')

    const mutation = buildQueuedMutation({
      type: 'updateHabit',
      scope: 'habits',
      endpoint: '/api/habits/offline-habit-1',
      method: 'PUT',
      payload: {
        related: ['offline-habit-1', { nested: 'offline-habit-1' }],
        note: 'see offline-habit-1 for details',
        order: 3,
        cleared: null,
      },
      entityType: 'habit',
      targetEntityId: 'offline-habit-1',
      clientEntityId: 'offline-habit-1',
      dependsOn: ['offline-habit-1'],
    })

    let executedWith: QueuedMutation | null = null
    await queueOrExecute({
      mutation,
      execute: (resolved) => {
        executedWith = resolved
        return Promise.resolve({ ok: true })
      },
      queuedResult: { queued: true as const },
    })

    expect(executedWith).not.toBeNull()
    const resolved = executedWith as unknown as QueuedMutation
    expect(resolved.endpoint).toBe('/api/habits/habit-1')
    expect(resolved.targetEntityId).toBe('habit-1')
    expect(resolved.clientEntityId).toBe('habit-1')
    expect(resolved.dependsOn).toEqual(['habit-1'])
    expect(resolved.payload).toEqual({
      related: ['habit-1', { nested: 'habit-1' }],
      note: 'see habit-1 for details',
      order: 3,
      cleared: null,
    })
  })

  it.each(transientTransportFailures)('queues an online mutation after a transient transport failure: $message', async (error) => {
    mocks.setOnline(true)
    const queuedAck = { queued: true as const }

    const result = await queueOrExecute({
      mutation: buildQueuedMutation({
        type: 'updateHabit',
        scope: 'habits',
        endpoint: '/api/habits/habit-1',
        method: 'PUT',
        payload: { title: 'Retry' },
      }),
      execute: () => Promise.reject(error),
      queuedResult: queuedAck,
    })

    expect(result).toBe(queuedAck)
    expect(mocks.enqueue).toHaveBeenCalledTimes(1)
    expect(mocks.queued).toMatchObject([{ status: 'failed', lastError: error.message, retries: 1 }])
  })

  it('does not persist a non-replayable mutation after an online network failure', async () => {
    mocks.setOnline(true)

    await expect(queueOrExecute({
      mutation: buildQueuedMutation({
        type: 'bulkCascadeDeleteHabits',
        scope: 'habits',
        endpoint: '/api/habits/habit-1',
        method: 'DELETE',
        payload: null,
      }),
      execute: () => Promise.reject(new TypeError('Network request failed')),
      queuedResult: { queued: true as const },
    })).rejects.toThrow('Network request failed')

    expect(mocks.enqueue).not.toHaveBeenCalled()
    expect(mocks.queued).toEqual([])
  })

  it.each([
    ['bulkCascadeDeleteHabits', 'released-cascade-delete', '/api/habits/habit-1'],
  ] as const)(
    'retires a released-format %s row without network execution',
    async (type, id, endpoint) => {
      const dropped: { id: string; type: string; lastError: string | null }[] = []
      const unsubscribe = subscribeDroppedMutations((mutation) => dropped.push(mutation))
      mocks.queued.push({
        ...buildQueuedMutation({
          type,
          scope: 'habits',
          endpoint,
          method: 'DELETE',
          payload: null,
        }),
        id,
      })
      mocks.setOnline(true)

      const result = await flushQueuedMutations()
      unsubscribe()

      expect(mocks.apiClient).not.toHaveBeenCalled()
      expect(result).toEqual({
        succeeded: 0,
        failed: 1,
        remaining: 0,
        droppedMutations: [{
          id,
          type,
          lastError: 'Automatic replay is blocked for this mutation while offline',
          mutation: expect.objectContaining({ type }),
        }],
        replayState: 'idle',
      })
      expect(dropped).toEqual(result.droppedMutations)
    },
  )

  it('settles a repeated single delete when the habit is already gone', async () => {
    const mutation = buildQueuedMutation({
      type: 'deleteHabit', scope: 'habits', endpoint: API.habits.delete('habit-1'),
      method: 'DELETE', payload: null, entityType: 'habit', targetEntityId: 'habit-1',
    })
    mocks.queued.push(mutation)
    mocks.setOnline(true)
    mocks.apiClient.mockRejectedValueOnce(createApiClientError(404, {
      error: 'Habit not found.', errorCode: 'HABIT_NOT_FOUND',
    }, 'Request failed: 404'))

    expect(await flushQueuedMutations()).toMatchObject({
      succeeded: 1, failed: 0, remaining: 0, droppedMutations: [],
    })
    expect(mocks.clearOfflineEntity).toHaveBeenCalledWith('habit', 'habit-1')
    expect(mocks.captureError).not.toHaveBeenCalled()
  })

  it.each([
    { type: 'updateHabit', method: 'PUT', status: 404, errorCode: 'HABIT_NOT_FOUND' },
    { type: 'restoreHabit', method: 'POST', status: 404, errorCode: 'HABIT_NOT_FOUND' },
    { type: 'deleteHabit', method: 'DELETE', status: 404, errorCode: 'ROUTE_NOT_FOUND' },
    { type: 'deleteHabit', method: 'DELETE', status: 403, errorCode: 'NO_PERMISSION' },
  ] as const)('keeps $type failures visible for $status $errorCode', async ({ type, method, status, errorCode }) => {
    mocks.queued.push(buildQueuedMutation({
      type, scope: 'habits', endpoint: API.habits.delete('habit-1'),
      method, payload: null, entityType: 'habit', targetEntityId: 'habit-1',
    }))
    mocks.setOnline(true)
    mocks.apiClient.mockRejectedValueOnce(createApiClientError(status, {
      error: 'Request failed.', errorCode,
    }, `Request failed: ${status}`))

    expect(await flushQueuedMutations()).toMatchObject({ succeeded: 0, failed: 1 })
  })

  it('keeps released-format single deletes replayable', async () => {
    const mutation = {
      ...buildQueuedMutation({
        type: 'deleteHabit',
        scope: 'habits',
        endpoint: '/api/habits/habit-1',
        method: 'DELETE',
        payload: null,
        targetEntityId: 'habit-1',
      }),
      id: 'released-delete-habit',
    }
    mocks.queued.push(mutation)
    mocks.setOnline(true)

    const result = await flushQueuedMutations()

    expect(isAutomaticReplayBlocked('deleteHabit')).toBe(false)
    expect(mocks.apiClient).toHaveBeenCalledWith(
      '/api/habits/habit-1',
      expect.objectContaining({ idempotencyKey: mutation.id }),
      undefined,
    )
    expect(result).toEqual({
      succeeded: 1,
      failed: 0,
      remaining: 0,
      droppedMutations: [],
      replayState: 'idle',
    })
  })

  it('marks a tombstone when a delete mutation is queued offline', async () => {
    mocks.setOnline(false)

    await queueOrExecute({
      mutation: buildQueuedMutation({
        type: 'deleteHabit',
        scope: 'habits',
        endpoint: '/api/habits/habit-7',
        method: 'DELETE',
        payload: undefined,
        entityType: 'habit',
        targetEntityId: 'habit-7',
      }),
      execute: () => Promise.resolve(undefined),
      queuedResult: { queued: true as const },
    })

    expect(mocks.markOfflineTombstone).toHaveBeenCalledWith('habit', 'habit-7', true)
  })

  it('clears the temp entity when a flushed create returns no server id', async () => {
    mocks.setOnline(true)
    mocks.apiClient.mockResolvedValue({ id: '' })

    mocks.queued.push(
      buildQueuedMutation({
        type: 'createHabit',
        scope: 'habits',
        endpoint: '/api/habits',
        method: 'POST',
        payload: { title: 'Read' },
        entityType: 'habit',
        clientEntityId: 'offline-habit-x',
      }),
    )

    await flushQueuedMutations()

    expect(mocks.clearOfflineEntity).toHaveBeenCalledWith('habit', 'offline-habit-x')
    expect(mocks.resolveOfflineEntity).not.toHaveBeenCalled()
  })

  it('clears the deleted entity when a delete flush succeeds', async () => {
    mocks.setOnline(true)
    mocks.apiClient.mockResolvedValue(null)

    mocks.queued.push(
      buildQueuedMutation({
        type: 'deleteHabit',
        scope: 'habits',
        endpoint: '/api/habits/habit-9',
        method: 'DELETE',
        payload: undefined,
        entityType: 'habit',
        targetEntityId: 'habit-9',
      }),
    )

    await flushQueuedMutations()

    expect(mocks.clearOfflineEntity).toHaveBeenCalledWith('habit', 'habit-9')
  })

  it('marks a temp entity failed on a retryable non-transient error without dropping it', async () => {
    mocks.setOnline(true)
    mocks.apiClient.mockRejectedValue(new Error('500 internal server error'))

    mocks.queued.push({
      ...buildQueuedMutation({
        type: 'createHabit',
        scope: 'habits',
        endpoint: '/api/habits',
        method: 'POST',
        payload: { title: 'Read' },
        entityType: 'habit',
        clientEntityId: 'offline-habit-y',
      }),
      id: 'create-retry',
    })

    const result = await flushQueuedMutations()

    expect(result.failed).toBe(1)
    expect(result.droppedMutations).toMatchObject([])
    expect(mocks.setOfflineEntityStatus).toHaveBeenCalledWith(
      'habit',
      'offline-habit-y',
      'failed',
      '500 internal server error',
    )
    expect(mocks.remove).not.toHaveBeenCalled()
  })

  it('skips a mutation that vanished from the queue between snapshot and processing', async () => {
    mocks.setOnline(true)
    const phantom = { ...buildQueuedMutation({
      type: 'updateHabit',
      scope: 'habits',
      endpoint: '/api/habits/gone',
      method: 'PUT',
      payload: { title: 'Gone' },
    }), id: 'phantom-1' }
    mocks.getAll.mockReturnValueOnce([phantom])

    const result = await flushQueuedMutations()

    expect(result).toEqual({ succeeded: 0, failed: 0, remaining: 0, droppedMutations: [], replayState: 'idle' })
    expect(mocks.apiClient).not.toHaveBeenCalled()
  })

  describe('transient-failure backoff', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      cancelScheduledFlush()
      vi.useRealTimers()
    })

    it('reports a dropped mutation to Sentry when the API fails to process it for the last time', async () => {
      mocks.setOnline(true)
      const error = new ApiClientError(500, 'Server error')
      mocks.apiClient.mockRejectedValueOnce(error)
      const mutation = { ...buildQueuedMutation({
        type: 'updateHabit', scope: 'habits', endpoint: '/api/habits/habit-1', method: 'PUT',
        payload: { title: 'Updated' }, entityType: 'habit', targetEntityId: 'habit-1',
      }), maxRetries: 1 }
      mocks.queued.push(mutation)
      const result = await flushQueuedMutations()
      expect(result.droppedMutations.map((dropped) => dropped.id)).toEqual([mutation.id])
      expect(useOfflineSyncStore.getState().drops.map((dropped) => dropped.id)).toEqual([mutation.id])
      expect(captureError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        message: `Offline mutation dropped: ${mutation.type}: ${error.message}`,
      }))
    })

    it.each(transientTransportFailures)('backs off after a transient transport failure without draining later mutations: $message', async (error) => {
      mocks.setOnline(true)
      mocks.apiClient.mockRejectedValueOnce(error)
      const mutation = buildQueuedMutation({
        type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit-1'),
        method: 'PUT', payload: { title: 'Retry' },
      })
      const laterMutation = buildQueuedMutation({
        type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit-2'),
        method: 'PUT', payload: { title: 'Later' },
      })
      mocks.queued.push(mutation, laterMutation)

      expect(await flushQueuedMutations()).toEqual({
        succeeded: 0, failed: 0, remaining: 2, droppedMutations: [], replayState: 'waiting-on-backoff',
      })
      expect(mocks.queued).toMatchObject([
        { id: mutation.id, retries: 1, status: 'failed', lastError: error.message },
        { id: laterMutation.id, retries: 0 },
      ])
      expect(mocks.apiClient).toHaveBeenCalledTimes(1)
      expect(captureError).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(2_000)

      expect(mocks.queued).toEqual([])
      expect(mocks.apiClient).toHaveBeenCalledTimes(3)
      expect(mocks.apiClient.mock.calls[1]?.[1]?.idempotencyKey).toBe(mutation.id)
      expect(useOfflineSyncStore.getState().drops).toEqual([])
    })

    it('keeps the retry count when token refresh loses the network and retries with the same key', async () => {
      mocks.setOnline(true)
      const mutation = { ...buildQueuedMutation({ type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit'),
        method: 'PUT', payload: { title: 'Retry' } }), retries: 1 }
      mocks.queued.push(mutation)
      const refreshError = new TypeError('Network request failed')
      refreshError.name = 'AuthRefreshNetworkError'
      mocks.apiClient.mockRejectedValueOnce(refreshError)
      const result = await flushQueuedMutations()
      expect(result).toMatchObject({ remaining: 1, replayState: 'waiting-on-backoff' })
      expect(mocks.queued).toMatchObject([{ id: mutation.id, retries: 1 }])
      await vi.advanceTimersByTimeAsync(2_000)
      expect(mocks.apiClient).toHaveBeenCalledTimes(2)
      for (const [, options] of mocks.apiClient.mock.calls) expect(options?.idempotencyKey).toBe(mutation.id)
      expect(mocks.queued).toEqual([])
    })

    it('schedules a backoff re-flush after a transient network failure and recovers', async () => {
      mocks.setOnline(true)
      mocks.apiClient.mockRejectedValueOnce(new Error('Network request failed'))

      mocks.queued.push({
        ...buildQueuedMutation({
          type: 'updateHabit',
          scope: 'habits',
          endpoint: '/api/habits/habit-1',
          method: 'PUT',
          payload: { title: 'Retry me' },
          entityType: 'habit',
          targetEntityId: 'habit-1',
        }),
        id: 'update-1',
      })

      const firstRun = await flushQueuedMutations()
      expect(firstRun).toEqual({ succeeded: 0, failed: 0, remaining: 1, droppedMutations: [], replayState: 'waiting-on-backoff' })
      expect(mocks.queued[0]?.retries).toBe(1)
      expect(mocks.apiClient).toHaveBeenCalledTimes(1)

      await vi.advanceTimersByTimeAsync(2_000)

      expect(mocks.apiClient).toHaveBeenCalledTimes(2)
      expect(mocks.queued).toHaveLength(0)
    })

    it('keeps backoff after earlier rows succeed before a network failure', async () => {
      mocks.setOnline(true)
      mocks.apiClient
        .mockResolvedValueOnce(null)
        .mockRejectedValueOnce(new Error('Network request failed'))
        .mockResolvedValueOnce(null)
      for (const suffix of ['first', 'second']) {
        mocks.queued.push({
          ...buildQueuedMutation({
            type: 'updateHabit',
            scope: 'habits',
            endpoint: `/api/habits/${suffix}`,
            method: 'PUT',
            payload: { title: suffix },
            entityType: 'habit',
            targetEntityId: suffix,
          }),
          id: `update-${suffix}`,
        })
      }

      await flushQueuedMutations()

      expect(mocks.apiClient).toHaveBeenCalledTimes(2)
      expect(canAutoFlush()).toBe(false)
      await vi.advanceTimersByTimeAsync(1_999)
      expect(mocks.apiClient).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(1)
      expect(mocks.apiClient).toHaveBeenCalledTimes(3)
    })

    it('keeps timer ownership while fresh connectivity is pending', async () => {
      mocks.setOnline(true)
      mocks.apiClient.mockRejectedValue(new Error('Network request failed'))
      mocks.queued.push({
        ...buildQueuedMutation({
          type: 'updateHabit',
          scope: 'habits',
          endpoint: '/api/habits/habit-1',
          method: 'PUT',
          payload: { title: 'Retry me' },
          entityType: 'habit',
          targetEntityId: 'habit-1',
        }),
        id: 'update-1',
      })

      await flushQueuedMutations()

      let resolveConnectivity: ((online: boolean) => void) | undefined
      mocks.getCurrentConnectivity.mockImplementationOnce(
        () => new Promise<boolean>((resolve) => {
          resolveConnectivity = resolve
        }),
      )
      const hookFlushes: Promise<unknown>[] = []
      const unsubscribe = subscribeReplayState((state) => {
        if (state === 'idle' && mocks.count() > 0) {
          hookFlushes.push(flushQueuedMutations())
        }
      })

      await vi.advanceTimersByTimeAsync(2_000)

      expect(mocks.getCurrentConnectivity).toHaveBeenCalledTimes(1)
      expect(mocks.apiClient).toHaveBeenCalledTimes(1)
      expect(mocks.queued[0]?.retries).toBe(1)

      resolveConnectivity?.(false)
      await Promise.resolve()
      await Promise.all(hookFlushes)

      expect(mocks.apiClient).toHaveBeenCalledTimes(1)
      expect(mocks.queued[0]?.retries).toBe(1)
      unsubscribe()
    })

    it('schedules backoff when queue persistence rejects with pending work', async () => {
      mocks.setOnline(true)
      mocks.apiClient.mockRejectedValueOnce(new Error('Network request failed'))
      mocks.persistQueryCache.mockRejectedValueOnce(new Error('Queue persistence failed'))
      mocks.queued.push({
        ...buildQueuedMutation({
          type: 'updateHabit',
          scope: 'habits',
          endpoint: '/api/habits/habit-1',
          method: 'PUT',
          payload: { title: 'Retry me' },
          entityType: 'habit',
          targetEntityId: 'habit-1',
        }),
        id: 'update-1',
      })

      await expect(flushQueuedMutations()).rejects.toThrow('Queue persistence failed')
      expect(canAutoFlush()).toBe(false)
      expect(mocks.apiClient).toHaveBeenCalledTimes(1)

      await vi.advanceTimersByTimeAsync(1_999)
      expect(mocks.apiClient).toHaveBeenCalledTimes(1)

      await vi.advanceTimersByTimeAsync(1)
      expect(mocks.apiClient).toHaveBeenCalledTimes(2)
      expect(mocks.queued).toHaveLength(0)
    })

    it('settles and reports a second persistence rejection from a timer retry', async () => {
      mocks.setOnline(true)
      mocks.apiClient.mockRejectedValue(new Error('Network request failed'))
      mocks.persistQueryCache
        .mockRejectedValueOnce(new Error('Initial queue persistence failed'))
        .mockRejectedValueOnce(new Error('Timer queue persistence failed'))
      mocks.queued.push({
        ...buildQueuedMutation({
          type: 'updateHabit',
          scope: 'habits',
          endpoint: '/api/habits/habit-1',
          method: 'PUT',
          payload: { title: 'Retry me' },
          entityType: 'habit',
          targetEntityId: 'habit-1',
        }),
        id: 'update-1',
      })

      const unhandledRejections: unknown[] = []
      const recordUnhandledRejection = (reason: unknown) => {
        unhandledRejections.push(reason)
      }
      process.on('unhandledRejection', recordUnhandledRejection)

      try {
        await expect(flushQueuedMutations()).rejects.toThrow('Initial queue persistence failed')
        await vi.advanceTimersByTimeAsync(2_000)
        await waitForCapturedError()
        expect(mocks.captureError).toHaveBeenCalledWith(
          expect.objectContaining({ message: 'Timer queue persistence failed' }),
        )

        expect(unhandledRejections).toEqual([])
        expect(canAutoFlush()).toBe(false)
      } finally {
        process.off('unhandledRejection', recordUnhandledRejection)
      }
    })

    it('keeps a mutation through more lost connections than the mutation retry limit', async () => {
      mocks.setOnline(true)
      mocks.apiClient.mockRejectedValue(new TypeError('Network request failed'))
      const dropped: { id: string; type: string }[] = []
      const unsubscribe = subscribeDroppedMutations((mutation) => {
        dropped.push({ id: mutation.id, type: mutation.type })
      })

      mocks.queued.push({
        ...buildQueuedMutation({
          type: 'updateHabit',
          scope: 'habits',
          endpoint: '/api/habits/habit-1',
          method: 'PUT',
          payload: { title: 'Walk' },
        }),
        id: 'lost-connection',
      })

      await flushQueuedMutations()
      for (const wait of [2_000, 4_000, 8_000]) await vi.advanceTimersByTimeAsync(wait)

      expect(mocks.apiClient).toHaveBeenCalledTimes(4)
      expect(mocks.queued).toMatchObject([{ id: 'lost-connection', retries: 1, status: 'failed' }])
      mocks.apiClient.mockResolvedValue(null)
      await vi.advanceTimersByTimeAsync(16_000)

      expect(mocks.apiClient).toHaveBeenCalledTimes(5)
      expect(mocks.count()).toBe(0)
      expect(dropped).toEqual([])
      unsubscribe()
    })

    it.each([
      { type: 'deleteHabit' as const, endpoint: '/api/habits/habit-1', payload: null },
      { type: 'bulkDeleteHabits' as const, endpoint: '/api/habits/bulk', payload: { habitIds: ['habit-1'] } },
    ])('tells Undo that a $type can have reached the API when each response is lost', async ({ type, endpoint, payload }) => {
      mocks.setOnline(true)
      const serverHabits = new Set(['habit-1'])
      let loseFinalResponse!: () => void
      mocks.apiClient
        .mockRejectedValueOnce(new TypeError('Network request failed'))
        .mockRejectedValueOnce(new TypeError('Network request failed'))
        .mockImplementationOnce(() => new Promise((_resolve, reject) => {
          serverHabits.delete('habit-1')
          loseFinalResponse = () => reject(new TypeError('Network request failed'))
        }))
      const mutation = buildQueuedMutation({
        type,
        scope: 'habits',
        endpoint,
        method: 'DELETE',
        payload,
        entityType: type === 'deleteHabit' ? 'habit' : undefined,
        targetEntityId: type === 'deleteHabit' ? 'habit-1' : undefined,
      })
      mocks.queued.push(mutation)

      await flushQueuedMutations()
      await vi.advanceTimersByTimeAsync(2_000)
      const finalReplay = vi.advanceTimersByTimeAsync(4_000)
      await vi.waitFor(() => expect(mocks.apiClient).toHaveBeenCalledTimes(3))
      const undo = cancelQueuedDeleteForUndo(mutation.id)
      expect(mocks.getById(mutation.id)?.status).toBe('syncing')
      loseFinalResponse()
      await finalReplay

      expect(await undo).toBe('uncertain')
      expect(serverHabits.has('habit-1')).toBe(false)
      expect(mocks.queued).toHaveLength(0)
    })

    it('cancelScheduledFlush prevents a pending retry from firing', async () => {
      mocks.setOnline(true)
      mocks.apiClient.mockRejectedValue(new Error('Network request failed'))

      mocks.queued.push({
        ...buildQueuedMutation({
          type: 'updateHabit',
          scope: 'habits',
          endpoint: '/api/habits/habit-1',
          method: 'PUT',
          payload: { title: 'Retry me' },
          entityType: 'habit',
          targetEntityId: 'habit-1',
        }),
        id: 'update-1',
      })

      await flushQueuedMutations()
      expect(mocks.apiClient).toHaveBeenCalledTimes(1)

      cancelScheduledFlush()
      await vi.advanceTimersByTimeAsync(60_000)

      expect(mocks.apiClient).toHaveBeenCalledTimes(1)
    })

    it('resets backoff without re-flushing when the queue empties before the retry fires', async () => {
      mocks.setOnline(true)
      mocks.apiClient.mockRejectedValueOnce(new Error('Network request failed'))

      mocks.queued.push({
        ...buildQueuedMutation({
          type: 'updateHabit',
          scope: 'habits',
          endpoint: '/api/habits/habit-1',
          method: 'PUT',
          payload: { title: 'Retry me' },
          entityType: 'habit',
          targetEntityId: 'habit-1',
        }),
        id: 'update-1',
      })

      await flushQueuedMutations()
      expect(mocks.apiClient).toHaveBeenCalledTimes(1)
      expect(getReplayState()).toBe('waiting-on-backoff')

      mocks.queued.length = 0

      await vi.advanceTimersByTimeAsync(2_000)

      expect(mocks.apiClient).toHaveBeenCalledTimes(1)
      expect(getReplayState()).toBe('idle')
      expect(canAutoFlush()).toBe(true)
    })

    it('backs off a no-progress dependency pass instead of replaying immediately', async () => {
      mocks.setOnline(true)
      mocks.queued.push({
        ...buildQueuedMutation({
          type: 'updateHabit',
          scope: 'habits',
          endpoint: '/api/habits/offline-habit-stuck',
          method: 'PUT',
          payload: { title: 'Blocked' },
          entityType: 'habit',
          targetEntityId: 'offline-habit-stuck',
        }),
        id: 'dependency-blocked',
      })

      const firstRun = await flushQueuedMutations()

      expect(firstRun.remaining).toBe(1)
      expect(mocks.apiClient).not.toHaveBeenCalled()
      const callsBeforeTimer = mocks.getAll.mock.calls.length
      await vi.advanceTimersByTimeAsync(1_999)
      expect(mocks.getAll).toHaveBeenCalledTimes(callsBeforeTimer)
      await vi.advanceTimersByTimeAsync(1)
      expect(mocks.getAll.mock.calls.length).toBeGreaterThan(callsBeforeTimer)
    })

    it('drops an expired orphan dependency but preserves a live producer', async () => {
      mocks.setOnline(true)
      const oldTimestamp = Date.now() - 24 * 60 * 60 * 1000 - 1
      mocks.apiClient.mockRejectedValueOnce(new Error('500 internal server error'))
      mocks.queued.push(
        {
          ...buildQueuedMutation({
            type: 'createHabit',
            scope: 'habits',
            endpoint: '/api/habits',
            method: 'POST',
            payload: { title: 'Producer' },
            entityType: 'habit',
            clientEntityId: 'offline-habit-live',
          }),
          id: 'producer',
          timestamp: oldTimestamp,
        },
        {
          ...buildQueuedMutation({
            type: 'updateHabit',
            scope: 'habits',
            endpoint: '/api/habits/offline-habit-live',
            method: 'PUT',
            payload: { title: 'Dependent' },
            entityType: 'habit',
            targetEntityId: 'offline-habit-live',
          }),
          id: 'dependent',
          timestamp: oldTimestamp,
        },
      )

      const liveProducerRun = await flushQueuedMutations()
      expect(liveProducerRun.droppedMutations).toEqual([])
      expect(mocks.queued.map((mutation) => mutation.id)).toEqual(['producer', 'dependent'])
      cancelScheduledFlush()

      mocks.queued.splice(0, 1)
      const orphanRun = await flushQueuedMutations()
      expect(orphanRun.droppedMutations).toMatchObject([
        expect.objectContaining({ id: 'dependent', type: 'updateHabit' }),
      ])
    })

    it('removes an orphan habit from a reorder and sends the remaining positions', async () => {
      mocks.setOnline(true)
      const drops: string[] = []
      const unsubscribe = subscribeDroppedMutations((dropped) => drops.push(dropped.id))
      const mutation = {
        ...buildQueuedMutation({
          type: 'reorderHabits',
          scope: 'habits',
          endpoint: '/api/habits/reorder',
          method: 'PUT',
          payload: { positions: [
            { habitId: 'offline-habit-orphan', position: 0 },
            { habitId: 'habit-2', position: 1 },
          ] },
          dedupeKey: 'habits:reorder',
        }),
        timestamp: Date.now() - 24 * 60 * 60 * 1000 - 1,
      }
      mocks.queued.push(mutation)

      const result = await flushQueuedMutations()
      unsubscribe()

      expect(result.succeeded).toBe(1)
      expect(result.failed).toBe(0)
      expect(result.remaining).toBe(0)
      expect(result.droppedMutations).toEqual([])
      expect(drops).toEqual([])
      expect(useOfflineSyncStore.getState().drops).toHaveLength(0)
      expect(mocks.apiClient).toHaveBeenCalledTimes(1)
      expect(mocks.apiClient).toHaveBeenCalledWith('/api/habits/reorder', {
        method: 'PUT',
        body: JSON.stringify({ positions: [{ habitId: 'habit-2', position: 1 }] }),
        idempotencyKey: mutation.id,
      }, undefined)
      expect(mocks.captureError).toHaveBeenCalledTimes(1)
      expect(mocks.captureError).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Offline mutation reorderHabits: pruned orphan positions (1)' }),
      )
    })

    it('reports a real failure after pruning an orphan habit from a reorder', async () => {
      mocks.setOnline(true)
      const drops: string[] = []
      const unsubscribe = subscribeDroppedMutations((dropped) => drops.push(dropped.id))
      const mutation = {
        ...buildQueuedMutation({
          type: 'reorderHabits',
          scope: 'habits',
          endpoint: '/api/habits/reorder',
          method: 'PUT',
          payload: { positions: [
            { habitId: 'offline-habit-orphan', position: 0 },
            { habitId: 'habit-2', position: 1 },
          ] },
          dedupeKey: 'habits:reorder',
        }),
        timestamp: Date.now() - 24 * 60 * 60 * 1000 - 1,
      }
      mocks.queued.push(mutation)
      mocks.apiClient.mockRejectedValueOnce(new Error('400 validation failed'))

      const result = await flushQueuedMutations()
      unsubscribe()

      expect(result.succeeded).toBe(0)
      expect(result.failed).toBe(1)
      expect(result.droppedMutations).toMatchObject([{
        id: mutation.id,
        lastError: '400 validation failed',
      }])
      expect(drops).toEqual([mutation.id])
      expect(useOfflineSyncStore.getState().drops).toEqual([expect.objectContaining({
        id: mutation.id,
        lastError: '400 validation failed',
      })])
      expect(mocks.captureError).toHaveBeenCalledTimes(2)
      expect(mocks.captureError).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Offline mutation reorderHabits: pruned orphan positions (1)' }),
      )
      expect(mocks.captureError).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Offline mutation dropped: reorderHabits: 400 validation failed' }),
      )
    })

    it('does not send a reorder when every position is orphaned', async () => {
      mocks.setOnline(true)
      const drops: string[] = []
      const unsubscribe = subscribeDroppedMutations((dropped) => drops.push(dropped.id))
      mocks.queued.push({
        ...buildQueuedMutation({
          type: 'reorderHabits',
          scope: 'habits',
          endpoint: '/api/habits/reorder',
          method: 'PUT',
          payload: { positions: [{ habitId: 'offline-habit-orphan', position: 0 }] },
        }),
        timestamp: Date.now() - 24 * 60 * 60 * 1000 - 1,
      })

      const result = await flushQueuedMutations()
      unsubscribe()

      expect(result.remaining).toBe(0)
      expect(result.droppedMutations[0]?.lastError).toBe('No resolvable habit positions remain in reorder')
      expect(drops).toHaveLength(1)
      expect(useOfflineSyncStore.getState().drops).toHaveLength(1)
      expect(mocks.apiClient).not.toHaveBeenCalled()
    })

    it('does not treat user text beginning with offline as an entity reference', async () => {
      mocks.setOnline(true)
      mocks.queued.push({
        ...buildQueuedMutation({
          type: 'updateTag',
          scope: 'tags',
          endpoint: '/api/tags/tag-1',
          method: 'PUT',
          payload: { name: 'offline-work' },
          entityType: 'tag',
          targetEntityId: 'tag-1',
        }),
        id: 'tag-name',
      })

      const result = await flushQueuedMutations()

      expect(result.succeeded).toBe(1)
      expect(mocks.apiClient).toHaveBeenCalledWith(
        '/api/tags/tag-1',
        expect.anything(),
        undefined,
      )
    })
  })

  describe('stress replay, crash recovery, timeout, and dependency ordering', () => {
    it('replays 120 queued mutations in enqueue order, applying every one with none dropped', async () => {
      mocks.setOnline(true)
      const flushOrder: string[] = []
      mocks.apiClient.mockImplementation((endpoint: string) => {
        flushOrder.push(endpoint)
        return Promise.resolve(null)
      })

      const total = 120
      const expectedOrder: string[] = []
      for (let index = 0; index < total; index += 1) {
        const endpoint = `/api/habits/habit-${index}`
        expectedOrder.push(endpoint)
        mocks.queued.push({
          ...buildQueuedMutation({
            type: 'updateHabit',
            scope: 'habits',
            endpoint,
            method: 'PUT',
            payload: { title: `Habit ${index}` },
            entityType: 'habit',
            targetEntityId: `habit-${index}`,
          }),
          id: `update-${index}`,
        })
      }

      const result = await flushQueuedMutations()

      expect(result).toEqual({ succeeded: total, failed: 0, remaining: 0, droppedMutations: [], replayState: 'idle' })
      expect(flushOrder).toEqual(expectedOrder)
      expect(mocks.queued).toHaveLength(0)
    })

    it('resumes a flush interrupted by a mid-batch network drop without re-applying already-synced mutations', async () => {
      mocks.setOnline(true)
      const flushOrder: string[] = []
      let dropThirdOnce = true
      mocks.apiClient.mockImplementation((endpoint: string) => {
        flushOrder.push(endpoint)
        if (endpoint === '/api/habits/habit-c' && dropThirdOnce) {
          dropThirdOnce = false
          return Promise.reject(new Error('Network request failed'))
        }
        return Promise.resolve(null)
      })

      for (const suffix of ['a', 'b', 'c', 'd']) {
        mocks.queued.push({
          ...buildQueuedMutation({
            type: 'updateHabit',
            scope: 'habits',
            endpoint: `/api/habits/habit-${suffix}`,
            method: 'PUT',
            payload: { title: suffix },
            entityType: 'habit',
            targetEntityId: `habit-${suffix}`,
          }),
          id: `update-${suffix}`,
        })
      }

      const interrupted = await flushQueuedMutations()

      expect(interrupted).toEqual({ succeeded: 2, failed: 0, remaining: 2, droppedMutations: [], replayState: 'waiting-on-backoff' })
      expect(mocks.queued.map((mutation) => mutation.id)).toEqual(['update-c', 'update-d'])
      expect(mocks.queued.find((mutation) => mutation.id === 'update-c')?.status).toBe('failed')
      expect(mocks.queued.find((mutation) => mutation.id === 'update-d')?.status).toBe('pending')

      const resumed = await flushQueuedMutations()

      expect(resumed).toEqual({ succeeded: 2, failed: 0, remaining: 0, droppedMutations: [], replayState: 'idle' })
      expect(flushOrder).toEqual([
        '/api/habits/habit-a',
        '/api/habits/habit-b',
        '/api/habits/habit-c',
        '/api/habits/habit-c',
        '/api/habits/habit-d',
      ])
      expect(mocks.queued).toHaveLength(0)
    })

    it('keeps unacknowledged mutations queued and unsent when a flush times out mid-batch', async () => {
      mocks.setOnline(true)
      const flushOrder: string[] = []
      mocks.apiClient.mockImplementation((endpoint: string) => {
        flushOrder.push(endpoint)
        if (endpoint === '/api/habits/habit-slow') {
          return Promise.reject(new TypeError('Network request timed out'))
        }
        return Promise.resolve(null)
      })

      mocks.queued.push(
        {
          ...buildQueuedMutation({
            type: 'updateHabit',
            scope: 'habits',
            endpoint: '/api/habits/habit-fast',
            method: 'PUT',
            payload: { title: 'Fast' },
            entityType: 'habit',
            targetEntityId: 'habit-fast',
          }),
          id: 'update-fast',
        },
        {
          ...buildQueuedMutation({
            type: 'updateHabit',
            scope: 'habits',
            endpoint: '/api/habits/habit-slow',
            method: 'PUT',
            payload: { title: 'Slow' },
            entityType: 'habit',
            targetEntityId: 'habit-slow',
          }),
          id: 'update-slow',
        },
        {
          ...buildQueuedMutation({
            type: 'updateHabit',
            scope: 'habits',
            endpoint: '/api/habits/habit-tail',
            method: 'PUT',
            payload: { title: 'Tail' },
            entityType: 'habit',
            targetEntityId: 'habit-tail',
          }),
          id: 'update-tail',
        },
      )

      const result = await flushQueuedMutations()

      expect(result).toEqual({ succeeded: 1, failed: 0, remaining: 2, droppedMutations: [], replayState: 'waiting-on-backoff' })
      expect(flushOrder).toEqual(['/api/habits/habit-fast', '/api/habits/habit-slow'])

      const timedOut = mocks.queued.find((mutation) => mutation.id === 'update-slow')
      expect(timedOut?.status).toBe('failed')
      expect(timedOut?.lastError).toContain('timed out')
      expect(timedOut?.retries).toBe(1)

      const untouched = mocks.queued.find((mutation) => mutation.id === 'update-tail')
      expect(untouched?.status).toBe('pending')

      cancelScheduledFlush()
    })

    it('defers a dependent mutation until its offline dependency resolves, even when queued ahead of the create', async () => {
      mocks.setOnline(true)
      const flushOrder: string[] = []
      mocks.apiClient.mockImplementation((endpoint: string) => {
        flushOrder.push(endpoint)
        if (endpoint === '/api/tags') return Promise.resolve({ id: 'tag-1' })
        return Promise.resolve(null)
      })

      mocks.queued.push(
        {
          ...buildQueuedMutation({
            type: 'assignTags',
            scope: 'tags',
            endpoint: '/api/habits/habit-1/tags',
            method: 'PUT',
            payload: { tagIds: ['offline-tag-1'] },
            targetEntityId: 'habit-1',
            dependsOn: ['offline-tag-1'],
          }),
          id: 'assign-1',
        },
        {
          ...buildQueuedMutation({
            type: 'createTag',
            scope: 'tags',
            endpoint: '/api/tags',
            method: 'POST',
            payload: { name: 'Focus' },
            entityType: 'tag',
            clientEntityId: 'offline-tag-1',
          }),
          id: 'create-1',
        },
      )

      const firstPass = await flushQueuedMutations()

      expect(firstPass).toEqual({ succeeded: 1, failed: 0, remaining: 1, droppedMutations: [], replayState: 'idle' })
      expect(flushOrder).toEqual(['/api/tags'])
      expect(mocks.apiClient).not.toHaveBeenCalledWith('/api/habits/habit-1/tags', expect.anything())

      const deferred = mocks.queued.find((mutation) => mutation.id === 'assign-1')
      expect(deferred?.status).toBe('pending')
      expect(deferred?.payload).toEqual({ tagIds: ['tag-1'] })

      const secondPass = await flushQueuedMutations()

      expect(secondPass).toEqual({ succeeded: 1, failed: 0, remaining: 0, droppedMutations: [], replayState: 'idle' })
      expect(flushOrder).toEqual(['/api/tags', '/api/habits/habit-1/tags'])
      expect(mocks.apiClient).toHaveBeenLastCalledWith('/api/habits/habit-1/tags', {
        method: 'PUT',
        body: JSON.stringify({ tagIds: ['tag-1'] }),
        idempotencyKey: 'assign-1',
      }, undefined)
      expect(mocks.queued).toHaveLength(0)
    })
  })
})

describe('offline mutation helpers', () => {
  it('recognizes a queued marker and rejects other shapes', () => {
    expect(isQueuedResult(createQueuedAck('mutation-1'))).toBe(true)
    expect(isQueuedResult({ queued: false })).toBe(false)
    expect(isQueuedResult({ id: 'habit-1' })).toBe(false)
    expect(isQueuedResult(null)).toBe(false)
    expect(isQueuedResult('queued')).toBe(false)
  })

  it('creates a namespaced temp entity id for the entity type', () => {
    const first = createTempEntityId('habit')
    const second = createTempEntityId('habit')

    expect(first).toMatch(/^offline-habit-/)
    expect(first).not.toBe(second)
  })

  it('merges a queued marker into an existing object without losing its fields', () => {
    const marked = withQueuedMarker({ id: 'habit-1', title: 'Read' }, 'mutation-9')

    expect(marked).toMatchObject({
      id: 'habit-1',
      title: 'Read',
      queued: true,
      queuedMutationId: 'mutation-9',
    })
  })

  it('maps every mutation type group to its invalidation scope', () => {
    const cases: [MutationType, string][] = [
      ['createGoal', 'goals'],
      ['restoreGoal', 'goals'],
      ['restoreTag', 'tags'],
      ['setName', 'profile'],
      ['linkGoalHabits', 'goals'],
      ['assignTags', 'tags'],
      ['markNotificationRead', 'notifications'],
      ['createApiKey', 'apiKeys'],
      ['dismissCalendarPrompt', 'calendar'],
      ['setLanguage', 'profile'],
      ['resetProfile', 'profile'],
      ['createHabit', 'habits'],
    ]

    for (const [type, scope] of cases) {
      expect(getMutationScope(type)).toBe(scope)
    }
  })

  it.each(['offline-work', 'offline-habit-123-1'])('delivers tag text %s instead of waiting for a dependency', async (name) => {
    mocks.apiClient.mockClear()
    mocks.invalidateQueries.mockClear()
    mocks.queued.length = 0
    mocks.setOnline(true)
    const payload = { name, color: '#123456' }
    mocks.queued.push(buildQueuedMutation({
      type: 'updateTag', scope: 'tags', endpoint: '/api/tags/work', method: 'PUT', payload,
    }))
    expect(await flushQueuedMutations()).toMatchObject({ succeeded: 1, remaining: 0 })
    expect(mocks.apiClient).toHaveBeenCalledWith('/api/tags/work', expect.objectContaining({ body: JSON.stringify(payload) }), undefined)
    expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['tags'] })
  })

  it.each([
    ['replays', null, { succeeded: 1, remaining: 0 }],
    ['drops', new Error('400 validation failed'), { failed: 1, remaining: 0 }],
  ])('refreshes the profile key count when it %s a queued key revocation', async (_outcome, failure, summary) => {
    mocks.apiClient.mockReset()
    if (failure) mocks.apiClient.mockRejectedValue(failure)
    else mocks.apiClient.mockResolvedValue(null)
    mocks.invalidateQueries.mockClear()
    mocks.queued.length = 0
    mocks.setOnline(true)
    mocks.queued.push(buildQueuedMutation({
      type: 'deleteApiKey', scope: 'apiKeys', endpoint: '/api/api-keys/key-1', method: 'DELETE', payload: undefined, targetEntityId: 'key-1',
    }))
    expect(await flushQueuedMutations()).toMatchObject(summary)
    expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: profileKeys.all })
  })
  describe('stuck queue recovery', () => {
    beforeEach(() => {
      vi.clearAllMocks()
      mocks.queued.length = 0
      mocks.resolvedIds.clear()
      mocks.apiClient.mockReset()
      mocks.apiClient.mockResolvedValue(null)
      cancelScheduledFlush()
      vi.useFakeTimers()
      mocks.setOnline(true)
      useOfflineSyncStore.setState({ drops: [] })
    })
    afterEach(() => { cancelScheduledFlush(); vi.useRealTimers(); vi.restoreAllMocks() })

    function blockedMutation() {
      return buildQueuedMutation({ type: 'logHabit', scope: 'habits', endpoint: '/api/habits/offline-habit-orphan/log', method: 'POST', payload: { date: '2026-09-05' }, entityType: 'habit', targetEntityId: 'offline-habit-orphan' })
    }

    it.each([401, 403])('cancels an existing retry on HTTP %s after partial progress without exhausting a row', async (status) => {
      const first = buildQueuedMutation({ type: 'updateHabit', scope: 'habits', endpoint: '/api/habits/first', method: 'PUT', payload: {} })
      const stopped = buildQueuedMutation({ type: 'createHabit', scope: 'habits', endpoint: '/api/habits', method: 'POST', payload: { title: 'Read' }, entityType: 'habit', clientEntityId: 'offline-habit-stopped' })
      stopped.retries = stopped.maxRetries - 1
      mocks.queued.push(first, stopped)
      mocks.apiClient.mockRejectedValueOnce(new Error('Network request failed'))
      await flushQueuedMutations()
      expect(getReplayState()).toBe('waiting-on-backoff')

      mocks.apiClient.mockResolvedValueOnce(null).mockRejectedValue(new ApiClientError(status, 'Access denied'))
      expect(await flushQueuedMutations()).toMatchObject({ succeeded: 1, failed: 1, remaining: 1, droppedMutations: [] })
      const queuedAfterStop = structuredClone(mocks.queued)
      await vi.advanceTimersByTimeAsync(120_000)

      expect(mocks.apiClient).toHaveBeenCalledTimes(3)
      expect(mocks.queued).toEqual(queuedAfterStop)
      expect(stopped.retries).toBe(stopped.maxRetries - 1)
      expect(mocks.setOfflineEntityStatus).toHaveBeenLastCalledWith('habit', 'offline-habit-stopped', 'failed', 'Access denied')
      expect(useOfflineSyncStore.getState().drops).toEqual([])
      expect(getReplayState()).toBe('stopped-for-auth')
      expect(vi.getTimerCount()).toBe(0)
      expect(canAutoFlush()).toBe(false)

      cancelScheduledFlush()
      expect(canAutoFlush()).toBe(true)
      mocks.apiClient.mockResolvedValue(null)
      expect(await flushQueuedMutations()).toMatchObject({ succeeded: 1, remaining: 0 })
    })

    it('preserves an expired dependent while its producer retries and later resolves the reference', async () => {
      const producer = buildQueuedMutation({
        type: 'createHabit', scope: 'habits', endpoint: '/api/habits', method: 'POST',
        payload: { title: 'Read' }, entityType: 'habit', clientEntityId: 'offline-habit-orphan',
      })
      const dependent = blockedMutation()
      producer.timestamp = Date.now() - 26 * 60 * 60 * 1000
      dependent.timestamp = Date.now() - 25 * 60 * 60 * 1000
      mocks.queued.push(producer, dependent)
      mocks.apiClient.mockRejectedValueOnce(new Error('500 server error'))

      expect(await flushQueuedMutations()).toMatchObject({ failed: 1, remaining: 2, droppedMutations: [] })
      expect(producer).toMatchObject({ retries: 1, status: 'failed' })
      expect(dependent).toMatchObject({ retries: 0, status: 'pending' })
      expect(useOfflineSyncStore.getState().drops).toEqual([])

      mocks.apiClient.mockImplementation((endpoint: string) =>
        Promise.resolve(endpoint === '/api/habits' ? { id: 'habit-1' } : null),
      )
      await vi.advanceTimersByTimeAsync(2_000)

      expect(mocks.apiClient).toHaveBeenCalledTimes(3)
      expect(mocks.apiClient).toHaveBeenLastCalledWith('/api/habits/habit-1/log', expect.objectContaining({
        body: JSON.stringify(dependent.payload), idempotencyKey: dependent.id,
      }), logHabitResponseSchema)
      expect(mocks.queued).toEqual([])
      expect(useOfflineSyncStore.getState().drops).toEqual([])
      expect(vi.getTimerCount()).toBe(0)
    })

    it('backs off a dependency wait beyond six timers and drops exactly once at 24 hours', async () => {
      const mutation = blockedMutation()
      mocks.queued.push(mutation)
      const listener = vi.fn()
      const unsubscribe = subscribeDroppedMutations(listener)
      await flushQueuedMutations()
      expect(canAutoFlush()).toBe(false)
      expect(mocks.apiClient).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(182_000)
      expect(mocks.persistQueryCache).toHaveBeenCalledTimes(8)
      expect(mocks.queued).toHaveLength(1)
      vi.setSystemTime(mutation.timestamp + 24 * 60 * 60 * 1000 - 1)
      await flushQueuedMutations()
      expect(listener).not.toHaveBeenCalled()
      vi.setSystemTime(mutation.timestamp + 24 * 60 * 60 * 1000)
      await flushQueuedMutations()
      await flushQueuedMutations()
      expect(mocks.queued).toHaveLength(0)
      expect(listener).toHaveBeenCalledTimes(1)
      expect(listener).toHaveBeenCalledWith(expect.objectContaining({ lastError: 'Unresolved dependency after 24 hours', mutation }))
      expect(useOfflineSyncStore.getState().drops).toHaveLength(1)
      expect(captureError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('logHabit: Unresolved dependency') }))
      unsubscribe()
    })

    it('cancels the pending timer after progress and preserves a younger blocked change', async () => {
      mocks.queued.push(blockedMutation())
      await flushQueuedMutations()
      expect(canAutoFlush()).toBe(false)
      mocks.queued.push(buildQueuedMutation({ type: 'updateHabit', scope: 'habits', endpoint: '/api/habits/real', method: 'PUT', payload: {} }))
      const result = await flushQueuedMutations()
      expect(result).toMatchObject({ succeeded: 1, remaining: 1 })
      expect(canAutoFlush()).toBe(true)
      const calls = mocks.persistQueryCache.mock.calls.length
      await vi.advanceTimersByTimeAsync(60_000)
      expect(mocks.persistQueryCache).toHaveBeenCalledTimes(calls)
    })


    it('counts a terminal removal as progress when another dependency is still blocked', async () => {
      mocks.queued.push(blockedMutation())
      await flushQueuedMutations()
      expect(canAutoFlush()).toBe(false)
      mocks.apiClient.mockRejectedValue(new Error('400 validation failed'))
      mocks.queued.push(buildQueuedMutation({ type: 'updateHabit', scope: 'habits', endpoint: '/api/habits/real', method: 'PUT', payload: {} }))
      const result = await flushQueuedMutations()
      expect(result).toMatchObject({ succeeded: 0, failed: 1, remaining: 1 })
      expect(result.droppedMutations).toHaveLength(1)
      expect(canAutoFlush()).toBe(true)
    })

    it('bounds repeated server failures by the schedule and keeps the existing three-failure ceiling', async () => {
      mocks.apiClient.mockRejectedValue(new Error('500 server error'))
      mocks.queued.push(buildQueuedMutation({ type: 'updateHabit', scope: 'habits', endpoint: '/api/habits/real', method: 'PUT', payload: {} }))
      await flushQueuedMutations()
      expect(mocks.queued[0]).toMatchObject({ retries: 1, status: 'failed' })
      await vi.advanceTimersByTimeAsync(1_999)
      expect(mocks.apiClient).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(mocks.queued[0]).toMatchObject({ retries: 2 })
      await vi.advanceTimersByTimeAsync(4_000)
      expect(mocks.apiClient).toHaveBeenCalledTimes(3)
      expect(mocks.queued).toEqual([])
      expect(useOfflineSyncStore.getState().drops).toHaveLength(1)
    })

    it('reports an in-flight no-op truthfully', async () => {
      let finish: (() => void) | undefined
      mocks.apiClient.mockImplementation(() => new Promise((resolve) => { finish = () => resolve(null) }))
      mocks.queued.push(buildQueuedMutation({ type: 'updateHabit', scope: 'habits', endpoint: '/api/habits/real', method: 'PUT', payload: {} }))
      const first = flushQueuedMutations()
      await vi.waitFor(() => expect(finish).toBeDefined())
      expect(await flushQueuedMutations()).toMatchObject({ replayState: 'flushing', remaining: 1 })
      finish?.()
      await first
    })

    it.each(['getItem', 'setItem'] as const)('delivers installed rows despite persistent recovery marker %s failures', async (operation) => {
      vi.resetModules()
      const { default: AsyncStorage } = await import('@react-native-async-storage/async-storage')
      const replay = await import('@/lib/offline-mutations')
      const recoveryKey = '@orbit/offline-queue-recovery-310'
      const markerError = new Error('Recovery marker unavailable')
      vi.spyOn(AsyncStorage, 'getItem').mockImplementation((key) => {
        if (key === recoveryKey && operation === 'getItem') return Promise.reject(markerError)
        return Promise.resolve(null)
      })
      vi.spyOn(AsyncStorage, 'setItem').mockImplementation((key) => {
        if (key === recoveryKey && operation === 'setItem') return Promise.reject(markerError)
        return Promise.resolve()
      })
      const mutation = buildQueuedMutation({ type: 'updateHabit', scope: 'habits', endpoint: '/api/habits/real', method: 'PUT', payload: {} })
      mocks.queued.push({ ...mutation, status: 'syncing' })
      try {
        await expect(replay.flushQueuedMutations()).resolves.toMatchObject({ succeeded: 1, remaining: 0 })
        expect(mocks.update).toHaveBeenCalledWith(mutation.id, { status: 'failed' })
        expect(mocks.apiClient).toHaveBeenCalledTimes(1)
        expect(captureError).toHaveBeenCalledTimes(1)
        expect(replay.canAutoFlush()).toBe(true)
        mocks.queued.push(buildQueuedMutation({ ...mutation, scope: 'habits', type: 'updateHabit' }))
        await replay.flushQueuedMutations()
        await vi.advanceTimersByTimeAsync(120_000)
        expect(mocks.apiClient).toHaveBeenCalledTimes(2)
        expect(captureError).toHaveBeenCalledTimes(1)
        expect(mocks.queued).toEqual([])
      } finally {
        replay.cancelScheduledFlush()
      }
    })

    it('recovers installed syncing rows once and applies the age limit on the first pass', async () => {
      vi.resetModules()
      const { default: AsyncStorage } = await import('@react-native-async-storage/async-storage')
      const { flushQueuedMutations } = await import('@/lib/offline-mutations')
      const recoveryKey = '@orbit/offline-queue-recovery-310'
      let marker: string | null = null
      vi.spyOn(AsyncStorage, 'getItem').mockImplementation((key) => Promise.resolve(key === recoveryKey ? marker : null))
      const write = vi.spyOn(AsyncStorage, 'setItem').mockImplementation((key, value) => { if (key === recoveryKey) marker = value; return Promise.resolve() })
      const mutation = { ...blockedMutation(), timestamp: Date.now() - 24 * 60 * 60 * 1000, status: 'syncing' as const }
      mocks.queued.push(mutation)
      await flushQueuedMutations()
      await flushQueuedMutations()
      expect(mocks.update).toHaveBeenCalledWith(mutation.id, { status: 'failed' })
      expect(mocks.queued).toEqual([])
      expect(write.mock.calls.filter(([key]) => key === recoveryKey)).toHaveLength(1)
    })
  })

})
