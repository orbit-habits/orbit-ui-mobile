import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryObserver } from '@tanstack/react-query'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import { apiClient } from '@/lib/api-client'
import {
  accountTimezoneDependency, buildQueuedMutation, createQueuedAck, flushQueuedMutations, isQueuedResult, queueOrExecute,
} from '@/lib/offline-mutations'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { queuedHabitUpdateRequestSchema } from '@/lib/habit-update-request'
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

const rejectedAsInvalid = () => Response.json({ error: 'validation failed' }, { status: 400 })
const noContent = () => new Response(null, { status: 204 })
const timezoneWrite = () => buildQueuedMutation({
  type: 'setTimeZone', scope: 'profile', endpoint: API.profile.timezone, method: 'PUT', payload: { timeZone: 'America/Sao_Paulo' },
})
const createWalk = (dependsOn?: string[]) => buildQueuedMutation({
  type: 'createHabit', scope: 'habits', endpoint: API.habits.create, method: 'POST',
  payload: { title: 'Walk' }, entityType: 'habit', clientEntityId: 'offline-habit-1', dependsOn,
})
const updateOldHabit = () => buildQueuedMutation({
  type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit-old'), method: 'PUT', payload: { title: 'Read' },
})
const deleteOldHabit = () => buildQueuedMutation({
  type: 'deleteHabit', scope: 'habits', endpoint: API.habits.delete('habit-old'), method: 'DELETE', payload: undefined,
})
const neverExecuted = () => Promise.reject(new Error('should not execute while offline'))

describe('offline mutation queue order', () => {
  it('queues one atomic habit draft and resolves a separately created tag before replay', async () => {
    const tagId = '11111111-1111-4111-8111-111111111111'
    const payload = queuedHabitUpdateRequestSchema.parse({ title: 'Read', description: '', isBadHabit: false,
      tagIds: ['offline-tag-1'], goalIds: [], checklistItems: [{ text: 'Second', isChecked: false }, { text: 'First', isChecked: true }] })
    expect(harness.queued()).toHaveLength(0)
    const outcome = await performQueuedApiMutation({ type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit-1'), method: 'PUT', payload, entityType: 'habit', targetEntityId: 'habit-1' })
    expect(isQueuedResult(outcome)).toBe(true)
    const queued = harness.queued()
    expect(queued).toHaveLength(1)
    expect(queued[0]!.payload).toEqual(payload)
    expect(harness.requests).toHaveLength(0)
    await harness.resolveEntity('tag', 'offline-tag-1', tagId)
    harness.setOnline(true)
    await flushQueuedMutations()
    expect(harness.queued()).toHaveLength(0)
    expect(harness.requests).toEqual([{
      path: API.habits.update('habit-1'), method: 'PUT', body: JSON.stringify({ ...payload, tagIds: [tagId] }), idempotencyKey: queued[0]!.id,
    }])
  })

  it('retains an unresolved parent without network submission, then resolves it with the same atomic update', async () => {
    const parentId = '22222222-2222-4222-8222-222222222222'
    const payload = queuedHabitUpdateRequestSchema.parse({ title: 'Read', isBadHabit: false, parentId: 'offline-habit-destination', clearParent: false })
    await performQueuedApiMutation({ type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit-1'), method: 'PUT', payload, entityType: 'habit', targetEntityId: 'habit-1', dependsOn: ['offline-habit-destination'] })
    harness.setOnline(true)
    await flushQueuedMutations()
    expect(harness.requests).toHaveLength(0)
    expect(harness.queued()).toHaveLength(1)
    await harness.resolveEntity('habit', 'offline-habit-destination', parentId)
    await flushQueuedMutations()
    expect(harness.requests).toMatchObject([{ path: API.habits.update('habit-1'), method: 'PUT', body: JSON.stringify({ ...payload, parentId }) }])
    expect(harness.queued()).toHaveLength(0)
  })

  it.each([
    { name: 'first child', habitId: 'first', before: 0, after: 0 },
    { name: 'last child', habitId: 'second', before: 0, after: 1 },
    { name: 'undo child', habitId: 'first', before: 1, after: 0 },
  ])('reconciles the API parent slip after replaying $name on a later day', async (scenario) => {
    const date = '2026-09-12'
    const parentSlip = { id: 'parent-slip', date, value: 1, createdAtUtc: '2026-09-12T09:00:00Z' }
    const { queryClient } = harness
    queryClient.setQueryData(habitKeys.list({}), [])
    queryClient.setQueryData(profileKeys.detail(), createMockProfile())
    const observer = new QueryObserver(queryClient, {
      queryKey: habitKeys.logs('parent'), queryFn: () => apiClient(API.habits.logs('parent')),
      initialData: scenario.before ? [parentSlip] : [], staleTime: Infinity,
    })
    const unsubscribe = observer.subscribe(() => {})
    try {
      const result = await performQueuedApiMutation({
        type: 'logHabit', scope: 'habits', endpoint: API.habits.log(scenario.habitId), method: 'POST',
        payload: { date }, entityType: 'habit', targetEntityId: scenario.habitId, dedupeKey: `habit-toggle:${scenario.habitId}:${date}`,
      })
      expect(result).toMatchObject({ queued: true })
      expect(harness.requests).toHaveLength(0)
      const mutation = harness.queued()[0]!
      vi.setSystemTime(new Date('2026-09-13T09:00:00Z'))
      harness.setOnline(true)
      harness.respondOnce(Response.json({ logId: 'child-log', isFirstCompletionToday: false, currentStreak: 0 }))
      harness.respondOnce(Response.json(scenario.after ? [parentSlip] : []))
      await flushQueuedMutations()
      expect(harness.requests).toMatchObject([
        { path: API.habits.log(scenario.habitId), method: 'POST', body: JSON.stringify({ date }), idempotencyKey: mutation.id },
        { path: API.habits.logs('parent'), method: 'GET' },
      ])
      expect(queryClient.getQueryData(habitKeys.logs('parent'))).toEqual(scenario.after ? [parentSlip] : [])
      expect(harness.queued()).toHaveLength(0)
      expect(queryClient.getQueryState(habitKeys.list({}))?.isInvalidated).toBe(true)
      expect(queryClient.getQueryState(profileKeys.detail())?.isInvalidated).toBe(true)
    } finally {
      unsubscribe()
    }
  })

  it('queues a deterministic mutation while offline instead of throwing a network error', async () => {
    harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile())
    const queuedAck = { queued: true as const }

    const result = await queueOrExecute({ mutation: createWalk(), execute: neverExecuted, queuedResult: queuedAck })

    expect(result).toBe(queuedAck)
    expect(harness.queued()).toMatchObject([{ clientEntityId: 'offline-habit-1' }])
    expect(harness.persistedEntities()['habit:offline-habit-1']).toMatchObject({ status: 'pending', tombstone: false })
    expect(harness.persistedCacheKeys()).toContainEqual(profileKeys.detail())
    expect(harness.requests).toHaveLength(0)
  })

  it('queues a habit while an account timezone write is pending, even after reconnection', async () => {
    const timezone = timezoneWrite()
    harness.seed(timezone)
    harness.setOnline(true)
    let executions = 0

    const result = await queueOrExecute({
      mutation: createWalk([accountTimezoneDependency(timezone.id)]),
      execute: () => { executions += 1; return Promise.resolve({ id: 'habit-1' }) },
      queuedResultFactory: createQueuedAck,
    })

    expect(isQueuedResult(result)).toBe(true)
    expect(executions).toBe(0)
    expect(harness.requests).toHaveLength(0)
    expect(harness.queuedTypes()).toEqual(['setTimeZone', 'createHabit'])
    expect(harness.queued()[1]?.dependsOn).toEqual([accountTimezoneDependency(timezone.id)])
  })

  it('keeps an older unrelated habit ahead of a later timezone write', async () => {
    await queueOrExecute({ mutation: createWalk(), execute: neverExecuted, queuedResultFactory: createQueuedAck })
    harness.seed(timezoneWrite())
    harness.setOnline(true)

    await flushQueuedMutations()

    expect(harness.paths()).toEqual([API.habits.create, API.profile.timezone])
    expect(harness.queued()).toHaveLength(0)
  })

  it('discards a persisted scheme mutation without sending it', async () => {
    harness.seed(buildQueuedMutation({
      type: 'setColorScheme', scope: 'profile', endpoint: '/api/profile/color-scheme', method: 'PUT', payload: { colorScheme: 'rose' },
    }))
    harness.setOnline(true)

    const result = await flushQueuedMutations()

    expect(harness.requests).toHaveLength(0)
    expect(harness.queued()).toHaveLength(0)
    expect(result.remaining).toBe(0)
  })

  it('keeps a dependent habit queued when its account timezone is rejected, then replays after a successful retry', async () => {
    const timezone = timezoneWrite()
    harness.seed(timezone)
    await queueOrExecute({ mutation: createWalk([accountTimezoneDependency(timezone.id)]), execute: neverExecuted, queuedResultFactory: createQueuedAck })
    harness.setOnline(true)
    harness.respondOnce(rejectedAsInvalid())

    const result = await flushQueuedMutations()

    expect(harness.requests).toHaveLength(1)
    expect(result.droppedMutations.map((mutation) => mutation.type)).toEqual(['setTimeZone'])
    expect(harness.queuedTypes()).toEqual(['createHabit'])

    vi.setSystemTime(new Date(PINNED_TEST_TIME.getTime() + 25 * 60 * 60 * 1000))
    await flushQueuedMutations()
    expect(harness.queuedTypes()).toEqual(['createHabit'])

    harness.seed(timezone)
    await flushQueuedMutations()

    expect(harness.paths()).toEqual([API.profile.timezone, API.profile.timezone, API.habits.create])
    expect(harness.queued()).toHaveLength(0)
  })

  it('preserves an older unrelated habit write when a later timezone write is rejected', async () => {
    harness.seed(updateOldHabit(), timezoneWrite())
    harness.setOnline(true)
    harness.respondOnce(noContent())
    harness.respondOnce(rejectedAsInvalid())

    const result = await flushQueuedMutations()

    expect(result.droppedMutations.map((mutation) => mutation.type)).toEqual(['setTimeZone'])
    expect(harness.paths()).toEqual([API.habits.update('habit-old'), API.profile.timezone])
  })

  it('executes an unrelated habit edit while a timezone write waits', async () => {
    harness.seed(timezoneWrite())
    harness.setOnline(true)
    let executions = 0

    await queueOrExecute({ mutation: updateOldHabit(), execute: () => { executions += 1; return Promise.resolve() } })

    expect(executions).toBe(1)
    expect(harness.queuedTypes()).toEqual(['setTimeZone'])
  })

  it('replays an unrelated habit delete after a queued timezone is rejected', async () => {
    harness.seed(timezoneWrite(), deleteOldHabit())
    harness.setOnline(true)
    harness.respondOnce(rejectedAsInvalid())

    const result = await flushQueuedMutations()

    expect(result.droppedMutations.map((mutation) => mutation.type)).toEqual(['setTimeZone'])
    expect(harness.paths()).toEqual([API.profile.timezone, API.habits.delete('habit-old')])
    expect(harness.queued()).toHaveLength(0)
  })

  it('refreshes the returning profile after replaying a habit delete', async () => {
    const { queryClient } = harness
    const observer = new QueryObserver(queryClient, {
      queryKey: profileKeys.detail(), queryFn: () => apiClient(API.profile.get),
      initialData: createMockProfile({ name: 'Before replay' }), staleTime: Infinity,
    })
    const unsubscribe = observer.subscribe(() => {})
    try {
      harness.seed(deleteOldHabit())
      harness.setOnline(true)
      harness.respondOnce(noContent())
      harness.respondOnce(Response.json(createMockProfile({ name: 'After replay' })))

      await flushQueuedMutations()

      expect(harness.paths()).toEqual([API.habits.delete('habit-old'), API.profile.get])
      expect(queryClient.getQueryData(profileKeys.detail())).toMatchObject({ name: 'After replay' })
    } finally {
      unsubscribe()
    }
  })
})
