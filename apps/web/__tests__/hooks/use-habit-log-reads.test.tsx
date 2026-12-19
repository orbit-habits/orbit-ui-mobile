import React from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockGamificationProfile, createMockHabitScheduleItem, createMockProfile, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import en from '@orbit/shared/i18n/en.json'
import { ACCOUNT_A_ACCESS_TOKEN } from '@/__tests__/helpers/auth-token'
import { useCalendarData } from '@/hooks/use-calendar-data'
import { useGamificationProfile } from '@/hooks/use-gamification'
import { useLogHabit } from '@/hooks/use-habits'
import { useProgressRetrospective } from '@/hooks/use-retrospective'
import { useAuthStore } from '@/stores/auth-store'

const session = vi.hoisted(() => ({ token: '' }))
vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (name: string) => (name === 'auth_token' ? { value: session.token } : undefined) }),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next-intl', async (original) => {
  const actual = await original<typeof import('next-intl')>()
  return { ...actual, useLocale: () => 'en', useTranslations: () => actual.createTranslator({ locale: 'en', messages: en }) }
})

const HABIT = '11111111-1111-4111-8111-111111111111'

const BODIES: Record<string, () => unknown> = {
  [API.profile.get]: () => createMockProfile(),
  [API.gamification.profile]: () => createMockGamificationProfile(),
  [API.habits.log(HABIT)]: () => ({ logId: 'log-1', isFirstCompletionToday: false, currentStreak: 1 }),
  [API.habits.calendarMonth]: () => ({ habits: [], logs: {} }),
  [API.habits.retrospective]: () => ({
    period: 'month',
    metrics: createMockRetrospectiveMetrics(),
    narrative: { highlights: '', missed: '', trends: '', suggestion: '' },
    fromCache: false,
  }),
}

let requests: string[] = []
let client: QueryClient

function wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

const count = (endpoint: string) => requests.filter((path) => path.endsWith(endpoint)).length
const idle = () => waitFor(() => expect(client.isFetching()).toBe(0))
const useProgressAndCalendar = () => ({ calendar: useCalendarData(new Date(2026, 11, 1)), retrospective: useProgressRetrospective() })

async function mountScreen() {
  const screen = renderHook(useProgressAndCalendar, { wrapper })
  await idle()
  return screen
}

async function logOnce(intent: 'log' | 'unlog' = 'log') {
  const { result } = renderHook(() => useLogHabit(), { wrapper })
  await act(() => result.current.mutateAsync({ habitId: HABIT, intent }))
  await idle()
}

const readCounts = () => ({
  calendar: count(API.habits.calendarMonth),
  retrospective: count(API.habits.retrospective),
  gamification: count(API.gamification.profile),
})

describe('the reads of one log on web', () => {
  beforeEach(async () => {
    requests = []
    session.token = ACCOUNT_A_ACCESS_TOKEN
    vi.stubGlobal('fetch', async (input: Parameters<typeof fetch>[0]) => {
      const path = new URL(input instanceof Request ? input.url : input.toString(), 'http://localhost').pathname
      requests.push(path)
      const body = Object.entries(BODIES).find(([endpoint]) => path.endsWith(endpoint))?.[1]
      return body ? Response.json(body()) : Response.json({ error: 'Not stubbed' }, { status: 404 })
    })
    useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
    client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } })
    client.setQueryData(habitKeys.list({}), [createMockHabitScheduleItem({ id: HABIT })])
    client.setQueryData(profileKeys.detail(), createMockProfile())
    renderHook(() => useGamificationProfile(), { wrapper })
    await idle()
  })

  afterEach(() => {
    client.clear()
    vi.unstubAllGlobals()
  })

  it('reads nothing that Hoje hides, and each destination reads its stale data when it mounts', async () => {
    const visited = await mountScreen()
    visited.unmount()
    const before = readCounts()

    await logOnce()

    expect(readCounts()).toEqual(before)

    await mountScreen()
    expect(readCounts()).toEqual({ ...before, calendar: before.calendar + 1, retrospective: before.retrospective + 1 })
  })

  it('reads an open parent history at once, and gamification after an unlog', async () => {
    const history = vi.fn(async () => [])
    renderHook(() => useQuery({ queryKey: habitKeys.logs('parent'), queryFn: history }), { wrapper })
    await idle()
    const before = readCounts()

    await logOnce('unlog')

    expect(history).toHaveBeenCalledTimes(2)
    expect(readCounts()).toEqual({ ...before, gamification: before.gamification + 1 })
  })

  it('reads at once what the screen shows while the log settles', async () => {
    await mountScreen()
    const before = readCounts()

    await logOnce()

    expect(readCounts()).toEqual({ ...before, calendar: before.calendar + 1, retrospective: before.retrospective + 1 })
  })
})
