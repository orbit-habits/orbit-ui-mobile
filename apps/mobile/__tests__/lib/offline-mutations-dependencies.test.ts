import { captureException } from '@sentry/react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import {
  buildQueuedMutation, cancelScheduledFlush, flushQueuedMutations, getReplayState, subscribeDroppedMutations,
} from '@/lib/offline-mutations'
import { remove } from '@/lib/offline-queue'
import { useOfflineSyncStore } from '@/stores/offline-sync-store'
import {
  startOfflineReplayHarness, type OfflineReplayHarness,
} from '../support/offline-replay-harness'

vi.mock('expo-sqlite', async () => (await import('../support/offline-replay-harness')).sqliteBoundary)
vi.mock('@react-native-async-storage/async-storage', async () => (await import('../support/offline-replay-harness')).asyncStorageBoundary)
vi.mock('@react-native-community/netinfo', async () => (await import('../support/offline-replay-harness')).netInfoBoundary)
vi.mock('expo-crypto', async () => ({ randomUUID: (await import('node:crypto')).randomUUID }))
vi.mock('@/lib/sentry', async () => vi.importActual('@/lib/sentry'))

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
vi.setSystemTime(PINNED_TEST_TIME)
const DAY_MS = 24 * 60 * 60 * 1000

let harness: OfflineReplayHarness
beforeEach(async () => {
  vi.setSystemTime(PINNED_TEST_TIME)
  harness = await startOfflineReplayHarness()
  vi.mocked(captureException).mockClear()
})
afterEach(async () => {
  await harness.dispose()
  vi.useRealTimers()
})

const noContent = () => new Response(null, { status: 204 })
const rejection = (status: number, error: string) => Response.json({ error }, { status })
const updateHabit = (habitId: string, title: string) => buildQueuedMutation({
  type: 'updateHabit', scope: 'habits', endpoint: API.habits.update(habitId), method: 'PUT', payload: { title },
  entityType: 'habit', targetEntityId: habitId,
})
const reorder = (positions: { habitId: string; position: number }[], timestamp: number) => ({
  ...buildQueuedMutation({
    type: 'reorderHabits', scope: 'habits', endpoint: API.habits.reorder, method: 'PUT', payload: { positions },
    dedupeKey: 'habits:reorder',
  }),
  timestamp,
})
const expired = () => Date.now() - DAY_MS - 1

function serveAndHoldFirstRequestTo(heldPath: string) {
  const sent: string[] = []
  let settle: ((outcome: Response | Error) => void) | null = null
  let held = false
  vi.stubGlobal('fetch', (input: string | URL | Request) => {
    const path = new URL(typeof input === 'string' || input instanceof URL ? input : input.url).pathname
    sent.push(path)
    if (path !== heldPath || held) return Promise.resolve(noContent())
    held = true
    return new Promise<Response>((resolve, reject) => {
      settle = (outcome) => (outcome instanceof Error ? reject(outcome) : resolve(outcome))
    })
  })
  return { sent, settle: (outcome: Response | Error) => settle?.(outcome) }
}

describe('offline mutation orphan dependencies and stress replay', () => {
  it('backs off a no-progress dependency pass instead of replaying immediately', async () => {
    vi.useFakeTimers()
    harness.setOnline(true)
    harness.seed(updateHabit('offline-habit-stuck', 'Blocked'))

    const firstRun = await flushQueuedMutations()

    expect(firstRun).toMatchObject({ succeeded: 0, remaining: 1, replayState: 'waiting-on-backoff' })
    expect(harness.requests).toEqual([])
    await harness.resolveEntity('habit', 'offline-habit-stuck', 'habit-stuck')
    await vi.advanceTimersByTimeAsync(1_999)
    expect(harness.requests).toEqual([])
    expect(harness.queued()).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(harness.paths()).toEqual([API.habits.update('habit-stuck')])
    expect(harness.queued()).toEqual([])
    expect(getReplayState()).toBe('idle')
  })

  it('drops an expired orphan dependency but preserves a live producer', async () => {
    harness.setOnline(true)
    const producer = {
      ...buildQueuedMutation({
        type: 'createHabit', scope: 'habits', endpoint: API.habits.create, method: 'POST', payload: { title: 'Producer' },
        entityType: 'habit', clientEntityId: 'offline-habit-live',
      }),
      timestamp: expired(),
    }
    const dependentThatStaysQueued = {
      ...buildQueuedMutation({
        type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('offline-habit-live'), method: 'PUT',
        payload: { title: 'Dependent', parentId: null }, entityType: 'habit', targetEntityId: 'offline-habit-live',
      }),
      timestamp: expired(),
    }
    harness.seed(producer, dependentThatStaysQueued)
    harness.respondOnce(rejection(500, 'internal server error'))

    const liveProducerRun = await flushQueuedMutations()

    expect(liveProducerRun.droppedMutations).toEqual([])
    expect(harness.paths()).toEqual([API.habits.create])
    expect(harness.queued().map((mutation) => mutation.id)).toEqual([producer.id, dependentThatStaysQueued.id])
    cancelScheduledFlush()

    remove(producer.id)
    const orphanRun = await flushQueuedMutations()

    expect(orphanRun.droppedMutations).toMatchObject([{ id: dependentThatStaysQueued.id, type: 'updateHabit' }])
    expect(harness.paths()).toEqual([API.habits.create])
    expect(harness.queued()).toEqual([])
  })

  it('removes an orphan habit from a reorder and sends the remaining positions', async () => {
    harness.setOnline(true)
    const drops: string[] = []
    const unsubscribe = subscribeDroppedMutations((dropped) => drops.push(dropped.id))
    const mutation = reorder([{ habitId: 'offline-habit-orphan', position: 0 }, { habitId: 'habit-2', position: 1 }], expired())
    harness.seed(mutation)

    const result = await flushQueuedMutations()
    unsubscribe()

    expect(result).toEqual({ succeeded: 1, failed: 0, remaining: 0, droppedMutations: [], replayState: 'idle' })
    expect(drops).toEqual([])
    expect(useOfflineSyncStore.getState().drops).toEqual([])
    expect(harness.requests).toEqual([{
      path: API.habits.reorder, method: 'PUT', body: JSON.stringify({ positions: [{ habitId: 'habit-2', position: 1 }] }),
      idempotencyKey: mutation.id,
    }])
    expect(captureException).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ message: 'Offline mutation reorderHabits: pruned orphan positions (1)' }),
    )
  })

  it('reports a real failure after pruning an orphan habit from a reorder', async () => {
    harness.setOnline(true)
    const drops: string[] = []
    const unsubscribe = subscribeDroppedMutations((dropped) => drops.push(dropped.id))
    const mutation = reorder([{ habitId: 'offline-habit-orphan', position: 0 }, { habitId: 'habit-2', position: 1 }], expired())
    harness.seed(mutation)
    harness.respondOnce(rejection(400, '400 validation failed'))

    const result = await flushQueuedMutations()
    unsubscribe()

    expect(result).toMatchObject({ succeeded: 0, failed: 1, remaining: 0 })
    expect(result.droppedMutations).toMatchObject([{ id: mutation.id, lastError: '400 validation failed' }])
    expect(drops).toEqual([mutation.id])
    expect(useOfflineSyncStore.getState().drops).toMatchObject([{ id: mutation.id, lastError: '400 validation failed' }])
    expect(harness.requests).toMatchObject([{ path: API.habits.reorder, body: JSON.stringify({ positions: [{ habitId: 'habit-2', position: 1 }] }) }])
    expect(vi.mocked(captureException).mock.calls.map(([error]) => (error as Error).message)).toEqual([
      'Offline mutation reorderHabits: pruned orphan positions (1)',
      'Offline mutation dropped: reorderHabits: 400 validation failed',
    ])
  })

  it('does not send a reorder when every position is orphaned', async () => {
    harness.setOnline(true)
    const drops: string[] = []
    const unsubscribe = subscribeDroppedMutations((dropped) => drops.push(dropped.id))
    harness.seed(reorder([{ habitId: 'offline-habit-orphan', position: 0 }], expired()))

    const result = await flushQueuedMutations()
    unsubscribe()

    expect(result.remaining).toBe(0)
    expect(result.droppedMutations[0]?.lastError).toBe('No resolvable habit positions remain in reorder')
    expect(drops).toHaveLength(1)
    expect(useOfflineSyncStore.getState().drops).toHaveLength(1)
    expect(harness.requests).toEqual([])
  })

  it('does not treat user text beginning with offline as an entity reference', async () => {
    harness.setOnline(true)
    const mutation = buildQueuedMutation({
      type: 'updateTag', scope: 'tags', endpoint: API.tags.update('tag-1'), method: 'PUT', payload: { name: 'offline-work' },
      entityType: 'tag', targetEntityId: 'tag-1',
    })
    harness.seed(mutation)

    const result = await flushQueuedMutations()

    expect(result).toMatchObject({ succeeded: 1, remaining: 0 })
    expect(harness.requests).toEqual([{
      path: API.tags.update('tag-1'), method: 'PUT', body: JSON.stringify({ name: 'offline-work' }), idempotencyKey: mutation.id,
    }])
  })

  describe('stress replay, crash recovery, timeout, and dependency ordering', () => {
    it('replays 120 queued mutations in enqueue order, applying every one with none dropped', async () => {
      harness.setOnline(true)
      const total = 120
      const mutations = Array.from({ length: total }, (_, index) => updateHabit(`habit-${index}`, `Habit ${index}`))
      harness.seed(...mutations)

      const result = await flushQueuedMutations()

      expect(result).toEqual({ succeeded: total, failed: 0, remaining: 0, droppedMutations: [], replayState: 'idle' })
      expect(harness.paths()).toEqual(mutations.map((mutation) => mutation.endpoint))
      expect(harness.requests.map((request) => request.idempotencyKey)).toEqual(mutations.map((mutation) => mutation.id))
      expect(harness.queued()).toEqual([])
    })

    it('resumes a flush interrupted by a mid-batch network drop without re-applying already-synced mutations', async () => {
      harness.setOnline(true)
      const mutations = ['a', 'b', 'c', 'd'].map((suffix) => updateHabit(`habit-${suffix}`, suffix))
      const [, , third, fourth] = mutations as [typeof mutations[number], typeof mutations[number], typeof mutations[number], typeof mutations[number]]
      harness.seed(...mutations)
      const network = serveAndHoldFirstRequestTo(third.endpoint)

      const interruptedFlush = flushQueuedMutations()
      await vi.waitFor(() => expect(network.sent).toEqual([...mutations.slice(0, 3).map((mutation) => mutation.endpoint)]))
      expect(harness.queued().map((mutation) => mutation.id)).toEqual([third.id, fourth.id])
      network.settle(new TypeError('Network request failed'))
      const interrupted = await interruptedFlush

      expect(interrupted).toEqual({ succeeded: 2, failed: 0, remaining: 2, droppedMutations: [], replayState: 'waiting-on-backoff' })
      expect(harness.queued()).toMatchObject([{ id: third.id, status: 'failed' }, { id: fourth.id, status: 'pending' }])

      const resumed = await flushQueuedMutations()

      expect(resumed).toEqual({ succeeded: 2, failed: 0, remaining: 0, droppedMutations: [], replayState: 'idle' })
      expect(network.sent).toEqual([...mutations.slice(0, 3), third, fourth].map((mutation) => mutation.endpoint))
      expect(harness.queued()).toEqual([])
    })

    it('keeps unacknowledged mutations queued and unsent when a flush times out mid-batch', async () => {
      harness.setOnline(true)
      const fast = updateHabit('habit-fast', 'Fast')
      const slow = updateHabit('habit-slow', 'Slow')
      const tail = updateHabit('habit-tail', 'Tail')
      harness.seed(fast, slow, tail)
      const network = serveAndHoldFirstRequestTo(slow.endpoint)

      const flush = flushQueuedMutations()
      await vi.waitFor(() => expect(network.sent).toEqual([fast.endpoint, slow.endpoint]))
      expect(getReplayState()).toBe('flushing')
      expect(harness.queued().map((mutation) => mutation.id)).toEqual([slow.id, tail.id])
      expect(harness.queued()).toMatchObject([{ id: slow.id, retries: 0 }, { id: tail.id, status: 'pending' }])
      network.settle(new TypeError('Network request timed out'))
      const result = await flush

      expect(result).toEqual({ succeeded: 1, failed: 0, remaining: 2, droppedMutations: [], replayState: 'waiting-on-backoff' })
      expect(network.sent).toEqual([fast.endpoint, slow.endpoint])
      expect(harness.queued()).toMatchObject([
        { id: slow.id, status: 'failed', lastError: expect.stringContaining('timed out'), retries: 1 },
        { id: tail.id, status: 'pending', retries: 0 },
      ])
    })
  })
})
