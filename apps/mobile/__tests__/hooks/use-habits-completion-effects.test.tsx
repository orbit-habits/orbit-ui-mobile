import { act } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockGamificationProfile, createMockHabitScheduleChild, createMockProfile } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import { gamificationKeys, goalKeys, habitKeys, profileKeys, tagKeys } from '@orbit/shared/query'
import type { GamificationProfile } from '@orbit/shared/types/gamification'
import type { Profile } from '@orbit/shared/types/profile'
import type { CalendarMonthResponse, HabitScheduleItem, LogHabitResponse } from '@orbit/shared/types/habit'
import { buildCalendarDayMap, formatAPIDate, hasHabitScheduleOnDate } from '@orbit/shared/utils'
import { createGate, installHabitHookHarness, makeHabit, makeLogResponse, setOnline } from '@/__tests__/support/habit-hook-harness'
import { useCalendarData } from '@/hooks/use-calendar-data'
import { useLogHabit, useSkipHabit } from '@/hooks/use-habits'
import { applyPostHogGate, posthog } from '@/lib/posthog'
import { getAll } from '@/lib/offline-queue'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useUIStore } from '@/stores/ui-store'

vi.hoisted(() => { process.env.EXPO_PUBLIC_POSTHOG_KEY = 'phc_test' })
await applyPostHogGate(true)

const harness = installHabitHookHarness()

beforeEach(() => { vi.mocked(posthog!.capture).mockClear() })

const listOf = (key: readonly unknown[] = habitKeys.list({})) => harness.queryClient.getQueryData<HabitScheduleItem[]>(key) ?? []
const profileData = () => harness.queryClient.getQueryData<Profile>(profileKeys.detail())
const totalXp = () => harness.queryClient.getQueryData<GamificationProfile>(gamificationKeys.profile())?.totalXp
const isInvalidated = (key: readonly unknown[]) => harness.queryClient.getQueryState(key)?.isInvalidated

function seedHabitList(habits: HabitScheduleItem[], count = habits.length) {
  harness.queryClient.setQueryData(habitKeys.list({}), habits)
  harness.queryClient.setQueryData(habitKeys.count(), count)
  harness.queryClient.setQueryData(tagKeys.lists(), [])
  harness.queryClient.setQueryData(goalKeys.lists(), [])
}

function seedProgress() {
  harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC', currentStreak: 1 }))
  harness.queryClient.setQueryData(gamificationKeys.profile(), createMockGamificationProfile({ totalXp: 100 }))
}

function seedCalendar(date: string) {
  const key = habitKeys.calendar(date, date)
  harness.queryClient.setQueryData(key, {
    habits: [makeHabit({ dueDate: date, scheduledDates: [date] })],
    logs: { 'habit-1': [] },
  } satisfies CalendarMonthResponse)
  return key
}

function getCalendarStatus(key: ReturnType<typeof habitKeys.calendar>, date: string, habitId = 'habit-1') {
  const calendar = harness.queryClient.getQueryData<CalendarMonthResponse>(key)
  if (!calendar) return undefined
  return buildCalendarDayMap(calendar, { from: '2025-01-01', to: '2025-01-31' }, new Date('2025-01-16T09:00:00Z'))
    .get(date)?.find((entry) => entry.habitId === habitId)?.status
}

const rejectNotScheduled = () => Response.json({ error: 'Not scheduled on date', errorCode: 'NOT_SCHEDULED_ON_DATE' }, { status: 400 })

async function logOnline(habitId: string, response: LogHabitResponse) {
  harness.setRoute(`POST ${API.habits.log(habitId)}`, () => Response.json(response))
  const hook = await harness.renderHook(() => useLogHabit())
  await act(async () => { await hook.current.mutateAsync({ habitId, intent: 'log' }) })
}

describe('mobile habit hooks XP, celebration gating, dated calendar row and recurring skip', () => {
  it('refreshes mounted detail data after an explicit-date completion', async () => {
    seedHabitList([makeHabit({ id: 'habit-1' })], 1)
    const summaryKey = habitKeys.summary('2025-01-01', '2025-01-31')
    harness.queryClient.setQueryData(habitKeys.logs('habit-1'), [])
    harness.queryClient.setQueryData(habitKeys.metrics('habit-1'), {})
    harness.queryClient.setQueryData(summaryKey, {})
    seedProgress()
    harness.setRoute(`POST ${API.habits.log('habit-1')}`, () => Response.json(makeLogResponse('log-1')))
    const hook = await harness.renderHook(() => useLogHabit())

    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1', intent: 'log', date: '2025-01-15' }) })

    for (const key of [habitKeys.list({}), habitKeys.logs('habit-1'), habitKeys.metrics('habit-1'), summaryKey, gamificationKeys.profile(), profileKeys.detail()]) {
      expect(isInvalidated(key), JSON.stringify(key)).toBe(true)
    }
    expect(isInvalidated(goalKeys.lists())).toBe(false)
  })

  it('does not celebrate a bad sub-habit completion, and the server sends it no XP', async () => {
    seedHabitList([makeHabit({ id: 'parent-1', hasSubHabits: true, children: [createMockHabitScheduleChild({ id: 'bad-child', isBadHabit: true })] })])
    seedProgress()

    await logOnline('bad-child', makeLogResponse('log-streak', { isFirstCompletionToday: true, currentStreak: 7, xpEarned: 0 }))

    expect(useUIStore.getState().activeCelebration).toBeNull()
    expect(profileData()?.currentStreak).toBe(1)
    expect(totalXp()).toBe(100)
  })

  it('banks server XP and refreshes the profile when the cached habit type is stale', async () => {
    seedHabitList([makeHabit({ id: 'edited-habit', isBadHabit: true })])
    seedProgress()

    await logOnline('edited-habit', makeLogResponse('log-edited-habit', { isFirstCompletionToday: true, currentStreak: 3, xpEarned: 25 }))

    expect(totalXp()).toBe(125)
    expect(isInvalidated(profileKeys.detail())).toBe(true)
    expect(isInvalidated(gamificationKeys.profile())).toBe(true)
    expect(useUIStore.getState().activeCelebration).toBeNull()
  })

  it('banks XP and refreshes achievements for a habit that is not in the list cache', async () => {
    seedHabitList([makeHabit({ id: 'cached-habit' })])
    seedProgress()

    await logOnline('never-listed', makeLogResponse('log-uncached', {
      isFirstCompletionToday: true, currentStreak: 3, xpEarned: 25, newAchievementIds: ['first-week'],
    }))

    expect(totalXp()).toBe(125)
    expect(isInvalidated(gamificationKeys.profile())).toBe(true)
    expect(useUIStore.getState().activeCelebration).toBeNull()
  })

  it.each([
    { name: 'celebrates a good top-level habit completion', habits: [makeHabit({ id: 'good-habit' })], habitId: 'good-habit', isFirstCompletionToday: true, celebrates: true, xpEarned: 25, expectedXp: 125 },
    { name: 'does not celebrate or bank XP for a bad top-level habit completion', habits: [makeHabit({ id: 'bad-habit', isBadHabit: true })], habitId: 'bad-habit', isFirstCompletionToday: true, celebrates: false, xpEarned: 0, expectedXp: 100 },
    {
      name: 'celebrates a good sub-habit completion',
      habits: [makeHabit({ id: 'parent-1', hasSubHabits: true, children: [createMockHabitScheduleChild({ id: 'good-child' })] })],
      habitId: 'good-child', isFirstCompletionToday: true, celebrates: true, xpEarned: 0, expectedXp: 100,
    },
    {
      name: 'does not celebrate or bank XP for a bad sub-habit completion',
      habits: [makeHabit({ id: 'parent-1', hasSubHabits: true, children: [createMockHabitScheduleChild({ id: 'bad-child', isBadHabit: true })] })],
      habitId: 'bad-child', isFirstCompletionToday: true, celebrates: false, xpEarned: 0, expectedXp: 100,
    },
    { name: 'does not celebrate an unresolvable habit completion', habits: [makeHabit({ id: 'cached-habit' })], habitId: 'missing-habit', isFirstCompletionToday: true, celebrates: false, xpEarned: 25, expectedXp: 125 },
    { name: 'does not celebrate a repeat completion', habits: [makeHabit({ id: 'good-habit' })], habitId: 'good-habit', isFirstCompletionToday: false, celebrates: false, xpEarned: 0, expectedXp: 100 },
  ])('$name', async ({ habits, habitId, isFirstCompletionToday, celebrates, xpEarned, expectedXp }) => {
    seedHabitList(habits)
    seedProgress()

    await logOnline(habitId, makeLogResponse('log-streak', { isFirstCompletionToday, currentStreak: 7, xpEarned }))

    expect(posthog!.capture).toHaveBeenCalledExactlyOnceWith('habit_logged')
    expect(useUIStore.getState().activeCelebration?.payload ?? null).toEqual(celebrates ? { streak: 7 } : null)
    expect(profileData()?.currentStreak).toBe(celebrates ? 7 : 1)
    expect(totalXp()).toBe(expectedXp)
  })

  it('skips all celebrations when a completion is queued offline', async () => {
    seedHabitList([makeHabit({ id: 'habit-1' })], 1)
    setOnline(false)
    const hook = await harness.renderHook(() => useLogHabit())

    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1', intent: 'log' }) })

    expect(getAll()).toEqual([expect.objectContaining({ type: 'logHabit', targetEntityId: 'habit-1' })])
    expect(useUIStore.getState().activeCelebration).toBeNull()
    expect(useUIStore.getState().allDoneCelebration).toBe(false)
    expect(useAppToastStore.getState().currentToast?.toast.message).toBe('todayAstra.offlineLog')
    expect(posthog!.capture).not.toHaveBeenCalled()
  })

  it('says the offline save in the first person only while the guided flows are on', async () => {
    seedHabitList([makeHabit({ id: 'habit-1' }), makeHabit({ id: 'habit-2' })], 2)
    setOnline(false)
    const hook = await harness.renderHook(() => useLogHabit())

    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1', intent: 'log' }) })
    expect(useAppToastStore.getState().currentToast?.toast.message).toBe('todayAstra.offlineLog')

    useAppToastStore.setState(useAppToastStore.getInitialState(), true)
    enableTestFlags('orbit_guided_flows')
    const guidedHook = await harness.renderHook(() => useLogHabit())
    await act(async () => { await guidedHook.current.mutateAsync({ habitId: 'habit-2', intent: 'log' }) })
    expect(useAppToastStore.getState().currentToast?.toast.message).toBe('todayAstra.guided.offlineLog')
  })

  it('updates a dated calendar row immediately and restores it when logging fails', async () => {
    const date = '2025-01-15'
    seedHabitList([makeHabit({ id: 'habit-1' })], 1)
    const calendarKey = seedCalendar(date)
    const logGate = createGate()
    harness.setRoute(`POST ${API.habits.log('habit-1')}`, () => logGate.promise.then(rejectNotScheduled))
    const hook = await harness.renderHook(() => useLogHabit())
    expect(getCalendarStatus(calendarKey, date)).toBe('missed')

    let pendingLog!: Promise<unknown>
    await act(() => { pendingLog = hook.current.mutateAsync({ habitId: 'habit-1', date, intent: 'log' }) })
    await vi.waitFor(() => expect(getCalendarStatus(calendarKey, date)).toBe('completed'))

    await act(async () => { logGate.release(); await expect(pendingLog).rejects.toThrow() })
    expect(getCalendarStatus(calendarKey, date)).toBe('missed')
  })

  it('keeps the dated calendar row patched when the write settles into the offline queue', async () => {
    const date = '2025-01-15'
    seedHabitList([makeHabit({ id: 'habit-1' })], 1)
    const calendarKey = habitKeys.calendar('2025-01-01', '2025-01-31')
    harness.queryClient.setQueryData(calendarKey, {
      habits: [makeHabit({ dueDate: date, scheduledDates: [date] })],
      logs: { 'habit-1': [] },
    } satisfies CalendarMonthResponse)
    const hook = await harness.renderHook(() => ({ calendar: useCalendarData(new Date(2025, 0, 15)), log: useLogHabit() }))
    setOnline(false)

    await act(async () => { await hook.current.log.mutateAsync({ habitId: 'habit-1', date, intent: 'log' }) })

    expect(getAll()).toEqual([expect.objectContaining({ type: 'logHabit' })])
    expect(getCalendarStatus(calendarKey, date)).toBe('completed')
    expect(harness.queryClient.getQueryState(calendarKey)).toMatchObject({ isInvalidated: true, status: 'success', fetchFailureCount: 0 })
  })

  it('rolls back the optimistic completion when logging fails', async () => {
    seedHabitList([makeHabit({ id: 'habit-1', isCompleted: false })], 1)
    const logGate = createGate()
    harness.setRoute(`POST ${API.habits.log('habit-1')}`, () => logGate.promise.then(rejectNotScheduled))
    const hook = await harness.renderHook(() => useLogHabit())

    let pendingLog!: Promise<unknown>
    await act(() => { pendingLog = hook.current.mutateAsync({ habitId: 'habit-1', intent: 'log' }) })
    await vi.waitFor(() => expect(listOf()[0]?.isCompleted).toBe(true))

    await act(async () => { logGate.release(); await expect(pendingLog).rejects.toThrow() })
    expect(listOf()[0]?.isCompleted).toBe(false)
    expect(posthog!.capture).not.toHaveBeenCalled()
  })

  it('optimistically removes a recurring skip from the day and rolls it back on failure', async () => {
    const today = formatAPIDate(new Date())
    seedHabitList([makeHabit({
      id: 'habit-1', frequencyUnit: 'Day', isCompleted: false,
      dueDate: today, scheduledDates: [today],
      instances: [{ date: today, status: 'Pending', logId: null }],
    })], 1)
    const skipGate = createGate()
    harness.setRoute(`POST ${API.habits.skip('habit-1')}`, () => skipGate.promise.then(rejectNotScheduled))
    const hook = await harness.renderHook(() => useSkipHabit())

    let pendingSkip!: Promise<unknown>
    await act(() => { pendingSkip = hook.current.mutateAsync({ habitId: 'habit-1' }) })
    await vi.waitFor(() => expect(listOf()[0]?.scheduledDates).toEqual([]))
    expect(listOf()[0]?.isCompleted).toBe(false)
    expect(listOf()[0]?.instances).toEqual([])
    expect(hasHabitScheduleOnDate(listOf()[0]!, today)).toBe(false)

    await act(async () => { skipGate.release(); await expect(pendingSkip).rejects.toThrow() })
    expect(listOf()[0]?.isCompleted).toBe(false)
    expect(listOf()[0]?.scheduledDates).toEqual([today])
    expect(hasHabitScheduleOnDate(listOf()[0]!, today)).toBe(true)
  })
})
