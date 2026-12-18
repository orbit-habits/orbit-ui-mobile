import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import {
  buildQueuedMutation, canAutoFlush, cancelScheduledFlush, createQueuedAck, flushQueuedMutations, getReplayState, queueOrExecute,
  resumeOfflineReplay, subscribeDroppedMutations,
} from '@/lib/offline-mutations'
import { useOfflineSyncStore } from '@/stores/offline-sync-store'
import {
  startOfflineReplayHarness, type OfflineReplayHarness,
} from '../support/offline-replay-harness'

vi.mock('expo-sqlite', async () => (await import('../support/offline-replay-harness')).sqliteBoundary)
vi.mock('@react-native-async-storage/async-storage', async () => (await import('../support/offline-replay-harness')).asyncStorageBoundary)
vi.mock('@react-native-community/netinfo', async () => (await import('../support/offline-replay-harness')).netInfoBoundary)
vi.mock('expo-crypto', async () => ({ randomUUID: (await import('node:crypto')).randomUUID }))

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
vi.setSystemTime(PINNED_TEST_TIME)

let harness: OfflineReplayHarness
beforeEach(async () => {
  vi.setSystemTime(PINNED_TEST_TIME)
  harness = await startOfflineReplayHarness()
})
afterEach(async () => {
  await harness.dispose()
  vi.useRealTimers()
})

const noContent = () => new Response(null, { status: 204 })
const rejection = (status: number, error: string, errorCode?: string) => Response.json({ error, errorCode }, { status })
const offlineOnly = () => Promise.reject(new Error('offline'))
const updateHabit = (habitId: string, title: string) => buildQueuedMutation({
  type: 'updateHabit', scope: 'habits', endpoint: API.habits.update(habitId), method: 'PUT', payload: { title },
  entityType: 'habit', targetEntityId: habitId,
})

describe('offline mutation rejections and session failures', () => {
  it('reports a Pro denial and continues replaying unrelated mutations without retrying the denial', async () => {
    vi.useFakeTimers()
    harness.setOnline(true)
    const denied = buildQueuedMutation({
      type: 'createApiKey', scope: 'apiKeys', endpoint: API.apiKeys.create, method: 'POST', payload: { name: 'Integration' },
    })
    const unrelated = buildQueuedMutation({
      type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit-1'), method: 'PUT', payload: { title: 'Read' },
    })
    harness.seed(denied, unrelated)
    harness.respondOnce(rejection(403, 'This feature requires a Pro subscription.', 'PAY_GATE'))
    harness.respondOnce(noContent())
    const droppedListener = vi.fn()
    const unsubscribe = subscribeDroppedMutations(droppedListener)

    try {
      const result = await flushQueuedMutations()
      await vi.advanceTimersByTimeAsync(60_000)

      expect(result).toMatchObject({ succeeded: 1, failed: 1, remaining: 0, replayState: 'idle' })
      expect(result.droppedMutations).toMatchObject([{ id: denied.id, type: 'createApiKey' }])
      expect(droppedListener).toHaveBeenCalledExactlyOnceWith(result.droppedMutations[0])
      expect(useOfflineSyncStore.getState().drops).toEqual([result.droppedMutations[0]])
      expect(harness.requests).toEqual([
        { path: API.apiKeys.create, method: 'POST', body: JSON.stringify(denied.payload), idempotencyKey: denied.id },
        { path: unrelated.endpoint, method: 'PUT', body: JSON.stringify(unrelated.payload), idempotencyKey: unrelated.id },
      ])
      expect(harness.queued()).toEqual([])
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
    const update = buildQueuedMutation({ type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit'),
      method: 'PUT', payload: { title: 'Changed' } })
    const create = buildQueuedMutation({ type: 'createHabit', scope: 'habits', endpoint: API.habits.create,
      method: 'POST', payload: { title: 'New' }, entityType: 'habit', clientEntityId: 'offline-habit-conflict' })
    const next = buildQueuedMutation({ type: 'setName', scope: 'profile', endpoint: API.profile.name,
      method: 'PUT', payload: { name: 'Next' } })
    harness.seed(update)
    await queueOrExecute({ mutation: create, execute: offlineOnly, queuedResultFactory: createQueuedAck })
    harness.seed(next)
    expect(harness.persistedEntities()['habit:offline-habit-conflict']).toMatchObject({ status: 'pending' })
    harness.setOnline(true)
    harness.respondOnce(rejection(status, message))
    harness.respondOnce(rejection(status, message))
    harness.respondOnce(noContent())

    const result = await flushQueuedMutations()

    expect(result).toMatchObject({ succeeded: 1, remaining: 0 })
    expect(result.droppedMutations).toMatchObject([
      { id: update.id, lastError: message }, { id: create.id, lastError: message },
    ])
    expect(harness.persistedEntities()['habit:offline-habit-conflict']).toBeUndefined()
    expect(harness.queued()).toEqual([])
    expect(harness.requests.at(-1)).toMatchObject({ path: API.profile.name, idempotencyKey: next.id })
  })

  it('keeps a transient error that mentions a status number queued', async () => {
    harness.setOnline(true)
    const mutation = updateHabit('habit', 'Changed')
    harness.seed(mutation)
    harness.failOnce(new Error('Connection lost after 400 milliseconds'))

    const result = await flushQueuedMutations()

    expect(result.droppedMutations).toEqual([])
    expect(harness.queued()).toMatchObject([{ id: mutation.id, retries: 1 }])
  })

  it('retains the queue on an HTTP 403 session failure', async () => {
    harness.setOnline(true)
    const first = updateHabit('habit-1', 'Read')
    const second = updateHabit('habit-2', 'Unrelated')
    harness.seed(first, second)
    harness.respondOnce(rejection(403, 'Session expired'))

    const result = await flushQueuedMutations()

    expect(result).toMatchObject({ succeeded: 0, failed: 1, remaining: 2, replayState: 'stopped-for-auth' })
    expect(result.droppedMutations).toEqual([])
    expect(harness.requests).toHaveLength(1)
    expect(harness.queued().map((mutation) => mutation.id)).toEqual([first.id, second.id])
    expect(canAutoFlush()).toBe(false)
  })

  it('stops flushing on unauthorized errors and leaves the remaining queue intact', async () => {
    vi.useFakeTimers()
    harness.setOnline(true)
    const first = updateHabit('habit-1', 'Blocked')
    const second = updateHabit('habit-2', 'Still queued')
    harness.seed(first, second)
    harness.failOnce(new Error('Unauthorized'))

    const result = await flushQueuedMutations()

    expect(result).toEqual({ succeeded: 0, failed: 1, remaining: 2, droppedMutations: [], replayState: 'stopped-for-auth' })
    expect(harness.requests).toHaveLength(1)
    expect(harness.queued()).toMatchObject([
      { id: first.id, status: 'failed', lastError: 'Unauthorized', retries: 0 },
      { id: second.id, retries: 0 },
    ])
    const queuedAfterStop = structuredClone(harness.queued())
    try {
      await vi.advanceTimersByTimeAsync(60_000)
      expect(harness.requests).toHaveLength(1)
      expect(harness.queued()).toEqual(queuedAfterStop)
      expect(getReplayState()).toBe('stopped-for-auth')
      expect(canAutoFlush()).toBe(false)
    } finally {
      cancelScheduledFlush()
      vi.useRealTimers()
    }
  })

  it('reopens retained work after the authenticated session recovers', async () => {
    harness.setOnline(true)
    harness.seed(updateHabit('habit-1', 'Retained'))
    harness.failOnce(new Error('Forbidden'))
    harness.respondOnce(noContent())

    const stopped = await flushQueuedMutations()
    expect(stopped.replayState).toBe('stopped-for-auth')
    expect(getReplayState()).toBe('stopped-for-auth')
    expect(canAutoFlush()).toBe(false)

    resumeOfflineReplay()
    expect(canAutoFlush()).toBe(true)
    const resumed = await flushQueuedMutations()

    expect(resumed.replayState).toBe('idle')
    expect(harness.requests).toHaveLength(2)
    expect(harness.queued()).toHaveLength(0)
  })

  it('serializes concurrent flushes and honors cancellation through completion', async () => {
    harness.setOnline(true)
    let sent = 0
    let deliver: (response: Response) => void = () => {}
    vi.stubGlobal('fetch', () => {
      sent += 1
      return new Promise<Response>((resolve) => { deliver = resolve })
    })
    harness.seed(updateHabit('habit-1', 'One delivery'))

    const activeFlush = flushQueuedMutations()
    await vi.waitFor(() => expect(sent).toBe(1))
    const concurrentResult = await flushQueuedMutations()

    expect(concurrentResult.replayState).toBe('flushing')
    expect(sent).toBe(1)

    cancelScheduledFlush()
    deliver(noContent())
    const completedResult = await activeFlush

    expect(completedResult.replayState).toBe('idle')
    expect(sent).toBe(1)
    expect(canAutoFlush()).toBe(true)
  })

  it('keeps a cancelled rejected flush idle with retained work', async () => {
    harness.setOnline(true)
    let sent = 0
    let deliver: (response: Response) => void = () => {}
    vi.stubGlobal('fetch', () => {
      sent += 1
      return new Promise<Response>((resolve) => { deliver = resolve })
    })
    harness.seed(updateHabit('habit-1', 'Retained'))
    const activeFlush = flushQueuedMutations()
    await vi.waitFor(() => expect(sent).toBe(1))
    const prepare = vi.spyOn(DatabaseSync.prototype, 'prepare').mockImplementation(() => { throw new Error('disk I/O error') })
    try {
      cancelScheduledFlush()
      deliver(noContent())
      await expect(activeFlush).rejects.toThrow('disk I/O error')
    } finally {
      prepare.mockRestore()
    }

    expect(getReplayState()).toBe('idle')
    expect(canAutoFlush()).toBe(true)
    expect(harness.queued()).toHaveLength(1)
  })

  it('drops a validation-rejected mutation, keeps flushing the rest, and reports the dropped one', async () => {
    const bad = {
      ...buildQueuedMutation({
        type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit-bad'), method: 'PUT',
        payload: { title: 'Rejected' }, entityType: 'habit', clientEntityId: 'offline-habit-bad',
      }),
      id: 'update-bad',
    }
    const good = {
      ...buildQueuedMutation({
        type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit-good'), method: 'PUT',
        payload: { title: 'Accepted' }, entityType: 'habit', targetEntityId: 'habit-good',
      }),
      id: 'update-good',
    }
    await queueOrExecute({ mutation: bad, execute: offlineOnly, queuedResultFactory: createQueuedAck })
    harness.seed(good)
    expect(harness.persistedEntities()['habit:offline-habit-bad']).toMatchObject({ status: 'pending' })
    harness.setOnline(true)
    harness.respondOnce(rejection(400, '400 validation failed'))
    harness.respondOnce(Response.json({ id: 'habit-good' }))

    const result = await flushQueuedMutations()

    expect(result).toMatchObject({
      succeeded: 1,
      failed: 1,
      remaining: 0,
      droppedMutations: [{ id: 'update-bad', type: 'updateHabit', lastError: '400 validation failed', mutation: bad }],
      replayState: 'idle',
    })
    expect(harness.requests).toMatchObject([
      { path: API.habits.update('habit-bad'), method: 'PUT', idempotencyKey: 'update-bad' },
      { path: API.habits.update('habit-good'), method: 'PUT', idempotencyKey: 'update-good' },
    ])
    expect(harness.persistedEntities()['habit:offline-habit-bad']).toBeUndefined()
    expect(harness.queued()).toHaveLength(0)
  })
})
