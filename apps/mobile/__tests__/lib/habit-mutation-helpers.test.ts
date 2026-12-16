import reminderWire from '@orbit/shared/test-support/fixtures/habit-reminder-wire.json'
import { habitScheduleChildSchema } from '@orbit/shared/types/habit'
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import {
  gamificationKeys,
  goalKeys,
  habitKeys,
  profileKeys,
  tagKeys,
} from '@orbit/shared/query'
import { formatAPIDate } from '@orbit/shared/utils'
import {
  buildOptimisticDuplicateHabit,
  buildOptimisticHabit,
  buildOptimisticHabitPatch,
  buildOptimisticSubHabit,
  finalizeHabitMutation,
  optimisticMoveHabitParent,
  snapshotHabitLists,
  updateHabitLists,
} from '@/lib/habit-mutation-helpers'
import type { Goal } from '@orbit/shared/types/goal'
import type {
  HabitScheduleChild,
  HabitScheduleItem,
  UpdateHabitRequest,
} from '@orbit/shared/types/habit'

const mocks = vi.hoisted(() => ({
  isQueuedResult: vi.fn((value: unknown) => (
    typeof value === 'object' &&
    value !== null &&
    'queued' in value &&
    (value as { queued?: boolean }).queued === true
  )),
  syncWidgetData: vi.fn(async () => {}),
}))

vi.mock('@/lib/offline-mutations', () => ({
  isQueuedResult: mocks.isQueuedResult,
}))

vi.mock('@/lib/orbit-widget', () => ({
  syncWidgetData: mocks.syncWidgetData,
}))

function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  })
}

it('invalidates all search pages at settlement while isolating them from optimistic list writers', () => {
  expectTypeOf<ReturnType<typeof habitKeys.search>>().not.toMatchTypeOf<ReturnType<typeof snapshotHabitLists>[number][0]>()
  const queryClient = createQueryClient()
  const keys = [habitKeys.search({ search: 'Test', page: 1 }), habitKeys.search({ search: 'Test', page: 2 }), habitKeys.search({ search: 'other', page: 1 })]
  const response = { items: [makeHabit()], page: 1, pageSize: 20, totalCount: 21, totalPages: 2 }
  for (const key of keys) queryClient.setQueryData(key, response)
  queryClient.setQueryData(habitKeys.list({}), response.items)
  expect(snapshotHabitLists(queryClient)).toHaveLength(1)
  updateHabitLists(queryClient, () => [])
  expect(queryClient.getQueryData(habitKeys.list({}))).toEqual([])
  for (const key of keys) expect(queryClient.getQueryData(key)).toEqual(response)
  finalizeHabitMutation(queryClient, undefined, null)
  for (const key of keys) {
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true)
    expect(queryClient.getQueryData(key)).toEqual(response)
  }
  queryClient.clear()
})

function makeHabit(overrides: Partial<HabitScheduleItem> = {}): HabitScheduleItem {
  return {
    id: 'habit-1',
    title: 'Test Habit',
    description: 'Description',
    frequencyUnit: 'Day',
    frequencyQuantity: 1,
    isBadHabit: false,
    isCompleted: false,
    isGeneral: false,
    isFlexible: false,
    days: [],
    dueDate: '2025-02-10',
    dueTime: '08:00',
    dueEndTime: null,
    endDate: null,
    position: 0,
    checklistItems: [],
    createdAtUtc: '2025-01-01T00:00:00Z',
    scheduledDates: ['2025-02-10'],
    isOverdue: false,
    reminderEnabled: false,
    reminderTimes: [],
    scheduledReminders: [],
    slipAlertEnabled: false,
    tags: [],
    children: [],
    hasSubHabits: false,
    flexibleTarget: null,
    flexibleCompleted: null,
    linkedGoals: [],
    instances: [],
    searchMatches: null,
    ...overrides,
  }
}

function makeChild(overrides: Partial<HabitScheduleChild> = {}): HabitScheduleChild {
  return {
    ...makeHabit(),
    isLoggedInRange: false,
    instances: [],
    children: [],
    hasSubHabits: false,
    ...overrides,
  }
}

describe('finalizeHabitMutation', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2025-02-10T12:00:00Z'))
    mocks.syncWidgetData.mockClear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('marks the calendar stale without refetching when a mutation enters the queue', () => {
    const queryClient = {
      getQueryCache: () => ({ findAll: () => [] }),
    removeQueries: vi.fn(),
    invalidateQueries: vi.fn(async () => {}),
    isMutating: vi.fn(() => 0),
    }

    finalizeHabitMutation(
      queryClient as never,
      { queued: true, queuedMutationId: 'offline-mutation-1' },
      null,
      {
        habitId: 'habit-1',
        includeGoals: true,
        includeProfile: true,
        includeGamification: true,
      },
    )

    expect(queryClient.invalidateQueries).toHaveBeenCalledOnce()
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: habitKeys.calendarPrefix(),
      refetchType: 'none',
    })
    expect(mocks.syncWidgetData).not.toHaveBeenCalled()
  })

  it('invalidates habit-related caches and refreshes the widget on success', () => {
    const queryClient = {
      getQueryCache: () => ({ findAll: () => [] }),
    removeQueries: vi.fn(),
    invalidateQueries: vi.fn(async () => {}),
    isMutating: vi.fn(() => 0),
    }

    finalizeHabitMutation(
      queryClient as never,
      { ok: true },
      null,
      {
        habitId: 'habit-1',
        includeGoals: true,
        includeProfile: true,
        includeGamification: true,
      },
    )

    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: habitKeys.lists() })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: habitKeys.calendarPrefix(),
    })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: habitKeys.summaryPrefix(),
    })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: habitKeys.detail('habit-1'),
    })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: habitKeys.fullDetail('habit-1'),
    })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: goalKeys.lists() })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: profileKeys.all })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: gamificationKeys.all })
    expect(mocks.syncWidgetData).toHaveBeenCalledTimes(1)
  })

  it('returns immediately instead of waiting for invalidations to settle', () => {
    const pendingInvalidation = new Promise<void>(() => {})
    const queryClient = {
      getQueryCache: () => ({ findAll: () => [] }),
    removeQueries: vi.fn(),
    invalidateQueries: vi.fn(() => pendingInvalidation),
    isMutating: vi.fn(() => 0),
    }

    const result = finalizeHabitMutation(
      queryClient as never,
      { ok: true },
      null,
      {
        habitId: 'habit-1',
        includeGoals: true,
        includeProfile: true,
        includeGamification: true,
      },
    )

    expect(result).toBeUndefined()
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: habitKeys.lists() })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: habitKeys.summaryPrefix(),
    })
    expect(mocks.syncWidgetData).toHaveBeenCalledTimes(1)
  })

  it('invalidates the habit count by default and allows writes to skip it', () => {
    const withCount = { getQueryCache: () => ({ findAll: () => [] }),
    removeQueries: vi.fn(),
    invalidateQueries: vi.fn(async () => {}), isMutating: vi.fn(() => 0) }
    finalizeHabitMutation(withCount as never, { ok: true }, null, { includeCount: true })
    expect(withCount.invalidateQueries).toHaveBeenCalledWith({ queryKey: habitKeys.count() })

    const withoutCount = { getQueryCache: () => ({ findAll: () => [] }),
    removeQueries: vi.fn(),
    invalidateQueries: vi.fn(async () => {}), isMutating: vi.fn(() => 0) }
    finalizeHabitMutation(withoutCount as never, { ok: true }, null, { includeGoals: true, includeCount: false })
    expect(withoutCount.invalidateQueries).not.toHaveBeenCalledWith({ queryKey: habitKeys.count() })
  })

  it('still refetches on a plain (non-queued) online error so the cache reconciles', () => {
    const queryClient = { getQueryCache: () => ({ findAll: () => [] }),
    removeQueries: vi.fn(),
    invalidateQueries: vi.fn(async () => {}), isMutating: vi.fn(() => 0) }

    finalizeHabitMutation(queryClient as never, { ok: true }, new Error('network'), {
      includeGoals: true,
    })

    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: habitKeys.lists() })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: goalKeys.lists() })
    expect(mocks.syncWidgetData).toHaveBeenCalledTimes(1)
  })

  it('still limits queued error invalidation to the calendar cache', () => {
    const queryClient = { getQueryCache: () => ({ findAll: () => [] }),
    removeQueries: vi.fn(),
    invalidateQueries: vi.fn(async () => {}), isMutating: vi.fn(() => 0) }

    finalizeHabitMutation(
      queryClient as never,
      { queued: true, queuedMutationId: 'offline-1' },
      new Error('network'),
      { includeGoals: true },
    )

    expect(queryClient.invalidateQueries).toHaveBeenCalledOnce()
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: habitKeys.calendarPrefix(),
      refetchType: 'none',
    })
    expect(mocks.syncWidgetData).not.toHaveBeenCalled()
  })
})

describe('habit mutation helper builders', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2025-02-10T12:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('builds optimistic habits using cached tags, goals, next position, and default due dates', () => {
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.lists(), [
      makeHabit({ id: 'existing-1', position: 0 }),
      makeHabit({ id: 'existing-2', position: 3 }),
    ])
    queryClient.setQueryData(goalKeys.lists(), [
      { id: 'goal-1', title: 'Read 12 books' } as Goal,
    ])
    queryClient.setQueryData(tagKeys.lists(), [
      { id: 'tag-1', name: 'Learning', color: '#3b82f6' },
    ])

    const result = buildOptimisticHabit(queryClient, 'temp-habit', {
      title: 'Read 20 minutes',
      tagIds: ['tag-1'],
      goalIds: ['goal-1'],
      emoji: '📚',
      reminderEnabled: true,
      reminderTimes: [10],
      scheduledReminders: [{ when: 'same_day', time: '08:00' }],
      slipAlertEnabled: true,
    })

    expect(result.position).toBe(4)
    expect(result.emoji).toBe('📚')
    expect(result.dueDate).toBe(formatAPIDate(new Date()))
    expect(result.tags).toEqual([
      { id: 'tag-1', name: 'Learning', color: '#3b82f6' },
    ])
    expect(result.linkedGoals).toEqual([{ id: 'goal-1', title: 'Read 12 books' }])
    expect(result.instances).toEqual([
      { date: formatAPIDate(new Date()), status: 'Pending', logId: null },
    ])
  })

  it('builds optimistic sub-habits using the parent due date and cached tags', () => {
    const queryClient = createQueryClient()
    const parent = makeHabit({
      id: 'parent-1',
      dueDate: '2025-03-01',
      children: [makeChild({ id: 'existing-child' })],
      hasSubHabits: true,
    })
    queryClient.setQueryData(habitKeys.lists(), [parent])
    queryClient.setQueryData(tagKeys.lists(), [
      { id: 'tag-1', name: 'Health', color: '#22c55e' },
    ])

    const result = buildOptimisticSubHabit(queryClient, 'parent-1', 'temp-child', {
      title: 'Stretch',
      emoji: '🧘',
      tagIds: ['tag-1'],
    })

    expect(result.position).toBe(1)
    expect(result.emoji).toBe('🧘')
    expect(result.dueDate).toBe('2025-03-01')
    expect(result.tags).toEqual([
      { id: 'tag-1', name: 'Health', color: '#22c55e' },
    ])
    expect(result.instances).toEqual([
      { date: '2025-03-01', status: 'Pending', logId: null },
    ])
  })

  it('duplicates an existing habit and returns null when the source habit is missing', () => {
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.lists(), [
      makeHabit({
        id: 'habit-1',
        title: 'Morning Run',
        emoji: '🏃',
        tags: [{ id: 'tag-1', name: 'Fitness', color: '#ef4444' }],
        reminderEnabled: true,
        reminderTimes: [15],
        scheduledReminders: [{ when: 'day_before', time: '18:00' }],
        slipAlertEnabled: true,
      }),
    ])
    queryClient.setQueryData(tagKeys.lists(), [
      { id: 'tag-1', name: 'Fitness', color: '#ef4444' },
    ])

    const duplicate = buildOptimisticDuplicateHabit(queryClient, 'habit-1', 'temp-copy')

    expect(duplicate).toMatchObject({
      id: 'temp-copy',
      title: 'Morning Run',
      emoji: '🏃',
      tags: [{ id: 'tag-1', name: 'Fitness', color: '#ef4444' }],
      reminderEnabled: true,
      reminderTimes: [15],
      scheduledReminders: [{ when: 'day_before', time: '18:00' }],
      slipAlertEnabled: true,
    })
    expect(buildOptimisticDuplicateHabit(queryClient, 'missing-habit', 'temp-missing')).toBeNull()
  })

  it('preserves completion when duplicating a completed one-time task but not a completed recurring habit', () => {
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.lists(), [
      makeHabit({
        id: 'one-time-done',
        frequencyUnit: null,
        frequencyQuantity: null,
        isCompleted: true,
      }),
      makeHabit({
        id: 'recurring-done',
        frequencyUnit: 'Day',
        isCompleted: true,
      }),
    ])

    expect(
      buildOptimisticDuplicateHabit(queryClient, 'one-time-done', 'temp-one-time'),
    ).toMatchObject({ isCompleted: true })
    expect(
      buildOptimisticDuplicateHabit(queryClient, 'recurring-done', 'temp-recurring'),
    ).toMatchObject({ isCompleted: false })
  })

  it('builds optimistic patches including linked goals and clears schedule fields for general habits', () => {
    const queryClient = createQueryClient()
    queryClient.setQueryData(goalKeys.lists(), [
      { id: 'goal-1', title: 'Run 5k' } as Goal,
    ])

    const patch = buildOptimisticHabitPatch(queryClient, {
      title: 'Updated Habit',
      description: 'Updated description',
      emoji: '✅',
      isBadHabit: true,
      isGeneral: true,
      isFlexible: true,
      frequencyUnit: 'Week',
      frequencyQuantity: 3,
      days: ['Monday', 'Wednesday'],
      dueDate: '2025-03-01',
      dueTime: '09:00',
      dueEndTime: '10:00',
      reminderEnabled: true,
      reminderTimes: [5],
      scheduledReminders: [{ when: 'same_day', time: '09:00' }],
      slipAlertEnabled: true,
      checklistItems: [{ text: 'Step 1', isChecked: false }],
      goalIds: ['goal-1'],
      endDate: '2025-04-01',
      clearEndDate: true,
    } satisfies UpdateHabitRequest)

    expect(patch).toMatchObject({
      title: 'Updated Habit',
      description: 'Updated description',
      emoji: '✅',
      isBadHabit: true,
      isGeneral: true,
      isFlexible: true,
      linkedGoals: [{ id: 'goal-1', title: 'Run 5k' }],
      frequencyUnit: null,
      frequencyQuantity: null,
      days: [],
      reminderEnabled: false,
      reminderTimes: [],
      scheduledReminders: [],
      dueTime: null,
      dueEndTime: null,
      endDate: null,
    })
  })
})

describe('optimisticMoveHabitParent', () => {
  it('retains decoded child reminders while moving between parents and the top level', () => {
    const child = habitScheduleChildSchema.parse({ ...reminderWire.HabitScheduleChildItem, id: 'child', reminderEnabled: false })
    const parent = makeHabit({ id: 'parent', children: [child], hasSubHabits: true })
    const target = makeHabit({ id: 'target' })
    const nested = optimisticMoveHabitParent([parent, target], 'child', 'target')
    expect(nested[1]?.children[0]).toMatchObject({
      reminderEnabled: false, scheduledReminders: [{ when: 'same_day' }, { when: 'day_before' }],
      relativeReminders: [{ when: 'same_day' }, { when: 'day_before' }],
    })
    const promoted = optimisticMoveHabitParent(nested, 'child', null)
    expect(promoted.find((habit) => habit.id === 'child')).toMatchObject({
      reminderEnabled: false, scheduledReminders: child.scheduledReminders, relativeReminders: child.relativeReminders,
    })
  })

  it('moves a child habit to the top level and reindexes the list', () => {
    const movingChild = makeChild({
      id: 'child-1',
      createdAtUtc: '2025-01-20T09:00:00Z',
      scheduledDates: ['2025-02-10'],
      isOverdue: true,
    })
    const parent = makeHabit({
      id: 'parent-1',
      children: [movingChild],
      hasSubHabits: true,
    })
    const sibling = makeHabit({ id: 'parent-2', position: 1 })

    const result = optimisticMoveHabitParent([parent, sibling], 'child-1', null)

    expect(result.map((habit) => habit.id)).toEqual(['parent-1', 'parent-2', 'child-1'])
    expect(result[0]?.hasSubHabits).toBe(false)
    expect(result[2]).toMatchObject({
      id: 'child-1',
      position: 2,
      createdAtUtc: '2025-01-20T09:00:00Z',
      scheduledDates: ['2025-02-10'],
      isOverdue: true,
    })
  })

  it('moves a top-level habit under a nested child parent', () => {
    const nestedParent = makeChild({ id: 'child-parent' })
    const topLevelParent = makeHabit({
      id: 'parent-1',
      children: [nestedParent],
      hasSubHabits: true,
    })
    const movingHabit = makeHabit({ id: 'move-me', position: 1, createdAtUtc: '2025-01-20T09:00:00Z' })

    const result = optimisticMoveHabitParent(
      [topLevelParent, movingHabit],
      'move-me',
      'child-parent',
    )

    expect(result).toHaveLength(1)
    expect(result[0]?.children[0]?.children[0]?.id).toBe('move-me')
    expect(result[0]?.children[0]?.children[0]?.createdAtUtc).toBe('2025-01-20T09:00:00Z')
    expect(result[0]?.children[0]?.hasSubHabits).toBe(true)
  })

  it('uses the move time when an older child response has no creation date', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2025-02-10T12:00:00Z'))
    try {
      const child = makeChild({ id: 'child-1', createdAtUtc: undefined })
      const parent = makeHabit({ id: 'parent-1', children: [child], hasSubHabits: true })

      const result = optimisticMoveHabitParent([parent], 'child-1', null)

      expect(result[1]?.createdAtUtc).toBe('2025-02-10T12:00:00.000Z')
    } finally {
      vi.useRealTimers()
    }
  })

  it('prevents moving a habit under its own descendant', () => {
    const child = makeChild({ id: 'child-1' })
    const parent = makeHabit({
      id: 'parent-1',
      children: [child],
      hasSubHabits: true,
    })

    const result = optimisticMoveHabitParent([parent], 'parent-1', 'child-1')

    expect(result).toEqual([parent])
  })
})

it('clears a mounted search observer before replay without starting a request', () => {
  const client = createQueryClient()
  const key = habitKeys.search({ search: 'Test' })
  const response = { items: [makeHabit()], page: 1, pageSize: 20, totalCount: 1, totalPages: 1 }
  client.setQueryData(key, response)
  const fetch = vi.fn(() => Promise.resolve(response))
  const observer = new QueryObserver(client, { queryKey: key, queryFn: fetch, enabled: false })
  const unsubscribe = observer.subscribe(vi.fn())
  finalizeHabitMutation(client, { queued: true, queuedMutationId: 'queued' }, null)
  expect(observer.getCurrentResult().data).toBeUndefined()
  expect(fetch).not.toHaveBeenCalled()
  expect(client.getQueryData(key)).toBeUndefined()
  unsubscribe()
  client.clear()
})


it('keeps an edited recurring anchor through optimistic readback without replacing its due cursor', () => {
  const patch = buildOptimisticHabitPatch(new QueryClient(), { title: 'Read', isBadHabit: false, startDate: '2026-10-26' })
  expect(patch.startDate).toBe('2026-10-26')
  expect(patch).not.toHaveProperty('dueDate')
})

it('keeps a newly created recurring anchor and its first date while offline', () => {
  const habit = buildOptimisticHabit(new QueryClient(), 'temporary', { title: 'Read', startDate: '2026-10-26', frequencyUnit: 'Day', frequencyQuantity: 1 })
  expect(habit.startDate).toBe('2026-10-26')
  expect(habit.dueDate).toBe('2026-10-26')
  expect(habit.scheduledDates).toEqual(['2026-10-26'])
})
