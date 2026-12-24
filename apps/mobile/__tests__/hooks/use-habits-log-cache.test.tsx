import { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { goalKeys, habitKeys, tagKeys } from '@orbit/shared/query'
import type { HabitLog } from '@orbit/shared/types/calendar'
import type { CalendarMonthResponse, HabitScheduleItem } from '@orbit/shared/types/habit'
import { buildCalendarDayMap, buildHabitHistoryMonth, formatAPIDate, isHabitCompletedOnDate } from '@orbit/shared/utils'
import { createGate, installHabitHookHarness, makeHabit, makeLogResponse, setOnline } from '@/__tests__/support/habit-hook-harness'
import { useBulkLogHabits } from '@/hooks/use-bulk-log-habits'
import { useCalendarData } from '@/hooks/use-calendar-data'
import { useLogHabit } from '@/hooks/use-habit-logging'
import { getAll } from '@/lib/offline-queue'
import { useReviewReminderStore } from '@/stores/review-reminder-store'
import { useUIStore } from '@/stores/ui-store'

const harness = installHabitHookHarness()

function getCalendarStatus(
  key: ReturnType<typeof habitKeys.calendar>,
  date: string,
  habitId = 'habit-1',
) {
  const calendar = harness.queryClient.getQueryData<CalendarMonthResponse>(key)
  if (!calendar) return undefined
  return buildCalendarDayMap(calendar, { from: '2025-01-01', to: '2025-01-31' }, new Date('2025-01-16T09:00:00Z'))
    .get(date)?.find((entry) => entry.habitId === habitId)?.status
}

describe('mobile habit hooks flexible log, dated log cache and completion tracking', () => {
  it('celebrates after the first flexible log before the weekly target is met', async () => {
    const today = formatAPIDate(new Date())
    const key = habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true })
    harness.queryClient.setQueryData(key, [
      makeHabit({ id: 'flexible', dueDate: today, isFlexible: true, flexibleTarget: 2, flexibleCompleted: 0 }),
    ])
    harness.setRoute(`POST ${API.habits.log('flexible')}`, () => Response.json(makeLogResponse('log-1')))
    const hook = await harness.renderHook(() => useLogHabit())

    expect(useUIStore.getState().activeCelebration).toBeNull()
    await act(async () => { await hook.current.mutateAsync({ habitId: 'flexible', intent: 'log' }) })

    expect(useUIStore.getState().activeCelebration?.kind).toBe('all-done')
    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 1 })
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
  })

  it.each([
    ['log', false],
    ['unlog', true],
  ] as const)('keeps mounted dated detail state optimistic after a queued %s', async (intent, initiallyLogged) => {
    const date = '2025-01-15'
    const initialLog: HabitLog = { id: 'server-log-1', date, value: 1, createdAtUtc: '2025-01-15T09:30:00Z' }
    const datedHabit = makeHabit({
      dueDate: date,
      isCompleted: initiallyLogged,
      isLoggedInRange: initiallyLogged,
      instances: [{ date, status: initiallyLogged ? 'Completed' : 'Pending', logId: initiallyLogged ? initialLog.id : null }],
    })
    const undatedHabit = makeHabit({ ...datedHabit })
    const otherDateHabit = makeHabit({ ...datedHabit })
    const undatedKey = habitKeys.list({})
    const selectedDateKey = habitKeys.list({ dateFrom: date, dateTo: date })
    const otherDateKey = habitKeys.list({ dateFrom: '2025-01-16', dateTo: '2025-01-16' })
    const logsKey = habitKeys.logs('habit-1')
    const calendarKey = habitKeys.calendar('2025-01-01', '2025-01-31')
    harness.queryClient.setQueryData(undatedKey, [undatedHabit])
    harness.queryClient.setQueryData(selectedDateKey, [datedHabit])
    harness.queryClient.setQueryData(otherDateKey, [otherDateHabit])
    harness.queryClient.setQueryData(logsKey, initiallyLogged ? [initialLog] : [])
    harness.queryClient.setQueryData(calendarKey, {
      habits: [datedHabit],
      logs: { 'habit-1': initiallyLogged ? [initialLog] : [] },
    } satisfies CalendarMonthResponse)
    harness.queryClient.setQueryData(habitKeys.count(), 1)
    harness.queryClient.setQueryData(tagKeys.lists(), [])
    harness.queryClient.setQueryData(goalKeys.lists(), [])

    const hook = await harness.renderHook(() => ({
      calendar: useCalendarData(new Date(2025, 0, 15)),
      log: useLogHabit(),
    }))
    setOnline(false)

    let response!: Awaited<ReturnType<typeof hook.current.log.mutateAsync>>
    await act(async () => { response = await hook.current.log.mutateAsync({ habitId: 'habit-1', date, intent }) })

    expect(response).toEqual({ queued: true, queuedMutationId: expect.stringMatching(/^offline-mutation-/) })
    expect(getAll()).toEqual([expect.objectContaining({ id: (response as { queuedMutationId: string }).queuedMutationId, type: 'logHabit' })])

    const logs = harness.queryClient.getQueryData<HabitLog[]>(logsKey) ?? []
    const completed = intent === 'log'
    expect(isHabitCompletedOnDate(datedHabit, logs, date, 1)).toBe(completed)
    expect(
      buildHabitHistoryMonth(datedHabit, logs, new Date(2025, 0, 15), new Date(2025, 0, 31), 0)
        .find((day) => day.dateStr === date),
    ).toMatchObject({
      outcome: completed ? 'full' : 'none',
      loggedAt: completed ? expect.any(String) : null,
    })

    const selectedDateList = harness.queryClient.getQueryData<HabitScheduleItem[]>(selectedDateKey) ?? []
    expect(selectedDateList[0]).toMatchObject({
      isCompleted: completed,
      isLoggedInRange: completed,
      instances: [{
        date,
        status: completed ? 'Completed' : 'Pending',
        logId: completed ? `optimistic-log:habit-1:${date}` : null,
      }],
    })
    expect(harness.queryClient.getQueryData(undatedKey)).toEqual([undatedHabit])
    expect(harness.queryClient.getQueryData(otherDateKey)).toEqual([otherDateHabit])
    expect(harness.queryClient.getQueryState(calendarKey)).toMatchObject({ isInvalidated: true, status: 'success', fetchFailureCount: 0 })
    for (const untouchedKey of [undatedKey, selectedDateKey, otherDateKey, logsKey, habitKeys.count(), tagKeys.lists(), goalKeys.lists()]) {
      expect(harness.queryClient.getQueryState(untouchedKey)?.isInvalidated).toBe(false)
    }
  })

  it('restores every cache patched by a failed dated log mutation', async () => {
    const date = '2025-01-15'
    const initialLog: HabitLog = { id: 'server-log-1', date, value: 1, createdAtUtc: '2025-01-15T09:30:00Z' }
    const completedHabit = makeHabit({
      dueDate: date,
      isCompleted: true,
      isLoggedInRange: true,
      instances: [{ date, status: 'Completed', logId: initialLog.id }],
    })
    const undatedKey = habitKeys.list({})
    const dayKey = habitKeys.list({ dateFrom: date, dateTo: date })
    const monthKey = habitKeys.list({ dateFrom: '2025-01-01', dateTo: '2025-01-31' })
    const logsKey = habitKeys.logs('habit-1')
    const calendarKey = habitKeys.calendar('2025-01-01', '2025-01-31')
    harness.queryClient.setQueryData(undatedKey, [completedHabit])
    harness.queryClient.setQueryData(dayKey, [completedHabit])
    harness.queryClient.setQueryData(monthKey, [completedHabit])
    harness.queryClient.setQueryData(logsKey, [initialLog])
    harness.queryClient.setQueryData(calendarKey, {
      habits: [completedHabit],
      logs: { 'habit-1': [initialLog] },
    } satisfies CalendarMonthResponse)

    const logGate = createGate()
    harness.setRoute(`POST ${API.habits.log('habit-1')}`, () =>
      logGate.promise.then(() => Response.json({ error: 'Request failed' }, { status: 500 })),
    )
    const hook = await harness.renderHook(() => useLogHabit())

    let pendingLog!: Promise<unknown>
    await act(() => { pendingLog = hook.current.mutateAsync({ habitId: 'habit-1', date, intent: 'unlog' }) })
    await vi.waitFor(() => expect(harness.queryClient.getQueryData(logsKey)).toEqual([]))
    expect(harness.queryClient.getQueryData(dayKey)).toEqual([expect.objectContaining({ isCompleted: false, isLoggedInRange: false })])
    expect(harness.queryClient.getQueryData(monthKey)).toEqual([expect.objectContaining({ isCompleted: false, isLoggedInRange: false })])
    expect(getCalendarStatus(calendarKey, date)).toBe('missed')

    await act(async () => { logGate.release(); await expect(pendingLog).rejects.toThrow() })

    expect(harness.queryClient.getQueryData(undatedKey)).toEqual([completedHabit])
    expect(harness.queryClient.getQueryData(dayKey)).toEqual([completedHabit])
    expect(harness.queryClient.getQueryData(monthKey)).toEqual([completedHabit])
    expect(harness.queryClient.getQueryData(logsKey)).toEqual([initialLog])
    expect(getCalendarStatus(calendarKey, date)).toBe('completed')
  })

  it('applies one dated log intent to every overlapping calendar cache', async () => {
    const date = '2025-01-15'
    const dayKey = habitKeys.calendar(date, date)
    const monthKey = habitKeys.calendar('2025-01-01', '2025-01-31')
    const habit = makeHabit({ dueDate: date })
    const activeLog: HabitLog = { id: 'server-log-1', date, value: 1, createdAtUtc: '2025-01-15T09:30:00Z' }
    harness.queryClient.setQueryData(dayKey, { habits: [habit], logs: { 'habit-1': [] } } satisfies CalendarMonthResponse)
    harness.queryClient.setQueryData(monthKey, { habits: [habit], logs: { 'habit-1': [activeLog] } } satisfies CalendarMonthResponse)
    harness.queryClient.setQueryData(habitKeys.logs('habit-1'), [activeLog])

    const logGate = createGate()
    harness.setRoute(`POST ${API.habits.log('habit-1')}`, () =>
      logGate.promise.then(() => Response.json(makeLogResponse('server-log-1'))),
    )
    const hook = await harness.renderHook(() => useLogHabit())

    let pendingLog!: Promise<unknown>
    await act(() => { pendingLog = hook.current.mutateAsync({ habitId: 'habit-1', date, intent: 'log' }) })
    await vi.waitFor(() => expect(getCalendarStatus(dayKey, date)).toBe('completed'))
    expect(getCalendarStatus(monthKey, date)).toBe('completed')
    expect(harness.queryClient.getQueryData(habitKeys.logs('habit-1'))).toEqual([activeLog])

    await act(async () => { logGate.release(); await pendingLog })
  })

  it('keeps queued mutation B optimistic when mutation A fails later', async () => {
    const date = '2025-01-15'
    const calendarKey = habitKeys.calendar(date, date)
    const listKey = habitKeys.list({ dateFrom: date, dateTo: date })
    const habitA = makeHabit({ id: 'habit-1', dueDate: date, instances: [{ date, status: 'Pending', logId: null }] })
    const habitB = makeHabit({ id: 'habit-2', dueDate: date, instances: [{ date, status: 'Pending', logId: null }] })
    harness.queryClient.setQueryData(listKey, [habitA, habitB])
    harness.queryClient.setQueryData(calendarKey, {
      habits: [habitA, habitB],
      logs: { 'habit-1': [], 'habit-2': [] },
    } satisfies CalendarMonthResponse)
    harness.queryClient.setQueryData(habitKeys.logs('habit-1'), [])
    harness.queryClient.setQueryData(habitKeys.logs('habit-2'), [])

    const gateA = createGate()
    harness.setRoute(`POST ${API.habits.log('habit-1')}`, () =>
      gateA.promise.then(() => Response.json({ error: 'Mutation A failed' }, { status: 500 })),
    )
    const hook = await harness.renderHook(() => ({ logA: useLogHabit(), logB: useLogHabit() }))

    let pendingA!: Promise<unknown>
    await act(() => { pendingA = hook.current.logA.mutateAsync({ habitId: 'habit-1', date, intent: 'log' }) })
    await vi.waitFor(() => expect(harness.requests.some((request) => request.path === API.habits.log('habit-1'))).toBe(true))

    setOnline(false)
    let queuedMutationB!: Awaited<ReturnType<typeof hook.current.logB.mutateAsync>>
    await act(async () => { queuedMutationB = await hook.current.logB.mutateAsync({ habitId: 'habit-2', date, intent: 'log' }) })
    expect(getCalendarStatus(calendarKey, date, 'habit-1')).toBe('completed')
    expect(getCalendarStatus(calendarKey, date, 'habit-2')).toBe('completed')
    expect(queuedMutationB).toEqual({ queued: true, queuedMutationId: expect.stringMatching(/^offline-mutation-/) })

    await act(async () => { gateA.release(); await expect(pendingA).rejects.toThrow() })

    expect(getCalendarStatus(calendarKey, date, 'habit-1')).toBe('missed')
    expect(getCalendarStatus(calendarKey, date, 'habit-2')).toBe('completed')
    expect(harness.queryClient.getQueryData(listKey)).toEqual([
      expect.objectContaining({ id: 'habit-1', isCompleted: false }),
      expect.objectContaining({ id: 'habit-2', isCompleted: true }),
    ])
  })

  it('tracks every confirmed bulk completion and no requested item before confirmation', async () => {
    harness.queryClient.setQueryData(habitKeys.list({}), [
      makeHabit({ id: 'habit-1', isCompleted: false }),
      makeHabit({ id: 'habit-2', isCompleted: false }),
    ])
    harness.queryClient.setQueryData(habitKeys.count(), 2)
    const bulkGate = createGate()
    harness.setRoute(`POST ${API.habits.bulkLog}`, () =>
      bulkGate.promise.then(() => Response.json({
        results: [
          { index: 0, status: 'Success', habitId: 'habit-1', logId: 'log-1', error: null },
          { index: 1, status: 'Success', habitId: 'habit-2', logId: 'log-2', error: null },
        ],
      })),
    )
    const hook = await harness.renderHook(() => useBulkLogHabits())

    let pendingBulk!: Promise<unknown>
    await act(() => { pendingBulk = hook.current.mutateAsync([{ habitId: 'habit-1' }, { habitId: 'habit-2' }]) })
    await vi.waitFor(() => expect(harness.requests.some((request) => request.path === API.habits.bulkLog)).toBe(true))
    expect(useReviewReminderStore.getState()).toMatchObject({ completionCount: 0, activeDays: [] })

    await act(async () => { bulkGate.release(); await pendingBulk })

    expect(useReviewReminderStore.getState()).toMatchObject({
      completionCount: 2,
      activeDays: ['2026-09-12'],
    })
  })

  it('tracks an incomplete habit when its log is durably queued', async () => {
    harness.queryClient.setQueryData(habitKeys.list({}), [makeHabit({ id: 'habit-1', isCompleted: false })])
    harness.queryClient.setQueryData(habitKeys.logs('habit-1'), [])
    harness.queryClient.setQueryData(habitKeys.count(), 1)
    const logGate = createGate()
    harness.setRoute(`POST ${API.habits.log('habit-1')}`, () =>
      logGate.promise.then(() => Promise.reject(new TypeError('Network request failed'))),
    )
    const hook = await harness.renderHook(() => useLogHabit())

    let pendingLog!: Promise<unknown>
    await act(() => { pendingLog = hook.current.mutateAsync({ habitId: 'habit-1', date: '2026-08-28', intent: 'log' }) })
    await vi.waitFor(() => expect(harness.requests.some((request) => request.path === API.habits.log('habit-1'))).toBe(true))
    expect(harness.queryClient.getQueryData(habitKeys.logs('habit-1'))).toHaveLength(1)
    expect(useReviewReminderStore.getState().completionCount).toBe(0)

    await act(async () => { logGate.release(); await pendingLog })

    expect(getAll()).toEqual([expect.objectContaining({ type: 'logHabit', payload: { date: '2026-08-28' } })])
    expect(useReviewReminderStore.getState()).toMatchObject({
      completionCount: 1,
      activeDays: ['2026-08-28'],
    })
  })
})
