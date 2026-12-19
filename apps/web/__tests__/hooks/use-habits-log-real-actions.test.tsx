import React from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, QueryObserver, type QueryKey } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { gamificationKeys, goalKeys, habitKeys, profileKeys, tagKeys } from '@orbit/shared/query'
import { createMockHabitScheduleItem, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import { buildChildrenIndex, formatAPIDate, getAllDoneOnDate, normalizeHabits } from '@orbit/shared/utils'
import { ACCOUNT_A_ACCESS_TOKEN, makeAccessToken } from '@/__tests__/helpers/auth-token'
import { useBulkLogHabits, useBulkSkipHabits, useDeleteHabit, useLogHabit, useRestoreHabit, useSkipHabit } from '@/hooks/use-habits'
import { applyPostHogGate } from '@/lib/posthog'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useAuthStore } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'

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

const noContent = () => new Response(null, { status: 204 })
const bulkSucceeded = (extra: object = {}) => Response.json({ results: [{ index: 0, status: 'Success', habitId: 'h-1', error: null, ...extra }] })
const answerPath = (path: string, respond: () => Response | Promise<Response>) =>
  fetchMock.mockImplementation(async (input) => (new URL(input as string).pathname === path ? respond() : logged()))
const todayFilters = () => ({ dateFrom: formatAPIDate(new Date()), dateTo: formatAPIDate(new Date()), includeOverdue: true })
const completeList = () => habitKeys.list({ ...todayFilters(), completeDay: true })
const dueToday = (id: string, overrides: Partial<HabitScheduleItem> = {}) =>
  createMockHabitScheduleItem({ id, dueDate: formatAPIDate(new Date()), scheduledDates: [formatAPIDate(new Date())], ...overrides })
const cachedHabits = (key: QueryKey) => client.getQueryData<HabitScheduleItem[]>(key) ?? []
const celebrations = () => {
  const { activeCelebration, queuedCelebrations } = useUIStore.getState()
  return [activeCelebration, ...queuedCelebrations].flatMap((item) => (item ? [[item.kind, item.payload]] : []))
}

function renderActions() {
  return renderHook(() => ({
    log: useLogHabit(), skip: useSkipHabit(), remove: useDeleteHabit(), restore: useRestoreHabit(),
    bulkLog: useBulkLogHabits(), bulkSkip: useBulkSkipHabits(),
  }), { wrapper }).result
}
type Actions = ReturnType<typeof renderActions>['current']

async function logHabit(variables: { habitId?: string; date?: string; intent?: 'log' | 'unlog' } = {}) {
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
  useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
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

  it.each<[string, () => Response, (actions: Actions) => Promise<unknown>]>([
    ['log', logged, ({ log }) => log.mutateAsync({ habitId: 'h-1', intent: 'log' })],
    ['unlog', logged, ({ log }) => log.mutateAsync({ habitId: 'h-1', intent: 'unlog' })],
    ['skip', noContent, ({ skip }) => skip.mutateAsync({ habitId: 'h-1' })],
    ['delete', noContent, ({ remove }) => remove.mutateAsync('h-1')],
    ['restore', noContent, ({ restore }) => restore.mutateAsync('h-1')],
    ['bulk log', () => bulkSucceeded({ logId: 'log-1' }), ({ bulkLog }) => bulkLog.mutateAsync([{ habitId: 'h-1' }])],
    ['bulk skip', () => bulkSucceeded(), ({ bulkSkip }) => bulkSkip.mutateAsync([{ habitId: 'h-1' }])],
  ])('invalidates the cached month retrospective after %s', async (operation, respond, run) => {
    fetchMock.mockImplementation(async () => respond())
    const month = habitKeys.retrospective('month')
    const week = habitKeys.retrospective('week')
    const trends = habitKeys.trends('month')
    const retrospective = { period: 'month', metrics: createMockRetrospectiveMetrics({ periodDays: 30 }),
      narrative: { highlights: '', missed: '', trends: '', suggestion: '' }, fromCache: false }
    seed([month], retrospective)
    seed([week, trends, tagKeys.lists()])
    const read = vi.fn(() => new Promise<never>(() => {}))
    new QueryObserver(client, { queryKey: month, queryFn: read, staleTime: Infinity }).subscribe(() => {})
    const actions = renderActions()
    expect(staleKeys()).toEqual([])

    await act(async () => { await run(actions.current) })

    await waitFor(() => expect(read).toHaveBeenCalled())
    expect(staleKeys()).toEqual(operation === 'restore' ? [month, week, trends] : [month, week])
    expect(client.getQueryData(month)).toEqual(retrospective)
  })

  it('celebrates the last Today log once with both due habits counted', async () => {
    seed([completeList()], [dueToday('h-1', { isLoggedInRange: true }), dueToday('h-2')])

    await logHabit({ habitId: 'h-2' })

    expect(celebrations()).toEqual([['all-done', { count: 2 }]])
  })

  it('does not celebrate a logged habit while a recurring skip is pending', async () => {
    let answerSkip!: (response: Response) => void
    answerPath(API.habits.skip('skipped'), () => new Promise((resolve) => { answerSkip = resolve }))
    seed([completeList()], [dueToday('skipped'), dueToday('logged')])
    const actions = renderActions()

    let skipping!: Promise<unknown>
    act(() => { skipping = actions.current.skip.mutateAsync({ habitId: 'skipped' }) })
    await waitFor(() => expect(cachedHabits(completeList())[0]?.scheduledDates).toEqual([]))
    await act(async () => { await actions.current.log.mutateAsync({ habitId: 'logged', intent: 'log' }) })

    const normalized = normalizeHabits(cachedHabits(completeList()))
    expect(getAllDoneOnDate(normalized, buildChildrenIndex(normalized), formatAPIDate(new Date())))
      .toEqual({ allDone: false, count: 1 })
    expect(celebrations()).toEqual([])
    await act(async () => { answerSkip(noContent()); await skipping })
  })

  it('celebrates after a settled skip when the complete Today list stays cached', async () => {
    answerPath(API.habits.skip('skipped'), noContent)
    const ordinary = habitKeys.list({ dateFrom: formatAPIDate(new Date()), dateTo: formatAPIDate(new Date()) })
    seed([completeList(), ordinary], [dueToday('skipped'), dueToday('last')])
    const actions = renderActions()

    await act(async () => { await actions.current.skip.mutateAsync({ habitId: 'skipped' }) })
    expect(cachedHabits(completeList())[0]).not.toHaveProperty('__optimisticSkip')
    expect(cachedHabits(ordinary)[0]).not.toHaveProperty('__optimisticSkip')
    await act(async () => { await actions.current.log.mutateAsync({ habitId: 'last', intent: 'log' }) })

    expect(celebrations()).toEqual([['all-done', { count: 1 }]])
  })

  it('keeps a failed skip open before the final log', async () => {
    answerPath(API.habits.skip('skipped'), () => Response.json({ error: 'Skip failed' }, { status: 400 }))
    seed([completeList()], [dueToday('skipped'), dueToday('last')])
    const actions = renderActions()

    await act(async () => { await expect(actions.current.skip.mutateAsync({ habitId: 'skipped' })).rejects.toThrow('Skip failed') })
    expect(cachedHabits(completeList())[0]).not.toHaveProperty('__optimisticSkip')
    await act(async () => { await actions.current.log.mutateAsync({ habitId: 'last', intent: 'log' }) })

    expect(celebrations()).toEqual([])
  })

  it('celebrates once after deleting a due habit before logging the last one', async () => {
    answerPath(API.habits.delete('deleted'), noContent)
    const count = habitKeys.listTotalCount(todayFilters())
    seed([completeList()], [dueToday('deleted'), dueToday('last')])
    seed([count], 2)
    const actions = renderActions()

    await act(async () => { await actions.current.remove.mutateAsync('deleted') })
    expect(client.getQueryData(count)).toBe(1)
    await act(async () => { await actions.current.log.mutateAsync({ habitId: 'last', intent: 'log' }) })

    expect(celebrations()).toEqual([['all-done', { count: 1 }]])
  })

  it('restores the Today count when deleting a due habit fails', async () => {
    answerPath(API.habits.delete('deleted'), () => Response.json({ error: 'Delete failed' }, { status: 400 }))
    const count = habitKeys.listTotalCount(todayFilters())
    seed([completeList()], [dueToday('deleted'), dueToday('kept')])
    seed([count], 2)
    const actions = renderActions()

    await act(async () => { await expect(actions.current.remove.mutateAsync('deleted')).rejects.toThrow('Delete failed') })

    expect(client.getQueryData(count)).toBe(2)
    expect(cachedHabits(completeList()).map((item) => item.id)).toEqual(['deleted', 'kept'])
  })
})
