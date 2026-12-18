import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import { createApiClientError } from '@orbit/shared/utils'
import { QueryClientProvider } from '@tanstack/react-query'
import { useBulkLogHabits } from '@/hooks/use-bulk-log-habits'
import { useBulkSkipHabits } from '@/hooks/use-bulk-skip-habits'
import { useParentPromptQueue } from '@/components/habits/use-parent-prompt-queue'
import {
  buildQueuedMutation, cancelScheduledFlush, createQueuedAck, flushQueuedMutations, isAutomaticReplayBlocked,
  OfflineMutationPreflightError, queueOrExecute, runQueuedMutation, subscribeBulkReplaySuccesses,
} from '@/lib/offline-mutations'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { startOfflineReplayHarness, type OfflineReplayHarness, type RecordedRequest } from '../support/offline-replay-harness'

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

const neverExecuted = () => Promise.reject(new Error('should not execute while offline'))
const toggleLog = () => buildQueuedMutation({
  type: 'logHabit', scope: 'habits', endpoint: API.habits.log('habit-1'), method: 'POST',
  payload: { date: '2026-08-29' }, dedupeKey: 'habit-toggle:habit-1:2026-08-29', targetEntityId: 'habit-1',
})

describe('offline mutation acknowledgement and idempotency key', () => {
  it('allows a replay-blocked bulk action online while a timezone write waits', async () => {
    harness.seed(buildQueuedMutation({
      type: 'setTimeZone', scope: 'profile', endpoint: API.profile.timezone, method: 'PUT', payload: { timeZone: 'America/Sao_Paulo' },
    }))
    harness.setOnline(true)
    let executions = 0

    await queueOrExecute({
      mutation: buildQueuedMutation({
        type: 'bulkSkipHabits', scope: 'habits', endpoint: '/api/habits/bulk-skip', method: 'POST', payload: { habitIds: ['habit-old'] },
      }),
      execute: () => { executions += 1; return Promise.resolve() },
    })

    expect(executions).toBe(1)
    expect(harness.queuedTypes()).toEqual(['setTimeZone'])
  })

  it.each([
    [true, 'resetProfile'], [false, 'resetProfile'],
    [true, 'skipHabit'], [false, 'skipHabit'],
    [true, 'undoSkipHabit'], [false, 'undoSkipHabit'],
  ] as const)('does not send or queue an old mutation after connectivity resolves (online: %s, type: %s)', async (online, type) => {
    const finishConnectivity = harness.holdConnectivity()
    let current = true
    let executions = 0
    const execute = () => { executions += 1; return Promise.resolve(null) }
    const pending = type === 'resetProfile' ? queueOrExecute({
      mutation: buildQueuedMutation({ type, scope: 'profile', endpoint: API.profile.reset, method: 'POST', payload: undefined }),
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
    expect(executions).toBe(0)
    expect(harness.queued()).toHaveLength(0)
    expect(harness.requests).toHaveLength(0)
  })

  it('invalidates search pages after replaying an offline tag rename', async () => {
    const searchKey = habitKeys.search({ query: 'focus' })
    await queueOrExecute({
      mutation: buildQueuedMutation({ type: 'updateTag', scope: 'tags', endpoint: API.tags.update('tag-1'), method: 'PUT', payload: { name: 'Focus', color: '#00ff00' } }),
      execute: neverExecuted, queuedResult: { queued: true as const },
    })
    harness.queryClient.setQueryData(searchKey, { items: [] })
    expect(harness.queryClient.getQueryState(searchKey)?.isInvalidated).toBe(false)
    harness.setOnline(true)

    await flushQueuedMutations()

    expect(harness.queued()).toHaveLength(0)
    expect(harness.paths()).toEqual([API.tags.update('tag-1')])
    expect(harness.queryClient.getQueryState(searchKey)?.isInvalidated).toBe(true)
  })

  it('builds the queued result from the retained durable mutation id', async () => {
    const autoTimezone = () => buildQueuedMutation({
      type: 'setTimeZone', scope: 'profile', endpoint: API.profile.timezone, method: 'PUT',
      payload: { timeZone: 'America/Sao_Paulo' }, dedupeKey: 'profile-timezone-auto',
    })
    const retained = autoTimezone()
    harness.seed(retained)

    const result = await queueOrExecute({ mutation: autoTimezone(), execute: neverExecuted, queuedResultFactory: createQueuedAck })

    expect(harness.queued().map((mutation) => mutation.id)).toEqual([retained.id])
    expect(result).toEqual({ queued: true, queuedMutationId: retained.id })
  })

  it('marks a coalesced online toggle as a retained acknowledgement', async () => {
    harness.setOnline(true)
    const retainedMutation = toggleLog()
    retainedMutation.status = 'syncing'
    harness.seed(retainedMutation)
    let executions = 0

    const result = await queueOrExecute({
      mutation: toggleLog(),
      execute: () => { executions += 1; return Promise.resolve(null) },
      queuedResultFactory: createQueuedAck,
    })

    expect(result).toEqual({ queued: true, queuedMutationId: retainedMutation.id, retained: true })
    expect(executions).toBe(0)
    expect(harness.queued()).toMatchObject([{ id: retainedMutation.id, status: 'syncing' }])
    expect(harness.requests).toHaveLength(0)
  })

  it.each([
    ['bulkCascadeDeleteHabits', '/api/habits/habit-1', 'DELETE'],
    ['bulkMoveHabitParent', '/api/habits/bulk/parent', 'POST'],
  ] as const)('refuses offline %s without persisting it', async (type, endpoint, method) => {
    harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile())
    let executions = 0

    await expect(queueOrExecute({
      mutation: buildQueuedMutation({ type, scope: 'habits', endpoint, method, payload: { habitIds: ['habit-1'] } }),
      execute: () => { executions += 1; return Promise.resolve(null) },
      queuedResult: { queued: true as const },
    })).rejects.toBeInstanceOf(OfflineMutationPreflightError)

    expect(executions).toBe(0)
    expect(isAutomaticReplayBlocked(type)).toBe(true)
    expect(harness.queued()).toEqual([])
    expect(harness.persistedCacheKeys()).not.toContainEqual(profileKeys.detail())
  })

  it('attaches the mutation id as the idempotency key when flushing a queued mutation', async () => {
    harness.setOnline(true)
    const mutation = buildQueuedMutation({
      type: 'createHabit', scope: 'habits', endpoint: API.habits.create, method: 'POST', payload: { title: 'Read' },
    })
    harness.seed(mutation)

    await flushQueuedMutations()

    expect(harness.requests).toEqual([{
      path: API.habits.create, method: 'POST', body: JSON.stringify({ title: 'Read' }), idempotencyKey: mutation.id,
    }])
  })

  it.each([502, 503, 504])('does not queue gateway %i for an unprotected POST', async (status) => {
    harness.setOnline(true)
    await expect(runQueuedMutation({
      mutation: {
        type: 'duplicateHabit', scope: 'habits', method: 'POST',
        endpoint: API.habits.duplicate('00000000-0000-4000-8000-000000000001'), payload: null,
        entityType: 'habit', targetEntityId: '00000000-0000-4000-8000-000000000001',
      },
      execute: () => Promise.reject(createApiClientError(status, null, 'Gateway unavailable')),
    })).rejects.toMatchObject({ status })
    expect(harness.queued()).toEqual([])
  })

  it.each(['bulkLogHabits', 'bulkSkipHabits'] as const)(
    'replays %s with its original key and reports only validated successes',
    async (type) => {
      const endpoint = type === 'bulkLogHabits' ? API.habits.bulkLog : API.habits.bulkSkip
      const queuedAck = await runQueuedMutation({
        mutation: {
          type, scope: 'habits', endpoint, method: 'POST',
          payload: { items: [{ habitId: 'accepted', date: '2026-09-25' }, { habitId: 'rejected', date: '2026-09-25' }] },
        },
        execute: neverExecuted,
      })
      expect(queuedAck).toMatchObject({ queued: true })
      const mutation = harness.queued()[0]!
      harness.setOnline(true)
      harness.respondOnce(Response.json({ results: [
        { index: 0, status: 'Success', habitId: 'accepted', ...(type === 'bulkLogHabits' ? { logId: null } : {}), error: null },
        { index: 1, status: 'Failed', habitId: 'rejected', ...(type === 'bulkLogHabits' ? { logId: null } : {}), error: 'Rejected' },
      ] }))
      const reported: unknown[] = []
      const unsubscribe = subscribeBulkReplaySuccesses((success) => { reported.push(success); return true })

      await flushQueuedMutations()
      unsubscribe()

      expect(harness.requests).toMatchObject([{ path: endpoint, method: 'POST', idempotencyKey: mutation.id }])
      expect(reported).toEqual([{
        mutationId: mutation.id, type, items: [{ habitId: 'accepted', date: '2026-09-25' }],
      }])
      expect(harness.queued()).toHaveLength(0)
    },
  )

  it.each(['log', 'skip'] as const)('recovers the selected parent %s chain after losing an online response', async (mode) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const date = '2026-09-12'
    const root = createMockHabit({ id: 'root', scheduledDates: [date], hasSubHabits: true })
    const parent = createMockHabit({ id: 'parent', parentId: root.id, scheduledDates: [date], hasSubHabits: true })
    const leaf = createMockHabit({ id: 'leaf', parentId: parent.id, scheduledDates: [date], isCompleted: mode === 'log' })
    const sibling = createMockHabit({ id: 'sibling', parentId: root.id, scheduledDates: [date], isCompleted: true })
    const habitsById = new Map([root, parent, leaf, sibling].map((habit) => [habit.id, habit]))
    const { queryClient } = harness
    queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
    let queue!: ReturnType<typeof useParentPromptQueue>
    let tree: ReactTestRenderer | undefined
    function Owner() {
      const bulkLog = useBulkLogHabits()
      const bulkSkip = useBulkSkipHabits()
      queue = useParentPromptQueue({
        selectedDateStr: date, selectedDate: new Date(`${date}T12:00:00Z`),
        profile: createMockProfile({ timeZone: 'UTC' }), accountTimeZone: 'UTC',
        settlementDateIsReadOnly: () => false, habitsById,
        getChildren: (id: string) => [...habitsById.values()].filter((habit) => habit.parentId === id),
        visibility: { isRelevantToday: () => true, isDueOnSelectedDate: () => true },
        view: 'today', habitsQuery: { dataUpdatedAt: 1, refetch: async () => {} },
        markRecentlyCompleted: () => {}, clearRecentlyCompleted: () => {}, showError: () => {}, t: (key: string) => key,
        bulkLog, bulkSkip, skipMutation: { mutateAsync: () => Promise.resolve({ skipId: 'skip' }) },
        logMutateAsync: async () => {}, refetch: async () => {},
      } as unknown as Parameters<typeof useParentPromptQueue>[0])
      return null
    }
    const replay = new Map<string, { results: { index: number; habitId: string; status: string; logId?: string; error: null }[] }>()
    const settled: string[] = []
    let lost = true
    harness.setOnline(true)
    harness.respondWith((request: RecordedRequest) => {
      if (request.method !== 'POST' || !request.idempotencyKey) return undefined
      const { items } = JSON.parse(request.body ?? '{}') as { items: { habitId: string }[] }
      if (!replay.has(request.idempotencyKey)) replay.set(request.idempotencyKey, {
        results: items.map(({ habitId }, index) => ({ index, habitId, status: 'Success', ...(request.path === API.habits.bulkLog ? { logId: habitId } : {}), error: null })),
      })
      return lost ? new TypeError('Network request failed') : Response.json(replay.get(request.idempotencyKey))
    })
    const unsubscribe = subscribeBulkReplaySuccesses((success) => { settled.push(...success.items.map((item) => item.habitId)); return true })
    const sent = () => harness.requests.filter((request) => request.method === 'POST')
    const byName = (left: string, right: string) => left.localeCompare(right)
    try {
      await act(() => { tree = create(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(Owner))) })
      await act(async () => {
        if (mode === 'skip') await queue.skipFromRow(leaf)
        else queue.checkAndPromptParentLog(leaf.id)
      })
      expect(queue.parentPrompt?.ancestors.map(({ habit, mode }) => [habit.id, mode])).toEqual([
        ['parent', mode], ['root', 'log'],
      ])
      await act(() => queue.selectParentAncestor(1, true))
      await act(() => queue.confirmParentSettlement())
      expect(harness.queued()).toHaveLength(1)
      expect(harness.queued()[0]?.id).toBe(sent()[0]?.idempotencyKey)
      if (mode === 'skip') expect(harness.queued()[0]?.parentPromptContinuation).toEqual([{ habitId: root.id, date, mode: 'log' }])
      lost = false
      await act(async () => { await flushQueuedMutations(); await flushQueuedMutations() })
      expect(sent()[1]).toEqual(sent()[0])
      expect([...replay.values()].flatMap((response) => response.results.map((item) => item.habitId)).sort(byName)).toEqual(['parent', 'root'])
      expect(settled.sort(byName)).toEqual(['parent', 'root'])
      expect(harness.queued()).toEqual([])
      expect(queue.parentPrompt).toBeNull()
    } finally {
      unsubscribe()
      cancelScheduledFlush()
      await act(() => tree?.unmount())
    }
  })
})
