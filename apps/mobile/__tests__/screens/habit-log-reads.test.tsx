import React, { type ComponentType } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { habitDetailSchema } from '@orbit/shared/types/habit'
import { createMockGamificationProfile, createMockHabitScheduleItem, createMockProfile, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { habitKeys } from '@orbit/shared/query'
import type { CalendarMonthResponse } from '@orbit/shared/types/habit'
import CalendarScreen from '@/app/(tabs)/calendar'
import ProgressScreen from '@/app/(tabs)/progress'
import { useCreateHabit } from '@/hooks/use-create-habit'
import { useDeleteHabit } from '@/hooks/use-delete-habit'
import { useGamificationProfile } from '@/hooks/use-gamification'
import { useLogHabit, useSkipHabit } from '@/hooks/use-habit-logging'
import { useHabitDetail, useHabitLogs, useHabits } from '@/hooks/use-habit-queries'
import { useReorderHabits } from '@/hooks/use-reorder-habits'
import { useRestoreHabit } from '@/hooks/use-restore-habit'
import { useUpdateChecklist } from '@/hooks/use-update-checklist'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { queryClient } from '@/lib/query-client'
import { useAuthStore } from '@/stores/auth-store'

const TestRenderer = require('react-test-renderer')

type TabName = 'calendar' | 'progress'

const tabs = vi.hoisted(() => ({
  mounting: 'calendar',
  effects: [] as { tab: string; run: () => void | (() => void); cleanup?: void | (() => void) }[],
  router: { push: vi.fn(), replace: vi.fn(), setParams: vi.fn() },
}))

vi.mock('expo-router', async () => {
  const { useEffect, useState } = await import('react')
  return {
    router: tabs.router,
    useRouter: () => tabs.router,
    useLocalSearchParams: () => ({}),
    useGlobalSearchParams: () => ({}),
    usePathname: () => '/',
    useFocusEffect: (run: () => void | (() => void)) => {
      const [tab] = useState(tabs.mounting)
      useEffect(() => {
        const effect: (typeof tabs.effects)[number] = { tab, run }
        effect.cleanup = run()
        tabs.effects.push(effect)
        return () => { tabs.effects.splice(tabs.effects.indexOf(effect), 1) }
      }, [run, tab])
    },
  }
})
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }))
vi.mock('expo-web-browser', () => ({ openBrowserAsync: vi.fn(), openAuthSessionAsync: vi.fn(), maybeCompleteAuthSession: vi.fn() }))

const HABIT = '11111111-1111-4111-8111-111111111111'
const TODAY = { dateFrom: '2026-09-12', dateTo: '2026-09-12' }
const habit = createMockHabitScheduleItem({ id: HABIT })
let monthTitle = 'Before'

const BODIES: Record<string, () => unknown> = {
  [API.profile.get]: () => createMockProfile({ hasProAccess: true }),
  [API.gamification.profile]: () => createMockGamificationProfile(),
  [API.habits.logs(HABIT)]: () => [],
  [API.habits.get(HABIT)]: () => habitDetailSchema.parse({ ...habit, children: [] }),
  [API.habits.widget]: () => [],
  [API.habits.calendarMonth]: () => ({ habits: [{ ...habit, title: monthTitle }], logs: {} }),
  [API.habits.list]: () => ({ items: [habit], page: 1, pageSize: 200, totalCount: 1, totalPages: 1 }),
  [API.calendar.events]: () => [],
  [API.calendar.calendars]: () => [],
  [API.calendar.autoSyncState]: () => ({ enabled: false, status: 'Idle', lastSyncedAt: null, hasGoogleConnection: false }),
  [API.notifications.list]: () => ({ items: [], unreadCount: 0 }),
  [API.habits.retrospective]: () => ({
    period: 'month',
    metrics: createMockRetrospectiveMetrics(),
    narrative: { highlights: '', missed: '', trends: '', suggestion: '' },
    fromCache: false,
  }),
}

const WRITE_ANSWERS: Record<string, unknown> = {
  [API.habits.log(HABIT)]: { logId: 'log-1', isFirstCompletionToday: false, currentStreak: 1 },
  [API.habits.create]: { id: '22222222-2222-4222-8222-222222222222' },
}

let reads: URL[] = []
let heldMonth: Promise<void> | null = null
let writes: ReturnType<typeof useHabitWrites>

const count = (endpoint: string) => reads.filter(({ pathname }) => pathname === endpoint).length
const countToday = () => reads.filter(({ pathname, searchParams }) => pathname === API.habits.list && searchParams.get('dateFrom') === TODAY.dateFrom).length
const settle = () => TestRenderer.act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })

async function settleReads() {
  await vi.waitFor(async () => {
    await settle()
    expect(queryClient.isFetching()).toBe(0)
  }, { timeout: 4_000 })
}

function open(tab: TabName) {
  TestRenderer.act(() => {
    for (const effect of tabs.effects) if (effect.tab === tab) effect.cleanup = effect.run()
  })
}

async function focus(tab: TabName) {
  open(tab)
  await settleReads()
}

function blur(tab: TabName) {
  TestRenderer.act(() => {
    for (const effect of tabs.effects) if (effect.tab === tab) effect.cleanup?.()
  })
}

function useHabitWrites() {
  return {
    log: useLogHabit(), skip: useSkipHabit(), edit: useUpdateHabit(), tick: useUpdateChecklist(),
    create: useCreateHabit(), reorder: useReorderHabits(), remove: useDeleteHabit(), restore: useRestoreHabit(),
  }
}

function TodayProbe() {
  useGamificationProfile()
  useHabits(TODAY)
  writes = useHabitWrites()
  return null
}

function OpenHabitProbe() {
  useHabitDetail(HABIT)
  useHabitLogs(HABIT)
  return null
}

const trees: { unmount: () => void }[] = []

async function mount(Screen: ComponentType, tab: TabName = 'calendar') {
  tabs.mounting = tab
  TestRenderer.act(() => {
    trees.push(TestRenderer.create(<QueryClientProvider client={queryClient}><Screen /></QueryClientProvider>))
  })
  await settleReads()
}

const logHabit = () => writes.log.mutateAsync({ habitId: HABIT, intent: 'log' })
const editTitle = () => writes.edit.mutateAsync({ habitId: HABIT, data: { title: 'After', isBadHabit: false } })

async function write(send: () => Promise<unknown>) {
  await TestRenderer.act(async () => { await send() })
  await settleReads()
}

const readCounts = () => ({
  calendar: count(API.habits.calendarMonth),
  retrospective: count(API.habits.retrospective),
  gamification: count(API.gamification.profile),
})

const visibleMonthTitles = () => queryClient.getQueriesData<CalendarMonthResponse>({ queryKey: habitKeys.calendarPrefix(), type: 'active' })
  .flatMap(([, month]) => month?.habits.map(({ title }) => title) ?? [])

function expectAdjacentMonthsInvalidated() {
  // A disabled 14-day range can observe the previous month. Its observer reports stale=false even after invalidation.
  // https://github.com/TanStack/query/blob/main/packages/query-core/src/query.ts
  const months = queryClient.getQueryCache().findAll({ queryKey: habitKeys.calendarPrefix(), type: 'inactive' })
  expect(months).toHaveLength(2)
  for (const month of months) {
    expect(month.state).toMatchObject({ status: 'success', isInvalidated: true })
  }
}

describe('the reads of one write with Calendário and Progresso visited', () => {
  beforeEach(async () => {
    vi.setSystemTime(new Date(`${TODAY.dateFrom}T12:00:00Z`))
    reads = []
    heldMonth = null
    monthTitle = 'Before'
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url)
      if (init?.method && init.method !== 'GET') {
        const answer = WRITE_ANSWERS[url.pathname]
        return answer ? Response.json(answer) : new Response(null, { status: 204 })
      }
      reads.push(url)
      const body = BODIES[url.pathname]?.()
      if (url.pathname === API.habits.calendarMonth) await heldMonth
      return body ? Response.json(body) : Response.json({ error: 'Not stubbed' }, { status: 404 })
    })
    useAuthStore.setState({ user: { userId: 'user-1', name: 'Ada', email: 'ada@example.com' }, sessionPhase: 'signed-in', isAuthenticated: true })
    await mount(CalendarScreen, 'calendar')
    await mount(ProgressScreen, 'progress')
    await mount(TodayProbe)
    blur('calendar')
    blur('progress')
  })

  afterEach(() => {
    TestRenderer.act(() => { for (const tree of trees.splice(0)) tree.unmount() })
    queryClient.clear()
    useAuthStore.setState({ user: null, sessionPhase: 'signed-out', isAuthenticated: false })
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('reads no hidden figure on a log on Hoje, then reads each one when its tab gets focus', async () => {
    const before = readCounts()

    await write(logHabit)

    expect(readCounts()).toEqual(before)
    expect(count(API.profile.get)).toBeGreaterThan(1)

    await focus('progress')
    expect(readCounts()).toEqual({ ...before, retrospective: before.retrospective + 1 })

    await focus('calendar')
    expect(readCounts()).toEqual({ ...before, retrospective: before.retrospective + 1, calendar: before.calendar + 1 })
  })

  it('reads the calendar at once on a log while Calendário shows', async () => {
    await focus('calendar')
    const before = readCounts()

    await write(logHabit)

    expect(readCounts()).toEqual({ ...before, calendar: before.calendar + 1 })
  })

  it.each<[string, number, () => Promise<unknown>]>([
    ['a skip', 1, () => writes.skip.mutateAsync({ habitId: HABIT, date: TODAY.dateFrom })],
    ['a title edit', 0, editTitle],
    ['a checklist tick', 0, () => writes.tick.mutateAsync({ habitId: HABIT, items: [{ text: 'Water', isChecked: true }] })],
    ['a new habit', 1, () => writes.create.mutateAsync({ title: 'After' })],
    ['a new order', 0, () => writes.reorder.mutateAsync({ positions: [{ habitId: HABIT, position: 1 }] })],
    ['a delete', 0, () => writes.remove.mutateAsync(HABIT)],
    ['a restore', 0, () => writes.restore.mutateAsync(HABIT)],
  ])('reads Hoje and no hidden figure after %s, then the new month when Calendário gets focus', async (_name, rewardReads, send) => {
    const before = readCounts()
    const todayBefore = countToday()

    monthTitle = 'After'
    await write(send)

    expect(readCounts()).toEqual({ ...before, gamification: before.gamification + rewardReads })
    expect(countToday()).toBeGreaterThan(todayBefore)

    await focus('calendar')
    expect(count(API.habits.calendarMonth)).toBe(before.calendar + 1)
    expect(visibleMonthTitles()).toEqual(['After'])
    expectAdjacentMonthsInvalidated()

    await focus('progress')
    expect(count(API.habits.retrospective)).toBe(before.retrospective + 1)
  })

  it('reads the calendar at once on an edit while Calendário shows', async () => {
    await focus('calendar')
    const before = readCounts()

    await write(editTitle)

    expect(readCounts()).toEqual({ ...before, calendar: before.calendar + 1 })
  })

  it('reads the open habit again after an edit on it', async () => {
    await mount(OpenHabitProbe)
    const before = { detail: count(API.habits.get(HABIT)), logs: count(API.habits.logs(HABIT)) }

    await write(editTitle)

    expect(count(API.habits.get(HABIT))).toBe(before.detail + 1)
    expect(count(API.habits.logs(HABIT))).toBe(before.logs + 1)
  })

  it('shows the new month when an edit overtakes a month read that the person left', async () => {
    await queryClient.invalidateQueries({ queryKey: habitKeys.calendarPrefix(), refetchType: 'none' })
    let answerOldMonth = () => {}
    heldMonth = new Promise((resolve) => { answerOldMonth = resolve })
    const monthReads = count(API.habits.calendarMonth)
    open('calendar')
    await vi.waitFor(() => { expect(count(API.habits.calendarMonth)).toBe(monthReads + 1) })
    blur('calendar')
    heldMonth = null

    monthTitle = 'After'
    await TestRenderer.act(editTitle)
    answerOldMonth()
    await settleReads()
    await focus('calendar')

    expect(visibleMonthTitles()).toEqual(['After'])
    expectAdjacentMonthsInvalidated()
  })
})
