import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import { buildQueuedMutation, flushQueuedMutations, queueOrExecute, runQueuedMutation } from '@/lib/offline-mutations'
import { consumePendingIdempotencyKey } from '@/lib/idempotency-key'
import { startOfflineReplayHarness, type OfflineReplayHarness } from '../support/offline-replay-harness'

vi.mock('expo-sqlite', async () => (await import('../support/offline-replay-harness')).sqliteBoundary)
vi.mock('@react-native-async-storage/async-storage', async () => (await import('../support/offline-replay-harness')).asyncStorageBoundary)
vi.mock('@react-native-community/netinfo', async () => (await import('../support/offline-replay-harness')).netInfoBoundary)
vi.mock('expo-crypto', async () => ({ randomUUID: (await import('node:crypto')).randomUUID }))
vi.mock('@/lib/orbit-widget', () => ({ syncWidgetData: async () => {} }))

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

const createTag = () => buildQueuedMutation({
  type: 'createTag', scope: 'tags', endpoint: API.tags.create, method: 'POST', payload: { name: 'Focus' },
})
const createOfflineHabit = () => buildQueuedMutation({
  type: 'createHabit', scope: 'habits', endpoint: API.habits.create, method: 'POST',
  payload: { title: 'Read' }, entityType: 'habit', clientEntityId: 'offline-habit-1',
})
const neverExecuted = () => Promise.reject(new Error('should not execute'))
const queuedAck = { queued: true as const }

describe('offline mutation temporary ids and dependency rewrites', () => {
  it('exposes the mutation id as the pending idempotency key during an online execute', async () => {
    harness.setOnline(true)
    const mutation = createTag()
    let keyDuringExecute: string | null = null

    await queueOrExecute({
      mutation,
      execute: () => { keyDuringExecute = consumePendingIdempotencyKey(); return Promise.resolve({ id: 'tag-1' }) },
      queuedResult: queuedAck,
    })

    expect(keyDuringExecute).toBe(mutation.id)
  })

  it('clears the pending idempotency key after the online execute settles so it cannot leak', async () => {
    harness.setOnline(true)

    await queueOrExecute({ mutation: createTag(), execute: () => Promise.resolve({ id: 'tag-1' }), queuedResult: queuedAck })

    expect(consumePendingIdempotencyKey()).toBeNull()
  })

  it('returns a queued marker by default when runQueuedMutation defers execution', async () => {
    const result = await runQueuedMutation({
      mutation: { type: 'setLanguage', scope: 'profile', endpoint: API.profile.language, method: 'PUT', payload: { language: 'en' }, dedupeKey: 'profile-language' },
      execute: () => Promise.resolve(undefined),
    })

    expect(harness.queued()).toMatchObject([{ type: 'setLanguage' }])
    expect(result).toMatchObject({ queued: true, queuedMutationId: harness.queued()[0]!.id })
    expect(harness.requests).toHaveLength(0)
  })

  it('queues while online when the target entity still points at an unresolved temp id', async () => {
    harness.setOnline(true)
    harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile())
    const mutation = buildQueuedMutation({
      type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('offline-habit-1'), method: 'PUT',
      payload: { title: 'Read later' }, entityType: 'habit', targetEntityId: 'offline-habit-1',
    })

    const result = await queueOrExecute({ mutation, execute: neverExecuted, queuedResult: queuedAck })

    expect(result).toBe(queuedAck)
    expect(harness.queued()).toMatchObject([{ id: mutation.id, type: 'updateHabit' }])
    expect(harness.persistedCacheKeys()).toContainEqual(profileKeys.detail())
    expect(harness.requests).toHaveLength(0)
  })

  it('executes create mutations online when only the client entity id is temporary', async () => {
    harness.setOnline(true)
    let executions = 0

    const result = await queueOrExecute({
      mutation: createOfflineHabit(),
      execute: () => { executions += 1; return Promise.resolve({ id: 'habit-1' }) },
      queuedResult: queuedAck,
    })

    expect(result).toEqual({ id: 'habit-1' })
    expect(executions).toBe(1)
    expect(harness.queued()).toHaveLength(0)
  })

  it('queues while online when payload references still point at unresolved temp ids', async () => {
    harness.setOnline(true)
    const mutation = buildQueuedMutation({
      type: 'assignTags', scope: 'tags', endpoint: '/api/habits/habit-1/tags', method: 'PUT',
      payload: { tagIds: ['offline-tag-1'] }, targetEntityId: 'habit-1', dependsOn: ['offline-tag-1'],
    })

    const result = await queueOrExecute({ mutation, execute: neverExecuted, queuedResult: queuedAck })

    expect(result).toBe(queuedAck)
    expect(harness.queued()).toMatchObject([{ id: mutation.id, dependsOn: ['offline-tag-1'] }])
    expect(harness.requests).toHaveLength(0)
  })

  it('rethrows non-transient execution errors instead of queueing them', async () => {
    harness.setOnline(true)
    harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile())
    const mutation = buildQueuedMutation({
      type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit-1'), method: 'PUT',
      payload: { title: 'Read later' }, entityType: 'habit', targetEntityId: 'habit-1',
    })

    await expect(queueOrExecute({
      mutation, execute: () => Promise.reject(new Error('Validation failed')), queuedResult: queuedAck,
    })).rejects.toThrow('Validation failed')

    expect(harness.queued()).toHaveLength(0)
    expect(harness.persistedCacheKeys()).toEqual([])
  })

  it('flushes queued creates and rewrites later dependent mutations with the resolved server id', async () => {
    harness.queryClient.setQueryData(habitKeys.list({}), [])
    harness.seed(createOfflineHabit(), buildQueuedMutation({
      type: 'logHabit', scope: 'habits', endpoint: API.habits.log('offline-habit-1'), method: 'POST',
      payload: { date: '2026-09-12', relatedHabitId: 'offline-habit-1' }, entityType: 'habit', targetEntityId: 'offline-habit-1',
    }))
    harness.setOnline(true)

    const result = await flushQueuedMutations()

    expect(result).toEqual({ succeeded: 2, failed: 0, remaining: 0, droppedMutations: [], replayState: 'idle' })
    expect(harness.requests).toMatchObject([
      { path: API.habits.create, method: 'POST', body: JSON.stringify({ title: 'Read' }) },
      { path: API.habits.log('habit-1'), method: 'POST', body: JSON.stringify({ date: '2026-09-12', relatedHabitId: 'habit-1' }) },
    ])
    expect(harness.requests.every((request) => request.idempotencyKey)).toBe(true)
    expect(harness.persistedEntities()['habit:offline-habit-1']).toMatchObject({ status: 'synced' })
    expect(harness.queued()).toHaveLength(0)
    expect(harness.queryClient.getQueryState(habitKeys.list({}))?.isInvalidated).toBe(true)
  })

  it('replays a persisted reorder after its producer completed before the queue rewrite', async () => {
    harness.seed(buildQueuedMutation({
      type: 'reorderHabits', scope: 'habits', endpoint: API.habits.reorder, method: 'PUT',
      payload: { positions: [{ habitId: 'offline-habit-1', position: 0 }] }, dedupeKey: 'habits:reorder',
    }))
    harness.setOnline(true)
    await flushQueuedMutations()
    expect(harness.requests).toHaveLength(0)
    expect(harness.queued()).toHaveLength(1)

    await harness.resolveEntity('habit', 'offline-habit-1', 'habit-1')
    vi.setSystemTime(new Date(PINNED_TEST_TIME.getTime() + 24 * 60 * 60 * 1000 + 1))
    const result = await flushQueuedMutations()

    expect(result.droppedMutations).toEqual([])
    expect(result.remaining).toBe(0)
    expect(harness.requests).toMatchObject([
      { path: API.habits.reorder, method: 'PUT', body: JSON.stringify({ positions: [{ habitId: 'habit-1', position: 0 }] }) },
    ])
  })

  it('flushes payload-only dependencies after earlier offline ids are rewritten', async () => {
    harness.seed(
      buildQueuedMutation({
        type: 'createTag', scope: 'tags', endpoint: API.tags.create, method: 'POST',
        payload: { name: 'Focus', color: '#00ff00' }, entityType: 'tag', clientEntityId: 'offline-tag-1',
      }),
      buildQueuedMutation({
        type: 'assignTags', scope: 'tags', endpoint: '/api/habits/habit-1/tags', method: 'PUT',
        payload: { tagIds: ['offline-tag-1'] }, targetEntityId: 'habit-1', dependsOn: ['offline-tag-1'],
      }),
    )
    harness.setOnline(true)
    harness.respondOnce(Response.json({ id: 'tag-1' }))

    const result = await flushQueuedMutations()

    expect(result).toEqual({ succeeded: 2, failed: 0, remaining: 0, droppedMutations: [], replayState: 'idle' })
    expect(harness.requests).toMatchObject([
      { path: API.tags.create, method: 'POST', body: JSON.stringify({ name: 'Focus', color: '#00ff00' }) },
      { path: '/api/habits/habit-1/tags', method: 'PUT', body: JSON.stringify({ tagIds: ['tag-1'] }) },
    ])
    expect(harness.queued()).toHaveLength(0)
  })
})
