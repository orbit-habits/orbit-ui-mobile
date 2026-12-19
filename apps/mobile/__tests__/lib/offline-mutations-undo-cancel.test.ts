import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { setAccountId } from '@/lib/account-scope'
import { consumePendingIdempotencyKey } from '@/lib/idempotency-key'
import { markOfflineTombstone } from '@/lib/offline-state'
import {
  buildQueuedMutation, cancelQueuedDeleteForUndo, cancelQueuedSkipForUndo, executeSkipUndo, flushQueuedMutations,
  isQueuedResult, runQueuedMutation, subscribeBulkReplaySuccesses,
} from '@/lib/offline-mutations'
import { sqliteBoundary, startOfflineReplayHarness, type OfflineReplayHarness } from '../support/offline-replay-harness'
import { createApiClientError } from '@orbit/shared/utils'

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

const SKIP_ID = '11111111-1111-4111-8111-111111111111'
const bulkOutcome = (habitId: string, kind: 'log' | 'skip', status: 'Success' | 'Failed' = 'Success') => Response.json({
  results: [{ index: 0, habitId, status, ...(kind === 'log' ? { logId: null } : {}), error: status === 'Failed' ? 'Rejected' : null }],
})
const notFoundSkip = () => Response.json({ error: 'Skip not found', errorCode: 'SKIP_NOT_FOUND' }, { status: 404 })
const skipWrite = () => buildQueuedMutation({
  type: 'skipHabit', scope: 'habits', endpoint: API.habits.skip('habit-1'), method: 'POST', payload: { skipId: SKIP_ID },
})
const bulkDelete = (habitIds: string[]) => buildQueuedMutation({
  type: 'bulkDeleteHabits', scope: 'habits', endpoint: '/api/habits/bulk', method: 'DELETE', payload: { habitIds },
})
const singleDelete = (type: 'deleteHabit' | 'deleteGoal') => buildQueuedMutation(type === 'deleteHabit'
  ? { type, scope: 'habits', endpoint: '/api/habits/habit-1', method: 'DELETE', payload: null, entityType: 'habit', targetEntityId: 'habit-1' }
  : { type, scope: 'goals', endpoint: '/api/goals/goal-1', method: 'DELETE', payload: null, entityType: 'goal', targetEntityId: 'goal-1' })

function holdNextResponseUntilRelease() {
  const inner = globalThis.fetch
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  let held = false
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    if (held) return inner(input, init)
    held = true
    const outcome = await inner(input, init).then((response) => ({ response }), (error: unknown) => ({ error }))
    await gate
    if ('error' in outcome) throw outcome.error
    return outcome.response
  })
  return { release }
}
const settleAfterTurn = <T>(promise: Promise<T>) => Promise.race([promise, new Promise<'pending'>((resolve) => setTimeout(() => resolve('pending'), 0))])

describe('offline mutation undo and cancellation', () => {
  it.each(['Success', 'Failed'] as const)('retains a selected mixed-chain suffix until its first queued batch replays with %s', async (status) => {
    const parentPromptContinuation = [{ habitId: 'root', date: '2026-09-12', mode: 'log' as const }]
    await runQueuedMutation({
      mutation: { type: 'bulkSkipHabits', scope: 'habits', parentPromptContinuation, endpoint: API.habits.bulkSkip, method: 'POST',
        payload: { items: [{ habitId: 'parent', date: '2026-09-12' }] } },
      execute: () => Promise.reject(new Error('should stay offline')),
    })
    expect(harness.queued()[0]).toMatchObject({ parentPromptContinuation })
    harness.setOnline(true)
    harness.respondOnce(bulkOutcome('parent', 'skip', status))
    harness.respondOnce(bulkOutcome('root', 'log'))
    await flushQueuedMutations()
    await flushQueuedMutations()
    expect(harness.paths()).toEqual(status === 'Success' ? [API.habits.bulkSkip, API.habits.bulkLog] : [API.habits.bulkSkip])
    if (status === 'Success') expect(harness.requests[1]!.body).toBe(JSON.stringify({ items: [{ habitId: 'root', date: '2026-09-12' }] }))
    expect(harness.queued()).toHaveLength(0)
  })

  it('sends an old stored bulk item that has the removed suppressParentSettlement field', async () => {
    const oldItem = buildQueuedMutation({
      type: 'bulkSkipHabits', scope: 'habits', endpoint: '/api/habits/bulk/skip',
      method: 'POST', payload: { items: [{ habitId: 'child', date: '2026-09-25' }] },
    })
    sqliteBoundary.openDatabaseSync().runSync(
      `INSERT INTO mutation_queue (id, timestamp, type, endpoint, method, payload, retries, max_retries, meta, account_id, owner_state, sequence)
       VALUES (?, ?, ?, ?, ?, ?, 0, 3, ?, 'test-account', 'account', 1)`,
      [oldItem.id, oldItem.timestamp, oldItem.type, oldItem.endpoint, oldItem.method, JSON.stringify(oldItem.payload),
        JSON.stringify({ scope: 'habits', status: 'pending', suppressParentSettlement: true })],
    )
    expect(harness.queued()).toHaveLength(1)
    harness.setOnline(true)
    harness.respondOnce(bulkOutcome('child', 'skip'))
    const listener = vi.fn(() => true)
    const unsubscribe = subscribeBulkReplaySuccesses(listener)
    await flushQueuedMutations()
    unsubscribe()
    expect(harness.paths()).toEqual(['/api/habits/bulk/skip'])
    expect(listener).toHaveBeenCalledWith({ mutationId: oldItem.id, type: 'bulkSkipHabits', items: [{ habitId: 'child', date: '2026-09-25' }] })
    expect(harness.queued()).toHaveLength(0)
  })

  it('binds an in-flight bulk response to the account that began its flush', async () => {
    harness.seed(buildQueuedMutation({
      type: 'bulkLogHabits', scope: 'habits', endpoint: '/api/habits/bulk/log',
      method: 'POST', payload: { items: [{ habitId: 'child', date: '2026-09-25' }] },
    }))
    harness.setOnline(true)
    harness.respondOnce(bulkOutcome('child', 'log'))
    const response = holdNextResponseUntilRelease()
    const flush = flushQueuedMutations()
    await vi.waitFor(() => expect(harness.requests).toHaveLength(1))
    setAccountId('account-b')
    const listenerB = vi.fn(() => true)
    const unsubscribeB = subscribeBulkReplaySuccesses(listenerB)
    await new Promise((resolve) => setTimeout(resolve, 10))
    response.release()
    await flush
    expect(listenerB).not.toHaveBeenCalled()
    unsubscribeB()
  })

  it.each((['bulkLogHabits', 'bulkSkipHabits'] as const).flatMap((type) => [undefined, 502, 503, 504].map((status) => ({ type, status }))))(
    'reuses the $type key after the first response is lost with status $status',
    async ({ type, status }) => {
      harness.setOnline(true)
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
      expect(harness.queued()).toHaveLength(1)
      const queuedId = harness.queued()[0]!.id
      harness.respondOnce(bulkOutcome('child', type === 'bulkLogHabits' ? 'log' : 'skip'))

      await flushQueuedMutations()

      expect(firstKey).toBe(queuedId)
      expect(harness.requests).toMatchObject([{ method: 'POST', idempotencyKey: queuedId }])
      for (const request of harness.requests) if (request.idempotencyKey) serverWrites.add(request.idempotencyKey)
      expect(serverWrites.size).toBe(1)
      expect(harness.queued()).toHaveLength(0)
    },
  )

  it('cancels an unsent skip without calling the API or creating a tombstone', async () => {
    const mutation = buildQueuedMutation({ type: 'skipHabit', scope: 'habits', endpoint: API.habits.skip('habit-1'), method: 'POST', payload: { skipId: SKIP_ID }, entityType: 'habit', targetEntityId: 'habit-1' })
    harness.seed(mutation)
    expect(await cancelQueuedSkipForUndo(mutation.id)).toBe('cancelled')
    harness.setOnline(true)
    await flushQueuedMutations()
    expect(harness.requests).toHaveLength(0)
    expect(harness.queued()).toHaveLength(0)
    expect(harness.persistedEntities()['habit:habit-1']).toBeUndefined()
  })

  it('marks a skip with a lost response as uncertain before cancelling it', async () => {
    harness.setOnline(true)
    const result = await runQueuedMutation({
      mutation: { type: 'skipHabit', scope: 'habits', endpoint: API.habits.skip('habit-1'), method: 'POST', payload: { skipId: SKIP_ID } },
      execute: () => Promise.reject(new TypeError('Network request failed')),
    })
    expect(isQueuedResult(result)).toBe(true)
    const queued = harness.queued()[0]!
    expect(queued.retries).toBe(1)
    expect(await cancelQueuedSkipForUndo(queued.id)).toBe('uncertain')
    expect(harness.queued()).toHaveLength(0)
  })

  it('waits for a replaying skip to finish before calling the undo endpoint', async () => {
    const mutation = skipWrite()
    harness.seed(mutation)
    harness.setOnline(true)
    const response = holdNextResponseUntilRelease()
    const flushing = flushQueuedMutations()
    await vi.waitFor(() => expect(harness.requests).toHaveLength(1))
    let settled = false
    const undo = cancelQueuedSkipForUndo(mutation.id).then((outcome) => { settled = true; return outcome })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(settled).toBe(false)
    response.release()
    await flushing
    expect(await undo).toBe('replayed')
    await executeSkipUndo({ id: 'undo', endpoint: API.habits.undoSkip('habit-1', SKIP_ID) })
    expect(harness.paths()).toEqual([mutation.endpoint, API.habits.undoSkip('habit-1', SKIP_ID)])
  })

  it('accepts a missing receipt after cancellation but propagates undo conflicts', async () => {
    const mutation = { id: 'undo', endpoint: API.habits.undoSkip('habit-1', SKIP_ID) }
    harness.respondOnce(notFoundSkip())
    await expect(executeSkipUndo(mutation)).resolves.toBeUndefined()
    harness.respondOnce(Response.json({ error: 'Habit changed', errorCode: 'SKIP_UNDO_CONFLICT' }, { status: 409 }))
    await expect(executeSkipUndo(mutation)).rejects.toThrow('Habit changed')
    expect(harness.requests).toMatchObject([{ path: mutation.endpoint, idempotencyKey: 'undo' }, { path: mutation.endpoint, idempotencyKey: 'undo' }])
  })

  it('replays a queued undo with the same endpoint and treats a missing receipt as settled', async () => {
    const mutation = buildQueuedMutation({ type: 'undoSkipHabit', scope: 'habits', endpoint: API.habits.undoSkip('habit-1', SKIP_ID), method: 'POST', payload: undefined })
    harness.seed(mutation)
    harness.setOnline(true)
    harness.respondOnce(notFoundSkip())
    const result = await flushQueuedMutations()
    expect(result).toMatchObject({ succeeded: 1, failed: 0, remaining: 0 })
    expect(harness.requests).toMatchObject([{ path: mutation.endpoint, method: 'POST', body: null, idempotencyKey: mutation.id }])
  })

  it('removes an offline bulk delete before reconnect so replay cannot delete the undone habits', async () => {
    const mutation = bulkDelete(['parent', 'child'])
    harness.seed(mutation)

    expect(await cancelQueuedDeleteForUndo(mutation.id)).toBe('cancelled')
    harness.setOnline(true)
    await flushQueuedMutations()

    expect(harness.queued()).toHaveLength(0)
    expect(harness.requests).toHaveLength(0)
  })

  it.each(['deleteHabit', 'deleteGoal', 'bulkDeleteHabits'] as const)('settles a failed %s Undo offline without waiting for replay', async (type) => {
    const mutation = type === 'bulkDeleteHabits' ? bulkDelete(['parent', 'child']) : singleDelete(type)
    harness.seed({ ...mutation, status: 'failed', retries: 1 })

    expect(await settleAfterTurn(cancelQueuedDeleteForUndo(mutation.id))).toBe('uncertain')
    expect(harness.queued()).toHaveLength(0)
    if (mutation.entityType) {
      expect(harness.persistedEntities()[`${mutation.entityType}:${mutation.targetEntityId}`]).toMatchObject({ tombstone: false })
    }
  })

  it.each(['deleteHabit', 'deleteGoal'] as const)('clears the offline tombstone when cancelling %s', async (type) => {
    const mutation = singleDelete(type)
    const key = `${mutation.entityType}:${mutation.targetEntityId}`
    harness.seed(mutation)
    await markOfflineTombstone(mutation.entityType!, mutation.targetEntityId!, true)
    expect(harness.persistedEntities()[key]).toMatchObject({ tombstone: true })

    expect(await cancelQueuedDeleteForUndo(mutation.id)).toBe('cancelled')
    expect(harness.persistedEntities()[key]).toMatchObject({ tombstone: false })
    harness.setOnline(true)
    await flushQueuedMutations()
    expect(harness.requests).toHaveLength(0)
  })

  it('waits for an in-flight bulk delete before letting Undo restore', async () => {
    const mutation = bulkDelete(['habit-1'])
    harness.seed(mutation)
    harness.setOnline(true)
    const response = holdNextResponseUntilRelease()

    const flush = flushQueuedMutations()
    await vi.waitFor(() => expect(harness.requests).toHaveLength(1))
    const undo = cancelQueuedDeleteForUndo(mutation.id)
    expect(harness.queued()).toMatchObject([{ id: mutation.id, status: 'syncing' }])
    response.release()
    await flush
    expect(await undo).toBe('replayed')
    expect(harness.queued()).toHaveLength(0)
  })

  it('settles Undo when an in-flight delete fails after the user taps it', async () => {
    const mutation = singleDelete('deleteHabit')
    harness.seed(mutation)
    harness.setOnline(true)
    harness.failOnce(new TypeError('Network request failed'))
    const response = holdNextResponseUntilRelease()

    const flush = flushQueuedMutations()
    await vi.waitFor(() => expect(harness.requests).toHaveLength(1))
    const undo = cancelQueuedDeleteForUndo(mutation.id)
    response.release()
    await flush
    expect(await settleAfterTurn(undo)).toBe('uncertain')
    expect(harness.queued()).toHaveLength(0)
    expect(harness.persistedEntities()['habit:habit-1']).toMatchObject({ tombstone: false })
  })

  it('does not replay a bulk delete cancelled during replay preparation', async () => {
    const mutation = bulkDelete(['habit-1'])
    harness.seed(mutation)
    harness.setOnline(true)

    const flush = flushQueuedMutations()
    expect(await cancelQueuedDeleteForUndo(mutation.id)).toBe('cancelled')
    await flush
    expect(harness.requests).toHaveLength(0)
    expect(harness.queued()).toHaveLength(0)
  })

  it.each([
    { name: 'a valid body', body: { logId: 'log-1', isFirstCompletionToday: false, currentStreak: 1 }, remaining: 0 },
    { name: 'a body that breaks the registered response schema', body: { logId: 7 }, remaining: 1 },
  ])('checks the registered response schema when flushing a schema-backed mutation with $name', async ({ body, remaining }) => {
    const mutation = buildQueuedMutation({
      type: 'logHabit', scope: 'habits', endpoint: '/api/habits/habit-1/log', method: 'POST',
      payload: undefined, entityType: 'habit', targetEntityId: 'habit-1',
    })
    harness.seed(mutation)
    harness.setOnline(true)
    harness.respondOnce(Response.json(body))

    await flushQueuedMutations()

    expect(harness.requests).toMatchObject([{ path: '/api/habits/habit-1/log', method: 'POST', idempotencyKey: mutation.id }])
    expect(harness.queued()).toHaveLength(remaining)
  })
})
