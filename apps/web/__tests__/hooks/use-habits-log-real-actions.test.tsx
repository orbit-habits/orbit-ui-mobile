import React from 'react'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, QueryObserver, useQuery, type QueryKey } from '@tanstack/react-query'
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { gamificationKeys, goalKeys, HABIT_LIST_PAGE_SIZE, habitKeys, profileKeys, tagKeys } from '@orbit/shared/query'
import { createMockHabitScheduleItem, createMockProfile, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import type { CalendarMonthResponse, HabitScheduleItem } from '@orbit/shared/types/habit'
import { buildCalendarDayMap, buildChildrenIndex, buildHabitRing, formatAPIDate, getAllDoneOnDate, habitListQueryFilters, normalizeHabits } from '@orbit/shared/utils'
import { ACCOUNT_A_ACCESS_TOKEN, makeAccessToken } from '@/__tests__/helpers/auth-token'
import { throughBffRoute } from '@/__tests__/support/bff-route-fetch'
import { HabitListCard } from '@/components/chat/habit-list-card'
import { useBulkLogHabits, useBulkSkipHabits, useCreateHabit, useDeleteHabit, useHabitLogs, useHabits, useLogHabit, useRestoreHabit, useSkipHabit } from '@/hooks/use-habits'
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
const noop = () => {}
const appRouter: AppRouterInstance = { back: noop, forward: noop, refresh: noop, push: noop, replace: noop, prefetch: noop, bfcacheId: '_b_0_' }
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
const paginated = (items: HabitScheduleItem[]) => Response.json({ items, page: 1, pageSize: 50, totalCount: items.length, totalPages: 1 })
const bulkSucceeded = (extra: object = {}) => Response.json({ results: [{ index: 0, status: 'Success', habitId: 'h-1', error: null, ...extra }] })
const answerPath = (path: string, respond: () => Response | Promise<Response>) =>
  fetchMock.mockImplementation(async (input) => (new URL(input as string).pathname === path ? respond() : logged()))
const todayFilters = () => ({ dateFrom: formatAPIDate(new Date()), dateTo: formatAPIDate(new Date()), includeOverdue: true })
const completeList = () => habitKeys.list({ ...todayFilters(), completeDay: true })
const dueToday = (id: string, overrides: Partial<HabitScheduleItem> = {}) =>
  createMockHabitScheduleItem({ id, dueDate: formatAPIDate(new Date()), scheduledDates: [formatAPIDate(new Date())], ...overrides })
const cachedHabits = (key: QueryKey) => client.getQueryData<HabitScheduleItem[]>(key) ?? []
const holdFetch = () => {
  let answer!: (response: Response) => void
  fetchMock.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
  return (response: Response) => answer(response)
}
const calendarMonth = (date: string, habitIds = ['h-1']): CalendarMonthResponse => ({
  habits: habitIds.map((id) => createMockHabitScheduleItem({ id, dueDate: date, scheduledDates: [date] })),
  logs: Object.fromEntries(habitIds.map((id) => [id, []])),
})
const calendarStatus = (key: ReturnType<typeof habitKeys.calendar>, date: string, habitId = 'h-1', now = new Date('2025-01-16T12:00:00Z')) => {
  const calendar = client.getQueryData<CalendarMonthResponse>(key)
  return calendar && buildCalendarDayMap(calendar, { from: date, to: date }, now).get(date)?.find((entry) => entry.habitId === habitId)?.status
}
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
  vi.stubGlobal('fetch', throughBffRoute(fetchMock))
  fetchMock.mockReset().mockImplementation(async () => logged())
  analytics.capture.mockClear()
  session.token = ACCOUNT_A_ACCESS_TOKEN
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
  useAppToastStore.setState({ currentToast: null, queue: [] })
  useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '', lastCreatedHabitId: null })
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
    ['an unmapped refusal', async () => Response.json({ error: 'Refused' }, { status: 400 }), en.habits.detail.logError],
  ])('shows one generic mapped error for %s', async (_name, respond, message) => {
    fetchMock.mockImplementation(respond)

    await expect(logHabit({ intent: 'unlog' })).rejects.toBeInstanceOf(Error)

    expect(toasts()).toMatchObject([{ message, actionLabel: en.common.dismiss }])
  })

  // WHY: a check that cannot reach the API is no refusal: it waits in the browser and the notice of the kept checks names it, https://github.com/orbit-habits/orbit-tickets/issues/3160
  it('keeps a check that cannot reach the API in the browser, with no error', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError('fetch failed')))

    await expect(logHabit({ intent: 'unlog' })).resolves.toBeUndefined()

    expect(toasts()).toEqual([])
    expect(Object.keys(localStorage).filter((key) => key.startsWith('orbit_kept_checks:'))).toHaveLength(1)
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

    await waitFor(() => expect(staleKeys()).toEqual([...stale, habitKeys.list({})]))
    expect(readList).toHaveBeenCalledTimes(1)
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

  it('rechecks an incomplete Today list when the log refetch settles', async () => {
    let fetches = 0
    let releaseRefetch!: () => void
    await client.fetchQuery({ queryKey: completeList(), queryFn: async () => {
      fetches += 1
      if (fetches > 1) {
        await new Promise<void>((resolve) => { releaseRefetch = resolve })
        seed([habitKeys.listTotalCount(todayFilters())], 1)
      }
      return [dueToday('last', { isLoggedInRange: fetches > 1 })]
    } })
    seed([habitKeys.listTotalCount(todayFilters())], 2)

    await logHabit({ habitId: 'last' })
    await waitFor(() => expect(fetches).toBe(2))
    expect(celebrations()).toEqual([])
    await act(async () => { releaseRefetch() })
    await waitFor(() => expect(celebrations()).toEqual([['all-done', { count: 1 }]]))
  })

  it('celebrates once after creating and logging a due habit before the create refetch settles', async () => {
    const today = formatAPIDate(new Date())
    seed([completeList()], [dueToday('original', { isLoggedInRange: true })])
    seed([habitKeys.listTotalCount(todayFilters())], 1)
    let releaseCreateRefetch: (() => void) | undefined
    let listReads = 0
    fetchMock.mockImplementation(async (input, init) => {
      const path = new URL(input as string, 'http://localhost').pathname
      if (init?.method === 'POST' && path === API.habits.create) return Response.json({ id: 'created' })
      if (init?.method === 'POST') return logged()
      listReads += 1
      if (listReads === 1) return new Promise<void>((resolve) => { releaseCreateRefetch = resolve }).then(() => paginated([]))
      return paginated([dueToday('original', { isLoggedInRange: true }), dueToday('created', { isLoggedInRange: true })])
    })
    const { result } = renderHook(() => ({
      habits: useHabits(todayFilters(), undefined, { completeDay: true }), create: useCreateHabit(), log: useLogHabit(),
    }), { wrapper })
    try {
      await act(async () => { await result.current.create.mutateAsync({ title: 'Created', dueDate: today }) })
      await waitFor(() => expect(listReads).toBe(1))
      await act(async () => { await result.current.log.mutateAsync({ habitId: 'created', intent: 'log' }) })
      await waitFor(() => expect(celebrations()).toEqual([['all-done', { count: 2 }]]))
      expect(useUIStore.getState().lastCreatedHabitId).toBe('created')
    } finally {
      releaseCreateRefetch?.()
    }
  })

  it('celebrates after the first flexible log before the weekly target is met', async () => {
    seed([completeList()], [dueToday('flexible', { isFlexible: true, flexibleTarget: 2, flexibleCompleted: 0 })])
    expect(celebrations()).toEqual([])
    await logHabit({ habitId: 'flexible' })
    expect(cachedHabits(completeList())[0]?.flexibleCompleted).toBe(1)
    expect(celebrations()).toEqual([['all-done', { count: 1 }]])
  })

  it('does not celebrate from a first page with an unseen due habit', async () => {
    seed([completeList()], Array.from({ length: HABIT_LIST_PAGE_SIZE }, (_, index) => dueToday(`habit-${index}`, { isLoggedInRange: index < HABIT_LIST_PAGE_SIZE - 1 })))
    await logHabit({ habitId: `habit-${HABIT_LIST_PAGE_SIZE - 1}` })
    expect(celebrations()).toEqual([])
  })

  it('celebrates after the final log in a complete 51-item Today list', async () => {
    const filters = { ...todayFilters(), includeGeneral: true }
    seed([habitKeys.list({ ...filters, completeDay: true })], [
      ...Array.from({ length: 51 }, (_, index) => dueToday(`habit-${index}`, { isLoggedInRange: index < 50 })),
      dueToday('general', { isGeneral: true, scheduledDates: [] }),
    ])
    seed([habitKeys.listTotalCount(filters)], 51)
    await logHabit({ habitId: 'habit-50' })
    expect(celebrations()).toEqual([['all-done', { count: 51 }]])
  })

  it('does not count a skipped occurrence when another log finishes Today', async () => {
    const today = formatAPIDate(new Date())
    seed([completeList()], [
      dueToday('logged', { isLoggedInRange: true }),
      dueToday('skipped', { instances: [{ date: today, status: 'Completed', logId: 'skip-log' }] }),
      dueToday('open'),
    ])
    await logHabit({ habitId: 'open' })
    expect(celebrations()).toEqual([['all-done', { count: 2 }]])
  })

  it('reads at once only what the screen shows, and a destination reads its stale data when it mounts', async () => {
    const keys = [gamificationKeys.profile(), habitKeys.logs('parent'), habitKeys.retrospective('month'), habitKeys.calendar('2026-12-01', '2026-12-31')]
    const reads = keys.map(() => vi.fn(async () => ({ habits: [], logs: {} })))
    const mount = (index: number) => renderHook(() => useQuery({ queryKey: keys[index]!, queryFn: reads[index], staleTime: Infinity }), { wrapper })
    const idle = () => waitFor(() => expect(client.isFetching()).toBe(0))
    seed([goalKeys.lists()])
    for (const index of [0, 1, 2]) mount(index)
    mount(3).unmount()
    await idle()

    await logHabit()
    await idle()
    expect(reads.map((read) => read.mock.calls.length)).toEqual([1, 2, 2, 1])
    expect(staleKeys()).toEqual([keys[0], keys[3]])
    mount(3)
    await waitFor(() => expect(reads[3]).toHaveBeenCalledTimes(2))
    await logHabit({ intent: 'unlog' })
    await waitFor(() => expect(reads[0]).toHaveBeenCalledTimes(2))
    expect(client.getQueryState(goalKeys.lists())?.isInvalidated).toBe(false)
  })

  it.each(['log', 'unlog'] as const)('shows the detail %s before the log action settles and restores it on failure', async (intent) => {
    let answer!: (response: Response) => void
    fetchMock.mockImplementation(() => new Promise((resolve) => { answer = resolve }))
    const date = '2025-01-15'
    const initialLogs = intent === 'log' ? [] : [{ id: 'server-log-1', date, value: 1, createdAtUtc: '2025-01-15T09:30:00Z' }]
    const habit = createMockHabitScheduleItem({ id: 'h-1', dueDate: date, scheduledDates: [date] })
    seed([habitKeys.detail('h-1')], habit)
    seed([habitKeys.logs('h-1')], initialLogs)
    const { result } = renderHook(() => ({ logs: useHabitLogs('h-1'), log: useLogHabit() }), { wrapper })
    const detailState = () => {
      const logs = result.current.logs.data ?? []
      return {
        stripDay: buildHabitRing(habit, logs, new Date(2025, 0, 15), 1).points.at(-1),
      }
    }
    const before = detailState()
    let pending!: Promise<unknown>
    act(() => { pending = result.current.log.mutateAsync({ habitId: 'h-1', date, intent }) })

    await waitFor(() => expect(requests()).toEqual([['POST', API.habits.log('h-1'), JSON.stringify({ date })]]))
    await waitFor(() => expect(detailState().stripDay).not.toBe(before.stripDay))
    expect(result.current.log.isPending).toBe(true)

    await act(async () => {
      answer(Response.json({ error: 'Log failed' }, { status: 400 }))
      await expect(pending).rejects.toThrow('Log failed')
    })
    expect(client.getQueryData(habitKeys.logs('h-1'))).toEqual(initialLogs)
    await waitFor(() => expect(detailState()).toEqual(before))
    expect(toasts()).toMatchObject([{ message: en.habits.detail.logError, actionLabel: en.common.dismiss }])
  })

  it('updates a dated calendar row immediately and restores it when logging fails', async () => {
    const answer = holdFetch()
    const date = '2025-01-15'
    const key = habitKeys.calendar(date, date)
    seed([key], calendarMonth(date))
    const { result } = renderHook(() => useLogHabit(), { wrapper })
    expect(calendarStatus(key, date)).toBe('missed')

    let pending!: Promise<unknown>
    act(() => { pending = result.current.mutateAsync({ habitId: 'h-1', date, intent: 'log' }) })
    expect(calendarStatus(key, date)).toBe('completed')
    await waitFor(() => expect(requests()).toEqual([['POST', API.habits.log('h-1'), JSON.stringify({ date })]]))

    await act(async () => {
      answer(Response.json({ error: 'Log failed' }, { status: 400 }))
      await expect(pending).rejects.toThrow('Log failed')
    })
    expect(calendarStatus(key, date)).toBe('missed')
    expect(toasts()).toMatchObject([{ message: en.habits.detail.logError, actionLabel: en.common.dismiss }])
  })

  it('applies one log intent to overlapping calendar caches that disagree', async () => {
    const answer = holdFetch()
    const date = '2025-01-15'
    const dayKey = habitKeys.calendar(date, date)
    const monthKey = habitKeys.calendar('2025-01-01', '2025-01-31')
    const serverLog = { id: 'server-log-1', date, value: 1, createdAtUtc: '2025-01-15T09:30:00Z' }
    seed([dayKey], calendarMonth(date))
    seed([monthKey], { ...calendarMonth(date), logs: { 'h-1': [serverLog] } } satisfies CalendarMonthResponse)
    const { result } = renderHook(() => useLogHabit(), { wrapper })
    expect([calendarStatus(dayKey, date), calendarStatus(monthKey, date)]).toEqual(['missed', 'completed'])

    let pending!: Promise<unknown>
    act(() => { pending = result.current.mutateAsync({ habitId: 'h-1', date, intent: 'log' }) })
    expect([calendarStatus(dayKey, date), calendarStatus(monthKey, date)]).toEqual(['completed', 'completed'])
    expect(client.getQueryData<CalendarMonthResponse>(monthKey)?.logs['h-1']).toEqual([serverLog])
    await waitFor(() => expect(requests()).toEqual([['POST', API.habits.log('h-1'), JSON.stringify({ date })]]))
    await act(async () => { answer(logged()); await pending })
  })

  it('keeps pending mutation B optimistic when mutation A fails later', async () => {
    const answers = new Map<string, (response: Response) => void>()
    fetchMock.mockImplementation((input) => new Promise((resolve) => { answers.set(new URL(input as string).pathname, resolve) }))
    const date = '2025-01-15'
    const key = habitKeys.calendar(date, date)
    seed([key], calendarMonth(date, ['h-1', 'h-2']))
    const { result } = renderHook(() => useLogHabit(), { wrapper })

    let pendingA!: Promise<unknown>, pendingB!: Promise<unknown>
    act(() => {
      pendingA = result.current.mutateAsync({ habitId: 'h-1', date, intent: 'log' })
      pendingB = result.current.mutateAsync({ habitId: 'h-2', date, intent: 'log' })
    })
    expect([calendarStatus(key, date, 'h-1'), calendarStatus(key, date, 'h-2')]).toEqual(['completed', 'completed'])
    await waitFor(() => expect(requests()).toEqual([
      ['POST', API.habits.log('h-1'), JSON.stringify({ date })], ['POST', API.habits.log('h-2'), JSON.stringify({ date })],
    ]))

    await act(async () => {
      answers.get(API.habits.log('h-1'))!(Response.json({ error: 'Mutation A failed' }, { status: 400 }))
      await expect(pendingA).rejects.toThrow('Mutation A failed')
    })
    expect([calendarStatus(key, date, 'h-1'), calendarStatus(key, date, 'h-2')]).toEqual(['missed', 'completed'])
    expect(toasts()).toMatchObject([{ message: en.habits.detail.logError, actionLabel: en.common.dismiss }])

    await act(async () => {
      answers.get(API.habits.log('h-2'))!(Response.json({ logId: 'log-b', isFirstCompletionToday: false, currentStreak: 1 }))
      await pendingB
    })
    expect([calendarStatus(key, date, 'h-1'), calendarStatus(key, date, 'h-2')]).toEqual(['missed', 'completed'])
  })

  it('flips the Orbit check before the request resolves and rolls back a rejected log', async () => {
    const answer = holdFetch()
    const date = formatAPIDate(new Date())
    const filters = { dateFrom: date, dateTo: date, includeGeneral: true, includeOverdue: true }
    seed([habitKeys.list(habitListQueryFilters(filters, false))], [dueToday('h-1', { title: 'Exercise' })])
    seed([profileKeys.detail()], createMockProfile({ themePreference: 'dark', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }))
    const view = render(<AppRouterContext.Provider value={appRouter}><HabitListCard habitList={{
      scope: 'date', date, items: [{ id: 'h-1', title: 'Exercise', emoji: null, depth: 0, status: 'today', isBadHabit: false }],
    }} /></AppRouterContext.Provider>, { wrapper })

    fireEvent.click(screen.getByRole('button', { name: en.chat.habitList.log.replace('{name}', 'Exercise') }))
    await waitFor(() => expect(screen.getByRole('img', { name: en.chat.habitList.logged })).toHaveAttribute('data-status', 'done'))
    await waitFor(() => expect(requests()).toEqual([['POST', API.habits.log('h-1'), JSON.stringify({ date })]]))
    expect(screen.queryByRole('alert')).toBeNull()

    await act(async () => { answer(Response.json({ error: 'Request failed' }, { status: 400 })) })
    await waitFor(() => expect(screen.getByRole('img', { name: en.chat.habitList.pending })).toHaveAttribute('data-status', 'empty'))
    expect(screen.getByRole('alert')).toHaveTextContent(en.chat.liveBlock.error)
    expect(toasts()).toMatchObject([{ message: en.habits.detail.logError, actionLabel: en.common.dismiss }])
    view.unmount()
  })

  it('optimistically completes before query cancellation resolves', async () => {
    const answer = holdFetch()
    const today = formatAPIDate(new Date())
    const listKey = habitKeys.list({})
    const calendarKey = habitKeys.calendar(today, today)
    const otherKey = habitKeys.detail('h-2')
    let serverCompleted = false
    seed([listKey], [dueToday('h-1', { isCompleted: false })])
    seed([calendarKey], calendarMonth(today))
    let releaseReads!: () => void
    const heldRead = new Promise<void>((resolve) => { releaseReads = resolve })
    const staleReads = [
      client.fetchQuery({ queryKey: listKey, staleTime: 0, queryFn: () => heldRead.then(() => [dueToday('h-1', { isCompleted: serverCompleted })]) }).catch((error: unknown) => error),
      client.fetchQuery({ queryKey: calendarKey, staleTime: 0, queryFn: () => heldRead.then(() => calendarMonth(today)) }).catch((error: unknown) => error),
    ]
    const otherRead = client.fetchQuery({ queryKey: otherKey, queryFn: () => heldRead.then(() => dueToday('h-2')) }).catch((error: unknown) => error)
    const { result } = renderHook(() => useLogHabit(), { wrapper })

    let pending!: Promise<unknown>
    act(() => { pending = result.current.mutateAsync({ habitId: 'h-1', intent: 'log' }) })
    expect([cachedHabits(listKey)[0]?.isCompleted, calendarStatus(calendarKey, today, 'h-1', new Date())]).toEqual([true, 'completed'])
    expect([listKey, calendarKey, otherKey].map((key) => client.getQueryState(key)?.fetchStatus)).toEqual(['idle', 'idle', 'fetching'])

    await act(async () => { releaseReads(); await Promise.all([...staleReads, otherRead]) })
    expect([cachedHabits(listKey)[0]?.isCompleted, calendarStatus(calendarKey, today, 'h-1', new Date())]).toEqual([true, 'completed'])
    expect(client.getQueryData(otherKey)).toMatchObject({ id: 'h-2' })
    await waitFor(() => expect(requests()).toEqual([['POST', API.habits.log('h-1'), undefined]]))
    await act(async () => { serverCompleted = true; answer(logged()); await pending })
    expect(cachedHabits(listKey)[0]?.isCompleted).toBe(true)
  })
})
