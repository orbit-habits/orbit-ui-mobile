import { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { createMockHabitScheduleChild, createMockProfile } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { goalKeys, habitKeys, profileKeys, tagKeys } from '@orbit/shared/query'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import { createGate, installHabitHookHarness, makeHabit, makeHabitPage, makeLogResponse, setOnline } from '@/__tests__/support/habit-hook-harness'
import { useCreateHabit } from '@/hooks/use-create-habit'
import { useHabits } from '@/hooks/use-habit-queries'
import { useLogHabit, useSkipHabit } from '@/hooks/use-habit-logging'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { flushQueuedMutations } from '@/lib/offline-mutations'
import { getAll } from '@/lib/offline-queue'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useReviewReminderStore } from '@/stores/review-reminder-store'
import { useUIStore } from '@/stores/ui-store'

const harness = installHabitHookHarness()

const listOf = (key: readonly unknown[]) => harness.queryClient.getQueryData<HabitScheduleItem[]>(key) ?? []
const toasts = () => {
  const { currentToast, queue } = useAppToastStore.getState()
  return [currentToast, ...queue].filter((item) => item !== null)
}

function seedHabitList(habits: HabitScheduleItem[], count = habits.length) {
  harness.queryClient.setQueryData(habitKeys.list({}), habits)
  harness.queryClient.setQueryData(habitKeys.count(), count)
  harness.queryClient.setQueryData(tagKeys.lists(), [])
  harness.queryClient.setQueryData(goalKeys.lists(), [])
}

describe('mobile habit hooks log tracking, log errors and offline creates', () => {
  it('does not count a retained acknowledgement and counts a later confirmed log', async () => {
    seedHabitList([makeHabit({ id: 'habit-1', isCompleted: false })], 1)
    harness.setRoute(`POST ${API.habits.log('habit-1')}`, () => Response.json(makeLogResponse('log-2')))
    const hook = await harness.renderHook(() => useLogHabit())
    const variables = { habitId: 'habit-1', date: '2026-08-28', intent: 'log' as const }

    setOnline(false)
    await act(async () => { await hook.current.mutateAsync(variables) })
    let retained!: Awaited<ReturnType<typeof hook.current.mutateAsync>>
    await act(async () => { retained = await hook.current.mutateAsync(variables) })
    expect(retained).toMatchObject({ queued: true, retained: true })
    expect(getAll()).toHaveLength(1)
    expect(useReviewReminderStore.getState()).toMatchObject({ completionCount: 1, activeDays: ['2026-08-28'] })

    setOnline(true)
    await act(async () => { await flushQueuedMutations() })
    expect(getAll()).toEqual([])
    await act(async () => { await hook.current.mutateAsync(variables) })

    expect(harness.requests.filter((request) => request.path === API.habits.log('habit-1'))).toHaveLength(2)
    expect(useReviewReminderStore.getState()).toMatchObject({ completionCount: 2, activeDays: ['2026-08-28'] })
  })

  it('does not track a completed habit when its unlog is durably queued', async () => {
    seedHabitList([makeHabit({ id: 'habit-1', isCompleted: true })], 1)
    setOnline(false)
    const hook = await harness.renderHook(() => useLogHabit())

    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1', intent: 'unlog' }) })

    expect(getAll()).toEqual([expect.objectContaining({ type: 'logHabit', targetEntityId: 'habit-1' })])
    expect(useReviewReminderStore.getState()).toMatchObject({ completionCount: 0, activeDays: [] })
  })

  it('tracks a confirmed online log exactly once', async () => {
    seedHabitList([makeHabit({ id: 'habit-1', isCompleted: false })], 1)
    const logGate = createGate()
    harness.setRoute(`POST ${API.habits.log('habit-1')}`, () => logGate.promise.then(() => Response.json(makeLogResponse('log-1'))))
    const hook = await harness.renderHook(() => useLogHabit())

    let pendingLog!: Promise<unknown>
    await act(() => { pendingLog = hook.current.mutateAsync({ habitId: 'habit-1', date: '2026-08-29', intent: 'log' }) })
    await vi.waitFor(() => expect(harness.requests.some((request) => request.path === API.habits.log('habit-1'))).toBe(true))
    expect(useReviewReminderStore.getState().completionCount).toBe(0)

    await act(async () => { logGate.release(); await pendingLog })

    expect(useReviewReminderStore.getState()).toMatchObject({ completionCount: 1, activeDays: ['2026-08-29'] })
  })

  it('does not track a confirmed online unlog', async () => {
    seedHabitList([makeHabit({ id: 'habit-1', isCompleted: true })], 1)
    harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
    harness.setRoute(`POST ${API.habits.log('habit-1')}`, () => Response.json(makeLogResponse('log-1', { currentStreak: 0 })))
    const hook = await harness.renderHook(() => useLogHabit())

    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1', date: '2026-08-29', intent: 'unlog' }) })

    expect(useReviewReminderStore.getState()).toMatchObject({ completionCount: 0, activeDays: [] })
    expect(harness.queryClient.getQueryState(profileKeys.detail())?.isInvalidated).toBe(true)
  })

  it('optimistically completes before query cancellation resolves', async () => {
    const pending = makeHabit({ id: 'habit-1', isCompleted: false })
    seedHabitList([pending], 1)
    const listGate = createGate()
    const logGate = createGate()
    harness.setRoute(`GET ${API.habits.list}`, () => listGate.promise.then(() => Response.json(makeHabitPage([pending]))))
    harness.setRoute(`POST ${API.habits.log('habit-1')}`, () => logGate.promise.then(() => Response.json(makeLogResponse('log-1'))))
    const hook = await harness.renderHook(() => ({ habits: useHabits({}), log: useLogHabit() }))
    await act(() => { void harness.queryClient.refetchQueries({ queryKey: habitKeys.list({}) }) })
    await vi.waitFor(() => expect(harness.queryClient.isFetching({ queryKey: habitKeys.lists() })).toBeGreaterThan(0))

    let pendingLog!: Promise<unknown>
    await act(() => { pendingLog = hook.current.log.mutateAsync({ habitId: 'habit-1', intent: 'log' }) })
    await vi.waitFor(() => expect(listOf(habitKeys.list({}))[0]?.isCompleted).toBe(true))
    await act(async () => { listGate.release(); await Promise.resolve() })
    expect(listOf(habitKeys.list({}))[0]?.isCompleted).toBe(true)

    await act(async () => { logGate.release(); await pendingLog })
  })

  it('rolls back a rejected habit log and shows the mapped error once', async () => {
    seedHabitList([makeHabit({ id: 'habit-1', isCompleted: false })])
    const logGate = createGate()
    harness.setRoute(`POST ${API.habits.log('habit-1')}`, () => logGate.promise.then(() =>
      Response.json({ error: 'Not scheduled on date', errorCode: 'NOT_SCHEDULED_ON_DATE' }, { status: 400 })))
    const hook = await harness.renderHook(() => useLogHabit())

    let pendingLog!: Promise<unknown>
    await act(() => { pendingLog = hook.current.mutateAsync({ habitId: 'habit-1', intent: 'log' }) })
    await vi.waitFor(() => expect(listOf(habitKeys.list({}))[0]?.isCompleted).toBe(true))
    await act(async () => { logGate.release(); await expect(pendingLog).rejects.toThrow() })

    expect(listOf(habitKeys.list({}))[0]?.isCompleted).toBe(false)
    expect(toasts()).toEqual([expect.objectContaining({
      presentation: 'error',
      toast: expect.objectContaining({ message: 'errors.api.habitNotScheduled', actionLabel: 'common.dismiss' }),
    })])
  })

  it('shows the generic mapped error once for a network failure', async () => {
    harness.setRoute(`POST ${API.habits.log('habit-1')}`, () => Promise.reject(new Error('Network failed')))
    const hook = await harness.renderHook(() => useLogHabit())

    await act(async () => { await expect(hook.current.mutateAsync({ habitId: 'habit-1', intent: 'log' })).rejects.toThrow('Network failed') })

    expect(getAll()).toEqual([])
    expect(toasts()).toEqual([expect.objectContaining({
      presentation: 'error',
      toast: expect.objectContaining({ message: 'habits.detail.logError', actionLabel: 'common.dismiss' }),
    })])
  })

  it('shows no error toast after a successful habit log', async () => {
    seedHabitList([makeHabit({ id: 'habit-1', isCompleted: false })])
    harness.setRoute(`POST ${API.habits.log('habit-1')}`, () => Response.json(makeLogResponse('log-1')))
    const hook = await harness.renderHook(() => useLogHabit())

    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1', intent: 'log' }) })

    expect(toasts().filter((item) => item.presentation === 'error')).toEqual([])
  })

  it('optimistically postpones one-time child skips instead of completing them', async () => {
    vi.setSystemTime(new Date('2025-01-15T09:00:00Z'))
    harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
    seedHabitList([makeHabit({
      id: 'parent-1',
      hasSubHabits: true,
      children: [createMockHabitScheduleChild({
        id: 'child-1', frequencyUnit: null, frequencyQuantity: null, dueDate: '2025-01-15', scheduledDates: ['2025-01-15'],
        instances: [{ date: '2025-01-15', status: 'Pending', logId: null }],
      })],
    })], 1)
    const skipGate = createGate()
    harness.setRoute(`POST ${API.habits.skip('child-1')}`, () => skipGate.promise.then(() => new Response(null, { status: 204 })))
    const hook = await harness.renderHook(() => useSkipHabit())

    let pendingSkip!: Promise<unknown>
    await act(() => { pendingSkip = hook.current.mutateAsync({ habitId: 'child-1' }) })
    await vi.waitFor(() => expect(listOf(habitKeys.list({}))[0]?.children[0]).toMatchObject({
      isCompleted: false,
      dueDate: '2025-01-16',
      scheduledDates: ['2025-01-16'],
      isOverdue: false,
      instances: [{ date: '2025-01-16', status: 'Pending', logId: null }],
    }))

    await act(async () => { skipGate.release(); await pendingSkip })
  })

  it('queues an optimistic habit create offline and leaves count server-owned', async () => {
    const todayKey = habitKeys.list({ dateFrom: '2025-01-01', dateTo: '2025-01-01' })
    seedHabitList([makeHabit()], 2)
    harness.queryClient.setQueryData(todayKey, [makeHabit({ id: 'habit-today-1', dueDate: '2025-01-01', scheduledDates: ['2025-01-01'] })])
    setOnline(false)
    const hook = await harness.renderHook(() => useCreateHabit())

    let result!: { id: string }
    await act(async () => { result = await hook.current.mutateAsync({ title: 'Workout', frequencyUnit: 'Day', dueDate: '2025-01-01' }) })

    const tempId = result.id
    expect(tempId).toMatch(/^offline-habit-/)
    expect(listOf(habitKeys.list({})).map((habit) => habit.id)).toEqual(['habit-1', tempId])
    expect(listOf(todayKey).map((habit) => habit.id)).toEqual(['habit-today-1', tempId])
    expect(listOf(habitKeys.list({})).find((habit) => habit.id === tempId)).toMatchObject({
      dueDate: '2025-01-01',
      scheduledDates: ['2025-01-01'],
      instances: [{ date: '2025-01-01', status: 'Pending', logId: null }],
    })
    expect(harness.queryClient.getQueryData(habitKeys.count())).toBe(2)
    expect(harness.queryClient.getQueryState(habitKeys.count())?.isInvalidated).toBe(false)
    expect(harness.queryClient.getQueryState(habitKeys.list({}))?.isInvalidated).toBe(false)
    expect(harness.queryClient.getQueryState(todayKey)?.isInvalidated).toBe(false)
    expect(useUIStore.getState().lastCreatedHabitId).toBe(tempId)
    expect(getAll()).toEqual([expect.objectContaining({ type: 'createHabit', clientEntityId: tempId })])
    expect(harness.requests).toEqual([])
  })

  it('keeps the onboarding timezone dependency out of the habit request payload', async () => {
    setOnline(false)
    const hook = await harness.renderHook(() => useCreateHabit())

    await act(async () => { await hook.current.mutateAsync({ title: 'Walk', __offlineDependsOn: ['offline-account-timezone:timezone-1'] }) })

    expect(getAll()).toEqual([expect.objectContaining({
      dependsOn: ['offline-account-timezone:timezone-1'],
      payload: { title: 'Walk' },
    })])
  })

  it('rejects an overlong create description before queuing or sending', async () => {
    const hook = await harness.renderHook(() => useCreateHabit())

    await act(async () => {
      await expect(hook.current.mutateAsync({ title: 'Test', description: 'x'.repeat(10001) }))
        .rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' })
    })

    expect(getAll()).toEqual([])
    expect(harness.requests).toEqual([])
  })

  it('preserves intervalWeeks in queued create and update requests', async () => {
    setOnline(false)
    const hook = await harness.renderHook(() => ({ create: useCreateHabit(), update: useUpdateHabit() }))

    await act(async () => { await hook.current.create.mutateAsync({ title: 'Test', intervalWeeks: 2 }) })
    await act(async () => { await hook.current.update.mutateAsync({ habitId: 'habit-1', data: { title: 'Test', isBadHabit: false, intervalWeeks: 2 } }) })

    expect(getAll()).toEqual([
      expect.objectContaining({ type: 'createHabit', payload: expect.objectContaining({ intervalWeeks: 2 }) }),
      expect.objectContaining({ type: 'updateHabit', payload: expect.objectContaining({ intervalWeeks: 2 }) }),
    ])
    expect(harness.requests).toEqual([])
  })
})
