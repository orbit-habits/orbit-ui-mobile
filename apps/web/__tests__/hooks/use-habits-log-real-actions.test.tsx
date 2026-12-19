import React from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, QueryObserver, type QueryKey } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { gamificationKeys, goalKeys, habitKeys, profileKeys } from '@orbit/shared/query'
import { createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import { formatAPIDate } from '@orbit/shared/utils'
import { ACCOUNT_A_ACCESS_TOKEN, makeAccessToken } from '@/__tests__/helpers/auth-token'
import { useLogHabit } from '@/hooks/use-habits'
import { applyPostHogGate } from '@/lib/posthog'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useAuthStore } from '@/stores/auth-store'

const { session, analytics } = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_POSTHOG_KEY = 'phc_test'
  return { session: { token: '' }, analytics: { init: vi.fn(), capture: vi.fn(), identify: vi.fn(), reset: vi.fn() } }
})
vi.mock('posthog-js', () => ({ default: analytics }))
vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (name: string) => (name === 'auth_token' ? { value: session.token } : undefined) }),
}))

const fetchMock = vi.fn<typeof fetch>()
let client: QueryClient

function wrapper({ children }: { children: React.ReactNode }) {
  return (
    <NextIntlClientProvider locale="en" messages={en}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </NextIntlClientProvider>
  )
}

const logged = () => Response.json({ logId: 'log-1', isFirstCompletionToday: false, currentStreak: 1 })
const requests = () => fetchMock.mock.calls.map(([input, init]) => [init?.method, new URL(input as string).pathname, init?.body])
const toasts = () => [useAppToastStore.getState().currentToast, ...useAppToastStore.getState().queue].flatMap((item) => (item ? [item.toast] : []))
const staleKeys = () => client.getQueryCache().getAll().filter((query) => query.state.isInvalidated).map((query) => query.queryKey)
const seed = (keys: QueryKey[], data: unknown = []) => { for (const key of keys) client.setQueryData(key, data) }

async function logHabit(variables: { date?: string; intent?: 'log' | 'unlog' } = {}) {
  const { result } = renderHook(() => useLogHabit(), { wrapper })
  await act(async () => { await result.current.mutateAsync({ habitId: 'h-1', intent: 'log', ...variables }) })
}

beforeAll(() => applyPostHogGate(true))

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset().mockImplementation(async () => logged())
  analytics.capture.mockClear()
  session.token = ACCOUNT_A_ACCESS_TOKEN
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
  useAppToastStore.setState({ currentToast: null, queue: [] })
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
})

afterEach(() => {
  client.clear()
  vi.unstubAllGlobals()
})

describe('useLogHabit', () => {
  it('calls logHabit action and invalidates caches on settled', async () => {
    await logHabit()

    expect(requests()).toEqual([['POST', API.habits.log('h-1'), undefined]])
    expect(analytics.capture.mock.calls).toEqual([['habit_logged']])
  })

  it('rolls back a failed habit log and shows its mapped error once', async () => {
    const today = formatAPIDate(new Date())
    const before = [createMockHabitScheduleItem({ id: 'h-1', dueDate: today, scheduledDates: [today] })]
    client.setQueryData(habitKeys.list({}), before)
    let answer!: (response: Response) => void
    fetchMock.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
    const { result } = renderHook(() => useLogHabit(), { wrapper })

    let outcome!: Promise<unknown>
    act(() => { outcome = result.current.mutateAsync({ habitId: 'h-1', intent: 'log' }).catch((error: unknown) => error) })
    await waitFor(() => expect(requests()).toHaveLength(1))
    expect(client.getQueryData(habitKeys.list({}))).toMatchObject([{ isCompleted: true }])
    await act(async () => {
      answer(Response.json({ error: 'Not scheduled on date', errorCode: 'NOT_SCHEDULED_ON_DATE' }, { status: 400 }))
      expect(await outcome).toMatchObject({ status: 400 })
    })

    expect(client.getQueryData(habitKeys.list({}))).toEqual(before)
    expect(staleKeys()).toEqual([])
    expect(toasts()).toMatchObject([{ message: en.errors.api.habitNotScheduled, actionLabel: en.common.dismiss }])
    expect(analytics.capture.mock.calls).toEqual([])
  })

  it.each([
    ['an unreachable API', () => Promise.reject(new TypeError('fetch failed')), en.toast.errors.server],
    ['an unmapped refusal', async () => Response.json({ error: 'Refused' }, { status: 400 }), en.habits.detail.logError],
  ])('shows one generic mapped error for %s', async (_name, respond, message) => {
    fetchMock.mockImplementation(respond)

    await expect(logHabit({ intent: 'unlog' })).rejects.toBeInstanceOf(Error)

    expect(toasts()).toMatchObject([{ message, actionLabel: en.common.dismiss }])
  })

  it('uses account-changed handling without a log error toast', async () => {
    session.token = makeAccessToken('account-b')

    await expect(logHabit()).rejects.toMatchObject({ code: 'ACCOUNT_CHANGED' })

    expect(requests()).toEqual([])
    expect(toasts()).toMatchObject([{ message: en.errors.api.accountChanged, actionLabel: en.errorScreen.reload }])
  })

  it('reconciles habit and derived parent reads without refetching the habit count', async () => {
    const calendar = habitKeys.calendar('2026-12-01', '2026-12-31')
    const summary = habitKeys.summary('2026-12-01', '2026-12-31')
    const stale = [calendar, summary, gamificationKeys.profile(), gamificationKeys.achievements(), profileKeys.detail(), [...profileKeys.all, 'sibling']]
    seed([calendar], { habits: [], logs: {} })
    seed([...stale.slice(1), habitKeys.count(), goalKeys.lists()])
    const readList = vi.fn(async () => [])
    await client.prefetchQuery({ queryKey: habitKeys.list({}), queryFn: readList })
    const reads = [calendar, summary, profileKeys.detail(), gamificationKeys.profile()].map((queryKey) => {
      const read = vi.fn(() => new Promise<never>(() => {}))
      new QueryObserver(client, { queryKey, queryFn: read, staleTime: Infinity }).subscribe(() => {})
      return read
    })

    await logHabit()

    await waitFor(() => expect(readList).toHaveBeenCalledTimes(2))
    expect(staleKeys()).toEqual(stale)
    expect(reads.map((read) => read.mock.calls.length)).toEqual([1, 1, 1, 0])
  })

  it('passes date to logHabit action', async () => {
    const stale = [habitKeys.logs('h-1'), habitKeys.logs('h-2'), habitKeys.metrics('h-1'), habitKeys.metrics('h-2')]
    seed([...stale, habitKeys.count()])
    const readLogs = vi.fn(() => new Promise<never>(() => {}))
    new QueryObserver(client, { queryKey: habitKeys.logs('h-1'), queryFn: readLogs, staleTime: Infinity }).subscribe(() => {})

    await logHabit({ date: '2025-01-15' })

    expect(requests()).toEqual([['POST', API.habits.log('h-1'), JSON.stringify({ date: '2025-01-15' })]])
    expect(staleKeys()).toEqual(stale)
    expect(readLogs).toHaveBeenCalled()
  })
})
