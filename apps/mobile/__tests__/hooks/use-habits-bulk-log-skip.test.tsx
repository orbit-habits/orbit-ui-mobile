import { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { createMockHabitScheduleChild, createMockProfile } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { goalKeys, habitKeys, profileKeys, tagKeys } from '@orbit/shared/query'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import { formatAPIDate } from '@orbit/shared/utils'
import { installHabitHookHarness, makeHabit, setOnline } from '@/__tests__/support/habit-hook-harness'
import { useBulkDeleteHabits } from '@/hooks/use-bulk-delete-habits'
import { useBulkLogHabits } from '@/hooks/use-bulk-log-habits'
import { useBulkSkipHabits } from '@/hooks/use-bulk-skip-habits'
import { useCreateHabit } from '@/hooks/use-create-habit'
import { getAll } from '@/lib/offline-queue'
import { flushQueuedMutations } from '@/lib/offline-mutations'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useReviewReminderStore } from '@/stores/review-reminder-store'

const harness = installHabitHookHarness()

const listOf = () => harness.queryClient.getQueryData<HabitScheduleItem[]>(habitKeys.list({})) ?? []
const byId = <T extends { id: string }>(habits: T[], id: string) => habits.find((habit) => habit.id === id)
const toastMessages = () => {
  const { currentToast, queue } = useAppToastStore.getState()
  return [currentToast, ...queue].flatMap((item) => item ? [item.toast.message] : [])
}
const requestsTo = (path: string) => harness.requests.filter((request) => request.path === path)

function seedHabitList(habits: HabitScheduleItem[], count = habits.length) {
  harness.queryClient.setQueryData(habitKeys.list({}), habits)
  harness.queryClient.setQueryData(habitKeys.count(), count)
  harness.queryClient.setQueryData(tagKeys.lists(), [])
  harness.queryClient.setQueryData(goalKeys.lists(), [])
}

function skipRoute(failedIds: string[] = []) {
  harness.setRoute(`POST ${API.habits.bulkSkip}`, ({ body }) => {
    const items = (body as { items: { habitId: string }[] }).items
    return Response.json({
      results: items.map((item, index) => failedIds.includes(item.habitId)
        ? { index, status: 'Failed', habitId: item.habitId, error: 'Rejected' }
        : { index, status: 'Success', habitId: item.habitId, error: null }),
    })
  })
}

describe('mobile habit hooks rejected bulk deletes, bulk skips and bulk logs', () => {
  it('restores rejected bulk deletes while keeping accepted items removed', async () => {
    seedHabitList([makeHabit({ id: 'accepted' }), makeHabit({ id: 'rejected' })], 2)
    harness.setRoute(`DELETE ${API.habits.bulk}`, () => Response.json({
      results: [
        { index: 0, status: 'Success', habitId: 'accepted', error: null },
        { index: 1, status: 'Failed', habitId: 'rejected', error: 'Rejected' },
      ],
    }))
    const hook = await harness.renderHook(() => useBulkDeleteHabits())

    await act(async () => { await hook.current.mutateAsync(['accepted', 'rejected']) })

    expect(requestsTo(API.habits.bulk)).toEqual([expect.objectContaining({ body: { habitIds: ['accepted', 'rejected'] } })])
    expect(listOf().map((habit) => habit.id)).toEqual(['rejected'])
    expect(toastMessages()).toEqual(['undo.habitsDeleted:{"count":1}'])
  })

  it('restores a selected parent once when Undo follows a bulk delete of the parent and its child', async () => {
    seedHabitList([makeHabit({
      id: 'parent', hasSubHabits: true, children: [createMockHabitScheduleChild({ id: 'child' })],
    })], 2)
    harness.setRoute(`DELETE ${API.habits.bulk}`, () => Response.json({
      results: [
        { index: 0, status: 'Success', habitId: 'parent', error: null },
        { index: 1, status: 'Success', habitId: 'child', error: null },
      ],
    }))
    harness.setRoute(`POST ${API.habits.bulkRestore}`, () => Response.json({
      results: [{ index: 0, status: 'Success', habitId: 'parent', error: null }],
    }))
    const hook = await harness.renderHook(() => useBulkDeleteHabits())

    await act(async () => { await hook.current.mutateAsync(['parent', 'child']) })
    expect(listOf()).toEqual([])
    expect(requestsTo(API.habits.bulkRestore)).toEqual([])
    await act(() => { useAppToastStore.getState().currentToast?.toast.onAction?.() })

    await vi.waitFor(() => expect(requestsTo(API.habits.bulkRestore)).toHaveLength(1))
    expect(requestsTo(API.habits.bulkRestore)[0]?.body).toEqual({ habitIds: ['parent'] })
  })

  it('shows the singular bulk Undo toast for one deleted habit', async () => {
    seedHabitList([makeHabit({ id: 'habit-1' })], 1)
    harness.setRoute(`DELETE ${API.habits.bulk}`, () => Response.json({
      results: [{ index: 0, status: 'Success', habitId: 'habit-1', error: null }],
    }))
    const hook = await harness.renderHook(() => useBulkDeleteHabits())

    await act(async () => { await hook.current.mutateAsync(['habit-1']) })

    expect(useAppToastStore.getState().currentToast?.toast).toMatchObject({
      message: 'undo.habitsDeleted:{"count":1}', actionLabel: 'undo.action',
    })
  })

  it('optimistically skips dated and undated occurrences and restores them on failure', async () => {
    const today = formatAPIDate(new Date())
    seedHabitList([
      makeHabit({ id: 'habit-1', isCompleted: false, scheduledDates: [today] }),
      makeHabit({ id: 'habit-2', isCompleted: false, scheduledDates: ['2025-02-01'] }),
    ])
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    harness.setRoute(`POST ${API.habits.bulkSkip}`, () => gate.then(() => Response.json({ error: 'Bulk skip failed' }, { status: 500 })))
    const hook = await harness.renderHook(() => useBulkSkipHabits())

    let pending!: Promise<unknown>
    await act(() => { pending = hook.current.mutateAsync([{ habitId: 'habit-1' }, { habitId: 'habit-2', date: '2025-02-01' }]) })
    await vi.waitFor(() => expect(requestsTo(API.habits.bulkSkip)).toHaveLength(1))
    expect(byId(listOf(), 'habit-1')?.scheduledDates).not.toContain(today)
    expect(byId(listOf(), 'habit-2')?.scheduledDates).not.toContain('2025-02-01')

    await act(async () => { release(); await pending })

    expect(byId(listOf(), 'habit-1')).toMatchObject({ isCompleted: false, scheduledDates: [today] })
    expect(byId(listOf(), 'habit-2')).toMatchObject({ isCompleted: false, scheduledDates: ['2025-02-01'] })
  })

  it.each([false, true])('restores only the rejected sibling after a mixed bulk skip result with continuation=%s', async (continuation) => {
    const today = formatAPIDate(new Date())
    seedHabitList([makeHabit({
      id: 'parent',
      hasSubHabits: true,
      children: [
        createMockHabitScheduleChild({ id: 'child-accepted', isCompleted: false, scheduledDates: [today] }),
        createMockHabitScheduleChild({ id: 'child-rejected', isCompleted: false, scheduledDates: [today] }),
      ],
    })], 3)
    skipRoute(['child-rejected'])
    const items = [{ habitId: 'child-accepted' }, { habitId: 'child-rejected' }]
    const hook = await harness.renderHook(() => useBulkSkipHabits())

    await act(async () => {
      await hook.current.mutateAsync(continuation
        ? { items, parentPromptContinuation: [{ habitId: 'parent', date: today, mode: 'log' as const }] }
        : items)
    })

    expect(requestsTo(API.habits.bulkSkip)).toHaveLength(1)
    const children = listOf()[0]?.children
    expect(byId(children ?? [], 'child-accepted')).toMatchObject({ isCompleted: false })
    expect(byId(children ?? [], 'child-accepted')?.scheduledDates).not.toContain(today)
    expect(byId(children ?? [], 'child-rejected')).toMatchObject({ isCompleted: false })
    expect(byId(children ?? [], 'child-rejected')?.scheduledDates).toContain(today)
  })

  it('restores the list when a bulk log fails', async () => {
    seedHabitList([
      makeHabit({ id: 'habit-1', isCompleted: false }),
      makeHabit({ id: 'habit-2', isCompleted: false }),
    ])
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    harness.setRoute(`POST ${API.habits.bulkLog}`, () => gate.then(() => Response.json({ error: 'Bulk log failed' }, { status: 500 })))
    const hook = await harness.renderHook(() => useBulkLogHabits())

    let pending!: Promise<unknown>
    await act(() => { pending = hook.current.mutateAsync([{ habitId: 'habit-1' }, { habitId: 'habit-2', date: '2025-02-01' }]) })
    await vi.waitFor(() => expect(requestsTo(API.habits.bulkLog)).toHaveLength(1))
    expect(listOf().every((habit) => habit.isCompleted)).toBe(true)

    await act(async () => { release(); await pending })

    expect(listOf().map((habit) => habit.isCompleted)).toEqual([false, false])
  })

  it('restores only the rejected sibling after a mixed bulk log result', async () => {
    seedHabitList([makeHabit({
      id: 'parent',
      hasSubHabits: true,
      children: [
        createMockHabitScheduleChild({ id: 'child-accepted', isCompleted: false }),
        createMockHabitScheduleChild({ id: 'child-rejected', isCompleted: false }),
      ],
    })], 3)
    harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
    harness.setRoute(`POST ${API.habits.bulkLog}`, () => Response.json({
      results: [
        { index: 0, status: 'Success', habitId: 'child-accepted', logId: 'log-1', error: null },
        { index: 1, status: 'Failed', habitId: 'child-rejected', logId: null, error: 'Rejected' },
      ],
    }))
    const hook = await harness.renderHook(() => useBulkLogHabits())

    await act(async () => {
      await hook.current.mutateAsync([
        { habitId: 'child-accepted', date: '2026-08-28' },
        { habitId: 'child-rejected', date: '2026-08-29' },
      ])
    })

    const children = listOf()[0]?.children ?? []
    expect(byId(children, 'child-accepted')?.isCompleted).toBe(true)
    expect(byId(children, 'child-rejected')?.isCompleted).toBe(false)
    expect(useReviewReminderStore.getState()).toMatchObject({ completionCount: 1, activeDays: ['2026-08-28'] })
    expect(harness.queryClient.getQueryState(profileKeys.detail())?.isInvalidated).toBe(true)
  })

  it('saves the review count once and writes the list once for the answer of a bulk log of 30 habits', async () => {
    const date = '2026-09-12'
    const habits = Array.from({ length: 30 }, (_, index) => makeHabit({ id: `habit-${index}`, dueDate: date }))
    seedHabitList(habits)
    harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
    let reviewWrites = 0
    let listWrites = 0
    harness.setRoute(`POST ${API.habits.bulkLog}`, () => {
      listWrites = 0
      return Response.json({ results: habits.map(({ id }, index) => ({ index, status: 'Success', habitId: id, logId: `log-${index}`, error: null })) })
    })
    const stopReview = useReviewReminderStore.subscribe(() => { reviewWrites++ })
    const listHash = harness.queryClient.getQueryCache().find({ queryKey: habitKeys.list({}) })!.queryHash
    const stopList = harness.queryClient.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'success' && event.query.queryHash === listHash) listWrites++
    })
    const hook = await harness.renderHook(() => useBulkLogHabits())

    await act(async () => { await hook.current.mutateAsync(habits.map(({ id }) => ({ habitId: id, date }))) })
    stopReview()
    stopList()

    expect(useReviewReminderStore.getState()).toMatchObject({ completionCount: 30, activeDays: [date] })
    expect(reviewWrites).toBe(1)
    expect(listOf().every((habit) => habit.isCompleted)).toBe(true)
    expect(listWrites).toBe(1)
  })

  it('gives 30 skips back with two writes of the list at most when they only wait offline', async () => {
    const date = '2026-09-12'
    const habits = Array.from({ length: 30 }, (_, index) => makeHabit({ id: `habit-${index}`, dueDate: date }))
    seedHabitList(habits)
    setOnline(false)
    const hook = await harness.renderHook(() => useBulkSkipHabits())
    const listHash = harness.queryClient.getQueryCache().find({ queryKey: habitKeys.list({}) })!.queryHash
    let writes = 0
    const stop = harness.queryClient.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'success' && event.query.queryHash === listHash) writes++
    })

    await act(async () => { await hook.current.mutateAsync(habits.map(({ id }) => ({ habitId: id, date }))) })
    stop()

    expect(listOf().map((habit) => [habit.id, habit.scheduledDates])).toEqual(habits.map((habit) => [habit.id, [date]]))
    expect(writes).toBeLessThanOrEqual(3)
  })

  it('leaves the profile untouched when a bulk log is only queued offline', async () => {
    seedHabitList([makeHabit({ id: 'habit-1', isCompleted: false })])
    harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
    setOnline(false)
    const hook = await harness.renderHook(() => useBulkLogHabits())

    await act(async () => { await hook.current.mutateAsync([{ habitId: 'habit-1' }]) })

    expect(getAll()).toEqual([expect.objectContaining({ type: 'bulkLogHabits' })])
    expect(harness.requests).toEqual([])
    expect(harness.queryClient.getQueryState(profileKeys.detail())?.isInvalidated).toBe(false)
  })

  it('drops an empty search page after creating its named habit offline before reconnect', async () => {
    const searchKey = habitKeys.search({ search: 'yoga', page: 1 })
    harness.queryClient.setQueryData(searchKey, { items: [], page: 1, pageSize: 20, totalCount: 0, totalPages: 0 })
    harness.queryClient.setQueryData(habitKeys.list({}), [])
    setOnline(false)
    const hook = await harness.renderHook(() => useCreateHabit())

    await act(async () => { await hook.current.mutateAsync({ title: 'yoga', frequencyUnit: 'Day' }) })

    expect(listOf().map((habit) => habit.title)).toEqual(['yoga'])
    expect(harness.queryClient.getQueryData(searchKey)).toBeUndefined()
    expect(harness.queryClient.isFetching()).toBe(0)
  })

  it('moves selected habits to a chosen day online and undoes the move in one request', async () => {
    const date = '2026-09-12'
    const toDate = '2026-09-14'
    seedHabitList([
      makeHabit({ id: 'task-1', frequencyUnit: null, dueDate: date, scheduledDates: [date] }),
      makeHabit({ id: 'daily-1', frequencyUnit: 'Day', dueDate: date, scheduledDates: [date] }),
    ], 2)
    skipRoute()
    harness.setRoute(`POST ${API.habits.bulkUndoSkip}`, ({ body }) => {
      const items = (body as { items: { habitId: string; skipId: string }[] }).items
      return Response.json({
        results: items.map((item, index) => ({ index, status: 'Success', habitId: item.habitId, error: null })),
      })
    })
    const hook = await harness.renderHook(() => useBulkSkipHabits())

    await act(async () => {
      await hook.current.mutateAsync([
        { habitId: 'task-1', date, toDate },
        { habitId: 'daily-1', date, toDate },
      ])
    })

    const skipBody = requestsTo(API.habits.bulkSkip)[0]?.body as {
      items: { habitId: string; date: string; toDate: string; skipId: string }[]
    }
    expect(skipBody.items).toEqual([
      { habitId: 'task-1', date, toDate, skipId: expect.any(String) },
      { habitId: 'daily-1', date, toDate, skipId: expect.any(String) },
    ])
    expect(listOf().map((habit) => [habit.id, habit.dueDate])).toEqual([
      ['task-1', toDate],
      ['daily-1', toDate],
    ])
    expect(useAppToastStore.getState().currentToast?.toast).toMatchObject({
      actionLabel: 'undo.action',
    })

    await act(() => { useAppToastStore.getState().currentToast?.toast.onAction?.() })
    await vi.waitFor(() => expect(requestsTo(API.habits.bulkUndoSkip)).toHaveLength(1))
    expect(requestsTo(API.habits.bulkUndoSkip)[0]?.body).toEqual({
      items: [
        { habitId: 'task-1', skipId: skipBody.items[0]!.skipId },
        { habitId: 'daily-1', skipId: skipBody.items[1]!.skipId },
      ],
    })
    expect(listOf().map((habit) => [habit.id, habit.dueDate, habit.scheduledDates])).toEqual([
      ['task-1', date, [date]],
      ['daily-1', date, [date]],
    ])
  })

  it('queues a bulk move with its chosen day offline with no Undo and replays toDate on reconnect', async () => {
    const date = '2026-09-12'
    const toDate = '2026-09-14'
    seedHabitList([makeHabit({ id: 'habit-1', dueDate: date, scheduledDates: [date] })], 1)
    skipRoute()
    setOnline(false)
    const hook = await harness.renderHook(() => useBulkSkipHabits())

    await act(async () => {
      await hook.current.mutateAsync([{ habitId: 'habit-1', date, toDate }])
    })

    expect(getAll()).toEqual([
      expect.objectContaining({
        type: 'bulkSkipHabits',
        endpoint: API.habits.bulkSkip,
        payload: {
          items: [{ habitId: 'habit-1', date, toDate, skipId: expect.any(String) }],
        },
      }),
    ])
    expect(useAppToastStore.getState().currentToast?.toast.actionLabel).toBeUndefined()

    setOnline(true)
    await act(async () => { await flushQueuedMutations() })

    expect(requestsTo(API.habits.bulkSkip)).toEqual([
      expect.objectContaining({
        body: {
          items: [{ habitId: 'habit-1', date, toDate, skipId: expect.any(String) }],
        },
      }),
    ])
  })
})
