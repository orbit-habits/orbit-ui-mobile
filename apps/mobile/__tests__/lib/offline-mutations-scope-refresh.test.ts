import { createMockCalendarSyncEvent, createMockGamificationProfile, createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryObserver } from '@tanstack/react-query'
import type { QueuedMutation } from '@orbit/shared/types/sync'
import {
  apiKeyKeys, calendarKeys, gamificationKeys, goalKeys, habitKeys, notificationKeys, profileKeys, tagKeys,
} from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import { apiClient } from '@/lib/api-client'
import {
  buildQueuedMutation, flushQueuedMutations, getMutationScope, queueOrExecute, subscribeDroppedMutations, subscribeFlushResults,
} from '@/lib/offline-mutations'
import { startOfflineReplayHarness, type OfflineReplayHarness } from '../support/offline-replay-harness'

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

const rejectedAsInvalid = () => Response.json({ error: 'validation failed' }, { status: 400 })
const retiredMutation = (type: string, endpoint: string, id: string) => ({
  id, timestamp: Date.now(), type, endpoint, method: 'DELETE', payload: null, retries: 0, maxRetries: 3, status: 'pending', dependsOn: [],
}) as unknown as QueuedMutation
const habitUpdate = (id: string, habitId: string, title: string) => ({
  ...buildQueuedMutation({
    type: 'updateHabit', scope: 'habits', endpoint: API.habits.update(habitId), method: 'PUT', payload: { title },
    entityType: 'habit', clientEntityId: `offline-${habitId}`,
  }),
  id,
})
function heldResponse(body: unknown) {
  let release!: () => void
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      release = () => { controller.enqueue(new TextEncoder().encode(JSON.stringify(body))); controller.close() }
    },
  })
  return { release, response: new Response(stream as never, { headers: { 'Content-Type': 'application/json' } }) }
}
const isInvalidated = (key: readonly unknown[]) => harness.queryClient.getQueryState(key)?.isInvalidated

function seedUntouchedCaches() {
  harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile())
  harness.queryClient.setQueryData(habitKeys.list({}), [createMockHabit()])
  harness.queryClient.setQueryData(gamificationKeys.profile(), createMockGamificationProfile())
  for (const key of [
    goalKeys.all, tagKeys.all, notificationKeys.all, apiKeyKeys.all, calendarKeys.calendars(), gamificationKeys.streakHistory(),
  ]) harness.queryClient.setQueryData(key, [])
}
const invalidatedKeys = () => harness.queryClient.getQueryCache().getAll().filter((query) => query.state.isInvalidated).map((query) => query.queryKey)

describe('offline mutation retired scope, refresh and subscribers', () => {
  it('replays a retired persisted operation without current-scope invalidation', async () => {
    const retiredType = ['delete', 'User', 'Fact'].join('')
    const endpoint = ['/api/user', '-facts/retired'].join('')
    seedUntouchedCaches()
    harness.seed(retiredMutation(retiredType, endpoint, 'retired-operation'))
    harness.setOnline(true)

    const result = await flushQueuedMutations()

    expect(harness.requests).toMatchObject([{ path: endpoint, method: 'DELETE', idempotencyKey: 'retired-operation' }])
    expect(invalidatedKeys()).toEqual([])
    expect(harness.queued()).toHaveLength(0)
    expect(result).toEqual({ succeeded: 1, failed: 0, remaining: 0, droppedMutations: [], replayState: 'idle' })
  })

  it('refreshes calendar events after the queued timezone write reaches the server', async () => {
    const { queryClient } = harness
    const openMonth = calendarKeys.events('2026-09-01', '2026-09-30')
    const lateMonth = calendarKeys.events('2026-10-01', '2026-10-31')
    seedUntouchedCaches()
    queryClient.setQueryData(openMonth, [createMockCalendarSyncEvent({ id: 'event-old-timezone' })])
    const stops = ([[openMonth, API.calendar.events], [gamificationKeys.profile(), API.gamification.profile]] as const).map(([queryKey, path]) =>
      new QueryObserver(queryClient, { queryKey, queryFn: () => apiClient(path), staleTime: Infinity, retry: false }).subscribe(() => {}))
    const lateEvents = heldResponse([createMockCalendarSyncEvent({ id: 'event-old-timezone' })])
    const write = heldResponse(null)
    harness.respondOnce(lateEvents.response)
    harness.respondOnce(write.response)
    harness.respondOnce(Response.json([createMockCalendarSyncEvent({ id: 'event-new-timezone' })]))
    try {
      void queryClient.prefetchQuery({ queryKey: lateMonth, queryFn: () => apiClient(API.calendar.events), retry: false })
      await vi.waitFor(() => expect(harness.requests).toHaveLength(1))
      harness.seed(buildQueuedMutation({
        type: 'setTimeZone', scope: 'profile', endpoint: API.profile.timezone, method: 'PUT', payload: { timeZone: 'Pacific/Kiritimati' },
      }))
      harness.setOnline(true)

      const flush = flushQueuedMutations()
      await vi.waitFor(() => expect(harness.requests).toHaveLength(2))
      expect(invalidatedKeys()).toEqual([])
      write.release()
      await flush
      lateEvents.release()
      await new Promise<void>((resolve) => setImmediate(resolve))

      expect(harness.requests).toMatchObject([
        { path: API.calendar.events, method: 'GET' }, { path: API.profile.timezone, method: 'PUT' }, { path: API.calendar.events, method: 'GET' },
      ])
      expect(queryClient.getQueryData(openMonth)).toEqual([createMockCalendarSyncEvent({ id: 'event-new-timezone' })])
      expect(queryClient.getQueryData(lateMonth)).toBeUndefined()
      expect(queryClient.getQueryData(profileKeys.detail())).toMatchObject({ timeZone: 'Pacific/Kiritimati' })
      expect(new Set(invalidatedKeys())).toEqual(new Set([
        profileKeys.detail(), gamificationKeys.profile(), gamificationKeys.streakHistory(), calendarKeys.calendars(), lateMonth,
      ]))
    } finally {
      for (const stop of stops) stop()
    }
  })

  it.each([
    ['setName', API.profile.name, { name: 'New name' }, { name: 'Old name' }, { name: 'New name' }],
    ['setLanguage', API.profile.language, { language: 'pt-BR' }, { language: 'en' }, { language: 'pt-BR' }],
    ['setWeekStartDay', API.profile.weekStartDay, { weekStartDay: 1 }, { weekStartDay: 0 }, { weekStartDay: 1 }],
    ['setClockFormat', API.profile.clockFormat, { uses24HourClock: false }, { uses24HourClock: true }, { uses24HourClock: false }],
    ['setThemePreference', API.profile.themePreference, { themePreference: 'dark' }, { themePreference: 'light' }, { themePreference: 'dark' }],
    ['setTimeZone', API.profile.timezone, { timeZone: 'Pacific/Kiritimati' }, { timeZone: 'UTC' }, { timeZone: 'Pacific/Kiritimati' }],
    ['setAiSummary', API.profile.aiSummary, { enabled: true }, { aiSummaryEnabled: false }, { aiSummaryEnabled: true }],
    ['setProactiveAstra', API.profile.proactiveAstra, { enabled: true }, { proactiveAstraEnabled: false }, { proactiveAstraEnabled: true }],
    ['setMascotMotion', API.profile.mascotMotion, { enabled: false }, { mascotMotionEnabled: true }, { mascotMotionEnabled: false }],
    ['setMarketingConsent', API.profile.marketingConsent, { enabled: true }, { marketingEmailConsent: false }, { marketingEmailConsent: true }],
  ] as const)('reconciles %s after a stale reconnect profile refetch', async (type, endpoint, payload, staleFields, expectedFields) => {
    harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile({ name: 'Existing name', ...expectedFields }))
    const write = heldResponse(null)
    harness.respondOnce(write.response)
    harness.seed(buildQueuedMutation({ type, scope: 'profile', endpoint, method: 'PUT', payload }))
    harness.setOnline(true)

    const flush = flushQueuedMutations()
    await vi.waitFor(() => expect(harness.requests).toHaveLength(1))
    harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile({ name: 'Existing name', ...staleFields }))
    expect(harness.queryClient.getQueryData(profileKeys.detail())).toMatchObject(staleFields)
    write.release()
    await flush

    expect(harness.requests).toMatchObject([{ path: endpoint, method: 'PUT', body: JSON.stringify(payload) }])
    expect(harness.queryClient.getQueryData(profileKeys.detail())).toMatchObject(expectedFields)
    expect(isInvalidated(profileKeys.detail())).toBe(true)
  })

  it('keeps a replayed clock choice after late reconnect data and a failed final refetch', async () => {
    const { queryClient } = harness
    queryClient.setQueryData(profileKeys.detail(), createMockProfile({ uses24HourClock: false }))
    let completeLateGet!: () => void
    const lateBody = new ReadableStream<Uint8Array>({
      start(controller) {
        completeLateGet = () => {
          controller.enqueue(new TextEncoder().encode(JSON.stringify(createMockProfile({ uses24HourClock: true }))))
          controller.close()
        }
      },
    })
    harness.respondOnce(Response.json(createMockProfile({ uses24HourClock: true })))
    harness.respondOnce(new Response(lateBody as never, { headers: { 'Content-Type': 'application/json' } }))
    harness.respondOnce(new Response(null, { status: 204 }))
    harness.respondOnce(Response.json({ error: 'Profile refetch failed' }, { status: 400 }))
    const observer = new QueryObserver(queryClient, { queryKey: profileKeys.detail(), queryFn: () => apiClient(API.profile.get), staleTime: 0, retry: false })
    const unsubscribe = observer.subscribe(() => {})
    try {
      await vi.waitFor(() => expect(queryClient.getQueryData(profileKeys.detail())).toMatchObject({ uses24HourClock: true }))
      void observer.refetch()
      await vi.waitFor(() => expect(harness.requests).toHaveLength(2))

      harness.setOnline(true)
      harness.seed(buildQueuedMutation({
        type: 'setClockFormat', scope: 'profile', endpoint: API.profile.clockFormat, method: 'PUT', payload: { uses24HourClock: false },
      }))
      await flushQueuedMutations()
      await vi.waitFor(() => expect(observer.getCurrentResult().isError).toBe(true))
      completeLateGet()
      await new Promise<void>((resolve) => setImmediate(resolve))

      expect(harness.paths()).toEqual([API.profile.get, API.profile.get, API.profile.clockFormat, API.profile.get])
      expect(queryClient.getQueryData(profileKeys.detail())).toMatchObject({ uses24HourClock: false })
    } finally {
      unsubscribe()
    }
  })

  it('drops a rejected retired operation without classifying it as a current scope', async () => {
    const retiredType = ['bulkDelete', 'User', 'Facts'].join('')
    seedUntouchedCaches()
    harness.seed(retiredMutation(retiredType, ['/api/user', '-facts/bulk'].join(''), 'retired-rejected-operation'))
    harness.setOnline(true)
    harness.respondOnce(rejectedAsInvalid())

    const result = await flushQueuedMutations()

    expect(getMutationScope(retiredType)).toBeUndefined()
    expect(invalidatedKeys()).toEqual([])
    expect(harness.queued()).toHaveLength(0)
    expect(result.droppedMutations).toMatchObject([{ id: 'retired-rejected-operation', type: retiredType }])
    expect(result.droppedMutations[0]!.lastError).toContain('validation failed')
  })

  it('notifies subscribers on every dropped mutation and stops after unsubscribe', async () => {
    harness.setOnline(true)
    harness.respondOnce(rejectedAsInvalid())
    const dropped: { id: string; type: string }[] = []
    const unsubscribe = subscribeDroppedMutations((drop) => { dropped.push({ id: drop.id, type: drop.type }) })
    harness.seed(habitUpdate('notify-bad', 'habit-bad', 'Rejected'))

    await flushQueuedMutations()

    expect(dropped).toEqual([{ id: 'notify-bad', type: 'updateHabit' }])

    unsubscribe()
    dropped.length = 0
    harness.respondOnce(rejectedAsInvalid())
    harness.seed(habitUpdate('notify-bad-2', 'habit-bad-2', 'Rejected again'))

    const second = await flushQueuedMutations()

    expect(second.droppedMutations).toMatchObject([{ id: 'notify-bad-2' }])
    expect(dropped).toEqual([])
    expect(harness.paths()).toEqual([API.habits.update('habit-bad'), API.habits.update('habit-bad-2')])
  })

  it('publishes each completed flush result only to current subscribers', async () => {
    harness.setOnline(true)
    const results: { succeeded: number; remaining: number }[] = []
    const unsubscribe = subscribeFlushResults((result) => { results.push({ succeeded: result.succeeded, remaining: result.remaining }) })
    harness.seed(habitUpdate('first-update', 'habit-1', 'First'))

    await flushQueuedMutations()

    expect(results).toEqual([{ succeeded: 1, remaining: 0 }])
    unsubscribe()
    harness.seed(habitUpdate('second-update', 'habit-2', 'Second'))

    await flushQueuedMutations()

    expect(results).toEqual([{ succeeded: 1, remaining: 0 }])
    expect(harness.paths()).toEqual([API.habits.update('habit-1'), API.habits.update('habit-2')])
    expect(harness.queued()).toHaveLength(0)
  })

  it('rewrites nested array, object, and substring references when a temp id resolves online', async () => {
    harness.setOnline(true)
    await harness.resolveEntity('habit', 'offline-habit-1', 'habit-1')
    const mutation = buildQueuedMutation({
      type: 'updateHabit', scope: 'habits', endpoint: '/api/habits/offline-habit-1', method: 'PUT',
      payload: {
        related: ['offline-habit-1', { nested: 'offline-habit-1' }],
        note: 'see offline-habit-1 for details',
        order: 3,
        cleared: null,
      },
      entityType: 'habit', targetEntityId: 'offline-habit-1', clientEntityId: 'offline-habit-1', dependsOn: ['offline-habit-1'],
    })

    let executedWith: QueuedMutation | null = null
    await queueOrExecute({
      mutation,
      execute: (resolved) => { executedWith = resolved; return Promise.resolve({ ok: true }) },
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
    expect(harness.queued()).toHaveLength(0)
  })
})
