import { CancelledError, QueryClient as CoreQueryClient } from '@tanstack/query-core'
import { createMoveInventoryFixture } from '@orbit/shared/__tests__/move-inventory-fixtures'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import reminderWire from '@orbit/shared/test-support/fixtures/habit-reminder-wire.json'
import { createHabitViewItems, createHabitViewScheduleItems } from '@orbit/shared/__tests__/habit-view-fixtures'
import { buildHabitDateBuckets, canLogHabitOnDate, normalizeHabitQueryData } from '@orbit/shared/utils'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockHabit, createMockHabitScheduleChild, createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { habitKeys, resetAccountQueries } from '@orbit/shared/query'
import { useAuthStore } from '@/stores/auth-store'

import {
  useHabits,
  useSearchHabits,
  useHabitDetail,
  useHabitMetrics,
  useHabitLogs,
  useHabitFullDetail,
  useTotalHabitCount,
  useHabitCountLoaded,
} from '@/hooks/use-habit-queries'

const validMetrics = {
  weeklyCompletionRate: 85,
  monthlyCompletionRate: 70,
  currentStreak: 5,
  longestStreak: 14,
  totalCompletions: 100,
  lastCompletedDate: null,
}
const validDetail = { ...createMockHabit({ id: 'h-1' }), children: [] }
const validLogs = [{ id: 'log-1', date: '2025-01-15', value: 1, createdAtUtc: '2025-01-15T10:00:00Z' }]
const validFullDetail = { habit: validDetail, metrics: validMetrics, logs: validLogs }
const invalidMetricsBodies = [
  { label: 'empty body', body: {} },
  ...Object.keys(validMetrics).map((field) => ({
    label: `missing ${field}`,
    body: Object.fromEntries(Object.entries(validMetrics).filter(([key]) => key !== field)),
  })),
  { label: 'wrong completion rate type', body: { ...validMetrics, monthlyCompletionRate: '70' } },
]

const TestRenderer = require('react-test-renderer')

interface CapturedQuery {
  queryKey: readonly unknown[]
  queryFn: (context?: { signal: AbortSignal }) => unknown
  enabled?: boolean
  refetchInterval?: () => number | false
  refetchOnWindowFocus?: boolean
  refetchOnReconnect?: boolean | 'always'
  select?: (data: unknown) => unknown
}

let queryClient: CoreQueryClient

const mocks = vi.hoisted(() => {
  return {
    captured: [] as CapturedQuery[],
    respond: vi.fn(),
    refetch: vi.fn(),
    useQuery: vi.fn((options: CapturedQuery) => {
      queryClient.getQueryCache().build(queryClient, options)
      const queryFn = options.queryFn
      if (typeof queryFn === 'function') mocks.captured.push({ ...options, queryFn: (context) => queryFn(context ?? { signal: new AbortController().signal }) })
      return { data: undefined, isLoading: false, isSuccess: false, isError: false, refetch: mocks.refetch }
    }),
  }
})

vi.mock('@tanstack/react-query', async importOriginal => ({
  ...await importOriginal<typeof import('@tanstack/react-query')>(),
  useQuery: mocks.useQuery,
  useQueryClient: () => queryClient,
}))

interface RecordedRequest {
  url: string
  signal: AbortSignal | null | undefined
}

const requests: RecordedRequest[] = []
const requestedUrls = () => requests.map((request) => request.url)
const setAuthenticated = (isAuthenticated: boolean) => useAuthStore.setState({ isAuthenticated })
const publishedData = () => queryClient.getQueriesData({ queryKey: habitKeys.all }).filter(([, data]) => data !== undefined)

function renderHookCapture<Value>(useHook: () => Value): { current: Value | undefined } {
  const captured: { current: Value | undefined } = { current: undefined }
  function Probe() {
    captured.current = useHook()
    return null
  }
  TestRenderer.act(() => {
    TestRenderer.create(React.createElement(Probe))
  })
  return captured
}

function lastQuery(): CapturedQuery {
  const query = mocks.captured.at(-1)
  if (!query) throw new Error('no query captured')
  return query
}

beforeEach(() => {
  mocks.captured = []
  mocks.respond.mockReset()
  mocks.refetch.mockReset()
  mocks.useQuery.mockClear()
  requests.length = 0
  setAuthenticated(true)
  queryClient = new CoreQueryClient()
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url)
    const path = `${url.pathname}${url.search}`
    requests.push({ url: path, signal: init?.signal })
    return Response.json(await mocks.respond(path))
  })
})

afterEach(() => {
  queryClient.clear()
  vi.unstubAllGlobals()
})

describe('useHabits (mobile query hook)', () => {
  it.each([false, true])('loads every unfiltered inventory page, General=%s', async (isGeneral) => {
    const fixture = createMoveInventoryFixture('2026-09-12')
    mocks.respond.mockImplementation((url: string) => Promise.resolve(fixture.response(url)))
    renderHookCapture(() => useHabits(isGeneral ? { isGeneral: true } : {}))
    const items = await lastQuery().queryFn() as HabitScheduleItem[]
    const normalized = normalizeHabitQueryData(items)
    const expected = isGeneral ? ['general-one', 'general-two', 'general-child']
      : fixture.optionIds.filter((id): id is string => id !== null && !id.startsWith('general')).concat(['finished', 'finished-child'])
    expect(new Set(normalized.habitsById.keys())).toEqual(new Set(expected))
    expect(requestedUrls()).toEqual(isGeneral
      ? ['/api/habits?isGeneral=true&pageSize=200', '/api/habits?isGeneral=true&page=2&pageSize=200']
      : ['/api/habits?pageSize=200', '/api/habits?page=2&pageSize=200'])
  })

  it.each([false, true])('never publishes a first inventory page after a later failure, General=%s', async (isGeneral) => {
    const fixture = createMoveInventoryFixture('2026-09-12')
    mocks.respond.mockImplementation((url: string) => {
      if (url.includes('page=2')) return Promise.reject(new Error('page unavailable'))
      return Promise.resolve(fixture.response(url))
    })
    renderHookCapture(() => useHabits(isGeneral ? { isGeneral: true } : {}))
    await expect(lastQuery().queryFn()).rejects.toThrow('page unavailable')
    expect(publishedData()).toEqual([])
  })

  it.each([
    { mode: 'signed-in', isGeneral: false, warm: false }, { mode: 'signed-out', isGeneral: false, warm: false },
    { mode: 'signed-in', isGeneral: true, warm: true }, { mode: 'signed-out', isGeneral: false, warm: true },
  ] as const)('rejects a late inventory page across actual $mode reset, General=$isGeneral warm=$warm', async ({ mode, isGeneral, warm }) => {
    const fixture = createMoveInventoryFixture('2026-09-12')
    const filters = isGeneral ? { isGeneral: true } : {}
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    mocks.respond.mockImplementation(async (url: string) => {
      if (url.includes('page=2')) await held
      return fixture.response(url)
    })
    renderHookCapture(() => useHabits(filters))
    const client = new CoreQueryClient({ defaultOptions: { queries: { retry: false } } })
    if (warm) client.setQueryData(habitKeys.list(filters), (isGeneral ? fixture.general : fixture.scheduled).flat())
    const pending = client.fetchQuery({ queryKey: lastQuery().queryKey, queryFn: lastQuery().queryFn }).catch((error: unknown) => error)
    await vi.waitFor(() => expect(requests).toHaveLength(2))
    advanceAccountGeneration()
    await resetAccountQueries(client, mode)
    release()
    await held
    expect(await pending).toBeInstanceOf(CancelledError)
    expect(publishedData()).toEqual([])
    expect(client.getQueryData(habitKeys.list(filters))).toBeUndefined()
    mocks.respond.mockResolvedValue({ items: [createMockHabitScheduleItem({ id: 'next-account' })], page: 1, pageSize: 200, totalCount: 1, totalPages: 1 })
    const items = await client.fetchQuery({ queryKey: lastQuery().queryKey, queryFn: lastQuery().queryFn })
    expect(Array.from(normalizeHabitQueryData(items as HabitScheduleItem[]).habitsById.keys())).toEqual(['next-account'])
    client.clear()
  })

  it('starts the first list and schedule reads before either resolves', async () => {
    const today = '2026-09-12'
    const pending: { url: string; resolve: (page: unknown) => void }[] = []
    mocks.respond.mockImplementation((url: string) => new Promise((resolve) => { pending.push({ url, resolve }) }))
    renderHookCapture(() => useHabits({}, { scheduleDate: today }))
    const loading = lastQuery().queryFn()
    await vi.waitFor(() => expect(pending).toHaveLength(2))
    expect(pending.some(({ url }) => url.includes('dateFrom='))).toBe(true)
    for (const request of pending) {
      const items = request.url.includes('dateFrom=') ? createHabitViewScheduleItems(today) : createHabitViewItems(today, 'all')
      request.resolve({ items, page: 1, pageSize: 200, totalCount: items.length, totalPages: 1 })
    }
    const items = await loading as HabitScheduleItem[]
    expect(normalizeHabitQueryData(items).habitsById.get('overdue')?.isOverdue).toBe(true)
  })

  it('enriches undated Todos membership with dated overdue and schedule facts', async () => {
    const today = '2026-09-12'
    mocks.respond.mockImplementation((url: string) => {
      const items = url.includes('dateFrom=') ? createHabitViewScheduleItems(today) : createHabitViewItems(today, 'all')
      return Promise.resolve({ items, page: 1, pageSize: 200, totalCount: items.length, totalPages: 1 })
    })
    renderHookCapture(() => useHabits({}, { scheduleDate: today }))
    const items = await lastQuery().queryFn() as HabitScheduleItem[]
    const habits = normalizeHabitQueryData(items)
    expect(habits.habitsById.has('future')).toBe(true)
    expect(habits.childrenByParent.get('parent')).toEqual(['future-child', 'today-child'])
    const overdue = habits.habitsById.get('overdue')!
    expect(buildHabitDateBuckets([overdue], today)[0]?.key).toBe('__overdue__')
    expect(canLogHabitOnDate(overdue, today, today)).toBe(true)
    expect(canLogHabitOnDate(habits.habitsById.get('parent')!, today, today)).toBe(true)
  })

  it('keys the query on the filters and defaults to a large page size', async () => {
    mocks.respond.mockResolvedValue({ items: [], page: 1, pageSize: 200, totalCount: 0, totalPages: 1 })

    renderHookCapture(() => useHabits({}))

    const query = lastQuery()
    expect(query.queryKey).toEqual(habitKeys.list({}))

    await query.queryFn()
    expect(requestedUrls()).toEqual(['/api/habits?pageSize=200'])
  })

  it('does not override the page size for date-bounded single-day queries', async () => {
    mocks.respond.mockResolvedValue({ items: [], page: 1, pageSize: 50, totalCount: 0, totalPages: 1 })

    renderHookCapture(() => useHabits({ dateFrom: '2025-01-01', dateTo: '2025-01-01' }))

    await lastQuery().queryFn()
    expect(requestedUrls()).toEqual(['/api/habits?dateFrom=2025-01-01&dateTo=2025-01-01'])
  })

  it('records the total for a complete Today query with one full page', async () => {
    const filters = { dateFrom: '2025-01-01', dateTo: '2025-01-01', includeOverdue: true }
    mocks.respond.mockResolvedValue({ items: Array.from({ length: 50 }, (_, index) => createMockHabitScheduleItem({ id: `habit-${index}` })),
      page: 1, pageSize: 50, totalCount: 50, totalPages: 1 })

    renderHookCapture(() => useHabits(filters, { completeDay: true }))
    await lastQuery().queryFn()

    expect(queryClient.getQueryData(habitKeys.listTotalCount(filters))).toBe(50)
  })

  it('loads a detail parent on page two without changing ordinary day queries', async () => {
    const filters = { dateFrom: '2025-01-01', dateTo: '2025-01-01' }
    mocks.respond.mockResolvedValueOnce({ items: [createMockHabitScheduleItem({ id: 'other' })], page: 1, pageSize: 50, totalCount: 2, totalPages: 2 })
      .mockResolvedValueOnce({ items: [createMockHabitScheduleItem({ id: 'parent', children: [createMockHabitScheduleChild({ id: 'child' })] })], page: 2, pageSize: 50, totalCount: 2, totalPages: 2 })
      .mockResolvedValueOnce({ items: [createMockHabitScheduleItem({ id: 'other' })], page: 1, pageSize: 50, totalCount: 2, totalPages: 2 })
    renderHookCapture(() => useHabits(filters, { completeDay: true }))
    const detailQuery = lastQuery()
    expect((await detailQuery.queryFn() as { id: string }[]).map((item) => item.id)).toEqual(['other', 'parent'])
    renderHookCapture(() => useHabits(filters))
    expect(lastQuery().queryKey).not.toEqual(detailQuery.queryKey)
    expect((await lastQuery().queryFn() as { id: string }[]).map((item) => item.id)).toEqual(['other'])
    expect(requests).toHaveLength(3)
  })
})

describe('useHabits refetch behavior', () => {
  it('does not install a periodic refetch for single-day habit lists', () => {
    renderHookCapture(() => useHabits({ dateFrom: '2025-01-01', dateTo: '2025-01-01' }))
    expect(lastQuery().refetchInterval).toBeUndefined()
    expect(lastQuery().refetchOnWindowFocus).toBeUndefined()
    expect(lastQuery().refetchOnReconnect).toBe(true)
  })
})

describe('useHabitDetail (mobile)', () => {
  it('fetches habit detail when id is provided', async () => {
    mocks.respond.mockResolvedValue(validDetail)

    renderHookCapture(() => useHabitDetail('h-1'))
    const query = lastQuery()

    expect(query.queryKey).toEqual(habitKeys.detail('h-1'))
    expect(query.enabled).toBe(true)

    await expect(query.queryFn()).resolves.toMatchObject({ id: 'h-1', title: 'Exercise' })
    expect(requests).toEqual([{ url: '/api/habits/h-1', signal: expect.any(AbortSignal) }])
  })

  it('does not enable the query when id is null', () => {
    renderHookCapture(() => useHabitDetail(null))
    expect(lastQuery().enabled).toBe(false)
  })

  it('stays disabled while a deleted marker holds the habit, and the retry drops that one marker before it reads', () => {
    queryClient.getQueryCache().build(queryClient, { queryKey: habitKeys.deleted('h-1') }).setData(['h-1', 'h-2'])
    queryClient.getQueryCache().build(queryClient, { queryKey: habitKeys.deleted('h-2') }).setData(['h-1', 'h-2'])
    const hook = renderHookCapture(() => useHabitDetail('h-1'))
    expect(lastQuery().enabled).toBe(false)
    void hook.current!.retry()
    expect(queryClient.getQueryData(habitKeys.deleted('h-1'))).toBeUndefined()
    expect(queryClient.getQueryData(habitKeys.deleted('h-2'))).toEqual(['h-1', 'h-2'])
    expect(mocks.refetch).toHaveBeenCalledTimes(1)
  })
})

describe('useHabitMetrics (mobile)', () => {
  it('fetches metrics from the metrics endpoint', async () => {
    mocks.respond.mockResolvedValue({
      weeklyCompletionRate: 85,
      monthlyCompletionRate: 70,
      currentStreak: 5,
      longestStreak: 14,
      totalCompletions: 100,
      lastCompletedDate: null,
    })

    renderHookCapture(() => useHabitMetrics('h-1'))
    await expect(lastQuery().queryFn()).resolves.toEqual(validMetrics)
    expect(requests).toEqual([{ url: '/api/habits/h-1/metrics', signal: expect.any(AbortSignal) }])
  })

  it('does not enable the query when id is null', () => {
    renderHookCapture(() => useHabitMetrics(null))
    expect(lastQuery().enabled).toBe(false)
  })
})

describe('useHabitLogs (mobile)', () => {
  it('fetches logs from the logs endpoint', async () => {
    mocks.respond.mockResolvedValue(validLogs)

    renderHookCapture(() => useHabitLogs('h-1'))
    await expect(lastQuery().queryFn()).resolves.toEqual(validLogs)
    expect(requests).toEqual([{ url: '/api/habits/h-1/logs', signal: expect.any(AbortSignal) }])
  })

  it('does not enable the query when id is null', () => {
    renderHookCapture(() => useHabitLogs(null))
    expect(lastQuery().enabled).toBe(false)
  })
})

describe('useHabitFullDetail (mobile)', () => {
  it('fetches the full detail endpoint', async () => {
    mocks.respond.mockResolvedValue(validFullDetail)

    renderHookCapture(() => useHabitFullDetail('h-1'))
    const query = lastQuery()
    expect(query.queryKey).toEqual(habitKeys.fullDetail('h-1'))

    await expect(query.queryFn()).resolves.toMatchObject({ habit: { id: 'h-1', title: 'Exercise' }, metrics: validMetrics, logs: validLogs })
    expect(requests).toEqual([{ url: '/api/habits/h-1/detail', signal: expect.any(AbortSignal) }])
  })

  it('does not enable the query when id is null', () => {
    renderHookCapture(() => useHabitFullDetail(null))
    expect(lastQuery().enabled).toBe(false)
  })
})

describe('useTotalHabitCount (mobile)', () => {
  it('reads the lightweight count endpoint when authenticated', async () => {
    mocks.respond.mockResolvedValue({ count: 42 })

    renderHookCapture(() => useTotalHabitCount())
    const query = lastQuery()
    expect(query.queryKey).toEqual(habitKeys.count())
    expect(query.enabled).toBe(true)

    await query.queryFn()
    expect(requestedUrls()).toEqual(['/api/habits/count'])
  })

  it('does not enable the query when unauthenticated', () => {
    setAuthenticated(false)

    renderHookCapture(() => useTotalHabitCount())
    expect(lastQuery().enabled).toBe(false)
  })
})

describe('useHabits pagination + accessors', () => {
  it('fetches and concatenates every page for an unbounded multi-page list', async () => {
    mocks.respond
      .mockResolvedValueOnce({ items: [createMockHabitScheduleItem({ id: 'a' })], page: 1, pageSize: 200, totalCount: 2, totalPages: 2 })
      .mockResolvedValueOnce({ items: [createMockHabitScheduleItem({ id: 'b' })], page: 2, pageSize: 200, totalCount: 2, totalPages: 2 })

    renderHookCapture(() => useHabits({}))
    const items = (await lastQuery().queryFn()) as { id: string }[]

    expect(items.map((item) => item.id)).toEqual(['a', 'b'])
    expect(requests).toHaveLength(2)
  })

  it('returns an empty child list before habit data has loaded', () => {
    let api: ReturnType<typeof useHabits> | null = null
    function Probe() {
      api = useHabits({})
      return null
    }
    TestRenderer.act(() => {
      TestRenderer.create(React.createElement(Probe))
    })
    expect(api!.getChildren('missing-parent')).toEqual([])
  })
})

describe('useHabitCountLoaded (mobile)', () => {
  it('reports zero and not-loaded until the count query settles', () => {
    let loaded: ReturnType<typeof useHabitCountLoaded> | null = null
    function Probe() {
      loaded = useHabitCountLoaded()
      return null
    }
    TestRenderer.act(() => {
      TestRenderer.create(React.createElement(Probe))
    })
    expect(loaded).toEqual({ count: 0, isLoaded: false })
  })
})

it('loads only the requested search page and preserves its totals', async () => {
  const response = { items: [{ ...createMockHabit({ id: 'last' }), children: [], linkedGoals: [] }], page: 2, pageSize: 20, totalCount: 21, totalPages: 2 }
  mocks.respond.mockResolvedValue(response)
  renderHookCapture(() => useSearchHabits({ search: 'walk', page: 2, pageSize: 20 }))
  const query = lastQuery()
  const page = await query.queryFn()
  expect(query.select?.(page)).toMatchObject({ totalCount: 21, totalPages: 2, currentPage: 2 })
  expect(requestedUrls()).toEqual(['/api/habits?search=walk&page=2&pageSize=20'])
})

describe('habit detail response validation', () => {
  beforeEach(() => {
    mocks.respond.mockReset()
  })


  it.each([
    { label: 'empty habit page', body: {} },
    { label: 'missing page totals', body: { items: [] } },
    { label: 'invalid scheduled habit', body: { items: [{}], page: 1, pageSize: 200, totalCount: 1, totalPages: 1 } },
  ])('rejects $label used by habit detail', async ({ body }) => {
    mocks.respond.mockResolvedValue(body)
    renderHookCapture(() => useHabits({}))
    await expect(lastQuery().queryFn()).rejects.toMatchObject({ name: 'ZodError' })
  })

  it('rejects an invalid later habit page', async () => {
    const firstPage = { items: [createMockHabitScheduleItem()], page: 1, pageSize: 1, totalCount: 2, totalPages: 2 }
    mocks.respond.mockResolvedValueOnce(firstPage).mockResolvedValueOnce({})
    renderHookCapture(() => useHabits({}))
    await expect(lastQuery().queryFn()).rejects.toMatchObject({ name: 'ZodError' })
  })

  it.each(invalidMetricsBodies)('rejects metrics with $label', async ({ body }) => {
    mocks.respond.mockResolvedValue(body)
    renderHookCapture(() => useHabitMetrics('h-1'))
    await expect(lastQuery().queryFn()).rejects.toMatchObject({ name: 'ZodError' })
  })

  it.each([
    { label: 'habit detail', hook: useHabitDetail, body: {} },
    { label: 'logs container', hook: useHabitLogs, body: {} },
    { label: 'log entry', hook: useHabitLogs, body: [{}] },
    { label: 'full detail container', hook: useHabitFullDetail, body: {} },
    { label: 'nested habit', hook: useHabitFullDetail, body: { ...validFullDetail, habit: {} } },
    { label: 'nested metrics', hook: useHabitFullDetail, body: { ...validFullDetail, metrics: {} } },
    { label: 'nested logs', hook: useHabitFullDetail, body: { ...validFullDetail, logs: [{}] } },
  ])('rejects invalid $label', async ({ hook, body }) => {
    mocks.respond.mockResolvedValue(body)
    renderHookCapture(() => hook('h-1'))
    await expect(lastQuery().queryFn()).rejects.toMatchObject({ name: 'ZodError' })
  })

  it.each([
    { label: 'metrics', hook: useHabitMetrics },
    { label: 'habit detail', hook: useHabitDetail },
    { label: 'logs', hook: useHabitLogs },
    { label: 'full detail', hook: useHabitFullDetail },
  ])('propagates a failed $label request', async ({ hook }) => {
    const failure = new Error('Request failed')
    mocks.respond.mockRejectedValue(failure)
    renderHookCapture(() => hook('h-1'))
    await expect(lastQuery().queryFn()).rejects.toBe(failure)
  })
})


describe('serialized reminder reads through the mobile queries', () => {
  it('loads list, detail and full detail with canonical reminders', async () => {
    mocks.respond.mockImplementation((url: string) => Promise.resolve(
      url.endsWith('/detail') ? reminderWire.HabitFullDetailResponse
        : url.includes('?') ? reminderWire['PaginatedResponse`1'] : reminderWire.HabitDetailResponse))
    const reminders = { scheduledReminders: [{ when: 'same_day' }, { when: 'day_before' }], relativeReminders: [{ when: 'same_day' }, { when: 'day_before' }] }
    renderHookCapture(() => useHabits({}))
    await expect(lastQuery().queryFn()).resolves.toMatchObject([reminders])
    renderHookCapture(() => useHabitDetail('reminder'))
    await expect(lastQuery().queryFn()).resolves.toMatchObject(reminders)
    renderHookCapture(() => useHabitFullDetail('reminder'))
    await expect(lastQuery().queryFn()).resolves.toMatchObject({ habit: reminders })
    expect(requests).toHaveLength(3)
  })
})
