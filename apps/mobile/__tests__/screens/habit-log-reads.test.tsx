import React, { type ComponentType } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockGamificationProfile, createMockHabitScheduleItem, createMockProfile, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import CalendarScreen from '@/app/(tabs)/calendar'
import ProgressScreen from '@/app/(tabs)/progress'
import { useGamificationProfile } from '@/hooks/use-gamification'
import { useLogHabit } from '@/hooks/use-habit-logging'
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
const habit = createMockHabitScheduleItem({ id: HABIT })

const BODIES: Record<string, () => unknown> = {
  [API.profile.get]: () => createMockProfile({ hasProAccess: true }),
  [API.gamification.profile]: () => createMockGamificationProfile(),
  [API.habits.log(HABIT)]: () => ({ logId: 'log-1', isFirstCompletionToday: false, currentStreak: 1 }),
  [API.habits.widget]: () => [],
  [API.habits.calendarMonth]: () => ({ habits: [], logs: {} }),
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

let requests: string[] = []
let log: ReturnType<typeof useLogHabit>

const count = (endpoint: string) => requests.filter((path) => path === endpoint).length
const settle = () => TestRenderer.act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })

async function settleReads() {
  await vi.waitFor(async () => {
    await settle()
    expect(queryClient.isFetching()).toBe(0)
  })
}

async function focus(tab: TabName) {
  TestRenderer.act(() => {
    for (const effect of tabs.effects) if (effect.tab === tab) effect.cleanup = effect.run()
  })
  await settleReads()
}

function blur(tab: TabName) {
  TestRenderer.act(() => {
    for (const effect of tabs.effects) if (effect.tab === tab) effect.cleanup?.()
  })
}

function TodayProbe() {
  useGamificationProfile()
  log = useLogHabit()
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

async function logOnce() {
  await TestRenderer.act(async () => { await log.mutateAsync({ habitId: HABIT, intent: 'log' }) })
  await settleReads()
}

const readCounts = () => ({
  calendar: count(API.habits.calendarMonth),
  retrospective: count(API.habits.retrospective),
  gamification: count(API.gamification.profile),
})

describe('the reads of one log with Calendário and Progresso visited', () => {
  beforeEach(async () => {
    requests = []
    vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
      const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url).pathname
      requests.push(path)
      const body = BODIES[path]
      return Promise.resolve(body ? Response.json(body()) : Response.json({ error: 'Not stubbed' }, { status: 404 }))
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
  })

  it('reads no hidden figure on a log on Hoje, then reads each one when its tab gets focus', async () => {
    const before = readCounts()

    await logOnce()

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

    await logOnce()

    expect(readCounts()).toEqual({ ...before, calendar: before.calendar + 1 })
  })
})
