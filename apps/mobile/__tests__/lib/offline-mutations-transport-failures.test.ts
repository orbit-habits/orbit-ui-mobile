import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { FetchError } from '../../../../node_modules/expo/build/winter/fetch/FetchErrors.js'
import { CodedError } from '../../../../node_modules/expo-modules-core/build/errors/CodedError.js'
import {
  buildQueuedMutation, cancelScheduledFlush, flushQueuedMutations, isAutomaticReplayBlocked, queueOrExecute, subscribeDroppedMutations,
} from '@/lib/offline-mutations'
import { remove } from '@/lib/offline-queue'
import { useOfflineSyncStore } from '@/stores/offline-sync-store'
import { startOfflineReplayHarness, type OfflineReplayHarness } from '../support/offline-replay-harness'

const sentry = vi.hoisted(() => ({ captureException: vi.fn() }))

vi.mock('expo-sqlite', async () => (await import('../support/offline-replay-harness')).sqliteBoundary)
vi.mock('@react-native-async-storage/async-storage', async () => (await import('../support/offline-replay-harness')).asyncStorageBoundary)
vi.mock('@react-native-community/netinfo', async () => (await import('../support/offline-replay-harness')).netInfoBoundary)
vi.mock('expo-crypto', async () => ({ randomUUID: (await import('node:crypto')).randomUUID }))
vi.mock('@/lib/orbit-widget', () => ({ syncWidgetData: async () => {} }))
vi.mock('@sentry/react-native', () => ({ captureException: sentry.captureException, init: () => {} }))
vi.mock('@/lib/sentry', async () => await vi.importActual('@/lib/sentry'))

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

let harness: OfflineReplayHarness
beforeEach(async () => {
  vi.setSystemTime(PINNED_TEST_TIME)
  sentry.captureException.mockClear()
  harness = await startOfflineReplayHarness()
})
afterEach(async () => {
  await harness.dispose()
  vi.useRealTimers()
})

const queuedAck = { queued: true as const }
const entity = (id: string) => harness.persistedEntities()[`habit:${id}`]
const habitError = (status: number, errorCode: string) => Response.json({ error: 'Request failed.', errorCode }, { status })
const updateHabit = (habitId: string, title: string) => buildQueuedMutation({
  type: 'updateHabit', scope: 'habits', endpoint: API.habits.update(habitId), method: 'PUT', payload: { title },
})
const deleteHabit = (habitId: string) => buildQueuedMutation({
  type: 'deleteHabit', scope: 'habits', endpoint: API.habits.delete(habitId), method: 'DELETE', payload: undefined,
  entityType: 'habit', targetEntityId: habitId,
})
const createHabit = (clientEntityId: string) => buildQueuedMutation({
  type: 'createHabit', scope: 'habits', endpoint: API.habits.create, method: 'POST', payload: { title: 'Read' },
  entityType: 'habit', clientEntityId,
})
const queueOffline = (mutation: ReturnType<typeof buildQueuedMutation>) => queueOrExecute({
  mutation, execute: () => Promise.reject(new Error('should not execute while offline')), queuedResult: queuedAck,
})

describe('offline mutation transport failures and tombstones', () => {
  it.each(transientTransportFailures)('queues an online mutation after a transient transport failure: $message', async (error) => {
    harness.setOnline(true)

    const result = await queueOrExecute({ mutation: updateHabit('habit-1', 'Retry'), execute: () => Promise.reject(error), queuedResult: queuedAck })

    expect(result).toBe(queuedAck)
    expect(harness.queued()).toMatchObject([{ status: 'failed', lastError: error.message, retries: 0 }])
  })

  it('does not persist a non-replayable mutation after an online network failure', async () => {
    harness.setOnline(true)
    const mutation = buildQueuedMutation({
      type: 'bulkCascadeDeleteHabits', scope: 'habits', endpoint: API.habits.delete('habit-1'), method: 'DELETE', payload: null,
    })

    await expect(queueOrExecute({
      mutation, execute: () => Promise.reject(new TypeError('Network request failed')), queuedResult: queuedAck,
    })).rejects.toThrow('Network request failed')

    expect(harness.queued()).toEqual([])
  })

  it('retires a released-format bulkCascadeDeleteHabits row without network execution', async () => {
    const id = 'released-cascade-delete'
    const dropped: { id: string; type: string; lastError: string | null }[] = []
    const unsubscribe = subscribeDroppedMutations((mutation) => dropped.push(mutation))
    harness.seed({
      ...buildQueuedMutation({ type: 'bulkCascadeDeleteHabits', scope: 'habits', endpoint: API.habits.delete('habit-1'), method: 'DELETE', payload: null }),
      id,
    })
    harness.setOnline(true)

    const result = await flushQueuedMutations()
    unsubscribe()

    expect(harness.requests).toHaveLength(0)
    expect(harness.queued()).toEqual([])
    expect(result).toEqual({
      succeeded: 0,
      failed: 1,
      remaining: 0,
      droppedMutations: [{
        id,
        type: 'bulkCascadeDeleteHabits',
        lastError: 'Automatic replay is blocked for this mutation while offline',
        mutation: expect.objectContaining({ type: 'bulkCascadeDeleteHabits' }),
      }],
      replayState: 'idle',
    })
    expect(dropped).toEqual(result.droppedMutations)
  })

  it('settles a repeated single delete when the habit is already gone', async () => {
    await queueOffline(deleteHabit('habit-1'))
    expect(entity('habit-1')).toMatchObject({ tombstone: true })
    harness.setOnline(true)
    harness.respondOnce(Response.json({ error: 'Habit not found.', errorCode: 'HABIT_NOT_FOUND' }, { status: 404 }))

    expect(await flushQueuedMutations()).toMatchObject({ succeeded: 1, failed: 0, remaining: 0, droppedMutations: [] })

    expect(harness.queued()).toEqual([])
    expect(entity('habit-1')).toBeUndefined()
    expect(sentry.captureException).not.toHaveBeenCalled()
  })

  it.each([
    { type: 'updateHabit', method: 'PUT', status: 404, errorCode: 'HABIT_NOT_FOUND' },
    { type: 'restoreHabit', method: 'POST', status: 404, errorCode: 'HABIT_NOT_FOUND' },
    { type: 'deleteHabit', method: 'DELETE', status: 404, errorCode: 'ROUTE_NOT_FOUND' },
    { type: 'deleteHabit', method: 'DELETE', status: 403, errorCode: 'NO_PERMISSION' },
  ] as const)('keeps $type failures visible for $status $errorCode', async ({ type, method, status, errorCode }) => {
    harness.seed(buildQueuedMutation({
      type, scope: 'habits', endpoint: API.habits.delete('habit-1'), method, payload: null, entityType: 'habit', targetEntityId: 'habit-1',
    }))
    harness.setOnline(true)
    harness.respondOnce(habitError(status, errorCode))

    expect(await flushQueuedMutations()).toMatchObject({ succeeded: 0, failed: 1 })
  })

  it('keeps released-format single deletes replayable', async () => {
    const id = 'released-delete-habit'
    harness.seed({
      ...buildQueuedMutation({
        type: 'deleteHabit', scope: 'habits', endpoint: API.habits.delete('habit-1'), method: 'DELETE', payload: null, targetEntityId: 'habit-1',
      }),
      id,
    })
    harness.setOnline(true)

    const result = await flushQueuedMutations()

    expect(isAutomaticReplayBlocked('deleteHabit')).toBe(false)
    expect(harness.requests).toEqual([{ path: API.habits.delete('habit-1'), method: 'DELETE', body: null, idempotencyKey: id }])
    expect(result).toEqual({ succeeded: 1, failed: 0, remaining: 0, droppedMutations: [], replayState: 'idle' })
  })

  it('marks a tombstone when a delete mutation is queued offline', async () => {
    await queueOffline(deleteHabit('habit-7'))

    expect(harness.queued()).toMatchObject([{ type: 'deleteHabit', targetEntityId: 'habit-7' }])
    expect(entity('habit-7')).toMatchObject({ tombstone: true })
  })

  it('clears the temp entity when a flushed create returns no server id', async () => {
    await queueOffline(createHabit('offline-habit-x'))
    expect(entity('offline-habit-x')).toMatchObject({ status: 'pending' })
    harness.setOnline(true)
    harness.respondOnce(Response.json({ id: '' }))

    await flushQueuedMutations()

    expect(harness.requests).toHaveLength(1)
    expect(entity('offline-habit-x')).toBeUndefined()
  })

  it('clears the deleted entity when a delete flush succeeds', async () => {
    await queueOffline(deleteHabit('habit-9'))
    expect(entity('habit-9')).toMatchObject({ tombstone: true })
    harness.setOnline(true)

    await flushQueuedMutations()

    expect(harness.paths()).toEqual([API.habits.delete('habit-9')])
    expect(entity('habit-9')).toBeUndefined()
  })

  it('marks a temp entity failed on a retryable non-transient error without dropping it', async () => {
    await queueOffline(createHabit('offline-habit-y'))
    harness.setOnline(true)
    harness.failOnce(new Error('500 internal server error'))

    const result = await flushQueuedMutations()

    expect(result.failed).toBe(1)
    expect(result.droppedMutations).toEqual([])
    expect(entity('offline-habit-y')).toMatchObject({ status: 'failed', lastError: '500 internal server error' })
    expect(harness.queued()).toMatchObject([{ clientEntityId: 'offline-habit-y', retries: 1 }])
  })

  it('skips a mutation that vanished from the queue between snapshot and processing', async () => {
    const rejected = updateHabit('habit-old', 'Rejected')
    const vanishing = updateHabit('gone', 'Gone')
    harness.seed(rejected, vanishing)
    harness.setOnline(true)
    harness.respondOnce(Response.json({ error: 'validation failed' }, { status: 400 }))
    const unsubscribe = subscribeDroppedMutations(() => remove(vanishing.id))

    const result = await flushQueuedMutations()
    unsubscribe()

    expect(result).toMatchObject({ succeeded: 0, failed: 1, remaining: 0, replayState: 'idle' })
    expect(result.droppedMutations.map((mutation) => mutation.id)).toEqual([rejected.id])
    expect(harness.paths()).toEqual([API.habits.update('habit-old')])
    expect(harness.queued()).toEqual([])
  })

  describe('transient-failure backoff', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      cancelScheduledFlush()
    })

    it('reports a dropped mutation to Sentry when an offline request exhausts its retries', async () => {
      harness.setOnline(true)
      const error = FetchError.createFromError(new CodedError('ERR_UNEXPECTED',
        'java.net.UnknownHostException: Unable to resolve host "example.invalid": No address associated with hostname'))
      harness.failOnce(error)
      const mutation = { ...buildQueuedMutation({
        type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit-1'), method: 'PUT',
        payload: { title: 'Updated' }, entityType: 'habit', targetEntityId: 'habit-1',
      }), maxRetries: 1 }
      harness.seed(mutation)

      const result = await flushQueuedMutations()

      expect(result.droppedMutations.map((dropped) => dropped.id)).toEqual([mutation.id])
      expect(useOfflineSyncStore.getState().drops.map((dropped) => dropped.id)).toEqual([mutation.id])
      expect(sentry.captureException).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        message: `Offline mutation dropped: ${mutation.type}: ${error.message}`,
      }))
    })

    it.each(transientTransportFailures)('backs off after a transient transport failure without draining later mutations: $message', async (error) => {
      harness.setOnline(true)
      harness.failOnce(error)
      const mutation = updateHabit('habit-1', 'Retry')
      const laterMutation = updateHabit('habit-2', 'Later')
      harness.seed(mutation, laterMutation)

      expect(await flushQueuedMutations()).toEqual({
        succeeded: 0, failed: 0, remaining: 2, droppedMutations: [], replayState: 'waiting-on-backoff',
      })
      expect(harness.queued()).toMatchObject([
        { id: mutation.id, retries: 1, status: 'failed', lastError: error.message },
        { id: laterMutation.id, retries: 0 },
      ])
      expect(harness.requests).toHaveLength(1)
      expect(sentry.captureException).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(2_000)

      expect(harness.queued()).toEqual([])
      expect(harness.requests).toHaveLength(3)
      expect(harness.requests[1]?.idempotencyKey).toBe(mutation.id)
      expect(useOfflineSyncStore.getState().drops).toEqual([])
    })
  })
})
