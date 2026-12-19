import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { buildQueuedMutation, cancelQueuedSkipForUndo, flushQueuedMutations, subscribeDroppedMutations, type DroppedMutation } from '@/lib/offline-mutations'
import { __setOrbitWidgetModuleForTests } from '@/lib/orbit-widget'
import {
  buildJoinedBody, deriveJoinKey, isJoinableType, joinEntryOf, segmentJoinRun, type JoinEntry, type JoinKind,
} from '@/lib/offline-queue-join'
import { logHabitRequestSchema, skipHabitRequestSchema, updateHabitRequestSchema } from '@orbit/shared/types/habit'
import { updateGoalProgressRequestSchema, updateGoalRequestSchema, updateGoalStatusRequestSchema } from '@orbit/shared/types/goal'
import { useOfflineSyncStore } from '@/stores/offline-sync-store'
import { startOfflineReplayHarness, type OfflineReplayHarness } from '../support/offline-replay-harness'

vi.mock('expo-sqlite', async () => (await import('../support/offline-replay-harness')).sqliteBoundary)
vi.mock('@react-native-async-storage/async-storage', async () => (await import('../support/offline-replay-harness')).asyncStorageBoundary)
vi.mock('@react-native-community/netinfo', async () => (await import('../support/offline-replay-harness')).netInfoBoundary)
vi.mock('expo-crypto', async () => ({ randomUUID: (await import('node:crypto')).randomUUID }))

const DATE = '2026-09-12'
const SKIP_ID = '11111111-1111-4111-8111-111111111111'

let harness: OfflineReplayHarness
beforeEach(async () => {
  __setOrbitWidgetModuleForTests({ saveToken: async () => {}, clearToken: async () => {}, syncTheme: async () => {}, syncWidgetData: async () => {} })
  harness = await startOfflineReplayHarness()
  harness.setOnline(true)
})
afterEach(async () => { await harness.dispose() })

const ids = (prefix: string, total: number) => Array.from({ length: total }, (_, index) => `${prefix}-${index + 1}`)
const log = (habitId: string, intent: 'log' | 'unlog' = 'log') => buildQueuedMutation({
  type: 'logHabit', scope: 'habits', endpoint: API.habits.log(habitId), method: 'POST', payload: { date: DATE },
  entityType: 'habit', targetEntityId: habitId, dedupeKey: `habit-toggle:${habitId}:${DATE}`, intent,
})
const skip = (habitId: string, skipId = SKIP_ID) => buildQueuedMutation({
  type: 'skipHabit', scope: 'habits', endpoint: API.habits.skip(habitId), method: 'POST', payload: { date: DATE, skipId },
  entityType: 'habit', targetEntityId: habitId,
})
const remove = (habitId: string) => buildQueuedMutation({
  type: 'deleteHabit', scope: 'habits', endpoint: API.habits.delete(habitId), method: 'DELETE', payload: null,
  entityType: 'habit', targetEntityId: habitId,
})
const restore = (habitId: string) => buildQueuedMutation({
  type: 'restoreHabit', scope: 'habits', endpoint: API.habits.restore(habitId), method: 'POST', payload: null,
  entityType: 'habit', targetEntityId: habitId,
})
const undoSkip = (habitId: string) => buildQueuedMutation({
  type: 'undoSkipHabit', scope: 'habits', endpoint: API.habits.undoSkip(habitId, SKIP_ID), method: 'POST', payload: undefined,
  entityType: 'habit', targetEntityId: habitId,
})
const results = (habits: string[], failed: Record<number, { error: string; errorCode?: string }> = {}) => Response.json({
  results: habits.map((habitId, index) => failed[index]
    ? { index, status: 'Failed', habitId, error: failed[index].error, errorCode: failed[index].errorCode ?? null }
    : { index, status: 'Success', habitId, error: null }),
})
const bodyOf = (index: number) => JSON.parse(harness.requests[index]!.body ?? 'null') as Record<string, unknown>

describe('offline queue join on replay', () => {
  it('sends 80 queued logs as one bulk request that keeps the dates', async () => {
    const habits = ids('habit', 80)
    harness.seed(...habits.map((habitId) => log(habitId)))
    harness.respondOnce(results(habits))
    const outcome = await flushQueuedMutations()
    expect(harness.requests).toHaveLength(1)
    expect(harness.requests[0]).toMatchObject({ path: API.habits.bulkLog, method: 'POST' })
    expect(bodyOf(0)).toEqual({ items: habits.map((habitId) => ({ habitId, date: DATE })) })
    expect(outcome).toMatchObject({ succeeded: 80, failed: 0, remaining: 0 })
    expect(harness.queued()).toHaveLength(0)
  })

  it('sends 101 queued logs as two requests: 100 in a bulk request and 1 single', async () => {
    const habits = ids('habit', 101)
    harness.seed(...habits.map((habitId) => log(habitId)))
    harness.respondOnce(results(habits.slice(0, 100)))
    await flushQueuedMutations()
    expect(harness.requests.map((request) => request.path)).toEqual([API.habits.bulkLog, API.habits.log('habit-101')])
    expect((bodyOf(0).items as unknown[]).length).toBe(100)
    expect(harness.queued()).toHaveLength(0)
  })

  it('keeps the order of the kinds: log 5, skip 3, log 2 send 3 requests', async () => {
    const logsA = ids('a', 5)
    const skips = ids('s', 3)
    const logsB = ids('b', 2)
    harness.seed(...logsA.map((habitId) => log(habitId)), ...skips.map((habitId) => skip(habitId)), ...logsB.map((habitId) => log(habitId)))
    harness.respondOnce(results(logsA))
    harness.respondOnce(results(skips))
    harness.respondOnce(results(logsB))
    await flushQueuedMutations()
    expect(harness.requests.map((request) => request.path)).toEqual([API.habits.bulkLog, API.habits.bulkSkip, API.habits.bulkLog])
    expect((bodyOf(1).items as { habitId: string }[]).map((item) => item.habitId)).toEqual(skips)
    expect((bodyOf(2).items as { habitId: string }[]).map((item) => item.habitId)).toEqual(logsB)
  })

  it('leaves a queued bulk delete and a queued bulk restore alone, and never joins the logs across them', async () => {
    const logsA = ids('a', 3)
    const logsB = ids('b', 3)
    const logsC = ids('c', 2)
    const doomed = ids('d', 4)
    const bulk = (type: 'bulkDeleteHabits' | 'bulkRestoreHabits') => buildQueuedMutation({
      type, scope: 'habits', endpoint: type === 'bulkDeleteHabits' ? API.habits.bulk : API.habits.bulkRestore,
      method: type === 'bulkDeleteHabits' ? 'DELETE' : 'POST', payload: { habitIds: doomed }, entityType: 'habit',
    })
    const queuedA = logsA.map((habitId) => log(habitId))
    const bulkDelete = bulk('bulkDeleteHabits')
    const queuedB = logsB.map((habitId) => log(habitId))
    const bulkRestore = bulk('bulkRestoreHabits')
    harness.seed(...queuedA, bulkDelete, ...queuedB, bulkRestore, ...logsC.map((habitId) => log(habitId)))
    harness.respondOnce(results(logsA))
    harness.respondOnce(results(doomed))
    harness.respondOnce(results(logsB))
    harness.respondOnce(results(doomed))
    harness.respondOnce(results(logsC))
    const outcome = await flushQueuedMutations()
    expect(harness.requests.map((request) => `${request.method} ${request.path}`)).toEqual([
      `POST ${API.habits.bulkLog}`, `DELETE ${API.habits.bulk}`, `POST ${API.habits.bulkLog}`,
      `POST ${API.habits.bulkRestore}`, `POST ${API.habits.bulkLog}`,
    ])
    expect(harness.requests.map((request) => request.idempotencyKey).filter((key) => !key?.startsWith('join-'))).toEqual([bulkDelete.id, bulkRestore.id])
    expect(bodyOf(1)).toEqual({ habitIds: doomed })
    expect(bodyOf(3)).toEqual({ habitIds: doomed })
    expect((bodyOf(0).items as { habitId: string }[]).map((item) => item.habitId)).toEqual(logsA)
    expect((bodyOf(2).items as { habitId: string }[]).map((item) => item.habitId)).toEqual(logsB)
    expect((bodyOf(4).items as { habitId: string }[]).map((item) => item.habitId)).toEqual(logsC)
    expect(outcome).toMatchObject({ succeeded: 10, failed: 0, remaining: 0 })
  })

  it('retries a dropped connection with the same idempotency key and the same body', async () => {
    const habits = ids('habit', 5)
    harness.seed(...habits.map((habitId) => log(habitId)))
    harness.failOnce(new TypeError('Network request failed'))
    const first = await flushQueuedMutations()
    expect(first.remaining).toBe(5)
    harness.respondOnce(results(habits))
    await flushQueuedMutations()
    expect(harness.requests).toHaveLength(2)
    expect(harness.requests[0]!.idempotencyKey).toBeTruthy()
    expect(harness.requests[1]!.idempotencyKey).toBe(harness.requests[0]!.idempotencyKey)
    expect(harness.requests[1]!.body).toBe(harness.requests[0]!.body)
    expect(harness.queued()).toHaveLength(0)
  })

  it('treats one failed item among 80 as its single form: dropped once, 79 done', async () => {
    const habits = ids('habit', 80)
    const dropped: DroppedMutation[] = []
    const unsubscribe = subscribeDroppedMutations((entry) => dropped.push(entry))
    harness.seed(...habits.map((habitId) => log(habitId)))
    const failedMutationId = harness.queued()[41]!.id
    harness.respondOnce(results(habits, { 41: { error: 'Habit is not scheduled on this date.', errorCode: 'NOT_SCHEDULED_ON_DATE' } }))
    const outcome = await flushQueuedMutations()
    unsubscribe()
    expect(harness.requests).toHaveLength(1)
    expect(outcome).toMatchObject({ succeeded: 79, failed: 1, remaining: 0 })
    expect(dropped).toHaveLength(1)
    expect(dropped[0]).toMatchObject({ id: failedMutationId, type: 'logHabit', lastError: 'Habit is not scheduled on this date.' })
    expect(useOfflineSyncStore.getState().drops.map((entry) => entry.id)).toEqual([failedMutationId])

    const single = log('habit-42')
    harness.seed(single)
    harness.respondOnce(Response.json({ error: 'Habit is not scheduled on this date.', code: 'NOT_SCHEDULED_ON_DATE' }, { status: 400 }))
    const singleOutcome = await flushQueuedMutations()
    expect(singleOutcome.droppedMutations[0]).toMatchObject({ type: 'logHabit', lastError: 'Habit is not scheduled on this date.' })
    expect(singleOutcome).toMatchObject({ succeeded: 0, failed: 1, remaining: 0 })
  })

  it('retries a failed item that the server could not apply, as a single mutation', async () => {
    const habits = ids('habit', 3)
    harness.seed(...habits.map((habitId) => log(habitId)))
    harness.respondOnce(results(habits, { 1: { error: 'Mutation failed.', errorCode: 'MUTATION_FAILED' } }))
    const outcome = await flushQueuedMutations()
    expect(outcome).toMatchObject({ succeeded: 2, failed: 1, remaining: 1 })
    expect(harness.queued()[0]).toMatchObject({ targetEntityId: 'habit-2', retries: 1, status: 'failed' })
  })

  it('drops every member when the whole request is a pay gate denial', async () => {
    const habits = ids('habit', 3)
    harness.seed(...habits.map((habitId) => log(habitId)))
    harness.respondOnce(Response.json({ error: 'Pro required', code: 'PAY_GATE' }, { status: 403 }))
    const outcome = await flushQueuedMutations()
    expect(harness.requests).toHaveLength(1)
    expect(outcome.droppedMutations).toHaveLength(3)
    expect(harness.queued()).toHaveLength(0)
  })

  it('keeps every member for a retry with the same key when the server fails the whole request', async () => {
    const habits = ids('habit', 3)
    harness.seed(...habits.map((habitId) => log(habitId)))
    harness.respondOnce(Response.json({ error: 'Server error' }, { status: 500 }))
    const outcome = await flushQueuedMutations()
    expect(outcome).toMatchObject({ succeeded: 0, remaining: 3 })
    expect(harness.queued().map((mutation) => mutation.retries)).toEqual([1, 1, 1])
    harness.respondOnce(results(habits))
    await flushQueuedMutations()
    expect(harness.requests[1]!.idempotencyKey).toBe(harness.requests[0]!.idempotencyKey)
    expect(harness.queued()).toHaveLength(0)
  })

  it('never joins a mutation whose habit is not created yet, and resolves one that is', async () => {
    const createHabit = buildQueuedMutation({
      type: 'createHabit', scope: 'habits', endpoint: API.habits.create, method: 'POST', payload: { title: 'Walk' },
      entityType: 'habit', clientEntityId: 'offline-habit-1',
    })
    harness.seed(createHabit, log('habit-a'), log('offline-habit-1'), log('habit-b'), log('offline-habit-9'))
    harness.respondOnce(Response.json({ id: 'habit-new' }))
    harness.respondOnce(results(['habit-a', 'habit-new', 'habit-b']))
    await flushQueuedMutations()
    expect(harness.requests.map((request) => request.path)).toEqual([API.habits.create, API.habits.bulkLog])
    expect((bodyOf(1).items as { habitId: string }[]).map((item) => item.habitId)).toEqual(['habit-a', 'habit-new', 'habit-b'])
    expect(harness.queued().map((mutation) => mutation.targetEntityId)).toEqual(['offline-habit-9'])
  })

  it('sends a mutation that a single request may have reached with its own key', async () => {
    const first = log('habit-1')
    const attempted = { ...log('habit-2'), retries: 1, status: 'failed' as const, lastError: 'Network request failed' }
    harness.seed(first, attempted, log('habit-3'))
    await flushQueuedMutations()
    expect(harness.requests.map((request) => request.path)).toEqual([
      API.habits.log('habit-1'), API.habits.log('habit-2'), API.habits.log('habit-3'),
    ])
    expect(harness.requests[1]!.idempotencyKey).toBe(attempted.id)
  })

  it('sends a queued unlog intent to the bulk unlog route, never the bulk log route', async () => {
    const habits = ids('habit', 3)
    harness.seed(...habits.map((habitId) => log(habitId, 'unlog')))
    harness.respondOnce(results(habits))
    await flushQueuedMutations()
    expect(harness.requests[0]).toMatchObject({ path: '/api/habits/bulk/unlog', method: 'POST' })
    expect(bodyOf(0)).toEqual({ items: habits.map((habitId) => ({ habitId, date: DATE })) })
  })

  it('does not join a mutation that has no log intent', async () => {
    const legacy = (habitId: string) => ({ ...log(habitId), intent: undefined })
    harness.seed(legacy('habit-1'), legacy('habit-2'))
    await flushQueuedMutations()
    expect(harness.requests.map((request) => request.path)).toEqual([API.habits.log('habit-1'), API.habits.log('habit-2')])
  })

  it('joins deletes into one DELETE request that counts a missing habit as done', async () => {
    const habits = ids('habit', 3)
    harness.seed(...habits.map(remove))
    harness.respondOnce(results(habits, { 2: { error: 'Habit not found or not owned by user.' } }))
    const outcome = await flushQueuedMutations()
    expect(harness.requests).toHaveLength(1)
    expect(harness.requests[0]).toMatchObject({ path: API.habits.bulk, method: 'DELETE' })
    expect(bodyOf(0)).toEqual({ habitIds: habits })
    expect(outcome).toMatchObject({ succeeded: 3, failed: 0, remaining: 0 })
  })

  it('keeps a queued childless delete as a single request that checks the children', async () => {
    const childless = (habitId: string) => ({ ...remove(habitId), payload: { queuedAsChildless: true } })
    harness.seed(childless('habit-1'), childless('habit-2'))
    harness.respondOnce(Response.json({ id: 'habit-1', title: 'One', children: [] }))
    await flushQueuedMutations()
    expect(harness.requests[0]).toMatchObject({ path: API.habits.get('habit-1'), method: 'GET' })
  })

  it('joins restores and undo skips with the exact JSON names of the API', async () => {
    const habits = ids('habit', 2)
    harness.seed(...habits.map(restore))
    harness.respondOnce(results(habits))
    await flushQueuedMutations()
    expect(harness.requests[0]).toMatchObject({ path: '/api/habits/bulk/restore', method: 'POST' })
    expect(bodyOf(0)).toEqual({ habitIds: habits })

    harness.seed(...habits.map(undoSkip))
    harness.respondOnce(results(habits, { 1: { error: 'Skip not found for this habit.', errorCode: 'SKIP_NOT_FOUND' } }))
    const outcome = await flushQueuedMutations()
    expect(harness.requests[1]).toMatchObject({ path: '/api/habits/bulk/skip/undo', method: 'POST' })
    expect(bodyOf(1)).toEqual({ items: habits.map((habitId) => ({ habitId, skipId: SKIP_ID })) })
    expect(outcome).toMatchObject({ succeeded: 2, remaining: 0 })
  })

  it('keeps the client skip id of each joined skip, so that the Undo of one of them reaches the skip that the server stored', async () => {
    const skipIds = { 'habit-1': '22222222-2222-4222-8222-222222222222', 'habit-2': '33333333-3333-4333-8333-333333333333' }
    const skipped = Object.entries(skipIds).map(([habitId, skipId]) => skip(habitId, skipId))
    harness.seed(...skipped)
    harness.respondOnce(results(Object.keys(skipIds)))
    await flushQueuedMutations()
    expect(harness.requests[0]).toMatchObject({ path: API.habits.bulkSkip, method: 'POST' })
    const carried = bodyOf(0).items as { habitId: string; date: string; skipId: string }[]
    expect(carried).toEqual([
      { habitId: 'habit-1', date: DATE, skipId: skipIds['habit-1'] },
      { habitId: 'habit-2', date: DATE, skipId: skipIds['habit-2'] },
    ])

    await expect(cancelQueuedSkipForUndo(skipped[1]!.id)).resolves.toBe('replayed')
    const undoneSkipId = carried.find((item) => item.habitId === 'habit-2')!.skipId
    harness.seed(buildQueuedMutation({
      type: 'undoSkipHabit', scope: 'habits', endpoint: API.habits.undoSkip('habit-2', undoneSkipId), method: 'POST', payload: undefined,
      entityType: 'habit', targetEntityId: 'habit-2',
    }))
    harness.respondOnce(new Response(null, { status: 204 }))
    await flushQueuedMutations()
    expect(harness.requests[1]).toMatchObject({ path: `/api/habits/habit-2/skip/${skipIds['habit-2']}/undo`, method: 'POST' })
  })

  it('sends a mutation that the response does not answer as a single request', async () => {
    const habits = ids('habit', 3)
    harness.seed(...habits.map((habitId) => skip(habitId)))
    harness.respondOnce(Response.json({ results: [{ index: 0, status: 'Success', habitId: 'habit-1', error: null }] }))
    await flushQueuedMutations()
    expect(harness.requests.map((request) => request.path)).toEqual([
      API.habits.bulkSkip, API.habits.skip('habit-2'), API.habits.skip('habit-3'),
    ])
    expect(harness.queued()).toHaveLength(0)
  })

  it('falls back to the single requests when the bulk route does not exist yet, then stops asking for it', async () => {
    const habits = ids('habit', 3)
    harness.seed(...habits.map((habitId) => ({ ...undoSkip(habitId), id: `undo-${habitId}` })))
    harness.respondOnce(Response.json({ error: 'Not found' }, { status: 404 }))
    await flushQueuedMutations()
    expect(harness.requests.map((request) => request.path)).toEqual([
      '/api/habits/bulk/skip/undo', ...habits.map((habitId) => API.habits.undoSkip(habitId, SKIP_ID)),
    ])
    expect(harness.requests.slice(1).map((request) => request.idempotencyKey)).toEqual(habits.map((habitId) => `undo-${habitId}`))
    expect(harness.queued()).toHaveLength(0)

    harness.seed(...habits.map(undoSkip))
    await flushQueuedMutations()
    expect(harness.requests.slice(4).map((request) => request.path)).toEqual(habits.map((habitId) => API.habits.undoSkip(habitId, SKIP_ID)))
  })
})

describe('queue storage of the join fields', () => {
  it('queues changes in seed order whatever order the test built them in', async () => {
    const second = log('habit-2')
    await new Promise((resolve) => setTimeout(resolve, 5))
    const first = log('habit-1')
    harness.seed(first, second)
    expect(harness.queued().map((mutation) => mutation.targetEntityId)).toEqual(['habit-1', 'habit-2'])
  })

  it('persists the log intent and the join key, and clears the join key on update', async () => {
    const { update, updateMany } = await import('@/lib/offline-queue')
    const mutation = log('habit-1', 'unlog')
    harness.seed(mutation, log('habit-2'))
    expect(harness.queued()[0]).toMatchObject({ intent: 'unlog' })
    updateMany(harness.queued().map((queued) => queued.id), { joinKey: 'join-key', status: 'syncing' })
    expect(harness.queued().map((queued) => queued.joinKey)).toEqual(['join-key', 'join-key'])
    update(mutation.id, { joinKey: undefined })
    expect(harness.queued().map((queued) => queued.joinKey)).toEqual([undefined, 'join-key'])
    expect(harness.queued().map((queued) => queued.status)).toEqual(['syncing', 'syncing'])
  })
})

describe('join planning', () => {
  const entry = (habitId: string, joinKey?: string): JoinEntry => ({
    kind: 'log', item: { habitId }, mutation: { ...log(habitId), ...(joinKey ? { joinKey } : {}) },
  })

  it('derives one key for one set of mutation ids, in any order, and another key for another set', () => {
    expect(deriveJoinKey('log', ['a', 'b', 'c'])).toBe(deriveJoinKey('log', ['c', 'a', 'b']))
    expect(deriveJoinKey('log', ['a', 'b', 'c'])).not.toBe(deriveJoinKey('log', ['a', 'b', 'd']))
    expect(deriveJoinKey('log', ['a'])).not.toBe(deriveJoinKey('skip', ['a']))
    expect(deriveJoinKey('log', ids('m', 100)).length).toBeLessThan(200)
  })

  it('splits a run at 100 items, at a repeated habit and at a change of earlier request', () => {
    expect(segmentJoinRun(ids('h', 250).map((habitId) => entry(habitId))).map((segment) => segment.length)).toEqual([100, 100, 50])
    expect(segmentJoinRun([entry('a'), entry('b'), entry('a'), entry('c')]).map((segment) => segment.length)).toEqual([2, 2])
    expect(segmentJoinRun([entry('a', 'k1'), entry('b', 'k1'), entry('c'), entry('d')]).map((segment) => segment.length)).toEqual([2, 2])
    expect(segmentJoinRun([])).toEqual([])
  })
})

describe('every field of each single payload reaches the joined body, or the payload stays a single request', () => {
  const habitEndpoint = (suffix: string) => `/api/habits/habit-1${suffix}`
  const queued = (type: string, endpoint: string, method: 'POST' | 'PUT' | 'DELETE', payload: unknown, intent?: 'log' | 'unlog') => buildQueuedMutation({
    type: type as Parameters<typeof buildQueuedMutation>[0]['type'], scope: 'habits', endpoint, method, payload, intent,
    entityType: 'habit', targetEntityId: 'habit-1',
  })
  const sample = (key: string) => (key === 'skipId' ? SKIP_ID : key === 'date' ? DATE : key.endsWith('Utc') ? '2026-09-12T10:00:00Z' : 'x')
  const bodyItem = (mutation: ReturnType<typeof queued>) => {
    const entry = joinEntryOf(mutation, new Set())
    return entry ? (JSON.parse(buildJoinedBody(entry.kind, [entry.item])) as Record<string, unknown>) : null
  }
  const joinedField = (mutation: ReturnType<typeof queued>, field: string) => {
    const body = bodyItem(mutation)
    return (body?.items as Record<string, unknown>[] | undefined)?.[0]?.[field]
  }

  const keysOf = (schema: { shape: Record<string, unknown> }) => Object.keys(schema.shape)

  const kept: { name: string; build: (key: string) => ReturnType<typeof queued>; keys: string[]; field: string; kind: JoinKind }[] = [
    { name: 'log', build: (key) => queued('logHabit', habitEndpoint('/log'), 'POST', { [key]: sample(key) }, 'log'), keys: ['date'], field: 'date', kind: 'log' },
    { name: 'unlog', build: (key) => queued('logHabit', habitEndpoint('/log'), 'POST', { [key]: sample(key) }, 'unlog'), keys: ['date'], field: 'date', kind: 'unlog' },
    { name: 'skip date', build: (key) => queued('skipHabit', habitEndpoint('/skip'), 'POST', { [key]: sample(key) }), keys: ['date'], field: 'date', kind: 'skip' },
    { name: 'skip skipId', build: (key) => queued('skipHabit', habitEndpoint('/skip'), 'POST', { [key]: sample(key) }), keys: ['skipId'], field: 'skipId', kind: 'skip' },
  ]

  it.each(kept)('joined $name keeps $keys in the body', ({ build, keys, field }) => {
    for (const key of keys) expect(joinedField(build(key), field)).toBe(sample(key))
  })

  it('covers each key of the single log and skip request schemas', () => {
    const decided = new Set(['date', 'skipId', 'takenAtUtc', 'reminderAtUtc'])
    for (const key of [...keysOf(logHabitRequestSchema), ...keysOf(skipHabitRequestSchema)]) expect(decided.has(key)).toBe(true)
  })

  it.each(['takenAtUtc', 'reminderAtUtc', 'note', 'value'])('keeps a log payload with %s as a single request', (key) => {
    expect(bodyItem(queued('logHabit', habitEndpoint('/log'), 'POST', { date: DATE, [key]: sample(key) }, 'log'))).toBeNull()
    expect(bodyItem(queued('logHabit', habitEndpoint('/log'), 'POST', { date: DATE, [key]: sample(key) }, 'unlog'))).toBeNull()
  })

  it('keeps a skip payload with another field as a single request', () => {
    expect(bodyItem(queued('skipHabit', habitEndpoint('/skip'), 'POST', { date: DATE, skipId: SKIP_ID, note: 'x' }))).toBeNull()
  })

  it('sends the habit id and the skip id of an undo in the joined body', () => {
    const undo = queued('undoSkipHabit', API.habits.undoSkip('habit-1', SKIP_ID), 'POST', undefined)
    expect(joinedField(undo, 'habitId')).toBe('habit-1')
    expect(joinedField(undo, 'skipId')).toBe(SKIP_ID)
  })

  it('joins a delete and a restore that have no payload, and keeps one with a payload as a single request', () => {
    const del = queued('deleteHabit', habitEndpoint(''), 'DELETE', null)
    const res = queued('restoreHabit', habitEndpoint('/restore'), 'POST', null)
    expect(bodyItem(del)).toEqual({ habitIds: ['habit-1'] })
    expect(bodyItem(res)).toEqual({ habitIds: ['habit-1'] })
    expect(bodyItem(queued('deleteHabit', habitEndpoint(''), 'DELETE', { cascade: true }))).toBeNull()
    expect(bodyItem(queued('restoreHabit', habitEndpoint('/restore'), 'POST', { reason: 'x' }))).toBeNull()
  })

  const apart: { name: string; type: string; endpoint: string; method: 'POST' | 'PUT' | 'DELETE'; keys: string[] }[] = [
    { name: 'update', type: 'updateHabit', endpoint: habitEndpoint(''), method: 'PUT', keys: keysOf(updateHabitRequestSchema) },
    { name: 'checklist', type: 'updateChecklist', endpoint: habitEndpoint('/checklist'), method: 'PUT', keys: ['checklistItems'] },
    { name: 'tags', type: 'assignTags', endpoint: '/api/tags/assign/habit-1', method: 'PUT', keys: ['tagIds'] },
    { name: 'goal update', type: 'updateGoal', endpoint: '/api/goals/goal-1', method: 'PUT', keys: keysOf(updateGoalRequestSchema) },
    { name: 'goal progress', type: 'updateGoalProgress', endpoint: '/api/goals/goal-1/progress', method: 'PUT', keys: keysOf(updateGoalProgressRequestSchema) },
    { name: 'goal status', type: 'updateGoalStatus', endpoint: '/api/goals/goal-1/status', method: 'PUT', keys: keysOf(updateGoalStatusRequestSchema) },
    { name: 'goal link', type: 'linkGoalHabits', endpoint: '/api/goals/goal-1/habits', method: 'PUT', keys: ['habitIds'] },
  ]

  it.each(apart)('never joins $name, so none of its fields is lost', ({ type, endpoint, method, keys }) => {
    expect(isJoinableType(type)).toBe(false)
    expect(keys.length).toBeGreaterThan(0)
    for (const key of keys) expect(bodyItem(queued(type, endpoint, method, { [key]: sample(key) }))).toBeNull()
  })
})
