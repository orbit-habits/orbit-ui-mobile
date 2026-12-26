import { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import { createGate, installHabitHookHarness, makeHabit, makeLogResponse } from '@/__tests__/support/habit-hook-harness'
import { useBulkLogHabits } from '@/hooks/use-bulk-log-habits'
import { useBulkSkipHabits } from '@/hooks/use-bulk-skip-habits'
import { useLogHabit } from '@/hooks/use-habit-logging'
import { useProfile } from '@/hooks/use-profile'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { useUIStore } from '@/stores/ui-store'

const harness = installHabitHookHarness()

const today = '2026-09-12'
const todayKey = habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true })
const profileRoute = `GET ${API.profile.get}`
const requestsTo = (path: string) => harness.requests.filter((request) => request.path === path)
const celebration = () => useUIStore.getState().activeCelebration
const queuedKinds = () => useUIStore.getState().queuedCelebrations.map((item) => item.kind)
const logRoute = (habitId: string) => `POST ${API.habits.log(habitId)}`

const settle = () => act(async () => {
  await new Promise<void>((resolve) => { setTimeout(resolve, 0) })
  await new Promise<void>((resolve) => { setTimeout(resolve, 0) })
})

function seedProfile(currentStreak: number, timeZone = 'UTC') {
  harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile({ currentStreak, timeZone }))
}

function serveProfile(currentStreak: number, timeZone = 'UTC', beforeReply?: () => void) {
  harness.setRoute(profileRoute, () => {
    beforeReply?.()
    return Response.json(createMockProfile({ currentStreak, timeZone }))
  })
}

function bulkLogReply(previousStreak: number, currentStreak: number, logId: string | null = 'confirmed-log', beforeReply?: () => void) {
  harness.setRoute(`POST ${API.habits.bulkLog}`, () => {
    beforeReply?.()
    return Response.json({
      previousStreak, currentStreak,
      results: [{ index: 0, status: 'Success', habitId: 'habit-1', logId, error: null }],
    })
  })
}

function renderBulkLogWithProfile() {
  return harness.renderHook(() => ({ profile: useProfile(), bulk: useBulkLogHabits() }))
}

async function runBulkLog(hook: Awaited<ReturnType<typeof renderBulkLogWithProfile>>, items: { habitId: string; date?: string }[]) {
  await act(async () => { await hook.current.bulk.mutateAsync(items) })
  await vi.waitFor(() => expect(requestsTo(API.profile.get).length).toBeGreaterThan(0))
  await settle()
}

describe('day completion after skipping', () => {
  it('does not celebrate another account when a bulk skip response arrives late', async () => {
    seedProfile(0)
    harness.queryClient.setQueryData(todayKey, [makeHabit({ id: 'old-account-habit', dueDate: today, scheduledDates: [today] })])
    const gate = createGate()
    harness.setRoute(`POST ${API.habits.bulkSkip}`, async () => {
      await gate.promise
      return Response.json({ results: [{ index: 0, status: 'Success', habitId: 'old-account-habit', error: null }] })
    })
    const hook = await harness.renderHook(() => useBulkSkipHabits())

    let pending!: Promise<unknown>
    await act(() => { pending = hook.current.mutateAsync([{ habitId: 'old-account-habit' }]) })
    await vi.waitFor(() => expect(requestsTo(API.habits.bulkSkip)).toHaveLength(1))
    advanceAccountGeneration()
    harness.queryClient.setQueryData(todayKey, [
      makeHabit({ id: 'old-account-habit', dueDate: today, scheduledDates: [today], isCompleted: true, isLoggedInRange: true }),
    ])
    await act(async () => { gate.release(); await pending })
    await settle()

    expect(celebration()).toBeNull()
    expect(useUIStore.getState().allDoneCelebratedDate).toBe('')
  })

  it.each([1, 3])('celebrates %i confirmed skips once and ignores a later added habit', async (count) => {
    seedProfile(0)
    const items = Array.from({ length: count }, (_, index) => makeHabit({ id: `skip-${index}`, dueDate: today, scheduledDates: [today] }))
    harness.queryClient.setQueryData(todayKey, items)
    harness.setRoute(`POST ${API.habits.bulkSkip}`, ({ body }) => Response.json({
      results: (body as { items: { habitId: string }[] }).items.map((item, index) => (
        { index, status: 'Success', habitId: item.habitId, error: null }
      )),
    }))
    const hook = await harness.renderHook(() => useBulkSkipHabits())

    await act(async () => { await hook.current.mutateAsync(items.map((item) => ({ habitId: item.id, date: today }))) })
    expect(celebration()).toMatchObject({ kind: 'all-done', payload: { count: 0 } })

    useUIStore.getState().completeActiveCelebration()
    harness.queryClient.setQueryData(todayKey, [makeHabit({ id: 'later', dueDate: today, scheduledDates: [today] })])
    await act(async () => { await hook.current.mutateAsync([{ habitId: 'later', date: today }]) })

    expect(celebration()).toBeNull()
  })
})

describe('daily streak moment after confirmed logging', () => {
  it.each([
    { name: 'second completion', first: false, streak: 5 },
    { name: 'repeated first response', first: true, streak: 6 },
    { name: 'past-day log', first: true, streak: 6, date: '2000-01-01' },
    { name: 'slip', first: true, streak: 6, bad: true },
    { name: 'unchanged streak', first: true, streak: 5 },
    { name: 'unlog', first: true, streak: 6, intent: 'unlog' as const },
    { name: 'milestone', first: true, streak: 7 },
  ])('shows the first extension once and excludes $name', async (scenario) => {
    harness.queryClient.setQueryData(habitKeys.list({}), [makeHabit({ id: 'habit-1' })])
    seedProfile(4)
    harness.setRoute(logRoute('habit-1'), () => Response.json(makeLogResponse('confirmed-log', { isFirstCompletionToday: true, previousStreak: 4, currentStreak: 5 })))
    const hook = await harness.renderHook(() => useLogHabit())

    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1', intent: 'log' }) })
    expect(celebration()).toMatchObject({ kind: 'daily-streak', payload: { streak: 5 } })
    useUIStore.getState().completeActiveCelebration()
    if (!['second completion', 'repeated first response'].includes(scenario.name)) useUIStore.setState({ dailyStreakMomentDate: '' })

    const milestone = scenario.name === 'milestone'
    harness.queryClient.setQueryData(habitKeys.list({}), [makeHabit({ id: 'habit-1', isBadHabit: scenario.bad ?? false })])
    seedProfile(milestone ? 6 : 5)
    harness.setRoute(logRoute('habit-1'), () => Response.json(makeLogResponse('next-log', {
      isFirstCompletionToday: scenario.first, previousStreak: milestone ? 6 : 5, currentStreak: scenario.streak,
    })))
    await act(async () => {
      await hook.current.mutateAsync({ habitId: 'habit-1', date: scenario.date, intent: scenario.intent ?? 'log' })
    })

    expect(celebration()?.kind ?? null).toBe(milestone ? 'streak' : null)
    expect(queuedKinds()).toEqual([])
  })
})

describe('daily streak moment after bulk logging', () => {
  it('uses the response after a confirmed bulk completion', async () => {
    harness.queryClient.setQueryData(habitKeys.list({}), [makeHabit({ id: 'habit-1' })])
    seedProfile(4)
    bulkLogReply(4, 5)
    serveProfile(5)
    const hook = await renderBulkLogWithProfile()

    await act(async () => { await hook.current.bulk.mutateAsync([{ habitId: 'habit-1' }]) })

    await vi.waitFor(() => expect(celebration()).toMatchObject({ kind: 'daily-streak', payload: { streak: 5 } }))
  })
})

it('keeps a bulk completion confirmed across midnight out of the next day receipt', async () => {
  vi.setSystemTime(new Date('2026-06-15T23:59:00Z'))
  harness.queryClient.setQueryData(habitKeys.list({}), [makeHabit({ id: 'habit-1' })])
  seedProfile(4)
  bulkLogReply(4, 5, 'confirmed-log', () => vi.setSystemTime(new Date('2026-06-16T00:01:00Z')))
  serveProfile(5)
  const hook = await renderBulkLogWithProfile()

  await runBulkLog(hook, [{ habitId: 'habit-1' }])

  expect(celebration()).toBeNull()
  expect(useUIStore.getState().dailyStreakMomentDate).toBe('')

  bulkLogReply(5, 6)
  serveProfile(6)
  await act(async () => { await hook.current.bulk.mutateAsync([{ habitId: 'habit-1' }]) })

  await vi.waitFor(() => expect(celebration()).toMatchObject({ kind: 'daily-streak', payload: { streak: 6 } }))
})

it.each([5, 7])('shows the streak extension to %i after an earlier slip', async (streak) => {
  harness.queryClient.setQueryData(habitKeys.list({}), [makeHabit({ id: 'avoid', isBadHabit: true }), makeHabit({ id: 'build' })])
  seedProfile(streak - 1)
  harness.setRoute(logRoute('avoid'), () => Response.json(makeLogResponse('slip-log', {
    isFirstCompletionToday: false, previousStreak: streak - 1, currentStreak: streak - 1,
  })))
  harness.setRoute(logRoute('build'), () => Response.json(makeLogResponse('positive-log', {
    isFirstCompletionToday: false, previousStreak: streak - 1, currentStreak: streak,
  })))
  const hook = await harness.renderHook(() => useLogHabit())

  await act(async () => { await hook.current.mutateAsync({ habitId: 'avoid', intent: 'log' }) })
  expect(celebration()).toBeNull()
  await act(async () => { await hook.current.mutateAsync({ habitId: 'build', intent: 'log' }) })

  expect(celebration()).toMatchObject({ kind: streak === 7 ? 'streak' : 'daily-streak', payload: { streak } })
  expect(queuedKinds()).toEqual([])
})

describe('account calendar streak regressions', () => {
  const scenarios = [
    { name: 'explicit account day', date: '2026-06-15', expected: true },
    { name: 'implicit account day', expected: true },
    { name: 'past account day', date: '2026-06-14', expected: false },
    { name: 'account midnight', after: '2026-06-16T03:01:00Z', expected: false },
    { name: 'device midnight within the account day', before: '2026-06-15T23:59:00Z', after: '2026-06-16T00:01:00Z', expected: true },
  ]
  const moveClock = (after?: string) => () => { if (after) vi.setSystemTime(new Date(after)) }

  it.each(scenarios.flatMap((scenario) => [5, 7].map((streak) => ({ ...scenario, streak }))))('uses the account calendar for single logging: $name, streak $streak', async (scenario) => {
    vi.setSystemTime(new Date(scenario.before ?? '2026-06-16T01:00:00Z'))
    harness.queryClient.setQueryData(habitKeys.list({}), [makeHabit()])
    seedProfile(scenario.streak - 1, 'America/Sao_Paulo')
    harness.setRoute(logRoute('habit-1'), () => {
      moveClock(scenario.after)()
      return Response.json(makeLogResponse('confirmed-log', { previousStreak: scenario.streak - 1, currentStreak: scenario.streak, isFirstCompletionToday: true }))
    })
    const hook = await harness.renderHook(() => useLogHabit())

    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1', date: scenario.date, intent: 'log' }) })

    expect(celebration()?.kind ?? null).toBe(scenario.expected ? (scenario.streak === 7 ? 'streak' : 'daily-streak') : null)
    expect(useUIStore.getState().dailyStreakMomentDate).toBe(scenario.expected ? '2026-06-15' : '')
  })

  it.each(scenarios)('uses the account calendar for bulk logging: $name', async (scenario) => {
    vi.setSystemTime(new Date(scenario.before ?? '2026-06-16T01:00:00Z'))
    harness.queryClient.setQueryData(habitKeys.list({}), [makeHabit()])
    seedProfile(4, 'America/Sao_Paulo')
    bulkLogReply(4, 5)
    serveProfile(5, 'America/Sao_Paulo', moveClock(scenario.after))
    const hook = await renderBulkLogWithProfile()

    await runBulkLog(hook, [{ habitId: 'habit-1', date: scenario.date }])

    expect(celebration()?.kind ?? null).toBe(scenario.expected ? 'daily-streak' : null)
    expect(useUIStore.getState().dailyStreakMomentDate).toBe(scenario.expected ? '2026-06-15' : '')
  })
})

describe('bulk streak and all-done ordering regressions', () => {
  it.each([
    { streak: 5, existing: false },
    { streak: 7, existing: false },
    { streak: 5, existing: true },
  ])('orders streak $streak before all-done and preserves existing=$existing', async ({ streak, existing }) => {
    vi.setSystemTime(new Date('2026-06-16T01:00:00Z'))
    const day = '2026-06-16'
    if (existing) useUIStore.getState().enqueueCelebration('goal-completed', { name: 'Distance', count: 5, unit: 'km' })
    const previousActive = celebration()
    harness.queryClient.setQueryData(
      habitKeys.list({ dateFrom: day, dateTo: day, includeOverdue: true, completeDay: true }),
      [makeHabit({ dueDate: day, scheduledDates: [day] })],
    )
    seedProfile(streak - 1)
    bulkLogReply(streak - 1, streak)
    serveProfile(streak)
    const hook = await renderBulkLogWithProfile()

    await act(async () => { await hook.current.bulk.mutateAsync([{ habitId: 'habit-1' }]) })

    if (existing) {
      await vi.waitFor(() => expect(queuedKinds()).toEqual(['all-done']))
      expect(celebration()).toEqual(previousActive)
      useUIStore.getState().completeActiveCelebration()
    }
    await vi.waitFor(() => expect(celebration()?.kind).toBe(streak === 7 ? 'streak' : 'all-done'))
    expect(queuedKinds()).toEqual(streak === 7 ? ['all-done'] : [])
    const active = celebration()!
    if (active.kind === 'streak') useUIStore.getState().completeActiveCelebration(active.id)
    expect(celebration()?.kind).toBe('all-done')
  })
})

describe('bulk no-op streak eligibility', () => {
  it.each([5, 7].flatMap((streak) => [false, true].map((created) => ({ streak, created }))))(
    'keeps streak $streak feedback and its receipt tied to a created log: $created',
    async ({ streak, created }) => {
      harness.queryClient.setQueryData(todayKey, [makeHabit({ dueDate: today, scheduledDates: [today] })])
      seedProfile(streak - 1)
      bulkLogReply(created ? streak - 1 : streak, streak, created ? 'confirmed-log' : null)
      serveProfile(streak)
      const hook = await renderBulkLogWithProfile()

      await act(async () => { await hook.current.bulk.mutateAsync([{ habitId: 'habit-1' }]) })

      await vi.waitFor(() => {
        expect(harness.queryClient.getQueryData<{ currentStreak: number }>(profileKeys.detail())?.currentStreak).toBe(streak)
        expect(harness.queryClient.getQueryData<HabitScheduleItem[]>(todayKey)?.[0]?.isCompleted).toBe(true)
        expect(celebration()?.kind).toBe(created && streak === 7 ? 'streak' : 'all-done')
        expect(queuedKinds()).toEqual(created && streak === 7 ? ['all-done'] : [])
        expect(useUIStore.getState().dailyStreakMomentDate).toBe(created ? today : '')
        expect(useUIStore.getState().allDoneCelebratedDate).toBe(today)
      })
    },
  )
})
