import { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { goalKeys, habitKeys, tagKeys } from '@orbit/shared/query'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import { createGate, installHabitHookHarness, makeHabit, setOnline } from '@/__tests__/support/habit-hook-harness'
import { useBulkDeleteHabits } from '@/hooks/use-bulk-delete-habits'
import { useBulkLogHabits } from '@/hooks/use-bulk-log-habits'
import { useBulkSkipHabits } from '@/hooks/use-bulk-skip-habits'
import { getAll } from '@/lib/offline-queue'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useReviewReminderStore } from '@/stores/review-reminder-store'

const harness = installHabitHookHarness()

const bulkRoute = `DELETE ${API.habits.bulk}`
const listOf = () => harness.queryClient.getQueryData<HabitScheduleItem[]>(habitKeys.list({})) ?? []
const listIds = () => listOf().map((habit) => habit.id)
const countOf = () => harness.queryClient.getQueryData<number>(habitKeys.count())
const sentTo = (route: string) => harness.requests.filter((request) => `${request.method} ${request.path}` === route)
const noneCompleted = () => listOf().every((habit) => !habit.isCompleted)

function seedHabitList(habits: HabitScheduleItem[], count = habits.length) {
  harness.queryClient.setQueryData(habitKeys.list({}), habits)
  harness.queryClient.setQueryData(habitKeys.count(), count)
  harness.queryClient.setQueryData(tagKeys.lists(), [])
  harness.queryClient.setQueryData(goalKeys.lists(), [])
}

const seedPair = () => seedHabitList([
  makeHabit({ id: 'habit-1', isCompleted: false }),
  makeHabit({ id: 'habit-2', isCompleted: false }),
], 2)

const pairItems = [{ habitId: 'habit-1' }, { habitId: 'habit-2' }]

describe('mobile habit hooks bulk delete and refusal restore', () => {
  it('optimistically deletes many habits while leaving the count to the server', async () => {
    seedHabitList([makeHabit({ id: 'habit-1' }), makeHabit({ id: 'habit-2' }), makeHabit({ id: 'habit-3' })], 3)
    const gate = createGate()
    harness.setRoute(bulkRoute, () => gate.promise.then(() => Response.json({
      results: ['habit-1', 'habit-2'].map((habitId, index) => ({ index, status: 'Success', habitId, error: null })),
    })))
    const hook = await harness.renderHook(() => useBulkDeleteHabits())

    let pending!: Promise<unknown>
    await act(() => { pending = hook.current.mutateAsync(['habit-1', 'habit-2']) })
    await vi.waitFor(() => expect(listIds()).toEqual(['habit-3']))
    expect(countOf()).toBe(3)

    await act(async () => { gate.release(); await pending })
    expect(sentTo(bulkRoute)[0]!.body).toMatchObject({ habitIds: ['habit-1', 'habit-2'] })
    expect(listIds()).toEqual(['habit-3'])
    expect(harness.queryClient.getQueryState(habitKeys.count())?.isInvalidated).toBe(true)
    expect(harness.queryClient.getQueryState(goalKeys.lists())?.isInvalidated).toBe(true)
  })

  it('keeps cascade deletes blocked while bulk log and skip remain replayable', async () => {
    seedHabitList([makeHabit({ id: 'habit-1', hasSubHabits: true }), makeHabit({ id: 'habit-2' }), makeHabit({ id: 'habit-3' })], 3)
    setOnline(false)
    const hook = await harness.renderHook(() => ({
      remove: useBulkDeleteHabits(), log: useBulkLogHabits(), skip: useBulkSkipHabits(),
    }))

    let removed!: Awaited<ReturnType<typeof hook.current.remove.mutateAsync>>
    await act(async () => { removed = await hook.current.remove.mutateAsync(['habit-1']) })
    expect(removed).toMatchObject({ offlineFailureIds: ['habit-1'], queuedDeletes: [] })
    expect(getAll()).toEqual([])

    await act(async () => { await hook.current.log.mutateAsync([{ habitId: 'habit-2' }]) })
    expect(getAll()).toEqual([
      expect.objectContaining({ type: 'bulkLogHabits', endpoint: API.habits.bulkLog, payload: { items: [expect.objectContaining({ habitId: 'habit-2' })] } }),
    ])

    await act(async () => { await hook.current.skip.mutateAsync([{ habitId: 'habit-3' }]) })
    expect(getAll()).toEqual([
      expect.objectContaining({ type: 'bulkSkipHabits', endpoint: API.habits.bulkSkip, payload: { items: [expect.objectContaining({ habitId: 'habit-3' })] } }),
    ])
    expect(listIds()).toEqual(['habit-1', 'habit-2', 'habit-3'])
    expect(harness.requests).toEqual([])
  })

  it('restores every bulk optimistic update after an offline refusal without changing reminders', async () => {
    seedHabitList([
      makeHabit({ id: 'habit-1', isCompleted: false, hasSubHabits: true }),
      makeHabit({ id: 'habit-2', isCompleted: false, hasSubHabits: true }),
    ], 2)
    setOnline(false)
    const hook = await harness.renderHook(() => ({
      remove: useBulkDeleteHabits(), log: useBulkLogHabits(), skip: useBulkSkipHabits(),
    }))

    let removed!: Awaited<ReturnType<typeof hook.current.remove.mutateAsync>>
    await act(async () => { removed = await hook.current.remove.mutateAsync(['habit-1', 'habit-2']) })
    expect(removed).toMatchObject({ offlineFailureIds: ['habit-1', 'habit-2'], ambiguousIds: [], queuedDeletes: [] })
    expect(listIds()).toEqual(['habit-1', 'habit-2'])
    expect(countOf()).toBe(2)
    expect(getAll()).toEqual([])

    let logged!: Awaited<ReturnType<typeof hook.current.log.mutateAsync>>
    await act(async () => { logged = await hook.current.log.mutateAsync(pairItems) })
    expect(logged).toMatchObject({ offlineFailureIds: [], ambiguousIds: [], queuedIds: ['habit-1', 'habit-2'] })
    expect(noneCompleted()).toBe(true)
    expect(getAll().map((mutation) => mutation.type)).toEqual(['bulkLogHabits'])
    expect(useReviewReminderStore.getState()).toMatchObject({ completionCount: 0, activeDays: [] })

    let skipped!: Awaited<ReturnType<typeof hook.current.skip.mutateAsync>>
    await act(async () => { skipped = await hook.current.skip.mutateAsync(pairItems) })
    expect(skipped).toMatchObject({ offlineFailureIds: [], ambiguousIds: [], queuedIds: ['habit-1', 'habit-2'] })
    expect(noneCompleted()).toBe(true)
    expect(listIds()).toEqual(['habit-1', 'habit-2'])
    expect(getAll().map((mutation) => mutation.type)).toEqual(['bulkSkipHabits'])
    expect(useReviewReminderStore.getState()).toMatchObject({ completionCount: 0, activeDays: [] })
    expect(useAppToastStore.getState().currentToast).toBeNull()
    expect(harness.requests).toEqual([])
  })

  it('keeps every post-send bulk failure ambiguous and refreshes the list', async () => {
    seedHabitList([
      makeHabit({ id: 'habit-1', isCompleted: false, hasSubHabits: true }),
      makeHabit({ id: 'habit-2', isCompleted: false, hasSubHabits: true }),
    ], 2)
    harness.setRoute(bulkRoute, () => Promise.reject(new TypeError('Network request failed')))
    harness.setRoute(`POST ${API.habits.bulkLog}`, () => Response.json({ error: 'Bulk log failed' }, { status: 500 }))
    harness.setRoute(`POST ${API.habits.bulkSkip}`, () => Response.json({ error: 'Bulk skip failed' }, { status: 500 }))
    const hook = await harness.renderHook(() => ({
      remove: useBulkDeleteHabits(), log: useBulkLogHabits(), skip: useBulkSkipHabits(),
    }))

    let removed!: Awaited<ReturnType<typeof hook.current.remove.mutateAsync>>
    await act(async () => { removed = await hook.current.remove.mutateAsync(['habit-1', 'habit-2']) })
    expect(removed).toEqual({ results: [], ambiguousIds: ['habit-1', 'habit-2'], offlineFailureIds: [], queuedDeletes: [] })
    expect(listIds()).toEqual([])
    expect(getAll()).toEqual([])
    expect(harness.queryClient.getQueryState(habitKeys.list({}))?.isInvalidated).toBe(true)

    seedPair()
    let logged!: Awaited<ReturnType<typeof hook.current.log.mutateAsync>>
    await act(async () => { logged = await hook.current.log.mutateAsync(pairItems) })
    expect(logged).toMatchObject({
      results: [], streakResponses: [], ambiguousIds: ['habit-1', 'habit-2'], offlineFailureIds: [],
      hasConfirmedSuccess: false, queuedIds: [], retryChunks: [{ idempotencyKey: expect.any(String) }],
    })
    expect(noneCompleted()).toBe(true)
    expect(useReviewReminderStore.getState().completionCount).toBe(0)

    seedPair()
    let skipped!: Awaited<ReturnType<typeof hook.current.skip.mutateAsync>>
    await act(async () => { skipped = await hook.current.skip.mutateAsync(pairItems) })
    expect(skipped).toMatchObject({
      results: [], ambiguousIds: ['habit-1', 'habit-2'], offlineFailureIds: [], queuedIds: [],
      retryChunks: [{ items: pairItems, idempotencyKey: expect.any(String) }],
    })
    expect(noneCompleted()).toBe(true)
    expect(listIds()).toEqual(['habit-1', 'habit-2'])
    expect(getAll()).toEqual([])
    expect(sentTo(`POST ${API.habits.bulkLog}`)).toHaveLength(1)
    expect(sentTo(`POST ${API.habits.bulkSkip}`)).toHaveLength(1)
    expect(harness.queryClient.getQueryState(habitKeys.list({}))?.isInvalidated).toBe(true)
  })
})
