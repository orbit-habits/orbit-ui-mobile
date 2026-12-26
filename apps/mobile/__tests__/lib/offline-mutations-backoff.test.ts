import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { captureException } from '@sentry/react-native'
import {
  buildQueuedMutation, cancelQueuedDeleteForUndo, cancelScheduledFlush, canAutoFlush, flushQueuedMutations, getReplayState,
  subscribeDroppedMutations, subscribeReplayState,
} from '@/lib/offline-mutations'
import { count, remove } from '@/lib/offline-queue'
import { setRefreshToken, setToken } from '@/lib/secure-store'
import { startOfflineReplayHarness, type OfflineReplayHarness } from '../support/offline-replay-harness'

const gates = vi.hoisted(() => ({
  connectivity: null as null | (() => Promise<{ isConnected: boolean; isInternetReachable: boolean }>),
  countFailure: null as string | null,
}))

vi.mock('expo-sqlite', async () => {
  const base = (await import('../support/offline-replay-harness')).sqliteBoundary
  return {
    openDatabaseSync: () => {
      const database = base.openDatabaseSync()
      return {
        ...database,
        getFirstSync: (sql: string, parameters?: never[]) => {
          if (gates.countFailure && sql.includes('COUNT(*)')) {
            const message = gates.countFailure
            gates.countFailure = null
            throw new Error(message)
          }
          return database.getFirstSync(sql, parameters)
        },
      }
    },
  }
})
vi.mock('@react-native-async-storage/async-storage', async () => (await import('../support/offline-replay-harness')).asyncStorageBoundary)
vi.mock('@react-native-community/netinfo', async () => {
  const base = (await import('../support/offline-replay-harness')).netInfoBoundary
  return {
    default: {
      ...base.default,
      fetch: () => {
        const pending = gates.connectivity
        gates.connectivity = null
        return pending ? pending() : base.default.fetch()
      },
    },
  }
})
vi.mock('expo-crypto', async () => ({ randomUUID: (await import('node:crypto')).randomUUID }))
vi.mock('@/lib/sentry', async () => vi.importActual('@/lib/sentry'))

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
const nativeSetImmediate = setImmediate
const networkFailure = () => new TypeError('Network request failed')

let harness: OfflineReplayHarness
beforeEach(async () => {
  harness = await startOfflineReplayHarness()
  gates.connectivity = null
  gates.countFailure = null
  vi.mocked(captureException).mockClear()
  vi.useFakeTimers()
  vi.setSystemTime(PINNED_TEST_TIME)
})
afterEach(async () => {
  cancelScheduledFlush()
  vi.useRealTimers()
  await harness.dispose()
})

const updateHabit = (habitId = 'habit-1') => buildQueuedMutation({
  type: 'updateHabit', scope: 'habits', endpoint: API.habits.update(habitId), method: 'PUT',
  payload: { title: 'Retry me' }, entityType: 'habit', targetEntityId: habitId,
})

function failQueueCountAfterEachRequest(...messages: string[]) {
  const send = globalThis.fetch
  vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
    try { return await send(...args) } finally {
      const message = messages.shift()
      if (message) gates.countFailure = message
    }
  })
}

async function waitForCapturedError(maximumMacrotasks = 20): Promise<void> {
  for (let tick = 0; tick < maximumMacrotasks; tick += 1) {
    if (vi.mocked(captureException).mock.calls.length > 0) return
    await new Promise<void>((resolve) => nativeSetImmediate(resolve))
  }
}

describe('offline mutation backoff', () => {
  it('keeps the retry count when token refresh loses the network and retries with the same key', async () => {
    harness.setOnline(true)
    await setToken('access-token')
    await setRefreshToken('refresh-token')
    const mutation = { ...updateHabit('habit'), retries: 1 }
    harness.seed(mutation)
    harness.respondOnce(Response.json({ error: 'Unauthorized' }, { status: 401 }))
    harness.failOnce(networkFailure())

    expect(await flushQueuedMutations()).toMatchObject({ remaining: 1, replayState: 'waiting-on-backoff' })
    expect(harness.queued()).toMatchObject([{ id: mutation.id, retries: 1 }])
    await vi.advanceTimersByTimeAsync(2_000)

    expect(harness.paths()).toEqual([API.habits.update('habit'), API.auth.refresh, API.habits.update('habit')])
    for (const request of harness.requests.filter((entry) => entry.path !== API.auth.refresh)) {
      expect(request.idempotencyKey).toBe(mutation.id)
    }
    expect(harness.queued()).toEqual([])
  })

  it('schedules a backoff re-flush after a transient network failure and recovers', async () => {
    harness.setOnline(true)
    harness.failOnce(networkFailure())
    const mutation = updateHabit()
    harness.seed(mutation)

    expect(await flushQueuedMutations()).toEqual({
      succeeded: 0, failed: 0, remaining: 1, droppedMutations: [], replayState: 'waiting-on-backoff',
    })
    expect(harness.queued()).toMatchObject([{ id: mutation.id, retries: 1 }])
    expect(harness.requests).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(2_000)

    expect(harness.requests.map((request) => request.path)).toEqual([API.habits.update('habit-1'), API.habits.update('habit-1')])
    expect(harness.queued()).toHaveLength(0)
  })

  it('keeps backoff after earlier rows succeed before a network failure', async () => {
    harness.setOnline(true)
    harness.respondOnce(new Response(null, { status: 204 }))
    harness.failOnce(networkFailure())
    harness.seed(updateHabit('first'), updateHabit('second'))

    await flushQueuedMutations()

    expect(harness.paths()).toEqual([API.habits.update('first'), API.habits.update('second')])
    expect(canAutoFlush()).toBe(false)
    await vi.advanceTimersByTimeAsync(1_999)
    expect(harness.requests).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(harness.paths()).toEqual([API.habits.update('first'), API.habits.update('second'), API.habits.update('second')])
    expect(harness.queued()).toHaveLength(0)
  })

  it('keeps timer ownership while fresh connectivity is pending', async () => {
    harness.setOnline(true)
    harness.failOnce(networkFailure())
    const mutation = updateHabit()
    harness.seed(mutation)

    await flushQueuedMutations()

    let resolveConnectivity!: (online: boolean) => void
    let connectivityReads = 0
    gates.connectivity = () => {
      connectivityReads += 1
      return new Promise((resolve) => {
        resolveConnectivity = (online) => resolve({ isConnected: online, isInternetReachable: online })
      })
    }
    const hookFlushes: Promise<unknown>[] = []
    const unsubscribe = subscribeReplayState((state) => {
      if (state === 'idle' && count() > 0) hookFlushes.push(flushQueuedMutations())
    })

    await vi.advanceTimersByTimeAsync(2_000)

    expect(connectivityReads).toBe(1)
    expect(harness.requests).toHaveLength(1)
    expect(harness.queued()).toMatchObject([{ id: mutation.id, retries: 1 }])

    resolveConnectivity(false)
    await Promise.resolve()
    await Promise.all(hookFlushes)

    expect(harness.requests).toHaveLength(1)
    expect(harness.queued()).toMatchObject([{ id: mutation.id, retries: 1 }])
    unsubscribe()
  })

  it('schedules backoff when queue persistence rejects with pending work', async () => {
    harness.setOnline(true)
    harness.failOnce(networkFailure())
    failQueueCountAfterEachRequest('Queue persistence failed')
    harness.seed(updateHabit())

    await expect(flushQueuedMutations()).rejects.toThrow('Queue persistence failed')
    expect(canAutoFlush()).toBe(false)
    expect(harness.requests).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(1_999)
    expect(harness.requests).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(1)
    expect(harness.requests).toHaveLength(2)
    expect(harness.queued()).toHaveLength(0)
  })

  it('settles and reports a second persistence rejection from a timer retry', async () => {
    harness.setOnline(true)
    harness.failOnce(networkFailure())
    harness.failOnce(networkFailure())
    failQueueCountAfterEachRequest('Initial queue persistence failed', 'Timer queue persistence failed')
    harness.seed(updateHabit())

    const unhandledRejections: unknown[] = []
    const recordUnhandledRejection = (reason: unknown) => { unhandledRejections.push(reason) }
    process.on('unhandledRejection', recordUnhandledRejection)

    try {
      await expect(flushQueuedMutations()).rejects.toThrow('Initial queue persistence failed')
      await vi.advanceTimersByTimeAsync(2_000)
      await waitForCapturedError()
      expect(captureException).toHaveBeenCalledWith(expect.objectContaining({ message: 'Timer queue persistence failed' }))

      expect(unhandledRejections).toEqual([])
      expect(canAutoFlush()).toBe(false)
    } finally {
      process.off('unhandledRejection', recordUnhandledRejection)
    }
  })

  it('keeps a mutation through more lost connections than the mutation retry limit', async () => {
    harness.setOnline(true)
    for (let attempt = 0; attempt < 4; attempt += 1) harness.failOnce(networkFailure())
    const dropped: { id: string; type: string }[] = []
    const unsubscribe = subscribeDroppedMutations((mutation) => { dropped.push({ id: mutation.id, type: mutation.type }) })
    const mutation = updateHabit()
    harness.seed(mutation)

    await flushQueuedMutations()
    for (const wait of [2_000, 4_000, 8_000]) await vi.advanceTimersByTimeAsync(wait)

    expect(harness.requests).toHaveLength(4)
    expect(harness.queued()).toMatchObject([{ id: mutation.id, retries: 1, status: 'failed' }])
    await vi.advanceTimersByTimeAsync(16_000)

    expect(harness.requests.map((request) => request.idempotencyKey)).toEqual(Array(5).fill(mutation.id))
    expect(count()).toBe(0)
    expect(dropped).toEqual([])
    unsubscribe()
  })

  it.each([
    { type: 'deleteHabit' as const, endpoint: API.habits.delete('habit-1'), payload: undefined },
    { type: 'bulkDeleteHabits' as const, endpoint: API.habits.bulk, payload: { habitIds: ['habit-1'] } },
  ])('tells Undo that a $type can have reached the API when each response is lost', async ({ type, endpoint, payload }) => {
    harness.setOnline(true)
    harness.failOnce(networkFailure())
    harness.failOnce(networkFailure())
    const serverHabits = new Set(['habit-1'])
    let loseFinalResponse!: () => void
    let serverReply: Promise<Response> | undefined
    const send = globalThis.fetch
    vi.stubGlobal('fetch', (...args: Parameters<typeof fetch>) => {
      if (harness.requests.length < 2) return send(...args)
      serverReply = send(...args)
      return new Promise<Response>((_resolve, reject) => {
        serverHabits.delete('habit-1')
        loseFinalResponse = () => reject(networkFailure())
      })
    })
    const mutation = buildQueuedMutation({
      type, scope: 'habits', endpoint, method: 'DELETE', payload,
      entityType: type === 'deleteHabit' ? 'habit' : undefined,
      targetEntityId: type === 'deleteHabit' ? 'habit-1' : undefined,
    })
    harness.seed(mutation)

    await flushQueuedMutations()
    await vi.advanceTimersByTimeAsync(2_000)
    const finalReplay = vi.advanceTimersByTimeAsync(4_000)
    await vi.waitFor(() => expect(harness.requests).toHaveLength(3))
    const undo = cancelQueuedDeleteForUndo(mutation.id)
    expect(harness.queued()).toMatchObject([{ id: mutation.id, status: 'syncing' }])
    loseFinalResponse()
    await finalReplay

    expect(await undo).toBe('uncertain')
    await expect(serverReply).resolves.toBeInstanceOf(Response)
    expect(serverHabits.has('habit-1')).toBe(false)
    expect(harness.requests.map((request) => request.idempotencyKey)).toEqual([mutation.id, mutation.id, mutation.id])
    expect(harness.queued()).toHaveLength(0)
  })

  it('cancelScheduledFlush prevents a pending retry from firing', async () => {
    harness.setOnline(true)
    harness.failOnce(networkFailure())
    harness.seed(updateHabit())

    await flushQueuedMutations()
    expect(harness.requests).toHaveLength(1)

    cancelScheduledFlush()
    await vi.advanceTimersByTimeAsync(60_000)

    expect(harness.requests).toHaveLength(1)
  })

  it('resets backoff without re-flushing when the queue empties before the retry fires', async () => {
    harness.setOnline(true)
    harness.failOnce(networkFailure())
    const mutation = updateHabit()
    harness.seed(mutation)

    await flushQueuedMutations()
    expect(harness.requests).toHaveLength(1)
    expect(getReplayState()).toBe('waiting-on-backoff')

    remove(mutation.id)

    await vi.advanceTimersByTimeAsync(2_000)

    expect(harness.requests).toHaveLength(1)
    expect(getReplayState()).toBe('idle')
    expect(canAutoFlush()).toBe(true)
  })
})
