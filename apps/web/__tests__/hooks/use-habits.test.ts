import { HabitListCard } from '@/components/chat/habit-list-card'
import { habitListQueryFilters } from '@orbit/shared/utils'
import { useAuthStore } from '@/stores/auth-store'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor, act, render, fireEvent, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider, QueryObserver, useQuery } from '@tanstack/react-query'
import React from 'react'
import { useHabits, useLogHabit, useSkipHabit, useCreateHabit, useDeleteHabit, useRestoreHabit, useUpdateHabit, useReorderHabits, useDuplicateHabit, useUpdateChecklist, useCreateSubHabit, useMoveHabitParent, useBulkCreateHabits, useBulkDeleteHabits, useBulkLogHabits, useBulkSkipHabits, useBulkMoveHabitParent } from '@/hooks/use-habits'
import { useHabitDetail, useHabitFullDetail, useHabitLogs, useHabitMetrics, useSearchHabits } from '@/hooks/use-habit-queries'
import { getTodayHabitList, habitKeys, goalKeys, gamificationKeys, profileKeys } from '@orbit/shared/query'
import { createApiClientError } from '@orbit/shared'
import { buildCalendarDayMap, buildChildrenIndex, buildHabitStripModel, formatAPIDate, getAllDoneOnDate, getReturningInterval, hasHabitScheduleOnDate, isHabitCompletedOnDate, normalizeHabits } from '@orbit/shared/utils'
import type { CalendarMonthResponse, HabitDetail, HabitScheduleChild, HabitScheduleItem, PaginatedResponse } from '@orbit/shared/types/habit'


import { makeEnrichedHabitDetail, makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { createMockProfile, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'

const mockFetch = vi.fn()

beforeEach(() => {
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
})

describe('search cache settlement', () => {
  it('refreshes cached empty search pages after creating a habit', async () => {
    const { createHabit } = await import('@/lib/actions/habits')
    vi.mocked(createHabit).mockResolvedValue({ id: 'created' })
    const queryClient = createQueryClient()
    const keys = [habitKeys.search({ search: 'walk', page: 1 }), habitKeys.search({ search: 'walk', page: 2 }), habitKeys.search({ search: 'other', page: 1 })]
    const response = { items: [], page: 1, pageSize: 20, totalCount: 0, totalPages: 0 }
    for (const key of keys) queryClient.setQueryData(key, response)
    const { result } = renderHook(() => useCreateHabit(), { wrapper: createWrapper(queryClient) })
    await act(() => result.current.mutateAsync({ title: 'Walk' }))
    for (const key of keys) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true)
      expect(queryClient.getQueryData(key)).toEqual(response)
    }
    queryClient.clear()
  })

  it('keeps paginated search responses intact during optimistic edits and invalidates on settlement', async () => {
    const { updateHabit } = await import('@/lib/actions/habits')
    let finish!: () => void
    vi.mocked(updateHabit).mockImplementation(() => new Promise<void>((resolve) => { finish = resolve }))
    const queryClient = createQueryClient()
    const key = habitKeys.search({ search: 'Exercise', page: 2 })
    const response = { items: [makeScheduleItem()], page: 2, pageSize: 20, totalCount: 21, totalPages: 2 }
    queryClient.setQueryData(key, response)
    queryClient.setQueryData(habitKeys.list({}), response.items)
    const { result } = renderHook(() => useUpdateHabit(), { wrapper: createWrapper(queryClient) })
    act(() => result.current.mutate({ habitId: 'h-1', data: { title: 'Renamed', isBadHabit: false } }))
    await waitFor(() => expect(queryClient.getQueryData<HabitScheduleItem[]>(habitKeys.list({}))?.[0]?.title).toBe('Renamed'))
    expect(queryClient.getQueryData(key)).toEqual(response)
    await act(async () => { finish() })
    await waitFor(() => expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true))
    expect(queryClient.getQueryData(key)).toEqual(response)
    queryClient.clear()
  })
})
vi.stubGlobal('fetch', mockFetch)

const mockShowError = vi.fn()
const mockShowSuccess = vi.fn()
const mockShowQueued = vi.fn()
const mockSetStreakCelebration = vi.fn()
const { captureHabitLogged } = vi.hoisted(() => ({ captureHabitLogged: vi.fn() }))

vi.mock('@/lib/posthog', () => ({
  captureHabitLogged,
  identifyPostHogUser: vi.fn(),
  resetPostHogUser: vi.fn(),
}))

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
}))

vi.mock('@/hooks/use-app-toast', () => ({
  useAppToast: () => ({
    showError: mockShowError,
    showPersistentError: vi.fn(),
    showSuccess: mockShowSuccess,
    showInfo: vi.fn(),
    showToast: vi.fn(),
    showQueued: mockShowQueued,
    dismissToast: vi.fn(),
  }),
}))

vi.mock('@/lib/actions/habits', () => ({
  createHabit: vi.fn(),
  updateHabit: vi.fn(),
  deleteHabit: vi.fn(),
  restoreHabit: vi.fn(),
  logHabit: vi.fn(),
  skipHabit: vi.fn(),
  undoSkipHabit: vi.fn(),
  reorderHabits: vi.fn(),
  duplicateHabit: vi.fn(),
  updateChecklist: vi.fn(),
  createSubHabit: vi.fn(),
  moveHabitParent: vi.fn(),
  bulkCreateHabits: vi.fn(),
  bulkDeleteHabits: vi.fn(),
  bulkLogHabits: vi.fn(),
  bulkSkipHabits: vi.fn(),
  bulkMoveHabitParent: vi.fn(),
}))

vi.mock('@/stores/ui-store', async () => {
  const actual = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
  return { useUIStore: Object.assign(
    (selector?: (state: ReturnType<typeof actual.useUIStore.getState>) => unknown) => selector ? actual.useUIStore(selector) : ({
      activeFilters: {},
      showStreakMoment: actual.useUIStore.getState().showStreakMoment,
      completeActiveCelebration: actual.useUIStore.getState().completeActiveCelebration,
      setStreakCelebration: mockSetStreakCelebration,
      checkAllDoneCelebration: actual.useUIStore.getState().checkAllDoneCelebration,
      setLastCreatedHabitId: vi.fn(),
    }),
    {
      getState: () => ({
        ...actual.useUIStore.getState(),
        activeFilters: {},
        showStreakMoment: actual.useUIStore.getState().showStreakMoment,
        completeActiveCelebration: actual.useUIStore.getState().completeActiveCelebration,
        setStreakCelebration: mockSetStreakCelebration,
        checkAllDoneCelebration: actual.useUIStore.getState().checkAllDoneCelebration,
        setLastCreatedHabitId: vi.fn(),
      }),
    },
  )}
})

vi.mock('@/lib/account-scoped-state', () => ({ startAccountScopedSession: vi.fn() }))

function makeScheduleItem(overrides: Partial<HabitScheduleItem> = {}): HabitScheduleItem {
  return {
    id: 'h-1',
    title: 'Exercise',
    description: null,
    frequencyUnit: 'Day',
    frequencyQuantity: 1,
    isBadHabit: false,
    isCompleted: false,
    isGeneral: false,
    isFlexible: false,
    days: [],
    dueDate: '2025-01-01',
    dueTime: null,
    dueEndTime: null,
    endDate: null,
    position: 0,
    checklistItems: [],
    createdAtUtc: '2025-01-01T00:00:00Z',
    scheduledDates: ['2025-01-01'],
    isOverdue: false,
    reminderEnabled: false,
    reminderTimes: [],
    scheduledReminders: [],
    slipAlertEnabled: false,
    tags: [],
    children: [],
    hasSubHabits: false,
    flexibleTarget: null,
    flexibleCompleted: null,
    linkedGoals: [],
    instances: [],
    ...overrides,
  }
}

function makeScheduleChild(overrides: Partial<HabitScheduleChild> = {}): HabitScheduleChild {
  return {
    id: 'child-1',
    title: 'Child task',
    description: null,
    frequencyUnit: null,
    frequencyQuantity: null,
    isBadHabit: false,
    isCompleted: false,
    isGeneral: false,
    isFlexible: false,
    days: [],
    dueDate: '2025-01-15',
    dueTime: null,
    dueEndTime: null,
    endDate: null,
    scheduledDates: ['2025-01-15'],
    isOverdue: false,
    position: 0,
    checklistItems: [],
    tags: [],
    children: [],
    hasSubHabits: false,
    isLoggedInRange: false,
    instances: [{ date: '2025-01-15', status: 'Pending', logId: null }],
    searchMatches: null,
    ...overrides,
  }
}

function makeDetail(overrides: Partial<HabitDetail> = {}): HabitDetail {
  const habit = makeScheduleItem()
  return {
    ...habit,
    children: [],
    ...overrides,
  }
}

function makePaginatedResponse(items: HabitScheduleItem[]): PaginatedResponse<HabitScheduleItem> {
  return {
    items,
    page: 1,
    pageSize: 50,
    totalCount: items.length,
    totalPages: 1,
  }
}

function makeCalendarMonth(
  date: string,
  habitIds: string[] = ['h-1'],
): CalendarMonthResponse {
  return {
    habits: habitIds.map((id) => makeScheduleItem({ id, dueDate: date, scheduledDates: [date] })),
    logs: Object.fromEntries(habitIds.map((id) => [id, []])),
  }
}

function getCalendarStatus(
  queryClient: QueryClient,
  key: ReturnType<typeof habitKeys.calendar>,
  date: string,
  habitId = 'h-1',
) {
  const calendar = queryClient.getQueryData<CalendarMonthResponse>(key)
  return calendar
    ? buildCalendarDayMap(calendar, { from: '2025-01-01', to: '2025-01-31' }, new Date('2025-01-16T12:00:00Z'))
        .get(date)?.find((entry) => entry.habitId === habitId)?.status
    : undefined
}

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
}

function createWrapper(queryClient = createQueryClient()) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(
      QueryClientProvider,
      { client: queryClient },
      children,
    )
  }
}

describe('useHabits', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('fetches and normalizes habits', async () => {
    const items = [
      makeScheduleItem({ id: 'h-1', title: 'Exercise', position: 1 }),
      makeScheduleItem({ id: 'h-2', title: 'Read', position: 0 }),
    ]
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(makePaginatedResponse(items)),
    })

    const { result } = renderHook(
      () => useHabits({ dateFrom: '2025-01-01', dateTo: '2025-01-01' }),
      { wrapper: createWrapper() },
    )

    expect(result.current.isFetching).toBe(true)
    await act(async () => { await result.current.refetch({ cancelRefetch: false, throwOnError: true }) })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(result.current.data).toBeDefined()
    expect(result.current.data!.habitsById.size).toBe(2)
    expect(result.current.data!.topLevelHabits[0]!.id).toBe('h-2')
    expect(result.current.data!.topLevelHabits[1]!.id).toBe('h-1')
  })

  it('loads every dated page and records the complete item count', async () => {
    const date = formatAPIDate(new Date())
    const firstPage = Array.from({ length: 50 }, (_, index) =>
      makeScheduleItem({ id: `habit-${index}`, dueDate: date, scheduledDates: [date] }))
    const general = makeScheduleItem({ id: 'general', isGeneral: true, scheduledDates: [] })
    const lastPage = [makeScheduleItem({ id: 'habit-50', dueDate: date, scheduledDates: [date] })]
    mockFetch.mockImplementation(async (url: string) => ({ ok: true, json: async () =>
      url.includes('page=2')
        ? { ...makePaginatedResponse([...lastPage, general]), page: 2, totalCount: 51, totalPages: 2 }
        : { ...makePaginatedResponse([...firstPage, general]), totalCount: 51, totalPages: 2 },
    }))
    const queryClient = createQueryClient()
    const filters = { dateFrom: date, dateTo: date, includeOverdue: true, includeGeneral: true }
    const { result } = renderHook(() => useHabits(filters, undefined, { completeDay: true }), { wrapper: createWrapper(queryClient) })
    expect(result.current.isFetching).toBe(true)
    await act(async () => { await result.current.refetch({ cancelRefetch: false, throwOnError: true }) })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.habitsById.size).toBe(52)
    expect(queryClient.getQueryData(habitKeys.listTotalCount(filters))).toBe(51)
    expect(getTodayHabitList(queryClient, date)).toHaveLength(52)
  })

  it('records the total for a complete Today query with one full page', async () => {
    const date = formatAPIDate(new Date())
    const filters = { dateFrom: date, dateTo: date, includeOverdue: true }
    const items = Array.from({ length: 50 }, (_, index) =>
      makeScheduleItem({ id: `habit-${index}`, dueDate: date, scheduledDates: [date] }))
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ ...makePaginatedResponse(items), totalCount: 50, totalPages: 1 }) })
    const queryClient = createQueryClient()

    const { result } = renderHook(() => useHabits(filters, undefined, { completeDay: true }), { wrapper: createWrapper(queryClient) })
    expect(result.current.isFetching).toBe(true)
    await act(async () => { await result.current.refetch({ cancelRefetch: false, throwOnError: true }) })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(queryClient.getQueryData(habitKeys.listTotalCount(filters))).toBe(50)
    expect(getTodayHabitList(queryClient, date)).toHaveLength(50)
  })

  it('normalizes children into flat map', async () => {
    const items = [
      makeScheduleItem({
        id: 'parent',
        title: 'Parent',
        hasSubHabits: true,
        children: [
          {
            id: 'child-1',
            title: 'Child 1',
            description: null,
            frequencyUnit: null,
            frequencyQuantity: null,
            isBadHabit: false,
            isCompleted: false,
            isGeneral: false,
            isFlexible: false,
            days: [],
            dueDate: '2025-01-01',
            dueTime: null,
            dueEndTime: null,
            endDate: null,
            position: null,
            checklistItems: [],
            tags: [],
            children: [],
            hasSubHabits: false,
            isLoggedInRange: false,
            instances: [],
          },
        ],
      }),
    ]
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(makePaginatedResponse(items)),
    })

    const { result } = renderHook(
      () => useHabits({ dateFrom: '2025-01-01', dateTo: '2025-01-01' }),
      { wrapper: createWrapper() },
    )

    expect(result.current.isFetching).toBe(true)
    await act(async () => { await result.current.refetch({ cancelRefetch: false, throwOnError: true }) })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(result.current.data!.habitsById.has('child-1')).toBe(true)
    expect(result.current.data!.topLevelHabits).toHaveLength(1)
    expect(result.current.data!.childrenByParent.get('parent')).toContain('child-1')
  })

  it('handles fetch error', async () => {
    mockFetch.mockResolvedValue(Response.json({ error: 'Server error' }, { status: 500 }))

    const { result } = renderHook(
      () => useHabits({ dateFrom: '2025-01-01', dateTo: '2025-01-01' }),
      { wrapper: createWrapper() },
    )

    expect(result.current.isError).toBe(false)
    await act(async () => { await expect(result.current.refetch({ cancelRefetch: false, throwOnError: true })).rejects.toThrow() })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error?.message).toContain('Server error')
  })

  it('returns empty data for empty response', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(makePaginatedResponse([])),
    })

    const { result } = renderHook(
      () => useHabits({ dateFrom: '2025-01-01', dateTo: '2025-01-01' }),
      { wrapper: createWrapper() },
    )

    expect(result.current.isFetching).toBe(true)
    await act(async () => { await result.current.refetch({ cancelRefetch: false, throwOnError: true }) })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(result.current.data!.habitsById.size).toBe(0)
    expect(result.current.data!.topLevelHabits).toEqual([])
    expect(result.current.data!.totalCount).toBe(0)
  })
})

describe('useLogHabit', () => {
  beforeEach(() => {
    mockFetch.mockReset()
    captureHabitLogged.mockClear()
    mockShowError.mockClear()
  })

  it.each(['log', 'unlog', 'skip', 'delete', 'restore', 'bulk log', 'bulk skip', 'bulk delete'] as const)('invalidates the cached month retrospective after %s', async (operation) => {
    const { logHabit, skipHabit, deleteHabit, restoreHabit, bulkLogHabits, bulkSkipHabits } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockResolvedValue({ logId: 'log-1', isFirstCompletionToday: false, currentStreak: 1 })
    vi.mocked(skipHabit).mockResolvedValue(undefined)
    vi.mocked(deleteHabit).mockResolvedValue(undefined)
    vi.mocked(restoreHabit).mockResolvedValue(undefined)
    vi.mocked(bulkLogHabits).mockResolvedValue({ results: [{ index: 0, status: 'Success', habitId: 'h-1', logId: 'log-1', error: null }] })
    vi.mocked(bulkSkipHabits).mockResolvedValue({ results: [{ index: 0, status: 'Success', habitId: 'h-1', error: null }] })
    const queryClient = createQueryClient()
    const retrospectiveKey = habitKeys.retrospective('month')
    const retrospective = { period: 'month', metrics: createMockRetrospectiveMetrics({ periodDays: 30 }),
      narrative: { highlights: '', missed: '', trends: '', suggestion: '' }, fromCache: false }
    queryClient.setQueryDefaults(retrospectiveKey, { staleTime: 5 * 60_000 })
    queryClient.setQueryData(retrospectiveKey, retrospective)
    const { result, unmount } = renderHook(() => {
      const log = useLogHabit()
      const skip = useSkipHabit()
      const remove = useDeleteHabit()
      const restore = useRestoreHabit()
      const bulkLog = useBulkLogHabits()
      const bulkSkip = useBulkSkipHabits()
      const bulkDelete = useBulkDeleteHabits()
      return {
        log: () => log.mutateAsync({ habitId: 'h-1', intent: 'log' }),
        unlog: () => log.mutateAsync({ habitId: 'h-1', intent: 'unlog' }),
        skip: () => skip.mutateAsync({ habitId: 'h-1' }),
        delete: () => remove.mutateAsync('h-1'),
        restore: () => restore.mutateAsync('h-1'),
        'bulk log': () => bulkLog.mutateAsync([{ habitId: 'h-1' }]),
        'bulk skip': () => bulkSkip.mutateAsync([{ habitId: 'h-1' }]),
        'bulk delete': () => bulkDelete.mutateAsync(['h-1']),
      }
    }, { wrapper: createWrapper(queryClient) })
    try {
      expect(queryClient.getQueryState(retrospectiveKey)?.isInvalidated).toBe(false)
      await act(async () => { await result.current[operation]() })
      expect(queryClient.getQueryState(retrospectiveKey)?.isInvalidated).toBe(true)
      expect(queryClient.getQueryData(retrospectiveKey)).toEqual(retrospective)
    } finally {
      unmount()
      queryClient.clear()
    }
  })

  it('celebrates the last Today log once with both due habits counted', async () => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockResolvedValue({ logId: 'log-2', isFirstCompletionToday: false, currentStreak: 1 })
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    const today = formatAPIDate(new Date())
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true }), [
      makeScheduleItem({ id: 'h-1', dueDate: today, scheduledDates: [today], isCompleted: false, isLoggedInRange: true }),
      makeScheduleItem({ id: 'h-2', dueDate: today, scheduledDates: [today], isCompleted: false, isLoggedInRange: false }),
    ])
    const { result } = renderHook(() => useLogHabit(), { wrapper: createWrapper(queryClient) })
    await act(async () => { await result.current.mutateAsync({ habitId: 'h-2', intent: 'log' }) })
    expect(useUIStore.getState().activeCelebration?.kind).toBe('all-done')
    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 2 })
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
  })

  it('does not celebrate a logged habit while a recurring skip is pending', async () => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    const { logHabit, skipHabit } = await import('@/lib/actions/habits')
    let resolveSkip!: () => void
    vi.mocked(skipHabit).mockImplementation(() => new Promise<void>((resolve) => { resolveSkip = resolve }))
    vi.mocked(logHabit).mockResolvedValue({ logId: 'log-last', isFirstCompletionToday: false, currentStreak: 1 })
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    const today = formatAPIDate(new Date())
    const key = habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true })
    const queryClient = createQueryClient()
    queryClient.setQueryData(key, [
      makeScheduleItem({ id: 'skipped', dueDate: today, scheduledDates: [today] }),
      makeScheduleItem({ id: 'logged', dueDate: today, scheduledDates: [today] }),
    ])
    const { result } = renderHook(() => ({ skip: useSkipHabit(), log: useLogHabit() }),
      { wrapper: createWrapper(queryClient) })

    act(() => { result.current.skip.mutate({ habitId: 'skipped' }) })
    await waitFor(() => expect(queryClient.getQueryData<HabitScheduleItem[]>(key)?.[0]?.scheduledDates).toEqual([]))
    await act(async () => { await result.current.log.mutateAsync({ habitId: 'logged', intent: 'log' }) })

    const normalized = normalizeHabits(queryClient.getQueryData<HabitScheduleItem[]>(key)!)
    expect(getAllDoneOnDate(normalized, buildChildrenIndex(normalized), today))
      .toEqual({ allDone: false, count: 1 })
    expect(useUIStore.getState().activeCelebration).toBeNull()
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
    await act(async () => { resolveSkip() })
  })

  it('celebrates after a settled skip when the complete Today list stays cached', async () => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    const { logHabit, skipHabit } = await import('@/lib/actions/habits')
    vi.mocked(skipHabit).mockResolvedValue(undefined)
    vi.mocked(logHabit).mockResolvedValue({ logId: 'log-last', isFirstCompletionToday: false, currentStreak: 1 })
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    const today = formatAPIDate(new Date())
    const completeKey = habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true })
    const ordinaryKey = habitKeys.list({ dateFrom: today, dateTo: today })
    const items = [
      makeScheduleItem({ id: 'skipped', dueDate: today, scheduledDates: [today] }),
      makeScheduleItem({ id: 'last', dueDate: today, scheduledDates: [today] }),
    ]
    const queryClient = createQueryClient()
    queryClient.setQueryData(completeKey, items)
    queryClient.setQueryData(ordinaryKey, items)
    const { result } = renderHook(() => ({ skip: useSkipHabit(), log: useLogHabit() }),
      { wrapper: createWrapper(queryClient) })

    await act(async () => { await result.current.skip.mutateAsync({ habitId: 'skipped' }) })
    expect(queryClient.getQueryData<HabitScheduleItem[]>(completeKey)?.[0]).not.toHaveProperty('__optimisticSkip')
    expect(queryClient.getQueryData<HabitScheduleItem[]>(ordinaryKey)?.[0]).not.toHaveProperty('__optimisticSkip')
    await act(async () => { await result.current.log.mutateAsync({ habitId: 'last', intent: 'log' }) })

    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 1 })
    queryClient.clear()
  })

  it('keeps a failed skip open before the final log', async () => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    const { logHabit, skipHabit } = await import('@/lib/actions/habits')
    vi.mocked(skipHabit).mockRejectedValue(new Error('Skip failed'))
    vi.mocked(logHabit).mockResolvedValue({ logId: 'log-last', isFirstCompletionToday: false, currentStreak: 1 })
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    const today = formatAPIDate(new Date())
    const key = habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true })
    const queryClient = createQueryClient()
    queryClient.setQueryData(key, [
      makeScheduleItem({ id: 'skipped', dueDate: today, scheduledDates: [today] }),
      makeScheduleItem({ id: 'last', dueDate: today, scheduledDates: [today] }),
    ])
    const { result } = renderHook(() => ({ skip: useSkipHabit(), log: useLogHabit() }),
      { wrapper: createWrapper(queryClient) })

    await act(async () => { await expect(result.current.skip.mutateAsync({ habitId: 'skipped' })).rejects.toThrow('Skip failed') })
    expect(queryClient.getQueryData<HabitScheduleItem[]>(key)?.[0]).not.toHaveProperty('__optimisticSkip')
    await act(async () => { await result.current.log.mutateAsync({ habitId: 'last', intent: 'log' }) })

    expect(useUIStore.getState().activeCelebration).toBeNull()
    queryClient.clear()
  })

  it('celebrates once after deleting a due habit before logging the last one', async () => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    const { logHabit, deleteHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockResolvedValue({ logId: 'log-last', isFirstCompletionToday: false, currentStreak: 1 })
    vi.mocked(deleteHabit).mockResolvedValue(undefined)
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    const today = formatAPIDate(new Date())
    const filters = { dateFrom: today, dateTo: today, includeOverdue: true }
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.list({ ...filters, completeDay: true }), [
      makeScheduleItem({ id: 'deleted', dueDate: today, scheduledDates: [today] }),
      makeScheduleItem({ id: 'last', dueDate: today, scheduledDates: [today] }),
    ])
    queryClient.setQueryData(habitKeys.listTotalCount(filters), 2)
    const { result } = renderHook(() => ({ remove: useDeleteHabit(), log: useLogHabit() }),
      { wrapper: createWrapper(queryClient) })

    await act(async () => { await result.current.remove.mutateAsync('deleted') })
    expect(queryClient.getQueryData(habitKeys.listTotalCount(filters))).toBe(1)
    await act(async () => { await result.current.log.mutateAsync({ habitId: 'last', intent: 'log' }) })
    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 1 })
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
  })

  it('restores the Today count when deleting a due habit fails', async () => {
    const { deleteHabit } = await import('@/lib/actions/habits')
    vi.mocked(deleteHabit).mockRejectedValue(new Error('Delete failed'))
    const today = formatAPIDate(new Date())
    const filters = { dateFrom: today, dateTo: today, includeOverdue: true }
    const queryClient = createQueryClient()
    const key = habitKeys.list({ ...filters, completeDay: true })
    const countKey = habitKeys.listTotalCount(filters)
    queryClient.setQueryData(key, [
      makeScheduleItem({ id: 'deleted', dueDate: today, scheduledDates: [today] }),
      makeScheduleItem({ id: 'kept', dueDate: today, scheduledDates: [today] }),
    ])
    queryClient.setQueryData(countKey, 2)
    const { result } = renderHook(() => useDeleteHabit(), { wrapper: createWrapper(queryClient) })

    await act(async () => { await expect(result.current.mutateAsync('deleted')).rejects.toThrow('Delete failed') })
    expect(queryClient.getQueryData(countKey)).toBe(2)
    expect(queryClient.getQueryData<HabitScheduleItem[]>(key)?.map((item) => item.id)).toEqual(['deleted', 'kept'])
  })

  it('rechecks an incomplete Today list when the log refetch settles', async () => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockResolvedValue({ logId: 'log-last', isFirstCompletionToday: false, currentStreak: 1 })
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    const today = formatAPIDate(new Date())
    const filters = { dateFrom: today, dateTo: today, includeOverdue: true }
    const queryClient = createQueryClient()
    let fetches = 0
    await queryClient.fetchQuery({ queryKey: habitKeys.list({ ...filters, completeDay: true }), queryFn: async () => {
      fetches += 1
      if (fetches > 1) queryClient.setQueryData(habitKeys.listTotalCount(filters), 1)
      return [makeScheduleItem({ id: 'last', dueDate: today, scheduledDates: [today], isLoggedInRange: fetches > 1 })]
    } })
    queryClient.setQueryData(habitKeys.listTotalCount(filters), 2)
    const { result } = renderHook(() => useLogHabit(), { wrapper: createWrapper(queryClient) })

    await act(async () => { await result.current.mutateAsync({ habitId: 'last', intent: 'log' }) })
    expect(fetches).toBeGreaterThan(1)
    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 1 })
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
  })

  it('celebrates once after creating and logging a due habit before the create refetch settles', async () => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    const { createHabit, logHabit } = await import('@/lib/actions/habits')
    vi.mocked(createHabit).mockResolvedValue({ id: 'created' })
    vi.mocked(logHabit).mockResolvedValue({ logId: 'log-created', isFirstCompletionToday: false, currentStreak: 1 })
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    const today = formatAPIDate(new Date())
    const filters = { dateFrom: today, dateTo: today, includeOverdue: true }
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.list({ ...filters, completeDay: true }), [
      makeScheduleItem({ id: 'original', dueDate: today, scheduledDates: [today], isLoggedInRange: true }),
    ])
    queryClient.setQueryData(habitKeys.listTotalCount(filters), 1)
    let releaseCreateRefetch: (() => void) | undefined
    mockFetch.mockImplementationOnce(() => new Promise((resolve) => {
      releaseCreateRefetch = () => resolve({ ok: true, json: async () => makePaginatedResponse([]) })
    }))
    mockFetch.mockResolvedValue({ ok: true, json: async () => makePaginatedResponse([
      makeScheduleItem({ id: 'original', dueDate: today, scheduledDates: [today], isLoggedInRange: true }),
      makeScheduleItem({ id: 'created', dueDate: today, scheduledDates: [today], isLoggedInRange: true }),
    ]) })
    const { result } = renderHook(() => ({ habits: useHabits(filters, undefined, { completeDay: true }), create: useCreateHabit(), log: useLogHabit() }),
      { wrapper: createWrapper(queryClient) })

    try {
      await act(async () => { await result.current.create.mutateAsync({ title: 'Created', dueDate: today }) })
      await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1))
      await act(async () => { await result.current.log.mutateAsync({ habitId: 'created', intent: 'log' }) })
      expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 2 })
      expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
    } finally {
      releaseCreateRefetch?.()
    }
  })

  it('celebrates after the first flexible log before the weekly target is met', async () => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockResolvedValue({ logId: 'log-1', isFirstCompletionToday: false, currentStreak: 1 })
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    const today = formatAPIDate(new Date())
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true }), [
      makeScheduleItem({ id: 'flexible', dueDate: today, scheduledDates: [today],
        isFlexible: true, flexibleTarget: 2, flexibleCompleted: 0 }),
    ])
    const { result } = renderHook(() => useLogHabit(), { wrapper: createWrapper(queryClient) })
    expect(useUIStore.getState().activeCelebration).toBeNull()
    await act(async () => { await result.current.mutateAsync({ habitId: 'flexible', intent: 'log' }) })
    expect(useUIStore.getState().activeCelebration?.kind).toBe('all-done')
    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 1 })
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
  })

  it('does not celebrate from a first page with an unseen due habit', async () => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockResolvedValue({ logId: 'log-50', isFirstCompletionToday: false, currentStreak: 1 })
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    const today = formatAPIDate(new Date())
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true }),
      Array.from({ length: 50 }, (_, index) => makeScheduleItem({ id: `habit-${index}`,
        dueDate: today, scheduledDates: [today], isLoggedInRange: index < 49 })))
    const { result } = renderHook(() => useLogHabit(), { wrapper: createWrapper(queryClient) })
    await act(async () => { await result.current.mutateAsync({ habitId: 'habit-49', intent: 'log' }) })
    expect(useUIStore.getState().activeCelebration).toBeNull()
  })

  it('celebrates after the final log in a complete 51-item Today list', async () => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockResolvedValue({ logId: 'log-51', isFirstCompletionToday: false, currentStreak: 1 })
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    const today = formatAPIDate(new Date())
    const filters = { dateFrom: today, dateTo: today, includeOverdue: true, includeGeneral: true }
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.list({ ...filters, completeDay: true }), [...Array.from({ length: 51 }, (_, index) =>
      makeScheduleItem({ id: `habit-${index}`, dueDate: today, scheduledDates: [today],
        isLoggedInRange: index < 50 })), makeScheduleItem({ id: 'general', isGeneral: true, scheduledDates: [] })])
    queryClient.setQueryData(habitKeys.listTotalCount(filters), 51)
    const { result } = renderHook(() => useLogHabit(), { wrapper: createWrapper(queryClient) })
    await act(async () => { await result.current.mutateAsync({ habitId: 'habit-50', intent: 'log' }) })
    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 51 })
  })

  it('does not count a skipped occurrence when another log finishes Today', async () => {
    const { useUIStore } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockResolvedValue({ logId: 'log-2', isFirstCompletionToday: false, currentStreak: 1 })
    useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebration: false, allDoneCelebratedDate: '' })
    const today = formatAPIDate(new Date())
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true }), [
      makeScheduleItem({ id: 'logged', dueDate: today, scheduledDates: [today], isLoggedInRange: true }),
      makeScheduleItem({ id: 'skipped', dueDate: today, scheduledDates: [today],
        instances: [{ date: today, status: 'Completed', logId: 'skip-log' }] }),
      makeScheduleItem({ id: 'open', dueDate: today, scheduledDates: [today] }),
    ])
    const { result } = renderHook(() => useLogHabit(), { wrapper: createWrapper(queryClient) })
    await act(async () => { await result.current.mutateAsync({ habitId: 'open', intent: 'log' }) })
    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 2 })
  })

  it('calls logHabit action and invalidates caches on settled', async () => {
    const { logHabit } = await import('@/lib/actions/habits')
    const mockedLogHabit = vi.mocked(logHabit)
    mockedLogHabit.mockResolvedValue({
      logId: 'log-1',
      isFirstCompletionToday: false,
      currentStreak: 1,
    })

    mockFetch.mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve(
          makePaginatedResponse([makeScheduleItem({ id: 'h-1' })]),
        ),
    })

    const wrapper = createWrapper()
    const { result } = renderHook(() => useLogHabit(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync({ habitId: 'h-1', intent: 'log' })
    })

    expect(mockedLogHabit).toHaveBeenCalledWith('h-1', undefined, 'account-a')
    expect(captureHabitLogged).toHaveBeenCalledOnce()
    expect(captureHabitLogged.mock.calls[0]).toEqual([])
  })

  it('rolls back a failed habit log and shows its mapped error once', async () => {
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockRejectedValueOnce(createApiClientError(400, {
      error: 'Not scheduled on date', errorCode: 'NOT_SCHEDULED_ON_DATE',
    }, 'Request failed: 400'))
    const queryClient = createQueryClient()
    const listKey = habitKeys.list({})
    queryClient.setQueryData(listKey, [makeScheduleItem({ id: 'h-1', isCompleted: false })])
    const { result } = renderHook(() => useLogHabit(), { wrapper: createWrapper(queryClient) })

    await act(async () => {
      await expect(result.current.mutateAsync({ habitId: 'h-1', intent: 'log' })).rejects.toThrow()
    })

    expect(queryClient.getQueryData<HabitScheduleItem[]>(listKey)?.[0]?.isCompleted).toBe(false)
    expect(mockShowError).toHaveBeenCalledExactlyOnceWith('errors.api.habitNotScheduled', 'common.dismiss')
    expect(captureHabitLogged).not.toHaveBeenCalled()
  })

  it.each(['log', 'unlog', 'bulk log', 'bulk skip'] as const)('keeps a saved sibling log when the undated %s of the other sub-habit fails later', async (operation) => {
    const { logHabit, bulkLogHabits, bulkSkipHabits } = await import('@/lib/actions/habits')
    const today = formatAPIDate(new Date())
    const filters = { dateFrom: today, dateTo: today }
    const child = (id: string, done: boolean) => makeScheduleChild({ id, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: today,
      scheduledDates: [today], isCompleted: done, isLoggedInRange: done, instances: [{ date: today, status: done ? 'Completed' : 'Pending', logId: done ? 'log-a' : null }] })
    const before = [makeScheduleItem({ id: 'parent', dueDate: today, scheduledDates: [today], hasSubHabits: true,
      children: [child('a', operation === 'unlog'), child('b', false)] })]
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.list(filters), before)
    mockFetch.mockReset().mockRejectedValue(new Error('List refetch failed'))
    const { result } = renderHook(() => ({ habits: useHabits(filters), log: useLogHabit(), bulkLog: useBulkLogHabits(), bulkSkip: useBulkSkipHabits() }), { wrapper: createWrapper(queryClient) })
    const [action, sendA] = {
      log: [logHabit, () => result.current.log.mutateAsync({ habitId: 'a', intent: 'log' })] as const,
      unlog: [logHabit, () => result.current.log.mutateAsync({ habitId: 'a', intent: 'unlog' })] as const,
      'bulk log': [bulkLogHabits, () => result.current.bulkLog.mutateAsync([{ habitId: 'a' }])] as const,
      'bulk skip': [bulkSkipHabits, () => result.current.bulkSkip.mutateAsync([{ habitId: 'a' }])] as const,
    }[operation]
    let failA: (() => void) | undefined
    vi.mocked(action as typeof logHabit).mockReset().mockImplementationOnce(() => new Promise((_resolve, reject) => { failA = () => reject(new Error('A failed')) }))
    vi.mocked(logHabit).mockResolvedValue({ logId: 'log-b', isFirstCompletionToday: false, currentStreak: 1 })

    let pendingA!: Promise<string>
    act(() => { pendingA = sendA().then(() => 'settled', () => 'rejected') })
    await waitFor(() => expect(failA).toBeTypeOf('function'))
    await act(async () => { await result.current.log.mutateAsync({ habitId: 'b', intent: 'log' }) })
    await act(async () => { failA?.(); expect(await pendingA).toBe(operation.startsWith('bulk') ? 'settled' : 'rejected') })

    const children = queryClient.getQueryData<HabitScheduleItem[]>(habitKeys.list(filters))![0]!.children
    expect(children[0]).toEqual(before[0]!.children[0])
    expect(children[1]).toMatchObject({ isCompleted: true, instances: [{ date: today, status: 'Completed' }] })
    await waitFor(() => expect(result.current.habits.getChildren('parent').map((row) => [row.id, row.isCompleted])).toEqual([['a', operation === 'unlog'], ['b', true]]))
    expect(mockShowError).toHaveBeenCalledTimes(operation.startsWith('bulk') ? 0 : 1)
  })

  it('returns the list to its state before the tap when one log fails alone', async () => {
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockRejectedValueOnce(new Error('Log failed'))
    const today = formatAPIDate(new Date())
    const key = habitKeys.list({ dateFrom: today, dateTo: today })
    const before = [makeScheduleItem({ dueDate: today, scheduledDates: [today], instances: [{ date: today, status: 'Pending', logId: null }] })]
    const queryClient = createQueryClient()
    queryClient.setQueryData(key, before)
    const { result } = renderHook(() => useLogHabit(), { wrapper: createWrapper(queryClient) })

    await act(async () => { await expect(result.current.mutateAsync({ habitId: 'h-1', intent: 'log' })).rejects.toThrow('Log failed') })
    expect(queryClient.getQueryData(key)).toEqual(before)
  })

  it('shows one generic mapped error for a network failure', async () => {
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockRejectedValueOnce(new Error('Network failed'))
    const { result } = renderHook(() => useLogHabit(), { wrapper: createWrapper() })

    await act(async () => {
      await expect(result.current.mutateAsync({ habitId: 'h-1', intent: 'unlog' })).rejects.toThrow('Network failed')
    })

    expect(mockShowError).toHaveBeenCalledExactlyOnceWith('habits.detail.logError', 'common.dismiss')
  })

  it('uses account-changed handling without a log error toast', async () => {
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockRejectedValueOnce(Object.assign(new Error('Account changed'), { code: 'ACCOUNT_CHANGED' }))
    const { result } = renderHook(() => useLogHabit(), { wrapper: createWrapper() })

    await act(async () => {
      await expect(result.current.mutateAsync({ habitId: 'h-1', intent: 'log' })).rejects.toMatchObject({ code: 'ACCOUNT_CHANGED' })
    })

    expect(mockShowError).not.toHaveBeenCalled()
  })

  it('reconciles habit and derived parent reads without refetching the habit count', async () => {
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockResolvedValue({
      logId: 'log-x',
      isFirstCompletionToday: false,
      currentStreak: 1,
    })

    const queryClient = createQueryClient()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    const { result } = renderHook(() => useLogHabit(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await result.current.mutateAsync({ habitId: 'h-1', intent: 'log' })
    })

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: habitKeys.lists(), refetchType: 'all' })
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: habitKeys.count() })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: habitKeys.calendarPrefix() })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: habitKeys.summaryPrefix(),
    })
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: goalKeys.lists() })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: gamificationKeys.all })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: profileKeys.all })
  })

  it('passes date to logHabit action', async () => {
    const { logHabit } = await import('@/lib/actions/habits')
    const mockedLogHabit = vi.mocked(logHabit)
    mockedLogHabit.mockResolvedValue({
      logId: 'log-2',
      isFirstCompletionToday: false,
      currentStreak: 1,
    })

    const queryClient = createQueryClient()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    const wrapper = createWrapper(queryClient)
    const { result } = renderHook(() => useLogHabit(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync({
        habitId: 'h-1',
        date: '2025-01-15',
        intent: 'log',
      })
    })

    expect(mockedLogHabit).toHaveBeenCalledWith('h-1', {
      date: '2025-01-15',
    }, 'account-a')
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: habitKeys.logs('h-1') })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: habitKeys.metrics('h-1') })
  })

  it.each(['log', 'unlog'] as const)('shows the detail %s before the log action settles and restores it on failure', async (intent) => {
    const { logHabit } = await import('@/lib/actions/habits')
    let rejectLog: ((error: Error) => void) | undefined
    vi.mocked(logHabit).mockClear().mockImplementation(() => new Promise((_, reject) => {
      rejectLog = reject
    }))
    const date = '2025-01-15'
    const serverLog = { id: 'server-log-1', date, value: 1, createdAtUtc: '2025-01-15T09:30:00Z' }
    const initialLogs = intent === 'log' ? [] : [serverLog]
    const habit = { ...makeDetail({ dueDate: date }), scheduledDates: [date] }
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.detail('h-1'), habit)
    queryClient.setQueryData(habitKeys.logs('h-1'), initialLogs)
    const { result } = renderHook(() => ({ logs: useHabitLogs('h-1'), log: useLogHabit() }), { wrapper: createWrapper(queryClient) })
    const detailState = () => {
      const logs = result.current.logs.data ?? []
      return {
        completed: isHabitCompletedOnDate(habit, logs, date, 1),
        stripDay: buildHabitStripModel(habit, logs, new Date(2025, 0, 15), 'en', 1).days.at(-1),
      }
    }
    const before = detailState()

    let pending: Promise<unknown> | undefined
    await act(async () => { pending = result.current.log.mutateAsync({ habitId: 'h-1', date, intent }) })

    await waitFor(() => expect(detailState().completed).toBe(intent === 'log'))
    expect(detailState().stripDay).not.toBe(before.stripDay)
    expect(result.current.log.isPending).toBe(true)
    expect(logHabit).toHaveBeenCalledOnce()

    await act(async () => {
      rejectLog?.(new Error('Network failed'))
      await expect(pending).rejects.toThrow('Network failed')
    })

    expect(queryClient.getQueryData(habitKeys.logs('h-1'))).toEqual(initialLogs)
    await waitFor(() => expect(detailState()).toEqual(before))
    expect(mockShowError).toHaveBeenCalledExactlyOnceWith('habits.detail.logError', 'common.dismiss')
  })

  it('updates a dated calendar row immediately and restores it when logging fails', async () => {
    const { logHabit } = await import('@/lib/actions/habits')
    let rejectLog: ((error: Error) => void) | undefined
    vi.mocked(logHabit).mockImplementation(() => new Promise((_, reject) => {
      rejectLog = reject
    }))

    const date = '2025-01-15'
    const key = habitKeys.calendar(date, date)
    const queryClient = createQueryClient()
    queryClient.setQueryData(key, makeCalendarMonth(date))
    const { result } = renderHook(() => useLogHabit(), {
      wrapper: createWrapper(queryClient),
    })

    expect(getCalendarStatus(queryClient, key, date)).toBe('missed')
    act(() => result.current.mutate({ habitId: 'h-1', date, intent: 'log' }))
    expect(getCalendarStatus(queryClient, key, date)).toBe('completed')

    await waitFor(() => expect(logHabit).toHaveBeenCalled())
    rejectLog?.(new Error('Log failed'))
    await waitFor(() => expect(getCalendarStatus(queryClient, key, date)).toBe('missed'))
  })

  it('applies one log intent to overlapping calendar caches that disagree', async () => {
    const { logHabit } = await import('@/lib/actions/habits')
    let resolveLog: (() => void) | undefined
    vi.mocked(logHabit).mockImplementation(() => new Promise((resolve) => {
      resolveLog = () => resolve({
        logId: 'log-1',
        isFirstCompletionToday: false,
        currentStreak: 1,
      })
    }))

    const date = '2025-01-15'
    const dayKey = habitKeys.calendar(date, date)
    const monthKey = habitKeys.calendar('2025-01-01', '2025-01-31')
    const queryClient = createQueryClient()
    queryClient.setQueryData(dayKey, makeCalendarMonth(date))
    queryClient.setQueryData(monthKey, {
      ...makeCalendarMonth(date),
      logs: {
        'h-1': [{
          id: 'server-log-1',
          date,
          value: 1,
          createdAtUtc: '2025-01-15T09:30:00Z',
        }],
      },
    } satisfies CalendarMonthResponse)
    const { result } = renderHook(() => useLogHabit(), {
      wrapper: createWrapper(queryClient),
    })

    act(() => result.current.mutate({ habitId: 'h-1', date, intent: 'log' }))

    expect(getCalendarStatus(queryClient, dayKey, date)).toBe('completed')
    expect(getCalendarStatus(queryClient, monthKey, date)).toBe('completed')
    resolveLog?.()
    await waitFor(() => expect(logHabit).toHaveBeenCalled())
  })

  it('keeps pending mutation B optimistic when mutation A fails later', async () => {
    const { logHabit } = await import('@/lib/actions/habits')
    const previousCallCount = vi.mocked(logHabit).mock.calls.length
    let rejectMutationA: ((error: Error) => void) | undefined
    let resolveMutationB: (() => void) | undefined
    vi.mocked(logHabit)
      .mockImplementationOnce(() => new Promise((_, reject) => {
        rejectMutationA = reject
      }))
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveMutationB = () => resolve({
          logId: 'log-b',
          isFirstCompletionToday: false,
          currentStreak: 1,
        })
      }))

    const date = '2025-01-15'
    const key = habitKeys.calendar(date, date)
    const queryClient = createQueryClient()
    queryClient.setQueryData(key, makeCalendarMonth(date, ['h-1', 'h-2']))
    const { result } = renderHook(() => useLogHabit(), {
      wrapper: createWrapper(queryClient),
    })

    act(() => result.current.mutate({ habitId: 'h-1', date, intent: 'log' }))
    act(() => result.current.mutate({ habitId: 'h-2', date, intent: 'log' }))
    expect(getCalendarStatus(queryClient, key, date, 'h-1')).toBe('completed')
    expect(getCalendarStatus(queryClient, key, date, 'h-2')).toBe('completed')

    await waitFor(() => expect(logHabit).toHaveBeenCalledTimes(previousCallCount + 2))
    expect(resolveMutationB).toBeTypeOf('function')
    rejectMutationA?.(new Error('Mutation A failed'))

    await waitFor(() => expect(getCalendarStatus(queryClient, key, date, 'h-1')).toBe('missed'))
    expect(getCalendarStatus(queryClient, key, date, 'h-2')).toBe('completed')
    resolveMutationB?.()
  })

  it('flips the Astra check before the request resolves and rolls back a rejected log', async () => {
    const { logHabit } = await import('@/lib/actions/habits')
    let rejectLog!: (error: Error) => void
    vi.mocked(logHabit).mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectLog = reject }))
    const date = formatAPIDate(new Date())
    const filters = { dateFrom: date, dateTo: date, includeGeneral: true, includeOverdue: true }
    const client = createQueryClient()
    client.setQueryData(habitKeys.list(habitListQueryFilters(filters, false)), [makeScheduleItem({ dueDate: date, scheduledDates: [date] })])
    const view = render(React.createElement(HabitListCard, { habitList: { scope: 'date', date, items: [{ id: 'h-1', title: 'Exercise', emoji: null, depth: 0, status: 'today', isBadHabit: false }] } }), { wrapper: createWrapper(client) })
    fireEvent.click(screen.getByRole('button', { name: /chat.habitList.log:/ }))
    await waitFor(() => expect(screen.getByRole('img', { name: 'chat.habitList.logged' })).toHaveAttribute('data-status', 'done'))
    await waitFor(() => expect(rejectLog).toBeTypeOf('function'))
    await act(async () => rejectLog(new Error('Request failed')))
    await waitFor(() => expect(screen.getByRole('img', { name: 'chat.habitList.pending' })).toHaveAttribute('data-status', 'empty'))
    view.unmount()
    client.clear()
  })

  it('optimistically completes before query cancellation resolves', async () => {
    const { logHabit } = await import('@/lib/actions/habits')
    const mockedLogHabit = vi.mocked(logHabit)
    mockedLogHabit.mockResolvedValue({
      logId: 'log-3',
      isFirstCompletionToday: false,
      currentStreak: 1,
    })

    const queryClient = createQueryClient()
    queryClient.setQueryData<HabitScheduleItem[]>(
      habitKeys.list({}),
      [makeScheduleItem({ id: 'h-1', isCompleted: false })],
    )

    let resolveCancel: (() => void) | undefined
    const cancelPromise = new Promise<void>((resolve) => {
      resolveCancel = resolve
    })
    vi.spyOn(queryClient, 'cancelQueries').mockImplementation(() => cancelPromise)

    const { result } = renderHook(() => useLogHabit(), {
      wrapper: createWrapper(queryClient),
    })

    act(() => {
      result.current.mutate({ habitId: 'h-1', intent: 'log' })
    })

    expect(
      queryClient.getQueryData<HabitScheduleItem[]>(habitKeys.list({}))?.[0]?.isCompleted,
    ).toBe(true)

    resolveCancel?.()
    await waitFor(() => expect(mockedLogHabit).toHaveBeenCalledWith('h-1', undefined, 'account-a'))
  })
})

describe('useSkipHabit', () => {
  beforeEach(async () => {
    mockFetch.mockReset()
    const actions = await import('@/lib/actions/habits')
    vi.mocked(actions.undoSkipHabit).mockReset()
    vi.useRealTimers()
  })

  it.each([false, true])('undoes two occurrences through their toast actions after a refetch removes the row %s', async (removed) => {
    const actions = await import('@/lib/actions/habits')
    vi.mocked(actions.skipHabit).mockResolvedValue(undefined)
    vi.mocked(actions.undoSkipHabit).mockResolvedValue(undefined)
    mockShowQueued.mockClear()
    const client = createQueryClient()
    const key = habitKeys.list({})
    const dates = ['2026-09-12', '2026-09-13']
    client.setQueryData(key, [makeScheduleItem({ isFlexible: true, flexibleTarget: 2, flexibleCompleted: 0,
      dueDate: dates[0], scheduledDates: dates,
      instances: dates.map((date) => ({ date, status: 'Pending', logId: null })) })])
    const { result } = renderHook(() => useSkipHabit(), { wrapper: createWrapper(client) })
    const undoActions: (() => void)[] = []
    for (const date of dates) {
      await act(() => result.current.mutateAsync({ habitId: 'h-1', date }))
      undoActions.push(mockShowQueued.mock.calls.at(-1)![2] as () => void)
    }
    expect(client.getQueryData<HabitScheduleItem[]>(key)?.[0]?.scheduledDates).toEqual([])
    if (removed) client.setQueryData(key, [])
    await act(async () => { undoActions[0]!() })
    await waitFor(() => expect(client.getQueryData<HabitScheduleItem[]>(key)?.[0]?.scheduledDates).toEqual([dates[0]]))
    expect(client.getQueryData<HabitScheduleItem[]>(key)?.[0]?.flexibleTarget).toBe(1)
    await act(async () => { undoActions[1]!() })
    await waitFor(() => expect(client.getQueryData<HabitScheduleItem[]>(key)?.[0]?.scheduledDates).toEqual(dates))
    expect(client.getQueryData<HabitScheduleItem[]>(key)?.[0]?.flexibleTarget).toBe(2)
    client.clear()
  })

  it('undoes a flexible skip on a refetched row while preserving a later log', async () => {
    const actions = await import('@/lib/actions/habits')
    vi.mocked(actions.skipHabit).mockResolvedValue(undefined)
    vi.mocked(actions.undoSkipHabit).mockResolvedValue(undefined)
    mockShowQueued.mockClear()
    const client = createQueryClient()
    const key = habitKeys.list({})
    const date = '2026-09-12'
    const row = makeScheduleItem({ isFlexible: true, flexibleTarget: 2, flexibleCompleted: 0,
      dueDate: date, scheduledDates: [date], instances: [{ date, status: 'Pending', logId: null }] })
    client.setQueryData(key, [row])
    const { result } = renderHook(() => useSkipHabit(), { wrapper: createWrapper(client) })
    await act(() => result.current.mutateAsync({ habitId: 'h-1', date }))
    const undo = mockShowQueued.mock.calls.at(-1)![2] as () => void
    const skipped = client.getQueryData<HabitScheduleItem[]>(key)![0]!
    client.setQueryData(key, [{ ...skipped, flexibleCompleted: 1, isLoggedInRange: true }])
    await act(async () => { undo() })
    await waitFor(() => expect(client.getQueryData<HabitScheduleItem[]>(key)?.[0]).toMatchObject({
      flexibleTarget: 2, flexibleCompleted: 1, isLoggedInRange: true,
    }))
    client.clear()
  })

  it('keeps an authoritative flexible target when a restored-state refetch finishes before Undo', async () => {
    const actions = await import('@/lib/actions/habits')
    vi.mocked(actions.skipHabit).mockResolvedValue(undefined)
    let finishUndo!: () => void
    vi.mocked(actions.undoSkipHabit).mockImplementation(() => new Promise<void>((resolve) => { finishUndo = resolve }))
    const client = createQueryClient()
    const key = habitKeys.list({})
    const date = '2026-09-12'
    const row = makeScheduleItem({ isFlexible: true, flexibleTarget: 2, flexibleCompleted: 0,
      dueDate: date, scheduledDates: [date], instances: [{ date, status: 'Pending', logId: null }] })
    client.setQueryData(key, [row])
    const { result } = renderHook(() => useSkipHabit(), { wrapper: createWrapper(client) })
    await act(() => result.current.mutateAsync({ habitId: row.id, date }))
    expect(client.getQueryData<HabitScheduleItem[]>(key)?.[0]).toMatchObject({ flexibleTarget: 1, scheduledDates: [] })
    const undo = mockShowQueued.mock.calls.at(-1)![2] as () => void
    act(() => { undo() })
    await waitFor(() => expect(finishUndo).toBeTypeOf('function'))
    const refreshed = { ...row, flexibleCompleted: 1, isLoggedInRange: true }
    await act(() => client.fetchQuery({ queryKey: key, queryFn: () => Promise.resolve([refreshed]) }))
    expect(client.getQueryData(key)).toEqual([refreshed])
    await act(async () => { finishUndo() })
    await waitFor(() => expect(client.isMutating()).toBe(0))
    expect(client.getQueryData(key)).toEqual([refreshed])
    client.clear()
  })

  it('calls skipHabit action', async () => {
    const { skipHabit } = await import('@/lib/actions/habits')
    const mockedSkipHabit = vi.mocked(skipHabit)
    mockedSkipHabit.mockResolvedValue(undefined)

    const wrapper = createWrapper()
    const { result } = renderHook(() => useSkipHabit(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync({ habitId: 'h-1' })
    })

    expect(mockedSkipHabit).toHaveBeenCalledWith('h-1', { date: undefined, skipId: expect.any(String) }, 'account-a')
  })

  it('invalidates lists, summary, goals, gamification, and profile on settle (parity with mobile)', async () => {
    const { skipHabit } = await import('@/lib/actions/habits')
    vi.mocked(skipHabit).mockResolvedValue(undefined)

    const queryClient = createQueryClient()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    const { result } = renderHook(() => useSkipHabit(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await result.current.mutateAsync({ habitId: 'h-1' })
    })

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: habitKeys.lists() })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: habitKeys.calendarPrefix() })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: habitKeys.summaryPrefix() })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: goalKeys.lists() })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: gamificationKeys.all })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: profileKeys.all })
  })

  it('passes date to skipHabit action', async () => {
    const { skipHabit } = await import('@/lib/actions/habits')
    const mockedSkipHabit = vi.mocked(skipHabit)
    mockedSkipHabit.mockResolvedValue(undefined)

    const wrapper = createWrapper()
    const { result } = renderHook(() => useSkipHabit(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync({ habitId: 'h-1', date: '2025-01-15' })
    })

    expect(mockedSkipHabit).toHaveBeenCalledWith('h-1', { date: '2025-01-15', skipId: expect.any(String) }, 'account-a')
  })

  it('removes a dated skip from the cached day without marking it completed', async () => {
    const date = '2025-01-15'
    const { skipHabit } = await import('@/lib/actions/habits')
    vi.mocked(skipHabit).mockResolvedValue(undefined)
    const queryClient = createQueryClient()
    const listKey = habitKeys.list({ dateFrom: date, dateTo: date })
    queryClient.setQueryData(listKey, [makeScheduleItem({
      dueDate: date,
      scheduledDates: [date],
      instances: [{ date, status: 'Pending', logId: null }],
    })])
    const { result } = renderHook(() => useSkipHabit(), { wrapper: createWrapper(queryClient) })

    await act(async () => {
      await result.current.mutateAsync({ habitId: 'h-1', date })
    })

    const [skipped] = queryClient.getQueryData<HabitScheduleItem[]>(listKey) ?? []
    expect(skipped?.isCompleted).toBe(false)
    expect(hasHabitScheduleOnDate(skipped!, date)).toBe(false)
    queryClient.clear()
  })

  it('keeps a skipped row absent and reports an undo conflict instead of restoring stale state', async () => {
    const actions = await import('@/lib/actions/habits')
    vi.mocked(actions.skipHabit).mockResolvedValue(undefined)
    vi.mocked(actions.undoSkipHabit).mockRejectedValue(createApiClientError(409, { error: 'Habit changed', errorCode: 'SKIP_UNDO_CONFLICT' }, 'Habit changed'))
    mockShowQueued.mockClear()
    mockShowError.mockClear()
    const client = createQueryClient()
    const date = formatAPIDate(new Date())
    const key = habitKeys.list({ dateFrom: date, dateTo: date })
    client.setQueryData(key, [makeScheduleItem({ dueDate: date, scheduledDates: [date], instances: [{ date, status: 'Pending', logId: null }] })])
    const { result } = renderHook(() => useSkipHabit(), { wrapper: createWrapper(client) })
    await act(async () => { await result.current.mutateAsync({ habitId: 'h-1', date }) })
    const performUndo = mockShowQueued.mock.calls.at(-1)![2] as () => void
    await act(async () => { performUndo() })
    await waitFor(() => expect(mockShowQueued).toHaveBeenCalledWith('undo.restoreFailed', 'undo.action', expect.any(Function), expect.any(Function)))
    const receipt = vi.mocked(actions.skipHabit).mock.calls.at(-1)![1].skipId
    expect(actions.undoSkipHabit).toHaveBeenCalledWith('h-1', receipt, 'account-a')
    expect(hasHabitScheduleOnDate(client.getQueryData<HabitScheduleItem[]>(key)![0]!, date)).toBe(false)
    vi.mocked(actions.undoSkipHabit).mockResolvedValue(undefined)
    const retryUndo = mockShowQueued.mock.calls.at(-1)![2] as () => void
    await act(async () => { retryUndo() })
    await waitFor(() => expect(hasHabitScheduleOnDate(client.getQueryData<HabitScheduleItem[]>(key)![0]!, date)).toBe(true))
    expect(actions.undoSkipHabit).toHaveBeenCalledTimes(2)
    client.clear()
  })

  it('optimistically postpones one-time child skips instead of completing them', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2025-01-15T12:00:00Z'))

    const { skipHabit } = await import('@/lib/actions/habits')
    const mockedSkipHabit = vi.mocked(skipHabit)
    mockedSkipHabit.mockResolvedValue(undefined)

    const queryClient = createQueryClient()
    queryClient.setQueryData<HabitScheduleItem[]>(
      habitKeys.list({}),
      [makeScheduleItem({
        id: 'parent-1',
        hasSubHabits: true,
        children: [makeScheduleChild({ id: 'child-1', frequencyUnit: null })],
      })],
    )

    const { result } = renderHook(() => useSkipHabit(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await result.current.mutateAsync({ habitId: 'child-1' })
    })

    const child = queryClient.getQueryData<HabitScheduleItem[]>(habitKeys.list({}))?.[0]?.children[0]
    expect(child).toMatchObject({
      isCompleted: false,
      dueDate: '2025-01-16',
      scheduledDates: ['2025-01-16'],
      isOverdue: false,
      instances: [{ date: '2025-01-16', status: 'Pending', logId: null }],
    })

    vi.useRealTimers()
  })
})

describe('useCreateHabit', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('calls createHabit action with request data', async () => {
    const { createHabit } = await import('@/lib/actions/habits')
    const mockedCreateHabit = vi.mocked(createHabit)
    mockedCreateHabit.mockResolvedValue({ id: 'new-h' })

    const wrapper = createWrapper()
    const { result } = renderHook(() => useCreateHabit(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync({ title: 'New Habit' })
    })

    expect(mockedCreateHabit).toHaveBeenCalledWith({ title: 'New Habit' }, 'account-a')
  })
})

describe('useDeleteHabit', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it.each(['detail', 'row menu', 'selection'] as const)('does not request a deleted habit after %s delete', async (entry) => {
    const { deleteHabit } = await import('@/lib/actions/habits')
    vi.mocked(deleteHabit).mockResolvedValue(undefined)
    const queryClient = createQueryClient()
    const detail = makeDetail()
    const keys = [habitKeys.detail('h-1'), habitKeys.fullDetail('h-1'), habitKeys.logs('h-1'), habitKeys.metrics('h-1')]
    const metrics = { currentStreak: 0, longestStreak: 0, weeklyCompletionRate: 0, monthlyCompletionRate: 0, totalCompletions: 0, lastCompletedDate: null }
    for (const key of keys) queryClient.setQueryData(key, key[1] === 'logs' ? [] : key[1] === 'metrics' ? metrics : key[1] === 'fullDetail' ? { habit: detail, metrics, logs: [] } : detail)
    queryClient.setQueryData(habitKeys.list({}), [makeScheduleItem()])
    const toast = vi.spyOn((await import('@/stores/app-toast-store')).useAppToastStore.getState(), 'showError')
    mockFetch.mockImplementation(async () => Response.json({ error: 'Habit not found.', errorCode: 'HABIT_NOT_FOUND' }, { status: 404 }))
    const { result, rerender, unmount } = renderHook(() => {
      const detailQuery = useHabitDetail('h-1')
      useHabitFullDetail('h-1')
      useHabitLogs('h-1')
      useHabitMetrics('h-1')
      return { single: useDeleteHabit(), selection: useBulkDeleteHabits(), detailQuery }
    }, { wrapper: createWrapper(queryClient) })
    try {
      await act(async () => {
        if (entry === 'selection') await result.current.selection.mutateAsync(['h-1'])
        else await result.current.single.mutateAsync('h-1')
      })
      rerender()
      await act(async () => { await queryClient.invalidateQueries({ queryKey: habitKeys.all }) })
      await act(async () => { await result.current.detailQuery.refetch() })
      expect(mockFetch).not.toHaveBeenCalled()
      expect(toast).not.toHaveBeenCalled()
      for (const key of keys) expect(queryClient.getQueryData(key)).toBeUndefined()
      expect(queryClient.getQueryData(habitKeys.list({}))).toEqual([])
      expect(mockShowQueued).toHaveBeenCalled()
    } finally {
      unmount()
      queryClient.clear()
      toast.mockRestore()
    }
  })

  it('still reports a habit deleted on another device after a local deletion', async () => {
    const { deleteHabit } = await import('@/lib/actions/habits')
    vi.mocked(deleteHabit).mockResolvedValue(undefined)
    const queryClient = createQueryClient()
    const { result, unmount } = renderHook(() => useDeleteHabit(), { wrapper: createWrapper(queryClient) })
    await act(async () => { await result.current.mutateAsync('local') })
    const toast = vi.spyOn((await import('@/stores/app-toast-store')).useAppToastStore.getState(), 'showError')
    const message = 'This habit is no longer here. It may have been deleted on another device.'
    mockFetch.mockResolvedValue(Response.json({ error: message, errorCode: 'HABIT_NOT_FOUND' }, { status: 404 }))
    const remote = renderHook(() => useHabitDetail('remote'), { wrapper: createWrapper(queryClient) })
    try {
      await waitFor(() => expect(remote.result.current.isError).toBe(true))
      expect(toast).toHaveBeenCalledWith(expect.stringContaining(message))
    } finally {
      remote.unmount()
      unmount()
      queryClient.clear()
      toast.mockRestore()
    }
  })

  it('does not report a canceled in-flight read while the delete acknowledgement is pending', async () => {
    const { deleteHabit } = await import('@/lib/actions/habits')
    let acknowledge!: () => void
    vi.mocked(deleteHabit).mockImplementation(() => new Promise<void>((resolve) => { acknowledge = resolve }))
    const queryClient = createQueryClient()
    let finish!: (response: Response) => void
    mockFetch.mockImplementation(() => new Promise<Response>((resolve) => { finish = resolve }))
    const toast = vi.spyOn((await import('@/stores/app-toast-store')).useAppToastStore.getState(), 'showError')
    const { result, unmount } = renderHook(() => ({ detail: useHabitFullDetail('h-1'), remove: useDeleteHabit() }), { wrapper: createWrapper(queryClient) })
    try {
      await waitFor(() => expect(finish).toBeTypeOf('function'))
      act(() => { result.current.remove.mutate('h-1') })
      await waitFor(() => expect(acknowledge).toBeTypeOf('function'))
      await act(async () => {
        finish(Response.json({ error: 'Habit not found.', errorCode: 'HABIT_NOT_FOUND' }, { status: 404 }))
        await Promise.resolve()
      })
      expect(toast).not.toHaveBeenCalled()
      expect(mockFetch).toHaveBeenCalledTimes(1)
    } finally {
      await act(async () => { acknowledge(); await Promise.resolve() })
      unmount()
      queryClient.clear()
      toast.mockRestore()
    }
  })

  it('calls deleteHabit action with habit ID', async () => {
    const { deleteHabit } = await import('@/lib/actions/habits')
    const mockedDeleteHabit = vi.mocked(deleteHabit)
    mockedDeleteHabit.mockResolvedValue(undefined)

    const wrapper = createWrapper()
    const { result } = renderHook(() => useDeleteHabit(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync('h-1')
    })

    expect(mockedDeleteHabit).toHaveBeenCalledWith('h-1', 'account-a')
  })

  it('shows an undo snackbar on successful delete and restores when undone', async () => {
    mockShowQueued.mockReset()
    const { deleteHabit, restoreHabit } = await import('@/lib/actions/habits')
    vi.mocked(deleteHabit).mockResolvedValue(undefined)
    vi.mocked(restoreHabit).mockResolvedValue(undefined)

    const { result } = renderHook(() => useDeleteHabit(), { wrapper: createWrapper() })

    await act(async () => {
      await result.current.mutateAsync('h-1')
    })

    expect(mockShowQueued).toHaveBeenCalledWith(
      'undo.habitDeleted',
      'undo.action',
      expect.any(Function),
      expect.any(Function),
    )

    const performUndo = mockShowQueued.mock.calls.at(-1)![2] as () => void
    await act(async () => {
      performUndo()
    })

    await waitFor(() => expect(vi.mocked(restoreHabit)).toHaveBeenCalledWith('h-1', 'account-a'))
  })

  it('removes a deleted child from the mounted parent detail tree', async () => {
    const { deleteHabit } = await import('@/lib/actions/habits')
    vi.mocked(deleteHabit).mockResolvedValue(undefined)
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.detail('parent-1'), makeDetail({
      id: 'parent-1',
      children: [makeScheduleChild({ id: 'child-1' })],
    }))
    const { result } = renderHook(() => useDeleteHabit(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await result.current.mutateAsync('child-1')
    })

    expect(queryClient.getQueryData<HabitDetail>(habitKeys.detail('parent-1'))?.children)
      .toEqual([])
  })
})

describe('useRestoreHabit', () => {
  beforeEach(() => {
    mockFetch.mockReset()
    mockShowSuccess.mockReset()
    mockShowError.mockReset()
  })

  it('calls restoreHabit action, invalidates delete-affected queries, and confirms', async () => {
    const { restoreHabit } = await import('@/lib/actions/habits')
    vi.mocked(restoreHabit).mockResolvedValue(undefined)

    const { useRestoreHabit } = await import('@/hooks/use-habits')
    const queryClient = createQueryClient()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    const { result } = renderHook(() => useRestoreHabit(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await result.current.mutateAsync('h-1')
    })

    expect(vi.mocked(restoreHabit)).toHaveBeenCalledWith('h-1', 'account-a')
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: habitKeys.lists() })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: habitKeys.calendarPrefix() })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: habitKeys.count() })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: habitKeys.summaryPrefix() })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: goalKeys.lists() })
    expect(mockShowSuccess).toHaveBeenCalledWith('undo.restored')
  })

  it('surfaces an error toast when restore fails', async () => {
    const { restoreHabit } = await import('@/lib/actions/habits')
    vi.mocked(restoreHabit).mockRejectedValue(new Error('nope'))

    const { useRestoreHabit } = await import('@/hooks/use-habits')
    const { result } = renderHook(() => useRestoreHabit(), { wrapper: createWrapper() })

    await act(async () => {
      try {
        await result.current.mutateAsync('h-1')
      } catch {
      }
    })

    expect(mockShowError).toHaveBeenCalledWith('undo.restoreFailed')
  })
})


describe('useLogHabit onSuccess', () => {
  beforeEach(() => {
    mockFetch.mockReset()
    mockSetStreakCelebration.mockClear()
  })

  it('does not celebrate a bad sub-habit completion, and the server sends it no XP', async () => {
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockResolvedValue({
      logId: 'log-streak',
      isFirstCompletionToday: true,
      currentStreak: 3,
      xpEarned: 0,
    })

    const queryClient = createQueryClient()
    queryClient.setQueryData<HabitScheduleItem[]>(habitKeys.list({}), [makeScheduleItem({
      id: 'parent-1',
      children: [makeScheduleChild({ id: 'bad-child', isBadHabit: true })],
    })])
    queryClient.setQueryData(profileKeys.detail(), { currentStreak: 1 })
    queryClient.setQueryData(gamificationKeys.profile(), { totalXp: 100 })
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    const { result } = renderHook(() => useLogHabit(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await result.current.mutateAsync({ habitId: 'bad-child', intent: 'log' })
    })

    expect(mockSetStreakCelebration).not.toHaveBeenCalled()
    expect(
      queryClient.getQueryData<{ currentStreak: number }>(profileKeys.detail())?.currentStreak,
    ).toBe(1)
    expect(
      queryClient.getQueryData<{ totalXp: number }>(gamificationKeys.profile())?.totalXp,
    ).toBe(100)
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: profileKeys.all })
  })

  it('banks server XP and refreshes the profile when the cached habit type is stale', async () => {
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockResolvedValue({
      logId: 'log-edited-habit',
      isFirstCompletionToday: true,
      currentStreak: 3,
      xpEarned: 25,
    })

    const queryClient = createQueryClient()
    queryClient.setQueryData<HabitScheduleItem[]>(habitKeys.list({}), [
      makeScheduleItem({ id: 'edited-habit', isBadHabit: true }),
    ])
    queryClient.setQueryData(profileKeys.detail(), { currentStreak: 1 })
    queryClient.setQueryData(gamificationKeys.profile(), { totalXp: 100 })
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    const { result } = renderHook(() => useLogHabit(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await result.current.mutateAsync({ habitId: 'edited-habit', intent: 'log' })
    })

    expect(queryClient.getQueryData<{ totalXp: number }>(gamificationKeys.profile())?.totalXp).toBe(125)
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: profileKeys.all })
    expect(mockSetStreakCelebration).not.toHaveBeenCalled()
  })

  it('banks XP and refreshes achievements for a habit that is not in the list cache', async () => {
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockResolvedValue({
      logId: 'log-uncached',
      isFirstCompletionToday: true,
      currentStreak: 3,
      xpEarned: 25,
      newAchievementIds: ['first-week'],
    })

    const queryClient = createQueryClient()
    queryClient.setQueryData(profileKeys.detail(), { currentStreak: 1 })
    queryClient.setQueryData(gamificationKeys.profile(), { totalXp: 100 })
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    const { result } = renderHook(() => useLogHabit(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await result.current.mutateAsync({ habitId: 'never-listed', intent: 'log' })
    })

    expect(
      queryClient.getQueryData<{ totalXp: number }>(gamificationKeys.profile())?.totalXp,
    ).toBe(125)
    expect(invalidateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: gamificationKeys.all }),
    )
    expect(mockSetStreakCelebration).not.toHaveBeenCalled()
  })

  it.each([
    {
      name: 'celebrates a good top-level habit completion',
      habits: [makeScheduleItem({ id: 'good-habit' })],
      habitId: 'good-habit',
      isFirstCompletionToday: true,
      celebrates: true,
      xpEarned: 25,
      expectedXp: 125,
    },
    {
      name: 'does not celebrate or bank XP for a bad top-level habit completion',
      habits: [makeScheduleItem({ id: 'bad-habit', isBadHabit: true })],
      habitId: 'bad-habit',
      isFirstCompletionToday: true,
      celebrates: false,
      xpEarned: 0,
      expectedXp: 100,
    },
    {
      name: 'celebrates a good sub-habit completion',
      habits: [makeScheduleItem({
        id: 'parent-1',
        children: [makeScheduleChild({ id: 'good-child' })],
      })],
      habitId: 'good-child',
      isFirstCompletionToday: true,
      celebrates: true,
      xpEarned: 0,
      expectedXp: 100,
    },
    {
      name: 'does not celebrate or bank XP for a bad sub-habit completion',
      habits: [makeScheduleItem({
        id: 'parent-1',
        children: [makeScheduleChild({ id: 'bad-child', isBadHabit: true })],
      })],
      habitId: 'bad-child',
      isFirstCompletionToday: true,
      celebrates: false,
      xpEarned: 0,
      expectedXp: 100,
    },
    {
      name: 'does not celebrate an unresolvable habit completion',
      habits: [makeScheduleItem({ id: 'cached-habit' })],
      habitId: 'missing-habit',
      isFirstCompletionToday: true,
      celebrates: false,
      xpEarned: 25,
      expectedXp: 125,
    },
    {
      name: 'does not celebrate a repeat completion',
      habits: [makeScheduleItem({ id: 'good-habit' })],
      habitId: 'good-habit',
      isFirstCompletionToday: false,
      celebrates: false,
      xpEarned: 0,
      expectedXp: 100,
    },
  ])('$name', async ({ habits, habitId, isFirstCompletionToday, celebrates, xpEarned, expectedXp }) => {
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockResolvedValue({
      logId: 'log-streak',
      isFirstCompletionToday,
      currentStreak: 7,
    })

    const queryClient = createQueryClient()
    queryClient.setQueryData<HabitScheduleItem[]>(habitKeys.list({}), habits)
    queryClient.setQueryData(profileKeys.detail(), { currentStreak: 1 })
    queryClient.setQueryData(gamificationKeys.profile(), { totalXp: 100 })
    const { result } = renderHook(() => useLogHabit(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await result.current.mutateAsync({ habitId, intent: 'log' })
    })

    if (celebrates) {
      expect(mockSetStreakCelebration).toHaveBeenCalledWith({ streak: 7 })
    } else {
      expect(mockSetStreakCelebration).not.toHaveBeenCalled()
    }
    expect(
      queryClient.getQueryData<{ currentStreak: number }>(profileKeys.detail())?.currentStreak,
    ).toBe(celebrates ? 7 : 1)
  })

  it('completes successfully with streak response', async () => {
    const { logHabit } = await import('@/lib/actions/habits')
    const mockedLogHabit = vi.mocked(logHabit)
    mockedLogHabit.mockResolvedValue({
      logId: 'log-streak',
      isFirstCompletionToday: true,
      currentStreak: 5,
    })

    mockFetch.mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve(
          makePaginatedResponse([makeScheduleItem({ id: 'h-1' })]),
        ),
    })

    const wrapper = createWrapper()
    const { result } = renderHook(() => useLogHabit(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync({ habitId: 'h-1', intent: 'log' })
    })

    expect(mockedLogHabit).toHaveBeenCalledWith('h-1', undefined, 'account-a')
  })

  it('completes without triggering streak when not first today', async () => {
    const { logHabit } = await import('@/lib/actions/habits')
    const mockedLogHabit = vi.mocked(logHabit)
    mockedLogHabit.mockResolvedValue({
      logId: 'log-no-streak',
      isFirstCompletionToday: false,
      currentStreak: 3,
    })

    mockFetch.mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve(
          makePaginatedResponse([makeScheduleItem({ id: 'h-1' })]),
        ),
    })

    const wrapper = createWrapper()
    const { result } = renderHook(() => useLogHabit(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync({ habitId: 'h-1', intent: 'log' })
    })

    expect(mockedLogHabit).toHaveBeenCalled()
  })

  it('refreshes linked-goal, gamification, and profile caches after a completion awards XP', async () => {
    const { logHabit } = await import('@/lib/actions/habits')
    const mockedLogHabit = vi.mocked(logHabit)
    mockedLogHabit.mockResolvedValue({
      logId: 'log-goal',
      isFirstCompletionToday: false,
      currentStreak: 1,
      linkedGoalUpdates: [
        { goalId: 'g-1', title: 'Goal 1', newProgress: 55, targetValue: 100 },
      ],
      xpEarned: 25,
      newAchievementIds: ['ach-1'],
    })

    mockFetch.mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve(
          makePaginatedResponse([makeScheduleItem({ id: 'h-1' })]),
        ),
    })

    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.list({}), [makeScheduleItem({ id: 'h-1' })])
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    const { result } = renderHook(() => useLogHabit(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await result.current.mutateAsync({ habitId: 'h-1', intent: 'log' })
    })

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: goalKeys.lists() })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: gamificationKeys.all })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: profileKeys.all })
  })

  it('handles gamification XP in response', async () => {
    const { logHabit } = await import('@/lib/actions/habits')
    const mockedLogHabit = vi.mocked(logHabit)
    mockedLogHabit.mockResolvedValue({
      logId: 'log-xp',
      isFirstCompletionToday: false,
      currentStreak: 1,
      xpEarned: 25,
      newAchievementIds: ['ach-1'],
    })

    mockFetch.mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve(
          makePaginatedResponse([makeScheduleItem({ id: 'h-1' })]),
        ),
    })

    const wrapper = createWrapper()
    const { result } = renderHook(() => useLogHabit(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync({ habitId: 'h-1', intent: 'log' })
    })

    expect(mockedLogHabit).toHaveBeenCalled()
  })
})


describe('useUpdateHabit', () => {
  it.each([false, true])('keeps B saved and refetched when A fails, embedded child=%s', async (embedded) => {
    const { updateHabit } = await import('@/lib/actions/habits')
    const queryClient = createQueryClient()
    const original = makeEnrichedHabitDetail()
    const target = embedded ? original.children[0]! : original
    const key = habitKeys.detail(original.id)
    const otherKey = habitKeys.detail('habit-b')
    const other = { ...makeEnrichedHabitDetail(), id: 'habit-b', title: 'Original B', children: [] }
    const saved = { ...other, title: 'Saved B from server' }
    queryClient.setQueryData(key, original)
    queryClient.setQueryData(otherKey, other)
    const refetch = vi.fn(async () => saved)
    const observer = new QueryObserver(queryClient, { queryKey: otherKey, queryFn: refetch, staleTime: Infinity })
    const unsubscribe = observer.subscribe(() => {})
    let rejectFirst!: (error: Error) => void
    vi.mocked(updateHabit).mockImplementation((habitId) => habitId === target.id
      ? new Promise<void>((_resolve, reject) => { rejectFirst = reject }) : Promise.resolve())
    const { result, unmount } = renderHook(() => ({ first: useUpdateHabit(), second: useUpdateHabit() }), { wrapper: createWrapper(queryClient) })
    try {
      act(() => result.current.first.mutate({ habitId: target.id, data: { title: 'Pending A', isBadHabit: false } }))
      await waitFor(() => expect(rejectFirst).toBeTypeOf('function'))
      const optimistic = queryClient.getQueryData<HabitDetail>(key)!
      expect(embedded ? optimistic.children[0]!.title : optimistic.title).toBe('Pending A')
      await act(() => result.current.second.mutateAsync({ habitId: other.id, data: { title: 'Saving B', isBadHabit: false } }))
      await waitFor(() => expect(queryClient.getQueryData(otherKey)).toEqual(saved))
      expect(refetch).toHaveBeenCalledOnce()
      await act(async () => { rejectFirst(new Error('A failed')) })
      await waitFor(() => expect(result.current.first.isError).toBe(true))
      expect(queryClient.getQueryData(otherKey)).toEqual(saved)
      expect(queryClient.getQueryData(key)).toEqual(original)
    } finally {
      unmount()
      unsubscribe()
      queryClient.clear()
    }
  })

  it.each([false, true])('updates checked and enriched detail fields before rejection, embedded child=%s', async (embedded) => {
    const { updateHabit } = await import('@/lib/actions/habits')
    const queryClient = createQueryClient()
    const detail = makeEnrichedHabitDetail()
    const target = embedded ? detail.children[0]! : detail
    const key = habitKeys.detail(detail.id)
    queryClient.setQueryData(key, detail)
    let rejectWrite!: (error: Error) => void
    vi.mocked(updateHabit).mockImplementation(() => new Promise<void>((_resolve, reject) => { rejectWrite = reject }))
    function Probe() {
      const { data: current } = useQuery<HabitDetail>({ queryKey: key, queryFn: () => Promise.resolve(detail), enabled: false })
      const mutation = useUpdateHabit()
      const habit = embedded ? current!.children[0]! : current!
      return React.createElement('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Slip alert', checked: habit.slipAlertEnabled ?? false, onChange: () => mutation.mutate({ habitId: target.id, data: {
        title: 'Changed', isBadHabit: true, slipAlertEnabled: false, goalIds: [], reminderEnabled: false, reminderTimes: [], scheduledReminders: [], relativeReminders: [],
      } }) })
    }
    const { getByRole } = render(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(Probe)))
    expect(getByRole('switch')).toBeChecked()
    act(() => getByRole('switch').click())
    await waitFor(() => expect(getByRole('switch')).not.toBeChecked())
    expect(rejectWrite).toBeTypeOf('function')
    const updated = queryClient.getQueryData<HabitDetail>(key)!
    expect(embedded ? updated.children[0] : updated).toMatchObject({ title: 'Changed', reminderEnabled: false, reminderTimes: [], scheduledReminders: [], relativeReminders: [] })
    if (!embedded) expect(updated.linkedGoals).toEqual([])
    await act(async () => { rejectWrite(new Error('Update failed')) })
    await waitFor(() => expect(getByRole('switch')).toBeChecked())
    expect(queryClient.getQueryData(key)).toEqual(detail)
    queryClient.clear()
  })

  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('calls updateHabit action with habitId and data', async () => {
    const { useUpdateHabit } = await import('@/hooks/use-habits')
    const { updateHabit } = await import('@/lib/actions/habits')
    const mockedUpdateHabit = vi.mocked(updateHabit)
    mockedUpdateHabit.mockResolvedValue(undefined)

    const wrapper = createWrapper()
    const { result } = renderHook(() => useUpdateHabit(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync({
        habitId: 'h-1',
        data: { title: 'Updated Exercise', isBadHabit: false },
      })
    })

    expect(mockedUpdateHabit).toHaveBeenCalledWith('h-1', { title: 'Updated Exercise', isBadHabit: false }, 'account-a')
  })

  it('cancels an outstanding detail refresh before an inline edit', async () => {
    const { updateHabit } = await import('@/lib/actions/habits')
    const queryClient = createQueryClient()
    const habit = makeHabitDetail()
    queryClient.setQueryData(habitKeys.detail(habit.id), habit)
    let finishRefresh!: (detail: HabitDetail) => void
    const refresh = queryClient.fetchQuery({
      queryKey: habitKeys.detail(habit.id),
      queryFn: () => new Promise<HabitDetail>((resolve) => { finishRefresh = resolve }),
    }).catch(() => undefined)
    let finishWrite!: () => void
    vi.mocked(updateHabit).mockImplementation(() => new Promise<void>((resolve) => { finishWrite = resolve }))
    const { result } = renderHook(() => useUpdateHabit(), { wrapper: createWrapper(queryClient) })
    act(() => result.current.mutate({ habitId: habit.id, data: { title: 'Habit', isBadHabit: false, dueTime: '10:15' } }))
    await waitFor(() => expect(finishWrite).toBeTypeOf('function'))
    queryClient.setQueryData(habitKeys.detail(habit.id), { ...habit, dueTime: '10:15' })
    await act(async () => {
      finishRefresh({ ...habit, dueTime: '09:00' })
      await refresh
    })
    expect(queryClient.getQueryData<HabitDetail>(habitKeys.detail(habit.id))?.dueTime).toBe('10:15')
    await act(async () => { finishWrite() })
    queryClient.clear()
  })

  it('optimistically patches emoji changes', async () => {
    const { useUpdateHabit } = await import('@/hooks/use-habits')
    const { updateHabit } = await import('@/lib/actions/habits')
    const mockedUpdateHabit = vi.mocked(updateHabit)
    mockedUpdateHabit.mockResolvedValue(undefined)

    const queryClient = createQueryClient()
    queryClient.setQueryData<HabitScheduleItem[]>(habitKeys.list({}), [
      makeScheduleItem({ id: 'h-1', emoji: '🏃' }),
    ])

    const { result } = renderHook(() => useUpdateHabit(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await result.current.mutateAsync({
        habitId: 'h-1',
        data: { title: 'Updated Exercise', isBadHabit: false, emoji: '💪' },
      })
    })

    expect(
      queryClient.getQueryData<HabitScheduleItem[]>(habitKeys.list({}))?.[0]?.emoji,
    ).toBe('💪')
  })
})


describe('useReorderHabits', () => {
  beforeEach(() => {
    mockFetch.mockReset()
    mockShowError.mockReset()
  })

  it('calls reorderHabits action with position data', async () => {
    const { useReorderHabits } = await import('@/hooks/use-habits')
    const { reorderHabits } = await import('@/lib/actions/habits')
    const mockedReorderHabits = vi.mocked(reorderHabits)
    mockedReorderHabits.mockResolvedValue(undefined)

    const wrapper = createWrapper()
    const { result } = renderHook(() => useReorderHabits(), { wrapper })

    const data = {
      positions: [
        { habitId: 'h-2', position: 0 },
        { habitId: 'h-1', position: 1 },
      ],
    }

    await act(async () => {
      await result.current.mutateAsync(data)
    })

    expect(mockedReorderHabits).toHaveBeenCalledWith(data, 'account-a')
  })

  it('optimistically applies the new positions to the cached list before the action resolves', async () => {
    const { useReorderHabits } = await import('@/hooks/use-habits')
    const { reorderHabits } = await import('@/lib/actions/habits')
    vi.mocked(reorderHabits).mockImplementation(() => new Promise(() => {}))

    const queryClient = createQueryClient()
    queryClient.setQueryData<HabitScheduleItem[]>(habitKeys.list({}), [
      makeScheduleItem({
        id: 'parent-1',
        position: 0,
        hasSubHabits: true,
        children: [
          makeScheduleChild({ id: 'child-a', position: 0 }),
          makeScheduleChild({ id: 'child-b', position: 1 }),
        ],
      }),
      makeScheduleItem({ id: 'h-2', position: 1 }),
    ])

    const { result } = renderHook(() => useReorderHabits(), {
      wrapper: createWrapper(queryClient),
    })

    act(() => {
      result.current.mutate({
        positions: [
          { habitId: 'h-2', position: 0 },
          { habitId: 'parent-1', position: 1 },
          { habitId: 'child-b', position: 0 },
          { habitId: 'child-a', position: 1 },
        ],
      })
    })

    await waitFor(() => {
      const cached = queryClient.getQueryData<HabitScheduleItem[]>(habitKeys.list({}))
      expect(cached?.find((h) => h.id === 'h-2')?.position).toBe(0)
    })

    const cached = queryClient.getQueryData<HabitScheduleItem[]>(habitKeys.list({}))!
    expect(cached.find((h) => h.id === 'parent-1')?.position).toBe(1)
    const parent = cached.find((h) => h.id === 'parent-1')!
    expect(parent.children.find((c) => c.id === 'child-b')?.position).toBe(0)
    expect(parent.children.find((c) => c.id === 'child-a')?.position).toBe(1)
  })

  it('rolls back the cached order and surfaces an error toast when the reorder fails', async () => {
    const { useReorderHabits } = await import('@/hooks/use-habits')
    const { reorderHabits } = await import('@/lib/actions/habits')
    vi.mocked(reorderHabits).mockRejectedValue(new Error('boom'))

    const queryClient = createQueryClient()
    queryClient.setQueryData<HabitScheduleItem[]>(habitKeys.list({}), [
      makeScheduleItem({ id: 'h-1', position: 0 }),
      makeScheduleItem({ id: 'h-2', position: 1 }),
    ])

    const { result } = renderHook(() => useReorderHabits(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      try {
        await result.current.mutateAsync({
          positions: [
            { habitId: 'h-2', position: 0 },
            { habitId: 'h-1', position: 1 },
          ],
        })
      } catch {
      }
    })

    const cached = queryClient.getQueryData<HabitScheduleItem[]>(habitKeys.list({}))!
    expect(cached.find((h) => h.id === 'h-1')?.position).toBe(0)
    expect(cached.find((h) => h.id === 'h-2')?.position).toBe(1)
    expect(mockShowError).toHaveBeenCalledWith('habits.reorderFailed')
  })
})


describe('useDuplicateHabit', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('calls duplicateHabit action with habit ID', async () => {
    const { useDuplicateHabit } = await import('@/hooks/use-habits')
    const { duplicateHabit } = await import('@/lib/actions/habits')
    const mockedDuplicateHabit = vi.mocked(duplicateHabit)
    mockedDuplicateHabit.mockResolvedValue(undefined)

    const wrapper = createWrapper()
    const { result } = renderHook(() => useDuplicateHabit(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync('h-1')
    })

    expect(mockedDuplicateHabit).toHaveBeenCalledWith('h-1', 'account-a')
  })
})


describe('useUpdateChecklist', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('calls updateChecklist action with habitId and items', async () => {
    const { useUpdateChecklist } = await import('@/hooks/use-habits')
    const { updateChecklist } = await import('@/lib/actions/habits')
    const mockedUpdateChecklist = vi.mocked(updateChecklist)
    mockedUpdateChecklist.mockResolvedValue(undefined)

    const wrapper = createWrapper()
    const { result } = renderHook(() => useUpdateChecklist(), { wrapper })

    const items = [
      { text: 'Step 1', isChecked: false },
      { text: 'Step 2', isChecked: true },
    ]

    await act(async () => {
      await result.current.mutateAsync({ habitId: 'h-1', items })
    })

    expect(mockedUpdateChecklist).toHaveBeenCalledWith('h-1', items, 'account-a')
  })

  it('optimistically updates the detail and fullDetail caches', async () => {
    const { useUpdateChecklist } = await import('@/hooks/use-habits')
    const { updateChecklist } = await import('@/lib/actions/habits')
    vi.mocked(updateChecklist).mockImplementation(
      () => new Promise(() => {}),
    )

    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.detail('h-1'), {
      id: 'h-1',
      title: 'A',
      checklistItems: [{ text: 'Old', isChecked: false }],
    } as unknown)
    queryClient.setQueryData(habitKeys.fullDetail('h-1'), {
      habit: {
        id: 'h-1',
        title: 'A',
        checklistItems: [{ text: 'Old', isChecked: false }],
      },
      metrics: null,
      logs: [],
    } as unknown)

    const wrapper = createWrapper(queryClient)
    const { result } = renderHook(() => useUpdateChecklist(), { wrapper })

    const items = [{ text: 'New', isChecked: true }]
    act(() => {
      result.current.mutate({ habitId: 'h-1', items })
    })

    await waitFor(() => {
      const detail = queryClient.getQueryData<{ checklistItems: unknown }>(
        habitKeys.detail('h-1'),
      )
      expect(detail?.checklistItems).toEqual(items)
    })

    const full = queryClient.getQueryData<{ habit: { checklistItems: unknown } }>(
      habitKeys.fullDetail('h-1'),
    )
    expect(full?.habit.checklistItems).toEqual(items)
  })

  it('rolls back detail and fullDetail caches when the mutation errors', async () => {
    const { useUpdateChecklist } = await import('@/hooks/use-habits')
    const { updateChecklist } = await import('@/lib/actions/habits')
    vi.mocked(updateChecklist).mockRejectedValue(new Error('boom'))

    const queryClient = createQueryClient()
    const originalDetail = {
      id: 'h-1',
      title: 'A',
      checklistItems: [{ text: 'Original', isChecked: false }],
    }
    const originalFull = {
      habit: {
        id: 'h-1',
        title: 'A',
        checklistItems: [{ text: 'Original', isChecked: false }],
      },
      metrics: null,
      logs: [],
    }
    queryClient.setQueryData(habitKeys.detail('h-1'), originalDetail as unknown)
    queryClient.setQueryData(habitKeys.fullDetail('h-1'), originalFull as unknown)

    const wrapper = createWrapper(queryClient)
    const { result } = renderHook(() => useUpdateChecklist(), { wrapper })

    await act(async () => {
      try {
        await result.current.mutateAsync({
          habitId: 'h-1',
          items: [{ text: 'Optimistic', isChecked: true }],
        })
      } catch {
      }
    })

    const detail = queryClient.getQueryData<typeof originalDetail>(
      habitKeys.detail('h-1'),
    )
    const full = queryClient.getQueryData<typeof originalFull>(
      habitKeys.fullDetail('h-1'),
    )
    expect(detail?.checklistItems).toEqual(originalDetail.checklistItems)
    expect(full?.habit.checklistItems).toEqual(originalFull.habit.checklistItems)
  })
})


describe('useCreateSubHabit', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('calls createSubHabit action with parentId and data', async () => {
    const { useCreateSubHabit } = await import('@/hooks/use-habits')
    const { createSubHabit } = await import('@/lib/actions/habits')
    const mockedCreateSubHabit = vi.mocked(createSubHabit)
    mockedCreateSubHabit.mockResolvedValue(undefined)

    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.detail('h-1'), makeDetail({ id: 'h-1' }))
    const wrapper = createWrapper(queryClient)
    const { result } = renderHook(() => useCreateSubHabit(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync({
        parentId: 'h-1',
        data: { title: 'Warmup' },
      })
    })

    expect(mockedCreateSubHabit).toHaveBeenCalledWith('h-1', { title: 'Warmup' }, 'account-a')
    expect(queryClient.getQueryData<HabitDetail>(habitKeys.detail('h-1'))?.children[0])
      .toMatchObject({ title: 'Warmup' })
  })
})


describe('useMoveHabitParent', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('calls moveHabitParent action with habitId and data', async () => {
    const { useMoveHabitParent } = await import('@/hooks/use-habits')
    const { moveHabitParent } = await import('@/lib/actions/habits')
    const mockedMoveHabitParent = vi.mocked(moveHabitParent)
    mockedMoveHabitParent.mockResolvedValue(undefined)

    const wrapper = createWrapper()
    const { result } = renderHook(() => useMoveHabitParent(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync({
        habitId: 'sub-h-1',
        data: { parentId: 'h-2' },
      })
    })

    expect(mockedMoveHabitParent).toHaveBeenCalledWith('sub-h-1', { parentId: 'h-2' }, 'account-a')
  })
})


describe('useBulkCreateHabits', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('calls bulkCreateHabits action', async () => {
    const { useBulkCreateHabits } = await import('@/hooks/use-habits')
    const { bulkCreateHabits } = await import('@/lib/actions/habits')
    const mockedBulkCreate = vi.mocked(bulkCreateHabits)
    mockedBulkCreate.mockResolvedValue({
      results: [
        { index: 0, status: 'Success' as const, habitId: 'h-new-1', title: 'H1', error: null, field: null },
        { index: 1, status: 'Success' as const, habitId: 'h-new-2', title: 'H2', error: null, field: null },
      ],
    })

    const wrapper = createWrapper()
    const { result } = renderHook(() => useBulkCreateHabits(), { wrapper })

    const request = { habits: [{ title: 'H1' }, { title: 'H2' }] }
    await act(async () => {
      await result.current.mutateAsync(request)
    })

    expect(mockedBulkCreate).toHaveBeenCalledWith(request, 'account-a')
  })
})

describe('useBulkDeleteHabits', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('deletes each selected root through the single-habit action', async () => {
    const { useBulkDeleteHabits } = await import('@/hooks/use-habits')
    const { deleteHabit } = await import('@/lib/actions/habits')
    const mockedDeleteHabit = vi.mocked(deleteHabit)
    mockedDeleteHabit.mockReset()
    mockedDeleteHabit.mockResolvedValue(undefined)

    const wrapper = createWrapper()
    const { result } = renderHook(() => useBulkDeleteHabits(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync(['h-1', 'h-2'])
    })

    expect(mockedDeleteHabit).toHaveBeenNthCalledWith(1, 'h-1', 'account-a')
    expect(mockedDeleteHabit).toHaveBeenNthCalledWith(2, 'h-2', 'account-a')
  })

  it('limits parallel deletes to four and preserves global result indices', async () => {
    const { useBulkDeleteHabits } = await import('@/hooks/use-habits')
    const { deleteHabit } = await import('@/lib/actions/habits')
    const mockedDeleteHabit = vi.mocked(deleteHabit)
    let activeDeletes = 0
    let maximumActiveDeletes = 0
    mockedDeleteHabit.mockReset()
    mockedDeleteHabit.mockImplementation(async () => {
      activeDeletes += 1
      maximumActiveDeletes = Math.max(maximumActiveDeletes, activeDeletes)
      await Promise.resolve()
      activeDeletes -= 1
    })
    const ids = Array.from({ length: 9 }, (_, index) => `h-${index}`)
    const wrapper = createWrapper()
    const { result } = renderHook(() => useBulkDeleteHabits(), { wrapper })

    let response: Awaited<ReturnType<typeof result.current.mutateAsync>> | undefined
    await act(async () => { response = await result.current.mutateAsync(ids) })

    expect(maximumActiveDeletes).toBe(4)
    expect(mockedDeleteHabit.mock.calls.map(([habitId]) => habitId)).toEqual(ids)
    expect(response?.results.map((item) => item.index)).toEqual(Array.from({ length: 9 }, (_, index) => index))
  })

  it('offers Undo for successful bulk deletes and restores only those habits', async () => {
    mockShowQueued.mockReset()
    const { deleteHabit, restoreHabit } = await import('@/lib/actions/habits')
    vi.mocked(restoreHabit).mockReset()
    vi.mocked(deleteHabit).mockReset().mockImplementation(async (id) => {
      if (id === 'h-2') throw new Error('Delete failed')
    })
    vi.mocked(restoreHabit).mockResolvedValue(undefined)

    const { result } = renderHook(() => useBulkDeleteHabits(), { wrapper: createWrapper() })
    await act(async () => {
      await result.current.mutateAsync(['h-1', 'h-2', 'h-3'])
    })

    expect(mockShowQueued).toHaveBeenCalledWith(
      'undo.habitsDeleted:{"count":2}', 'undo.action', expect.any(Function), expect.any(Function),
    )
    const performUndo = mockShowQueued.mock.calls.at(-1)![2] as () => void
    await act(async () => { performUndo() })
    await waitFor(() => expect(vi.mocked(restoreHabit)).toHaveBeenCalledTimes(2))
    expect(vi.mocked(restoreHabit)).toHaveBeenCalledWith('h-1', 'account-a')
    expect(vi.mocked(restoreHabit)).toHaveBeenCalledWith('h-3', 'account-a')
  })

  it('does not offer Undo when no bulk delete succeeds', async () => {
    mockShowQueued.mockReset()
    const { deleteHabit } = await import('@/lib/actions/habits')
    vi.mocked(deleteHabit).mockReset().mockRejectedValue(new Error('Delete failed'))
    const { result } = renderHook(() => useBulkDeleteHabits(), { wrapper: createWrapper() })
    await act(async () => { await result.current.mutateAsync(['h-1']) })
    expect(mockShowQueued).not.toHaveBeenCalled()
  })

  it('restores a selected parent once when the response reports its child', async () => {
    mockShowQueued.mockReset()
    const { deleteHabit, restoreHabit } = await import('@/lib/actions/habits')
    vi.mocked(restoreHabit).mockReset().mockResolvedValue(undefined)
    vi.mocked(deleteHabit).mockReset().mockResolvedValue(undefined)
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.list({}), [makeScheduleItem({
      id: 'parent', children: [makeScheduleChild({ id: 'child' })],
    })])
    const { result } = renderHook(() => useBulkDeleteHabits(), { wrapper: createWrapper(queryClient) })
    await act(async () => { await result.current.mutateAsync(['parent', 'child']) })
    const performUndo = mockShowQueued.mock.calls.at(-1)![2] as () => void
    await act(async () => { performUndo() })
    await waitFor(() => expect(vi.mocked(restoreHabit)).toHaveBeenCalledTimes(1))
    expect(vi.mocked(restoreHabit)).toHaveBeenCalledWith('parent', 'account-a')
  })

  it('shows the singular bulk Undo toast for one deleted habit', async () => {
    mockShowQueued.mockReset()
    const { deleteHabit } = await import('@/lib/actions/habits')
    vi.mocked(deleteHabit).mockReset().mockResolvedValue(undefined)
    const { result } = renderHook(() => useBulkDeleteHabits(), { wrapper: createWrapper() })
    await act(async () => { await result.current.mutateAsync(['h-1']) })
    expect(mockShowQueued).toHaveBeenCalledWith(
      'undo.habitsDeleted:{"count":1}', 'undo.action', expect.any(Function), expect.any(Function),
    )
  })
})

describe('useBulkLogHabits', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('refreshes a returning profile after a successful bulk log', async () => {
    const { bulkLogHabits } = await import('@/lib/actions/habits')
    vi.mocked(bulkLogHabits).mockResolvedValue({ results: [
      { index: 0, status: 'Success', habitId: 'h-1', logId: 'log-1', error: null },
    ] })
    const queryClient = createQueryClient()
    queryClient.setQueryData(profileKeys.detail(), { lastCompletionDate: '2026-08-20' })
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    const { result } = renderHook(() => useBulkLogHabits(), { wrapper: createWrapper(queryClient) })

    await act(async () => { await result.current.mutateAsync([{ habitId: 'h-1' }]) })

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: profileKeys.all })
  })

  it.each(['unlog', 'bulk log'])('refreshes the mounted returning interval after %s', async (action) => {
    const { logHabit, bulkLogHabits } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockResolvedValue({ logId: 'log-1', isFirstCompletionToday: false, currentStreak: 0 })
    vi.mocked(bulkLogHabits).mockResolvedValue({ results: [
      { index: 0, status: 'Success', habitId: 'h-1', logId: 'log-2', error: null },
    ] })
    const today = new Date()
    const dateBefore = new Date(today.getTime() - 5 * 86_400_000).toISOString().slice(0, 10)
    const dateAfter = action === 'unlog' ? null : new Date(today.getTime() - 3 * 86_400_000).toISOString().slice(0, 10)
    const queryClient = createQueryClient()
    queryClient.setQueryData(profileKeys.detail(), { lastCompletionDate: dateBefore, timeZone: 'UTC' })
    const fetchProfile = vi.fn(async () => ({ lastCompletionDate: dateAfter, timeZone: 'UTC' }))
    const { result } = renderHook(() => ({
      profile: useQuery({ queryKey: profileKeys.detail(), queryFn: fetchProfile, staleTime: 300_000 }),
      log: useLogHabit(),
      bulkLog: useBulkLogHabits(),
    }), { wrapper: createWrapper(queryClient) })

    expect(getReturningInterval(result.current.profile.data?.lastCompletionDate, 'UTC')).not.toBeNull()
    await act(async () => {
      if (action === 'unlog') await result.current.log.mutateAsync({ habitId: 'h-1', intent: 'unlog' })
      else await result.current.bulkLog.mutateAsync([{ habitId: 'h-1' }])
    })

    await waitFor(() => expect(result.current.profile.data?.lastCompletionDate).toBe(dateAfter))
    expect(getReturningInterval(result.current.profile.data?.lastCompletionDate, 'UTC'))
      .toEqual(action === 'unlog' ? null : expect.objectContaining({ kind: 'elapsed' }))
  })

  it.each([false, true])('leaves an implicit single log date to the server with a cached profile: %s', async (cachedProfile) => {
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockReset().mockResolvedValue({ logId: 'log-1', isFirstCompletionToday: false, currentStreak: 1 })
    const queryClient = createQueryClient()
    if (cachedProfile) queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'Pacific/Kiritimati' }))
    const { result, unmount } = renderHook(() => useLogHabit(), { wrapper: createWrapper(queryClient) })
    try {
      await act(() => result.current.mutateAsync({ habitId: 'h-1', intent: 'log' }))
      expect(logHabit).toHaveBeenCalledExactlyOnceWith('h-1', undefined, 'account-a')
    } finally {
      unmount()
      queryClient.clear()
    }
  })

  it.each([false, true])('leaves implicit bulk log dates to the server with a cached profile: %s', async (cachedProfile) => {
    const { bulkLogHabits } = await import('@/lib/actions/habits')
    vi.mocked(bulkLogHabits).mockReset().mockResolvedValue({ results: [] })
    const queryClient = createQueryClient()
    if (cachedProfile) queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'Pacific/Kiritimati' }))
    const { result, unmount } = renderHook(() => useBulkLogHabits(), { wrapper: createWrapper(queryClient) })
    try {
      await act(() => result.current.mutateAsync([{ habitId: 'h-1' }, { habitId: 'h-2', date: '2026-09-10' }]))
      expect(bulkLogHabits).toHaveBeenCalledExactlyOnceWith([{ habitId: 'h-1' }, { habitId: 'h-2', date: '2026-09-10' }], 'account-a', expect.any(String))
    } finally {
      unmount()
      queryClient.clear()
    }
  })

  it('calls bulkLogHabits action', async () => {
    const { useBulkLogHabits } = await import('@/hooks/use-habits')
    const { bulkLogHabits } = await import('@/lib/actions/habits')
    const mockedBulkLog = vi.mocked(bulkLogHabits)
    mockedBulkLog.mockResolvedValue({
      results: [
        { index: 0, status: 'Success' as const, habitId: 'h-1', logId: 'log-1', error: null },
        { index: 1, status: 'Success' as const, habitId: 'h-2', logId: 'log-2', error: null },
      ],
    })

    const wrapper = createWrapper()
    const { result } = renderHook(() => useBulkLogHabits(), { wrapper })

    const items = [{ habitId: 'h-1' }, { habitId: 'h-2' }]
    await act(async () => {
      await result.current.mutateAsync(items)
    })

    expect(mockedBulkLog).toHaveBeenCalledWith(items, 'account-a', expect.any(String))
  })

  it('keeps an account switch refusal out of retryable failed rows', async () => {
    const { bulkLogHabits } = await import('@/lib/actions/habits')
    vi.mocked(bulkLogHabits).mockRejectedValue({ code: 'ACCOUNT_CHANGED', status: 409 })
    const { result } = renderHook(() => useBulkLogHabits(), { wrapper: createWrapper() })

    await act(async () => {
      await expect(result.current.mutateAsync([{ habitId: 'h-1' }]))
        .rejects.toMatchObject({ code: 'ACCOUNT_CHANGED' })
    })
  })

  it('optimistically completes every dated item in the viewed list', async () => {
    const { useBulkLogHabits } = await import('@/hooks/use-habits')
    const { bulkLogHabits } = await import('@/lib/actions/habits')
    vi.mocked(bulkLogHabits).mockResolvedValue({ results: [] })
    const queryClient = createQueryClient()
    queryClient.setQueryData<HabitScheduleItem[]>(habitKeys.list({}), [
      makeScheduleItem({ id: 'h-1', isCompleted: false }),
      makeScheduleItem({ id: 'h-2', isCompleted: false }),
    ])
    const { result } = renderHook(() => useBulkLogHabits(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await result.current.mutateAsync([
        { habitId: 'h-1', date: '2026-04-01' },
        { habitId: 'h-2', date: '2026-04-01' },
      ])
    })

    expect(queryClient.getQueryData<HabitScheduleItem[]>(habitKeys.list({})))
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'h-1', isCompleted: true }),
        expect.objectContaining({ id: 'h-2', isCompleted: true }),
      ]))
  })

  it('restores only the rejected sibling after a mixed bulk log result', async () => {
    const { bulkLogHabits } = await import('@/lib/actions/habits')
    vi.mocked(bulkLogHabits).mockResolvedValue({
      results: [
        { index: 0, status: 'Success', habitId: 'child-accepted', logId: 'log-1', error: null },
        { index: 1, status: 'Failed', habitId: 'child-rejected', logId: null, error: 'Rejected' },
      ],
    })
    const queryClient = createQueryClient()
    queryClient.setQueryData<HabitScheduleItem[]>(habitKeys.list({}), [
      makeScheduleItem({
        id: 'parent',
        hasSubHabits: true,
        children: [
          makeScheduleChild({ id: 'child-accepted', isCompleted: false }),
          makeScheduleChild({ id: 'child-rejected', isCompleted: false }),
        ],
      }),
    ])
    const { result } = renderHook(() => useBulkLogHabits(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await result.current.mutateAsync([
        { habitId: 'child-accepted' },
        { habitId: 'child-rejected' },
      ])
    })

    const children = queryClient
      .getQueryData<HabitScheduleItem[]>(habitKeys.list({}))?.[0]?.children
    expect(children?.find((habit) => habit.id === 'child-accepted')?.isCompleted).toBe(true)
    expect(children?.find((habit) => habit.id === 'child-rejected')?.isCompleted).toBe(false)
  })
})

describe('returning profile after other completion writes', () => {
  it.each([
    ['skip', () => useSkipHabit(), { habitId: 'h-1' }],
    ['edit bad-habit flag', () => useUpdateHabit(), { habitId: 'h-1', data: { isBadHabit: true } }],
    ['delete', () => useDeleteHabit(), 'h-1'],
    ['restore', () => useRestoreHabit(), 'h-1'],
    ['checklist', () => useUpdateChecklist(), { habitId: 'h-1', items: [] }],
    ['bulk delete', () => useBulkDeleteHabits(), ['h-1']],
    ['bulk skip', () => useBulkSkipHabits(), [{ habitId: 'h-1' }]],
  ] as const)('refreshes profile after %s', async (_name, useWrite, variables) => {
    const actions = await import('@/lib/actions/habits')
    vi.mocked(actions.skipHabit).mockResolvedValue(undefined)
    vi.mocked(actions.updateHabit).mockResolvedValue(undefined)
    vi.mocked(actions.deleteHabit).mockResolvedValue(undefined)
    vi.mocked(actions.restoreHabit).mockResolvedValue(undefined)
    vi.mocked(actions.updateChecklist).mockResolvedValue(undefined)
    vi.mocked(actions.bulkSkipHabits).mockResolvedValue({ results: [{ index: 0, status: 'Success', habitId: 'h-1', error: null }] })
    const queryClient = createQueryClient()
    queryClient.setQueryData(profileKeys.detail(), { lastCompletionDate: '2026-08-20' })
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    const { result } = renderHook(
      () => useWrite() as unknown as { mutateAsync: (input: never) => Promise<unknown> },
      { wrapper: createWrapper(queryClient) },
    )

    await act(async () => { await result.current.mutateAsync(variables as never) })

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: profileKeys.all })
    queryClient.clear()
  })
})

describe('useBulkSkipHabits', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('calls bulkSkipHabits action', async () => {
    const { useBulkSkipHabits, useBulkMoveHabitParent } = await import('@/hooks/use-habits')
    const { bulkSkipHabits } = await import('@/lib/actions/habits')
    const mockedBulkSkip = vi.mocked(bulkSkipHabits)
    mockedBulkSkip.mockResolvedValue({
      results: [
        { index: 0, status: 'Success' as const, habitId: 'h-1', error: null },
        { index: 1, status: 'Success' as const, habitId: 'h-2', error: null },
      ],
    })

    const wrapper = createWrapper()
    const { result } = renderHook(() => useBulkSkipHabits(), { wrapper })

    const items = [{ habitId: 'h-1' }, { habitId: 'h-2' }]
    await act(async () => {
      await result.current.mutateAsync(items)
    })

    expect(mockedBulkSkip).toHaveBeenCalledWith(items, 'account-a', expect.any(String))
  })

  it('skips dated occurrences without marking them logged', async () => {
    const { useBulkSkipHabits, useBulkMoveHabitParent } = await import('@/hooks/use-habits')
    const { bulkSkipHabits } = await import('@/lib/actions/habits')
    vi.mocked(bulkSkipHabits).mockResolvedValue({ results: ['h-1', 'h-2'].map((habitId, index) => ({ index, status: 'Success', habitId, error: null })) })
    const queryClient = createQueryClient()
    queryClient.setQueryData<HabitScheduleItem[]>(habitKeys.list({}), [
      makeScheduleItem({ id: 'h-1', isCompleted: false, scheduledDates: ['2026-04-01'], dueDate: '2026-04-01' }),
      makeScheduleItem({ id: 'h-2', isCompleted: false, scheduledDates: ['2026-04-01'], dueDate: '2026-04-01' }),
    ])
    const { result } = renderHook(() => useBulkSkipHabits(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await result.current.mutateAsync([
        { habitId: 'h-1', date: '2026-04-01' },
        { habitId: 'h-2', date: '2026-04-01' },
      ])
    })

    expect(queryClient.getQueryData<HabitScheduleItem[]>(habitKeys.list({})))
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'h-1', isCompleted: false, scheduledDates: [] }),
        expect.objectContaining({ id: 'h-2', isCompleted: false, scheduledDates: [] }),
      ]))
  })

  it('restores only the rejected sibling after a mixed bulk skip result', async () => {
    const { bulkSkipHabits } = await import('@/lib/actions/habits')
    vi.mocked(bulkSkipHabits).mockResolvedValue({
      results: [
        { index: 0, status: 'Success', habitId: 'child-accepted', error: null },
        { index: 1, status: 'Failed', habitId: 'child-rejected', error: 'Rejected' },
      ],
    })
    const queryClient = createQueryClient()
    queryClient.setQueryData<HabitScheduleItem[]>(habitKeys.list({}), [
      makeScheduleItem({
        id: 'parent',
        hasSubHabits: true,
        children: [
          makeScheduleChild({ id: 'child-accepted', isCompleted: false }),
          makeScheduleChild({ id: 'child-rejected', isCompleted: false }),
        ],
      }),
    ])
    const { result } = renderHook(() => useBulkSkipHabits(), {
      wrapper: createWrapper(queryClient),
    })

    await act(async () => {
      await result.current.mutateAsync([
        { habitId: 'child-accepted' },
        { habitId: 'child-rejected' },
      ])
    })

    const children = queryClient
      .getQueryData<HabitScheduleItem[]>(habitKeys.list({}))?.[0]?.children
    expect(children?.find((habit) => habit.id === 'child-accepted')?.isCompleted).toBe(false)
    expect(children?.find((habit) => habit.id === 'child-accepted')?.scheduledDates).not.toContain(formatAPIDate(new Date()))
    expect(children?.find((habit) => habit.id === 'child-rejected')?.isCompleted).toBe(false)
  })
})

it('loads only the requested search page and preserves its totals', async () => {
  const response = { items: [makeScheduleItem({ id: 'last', title: 'Walk' })], page: 2, pageSize: 20, totalCount: 21, totalPages: 2 }
  mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve(response) })
  const { result } = renderHook(() => useSearchHabits({ search: 'walk', page: 2, pageSize: 20 }), { wrapper: createWrapper() })
  await waitFor(() => expect(result.current.isSuccess).toBe(true))
  expect(result.current.data).toMatchObject({ totalCount: 21, totalPages: 2, currentPage: 2 })
  expect(result.current.data?.topLevelHabits.map((habit) => habit.id)).toEqual(['last'])
  expect(mockFetch).toHaveBeenCalledTimes(1)
  expect(mockFetch.mock.calls[0]?.[0]).toBe('/api/habits?search=walk&page=2&pageSize=20')
})


describe('day completion after skipping', () => {
  it.each([1, 3])('celebrates %i confirmed skips once and ignores a later added habit', async (count) => {
    const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    store.setState({ activeCelebration: null, queuedCelebrations: [], allDoneCelebratedDate: '' })
    const { bulkSkipHabits } = await import('@/lib/actions/habits')
    const today = formatAPIDate(new Date())
    const key = habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true })
    const queryClient = createQueryClient()
    const items = Array.from({ length: count }, (_, index) => makeScheduleItem({ id: `skip-${index}`, dueDate: today, scheduledDates: [today] }))
    queryClient.setQueryData(key, items)
    vi.mocked(bulkSkipHabits).mockImplementation(async (requests) => ({ results: requests.map((item, index) => ({ index, status: 'Success', habitId: item.habitId, error: null })) }))
    const { result, unmount } = renderHook(() => useBulkSkipHabits(), { wrapper: createWrapper(queryClient) })
    await act(() => result.current.mutateAsync(items.map((item) => ({ habitId: item.id, date: today }))))
    expect(store.getState().activeCelebration).toMatchObject({ kind: 'all-done', payload: { count } })
    store.getState().completeActiveCelebration()
    queryClient.setQueryData(key, [makeScheduleItem({ id: 'later', dueDate: today, scheduledDates: [today] })])
    await act(() => result.current.mutateAsync([{ habitId: 'later', date: today }]))
    expect(store.getState().activeCelebration).toBeNull()
    unmount()
    queryClient.clear()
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
    const actual = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    const store = actual.useUIStore
    store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
    mockSetStreakCelebration.mockClear()
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockResolvedValue({ logId: 'confirmed-log', isFirstCompletionToday: true, previousStreak: 4, currentStreak: 5 })
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.list({}), [makeScheduleItem()])
    queryClient.setQueryData(profileKeys.detail(), { currentStreak: 4 })
    const { result, unmount } = renderHook(() => useLogHabit(), { wrapper: createWrapper(queryClient) })
    await act(() => result.current.mutateAsync({ habitId: 'h-1', intent: 'log' }))
    expect(store.getState().activeCelebration).toMatchObject({ kind: 'daily-streak', payload: { streak: 5 } })
    store.getState().completeActiveCelebration()
    if (!['second completion', 'repeated first response'].includes(scenario.name)) store.setState({ dailyStreakMomentDate: '' })
    queryClient.setQueryData(habitKeys.list({}), [makeScheduleItem({ isBadHabit: scenario.bad ?? false })])
    queryClient.setQueryData(profileKeys.detail(), { currentStreak: scenario.name === 'milestone' ? 6 : 5 })
    vi.mocked(logHabit).mockResolvedValue({ logId: 'next-log', isFirstCompletionToday: scenario.first, previousStreak: scenario.name === 'milestone' ? 6 : 5, currentStreak: scenario.streak })
    await act(() => result.current.mutateAsync({ habitId: 'h-1', date: scenario.date, intent: scenario.intent ?? 'log' }))
    expect(store.getState().activeCelebration?.kind ?? null).toBe(scenario.name === 'milestone' ? 'streak' : null)
    expect(store.getState().queuedCelebrations).toEqual([])
    expect(mockSetStreakCelebration.mock.calls).toEqual(scenario.name === 'milestone' ? [[{ streak: 7 }]] : [])
    unmount()
    queryClient.clear()
  })
})


describe('daily streak moment after bulk logging', () => {
  it('uses the response after a confirmed bulk completion', async () => {
    const actual = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    const store = actual.useUIStore
    store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
    const { bulkLogHabits } = await import('@/lib/actions/habits')
    vi.mocked(bulkLogHabits).mockResolvedValue({ previousStreak: 4, currentStreak: 5, results: [{ index: 0, status: 'Success', habitId: 'h-1', logId: 'confirmed-log', error: null }] })
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.list({}), [makeScheduleItem()])
    queryClient.setQueryData(profileKeys.detail(), { currentStreak: 4 })
    vi.spyOn(queryClient, 'invalidateQueries').mockImplementation(async (filters) => {
      if (JSON.stringify(filters?.queryKey) === JSON.stringify(profileKeys.all)) queryClient.setQueryData(profileKeys.detail(), { currentStreak: 5 })
    })
    const { result, unmount } = renderHook(() => useBulkLogHabits(), { wrapper: createWrapper(queryClient) })
    await act(() => result.current.mutateAsync([{ habitId: 'h-1' }]))
    expect(store.getState().activeCelebration).toMatchObject({ kind: 'daily-streak', payload: { streak: 5 } })
    unmount()
    queryClient.clear()
  })
})


it('keeps a bulk completion confirmed across midnight out of the next day receipt', async () => {
  const actual = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
  const store = actual.useUIStore
  store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
  vi.setSystemTime(new Date(2026, 5, 15, 23, 59))
  const { bulkLogHabits } = await import('@/lib/actions/habits')
  const response = { previousStreak: 4, currentStreak: 5, results: [{ index: 0, status: 'Success' as const, habitId: 'h-1', logId: 'confirmed-log', error: null }] }
  vi.mocked(bulkLogHabits).mockImplementation(async () => {
    vi.setSystemTime(new Date(2026, 5, 16, 0, 1))
    return response
  })
  const queryClient = createQueryClient()
  queryClient.setQueryData(habitKeys.list({}), [makeScheduleItem()])
  queryClient.setQueryData(profileKeys.detail(), { currentStreak: 4 })
  let refreshedStreak = 5
  vi.spyOn(queryClient, 'invalidateQueries').mockImplementation(async (filters) => {
    if (JSON.stringify(filters?.queryKey) === JSON.stringify(profileKeys.all)) queryClient.setQueryData(profileKeys.detail(), { currentStreak: refreshedStreak })
  })
  const { result, unmount } = renderHook(() => useBulkLogHabits(), { wrapper: createWrapper(queryClient) })
  try {
    await act(() => result.current.mutateAsync([{ habitId: 'h-1' }]))
    expect(store.getState().activeCelebration).toBeNull()
    expect(store.getState().dailyStreakMomentDate).toBe('')
    refreshedStreak = 6
    response.previousStreak = 5
    response.currentStreak = 6
    await act(() => result.current.mutateAsync([{ habitId: 'h-1' }]))
    expect(store.getState().activeCelebration).toMatchObject({ kind: 'daily-streak', payload: { streak: 6 } })
  } finally {
    unmount()
    queryClient.clear()
    vi.useRealTimers()
  }
})


it.each([5, 7])('shows the streak extension to %i after an earlier slip', async (streak) => {
  const actual = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
  const store = actual.useUIStore
  store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
  const { logHabit } = await import('@/lib/actions/habits')
  const queryClient = createQueryClient()
  queryClient.setQueryData(habitKeys.list({}), [makeScheduleItem({ id: 'avoid', isBadHabit: true }), makeScheduleItem({ id: 'build' })])
  queryClient.setQueryData(profileKeys.detail(), { currentStreak: streak - 1 })
  const { result, unmount } = renderHook(() => useLogHabit(), { wrapper: createWrapper(queryClient) })
  vi.mocked(logHabit).mockResolvedValue({ logId: 'slip-log', isFirstCompletionToday: false, previousStreak: streak - 1, currentStreak: streak - 1 })
  await act(() => result.current.mutateAsync({ habitId: 'avoid', intent: 'log' }))
  expect(store.getState().activeCelebration).toBeNull()
  vi.mocked(logHabit).mockResolvedValue({ logId: 'positive-log', isFirstCompletionToday: false, previousStreak: streak - 1, currentStreak: streak })
  await act(() => result.current.mutateAsync({ habitId: 'build', intent: 'log' }))
  expect(store.getState().activeCelebration).toMatchObject({ kind: streak === 7 ? 'streak' : 'daily-streak', payload: { streak } })
  expect(store.getState().queuedCelebrations).toEqual([])
  unmount()
  queryClient.clear()
})


describe('account calendar streak regressions', () => {
  const scenarios = [
    { name: 'explicit account day', date: '2026-06-15', expected: true },
    { name: 'implicit account day', expected: true },
    { name: 'past account day', date: '2026-06-14', expected: false },
    { name: 'account midnight', after: '2026-06-16T03:01:00Z', expected: false },
    { name: 'device midnight within the account day', before: '2026-06-15T23:59:00Z', after: '2026-06-16T00:01:00Z', expected: true },
  ]
  it.each(scenarios.flatMap((scenario) => [5, 7].map((streak) => ({ ...scenario, streak }))))('uses the account calendar for single logging: $name, streak $streak', async (scenario) => {
    mockSetStreakCelebration.mockClear()
    vi.setSystemTime(new Date(scenario.before ?? '2026-06-16T01:00:00Z'))
    const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockImplementation(async () => {
      if (scenario.after) vi.setSystemTime(new Date(scenario.after))
      return { logId: 'confirmed-log', previousStreak: scenario.streak - 1, currentStreak: scenario.streak, isFirstCompletionToday: true }
    })
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.list({}), [makeScheduleItem()])
    queryClient.setQueryData(profileKeys.detail(), { currentStreak: scenario.streak - 1, timeZone: 'America/Sao_Paulo' })
    const { result, unmount } = renderHook(() => useLogHabit(), { wrapper: createWrapper(queryClient) })
    try {
      await act(() => result.current.mutateAsync({ habitId: 'h-1', date: scenario.date, intent: 'log' }))
      expect(store.getState().activeCelebration?.kind ?? null).toBe(scenario.expected ? (scenario.streak === 7 ? 'streak' : 'daily-streak') : null)
      expect(store.getState().dailyStreakMomentDate).toBe(scenario.expected ? '2026-06-15' : '')
      expect(mockSetStreakCelebration).toHaveBeenCalledTimes(scenario.expected && scenario.streak === 7 ? 1 : 0)
    } finally {
      unmount()
      queryClient.clear()
      vi.useRealTimers()
    }
  })

  it.each(scenarios)('uses the account calendar for bulk logging: $name', async (scenario) => {
    vi.setSystemTime(new Date(scenario.before ?? '2026-06-16T01:00:00Z'))
    const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
    const { bulkLogHabits } = await import('@/lib/actions/habits')
    vi.mocked(bulkLogHabits).mockResolvedValue({ previousStreak: 4, currentStreak: 5, results: [{ index: 0, status: 'Success', habitId: 'h-1', logId: 'confirmed-log', error: null }] })
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.list({}), [makeScheduleItem()])
    queryClient.setQueryData(profileKeys.detail(), { currentStreak: 4, timeZone: 'America/Sao_Paulo' })
    vi.spyOn(queryClient, 'invalidateQueries').mockImplementation(async (filters) => {
      if (JSON.stringify(filters?.queryKey) !== JSON.stringify(profileKeys.all)) return
      await Promise.resolve()
      if (scenario.after) vi.setSystemTime(new Date(scenario.after))
      queryClient.setQueryData(profileKeys.detail(), { currentStreak: 5, timeZone: 'America/Sao_Paulo' })
    })
    const { result, unmount } = renderHook(() => useBulkLogHabits(), { wrapper: createWrapper(queryClient) })
    try {
      await act(() => result.current.mutateAsync([{ habitId: 'h-1', date: scenario.date }]))
      expect(store.getState().activeCelebration?.kind ?? null).toBe(scenario.expected ? 'daily-streak' : null)
      expect(store.getState().dailyStreakMomentDate).toBe(scenario.expected ? '2026-06-15' : '')
    } finally {
      unmount()
      queryClient.clear()
      vi.useRealTimers()
    }
  })
})


describe('bulk streak and all-done ordering regressions', () => {
  it.each([
    { streak: 5, existing: false },
    { streak: 7, existing: false },
    { streak: 5, existing: true },
  ])('orders streak $streak before all-done and preserves existing=$existing', async ({ streak, existing }) => {
    vi.setSystemTime(new Date('2026-06-16T01:00:00Z'))
    const today = '2026-06-16'
    const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '', allDoneCelebratedDate: '' })
    if (existing) store.getState().enqueueCelebration('goal-completed', { name: 'Distance', count: 5, unit: 'km' })
    const previousActive = store.getState().activeCelebration
    const { bulkLogHabits } = await import('@/lib/actions/habits')
    vi.mocked(bulkLogHabits).mockResolvedValue({ previousStreak: streak - 1, currentStreak: streak, results: [{ index: 0, status: 'Success', habitId: 'h-1', logId: 'confirmed-log', error: null }] })
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true }), [makeScheduleItem({ dueDate: today, scheduledDates: [today] })])
    queryClient.setQueryData(profileKeys.detail(), { currentStreak: streak - 1, timeZone: 'UTC' })
    vi.spyOn(queryClient, 'invalidateQueries').mockImplementation(async (filters) => {
      if (JSON.stringify(filters?.queryKey) === JSON.stringify(profileKeys.all)) queryClient.setQueryData(profileKeys.detail(), { currentStreak: streak, timeZone: 'UTC' })
    })
    const { result, unmount } = renderHook(() => useBulkLogHabits(), { wrapper: createWrapper(queryClient) })
    try {
      await act(() => result.current.mutateAsync([{ habitId: 'h-1' }]))
      if (existing) {
        expect(store.getState().activeCelebration).toEqual(previousActive)
        expect(store.getState().queuedCelebrations.map((item) => item.kind)).toEqual(['all-done'])
        store.getState().completeActiveCelebration()
      }
      const active = store.getState().activeCelebration!
      expect(active.kind).toBe(streak === 7 ? 'streak' : 'all-done')
      expect(store.getState().queuedCelebrations.map((item) => item.kind)).toEqual(streak === 7 ? ['all-done'] : [])
      if (active.kind === 'streak') store.getState().completeActiveCelebration(active.id)
      expect(store.getState().activeCelebration?.kind).toBe('all-done')
    } finally {
      unmount()
      queryClient.clear()
      vi.useRealTimers()
    }
  })
})


describe('bulk no-op streak eligibility', () => {
  it.each([5, 7].flatMap((streak) => [false, true].map((created) => ({ streak, created }))))(
    'keeps streak $streak feedback and its receipt tied to a created log: $created',
    async ({ streak, created }) => {
      const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
      store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '', allDoneCelebratedDate: '' })
      const today = formatAPIDate(new Date())
      const { bulkLogHabits } = await import('@/lib/actions/habits')
      vi.mocked(bulkLogHabits).mockResolvedValue({ previousStreak: created ? streak - 1 : streak, currentStreak: streak, results: [{
        index: 0, status: 'Success', habitId: 'h-1', logId: created ? 'confirmed-log' : null,
        error: null,
      }] })
      const queryClient = createQueryClient()
      const todayKey = habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true })
      queryClient.setQueryData(todayKey, [makeScheduleItem({ dueDate: today, scheduledDates: [today] })])
      queryClient.setQueryData(profileKeys.detail(), { currentStreak: streak - 1 })
      const observer = new QueryObserver(queryClient, {
        queryKey: profileKeys.detail(), staleTime: Infinity,
        queryFn: () => Promise.resolve({ currentStreak: streak }),
      })
      const unsubscribe = observer.subscribe(() => {})
      const { result, unmount } = renderHook(() => useBulkLogHabits(), { wrapper: createWrapper(queryClient) })
      try {
        await act(() => result.current.mutateAsync([{ habitId: 'h-1' }]))
        expect(queryClient.getQueryData(profileKeys.detail())).toEqual({ currentStreak: streak })
        expect(queryClient.getQueryData<HabitScheduleItem[]>(todayKey)?.[0]?.isCompleted).toBe(true)
        expect(store.getState().activeCelebration?.kind).toBe(created && streak === 7 ? 'streak' : 'all-done')
        expect(store.getState().queuedCelebrations.map((item) => item.kind)).toEqual(created && streak === 7 ? ['all-done'] : [])
        expect(store.getState().dailyStreakMomentDate).toBe(created ? today : '')
        expect(store.getState().allDoneCelebratedDate).toBe(today)
      } finally {
        unmount()
        unsubscribe()
        queryClient.clear()
      }
    },
  )
})


describe('response streak authority', () => {
  const scenarios = [
    { name: 'restart', previousStreak: 0, currentStreak: 1, cached: 2, expected: 'daily-streak' },
    { name: 'normal first log with stale profile', previousStreak: 4, currentStreak: 5, cached: 2, expected: 'daily-streak' },
    { name: 'second log', previousStreak: 5, currentStreak: 5, cached: 4, expected: null },
    { name: 'unchanged streak', previousStreak: 0, currentStreak: 0, cached: 2, expected: null },
    { name: 'missing previous streak', currentStreak: 5, cached: 4, expected: null },
    { name: 'null previous streak replay', previousStreak: null, currentStreak: 1, cached: 2, expected: null },
    { name: 'milestone', previousStreak: 6, currentStreak: 7, cached: 2, expected: 'streak' },
    { name: 'slip', previousStreak: 4, currentStreak: 5, cached: 2, bad: true, expected: null },
  ]

  it.each(scenarios)('uses the single response for $name', async (scenario) => {
    const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockResolvedValue({ logId: 'confirmed-log', isFirstCompletionToday: true, previousStreak: scenario.previousStreak, currentStreak: scenario.currentStreak })
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.list({}), [makeScheduleItem({ isBadHabit: scenario.bad ?? false })])
    queryClient.setQueryData(profileKeys.detail(), { currentStreak: scenario.cached })
    const { result, unmount } = renderHook(() => useLogHabit(), { wrapper: createWrapper(queryClient) })
    try {
      await act(() => result.current.mutateAsync({ habitId: 'h-1', intent: 'log' }))
      expect(store.getState().activeCelebration?.kind ?? null).toBe(scenario.expected)
      if (scenario.expected) expect(store.getState().activeCelebration?.payload).toEqual({ streak: scenario.currentStreak })
    } finally {
      unmount()
      queryClient.clear()
    }
  })

  it.each([
    ...scenarios,
    { name: 'null current streak replay', previousStreak: 0, currentStreak: null, cached: 2, bad: false, expected: null },
    { name: 'null transition replay', previousStreak: null, currentStreak: null, cached: 2, bad: false, expected: null },
    { name: 'missing current streak', previousStreak: 4, currentStreak: undefined, cached: 4, bad: false, expected: null },
  ])('uses the bulk response for $name', async (scenario) => {
    const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
    const { bulkLogHabits } = await import('@/lib/actions/habits')
    vi.mocked(bulkLogHabits).mockResolvedValue({ previousStreak: scenario.previousStreak, currentStreak: scenario.currentStreak, results: [{ index: 0, status: 'Success', habitId: 'h-1', logId: 'confirmed-log', error: null }] })
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.list({}), [makeScheduleItem({ isBadHabit: scenario.bad ?? false })])
    queryClient.setQueryData(profileKeys.detail(), { currentStreak: scenario.cached })
    const { result, unmount } = renderHook(() => useBulkLogHabits(), { wrapper: createWrapper(queryClient) })
    try {
      await act(() => result.current.mutateAsync([{ habitId: 'h-1' }]))
      expect(store.getState().activeCelebration?.kind ?? null).toBe(scenario.expected)
      if (scenario.expected) expect(store.getState().activeCelebration?.payload).toEqual({ streak: scenario.currentStreak })
    } finally {
      unmount()
      queryClient.clear()
    }
  })
})


describe('bulk response chunk streak transitions', () => {
  it.each([
    { name: 'extension in first chunk', firstPrevious: 0, firstCurrent: 1, secondPrevious: 1, secondCurrent: 1, badFirst: false, expected: true },
    { name: 'extension in second chunk', firstPrevious: 0, firstCurrent: 0, secondPrevious: 0, secondCurrent: 1, badFirst: false, expected: true },
    { name: 'extension reversed by a later slip', firstPrevious: 4, firstCurrent: 5, secondPrevious: 5, secondCurrent: 4, badFirst: false, expected: false },
    { name: 'only slips in the moving chunk', firstPrevious: 0, firstCurrent: 1, secondPrevious: 1, secondCurrent: 1, badFirst: true, expected: false },
  ])('keeps response fields with their matching results: $name', async (scenario) => {
    const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
    store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
    const showStreakMoment = vi.spyOn(store.getState(), 'showStreakMoment')
    const habits = Array.from({ length: 101 }, (_, index) => makeScheduleItem({ id: `habit-${index}`, isBadHabit: index < 100 ? scenario.badFirst : scenario.secondCurrent < scenario.secondPrevious }))
    const items = habits.map(({ id }) => ({ habitId: id }))
    const responses = [items.slice(0, 100), items.slice(100)].map((chunk, index) => ({
      previousStreak: index === 0 ? scenario.firstPrevious : scenario.secondPrevious,
      currentStreak: index === 0 ? scenario.firstCurrent : scenario.secondCurrent,
      results: chunk.map((item, itemIndex) => ({ index: itemIndex, status: 'Success' as const, habitId: item.habitId, logId: `log-${item.habitId}`, error: null })),
    }))
    const { bulkLogHabits } = await import('@/lib/actions/habits')
    for (const response of responses) vi.mocked(bulkLogHabits).mockResolvedValueOnce(response)
    const queryClient = createQueryClient()
    queryClient.setQueryData(habitKeys.list({}), habits)
    queryClient.setQueryData(profileKeys.detail(), { currentStreak: 2 })
    const { result, unmount } = renderHook(() => useBulkLogHabits(), { wrapper: createWrapper(queryClient) })
    try {
      await act(() => result.current.mutateAsync(items))
      expect(store.getState().activeCelebration?.kind ?? null).toBe(scenario.expected ? 'daily-streak' : null)
      if (scenario.expected) expect(store.getState().activeCelebration?.payload).toEqual({ streak: 1 })
      expect(store.getState().queuedCelebrations).toEqual([])
      expect(showStreakMoment).toHaveBeenCalledExactlyOnceWith(scenario.secondCurrent, scenario.firstPrevious, expect.objectContaining({ timeZone: undefined, intent: 'log', countsTowardStreak: !scenario.badFirst }))
    } finally {
      showStreakMoment.mockRestore()
      unmount()
      queryClient.clear()
    }
  })
})


it('waits for the profile before showing bulk streak feedback', async () => {
  const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
  store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
  const { bulkLogHabits } = await import('@/lib/actions/habits')
  vi.mocked(bulkLogHabits).mockResolvedValue({ previousStreak: 4, currentStreak: 5, results: [{ index: 0, status: 'Success', habitId: 'h-1', logId: 'confirmed-log', error: null }] })
  const queryClient = createQueryClient()
  queryClient.setQueryData(habitKeys.list({}), [makeScheduleItem()])
  const { result, unmount } = renderHook(() => useBulkLogHabits(), { wrapper: createWrapper(queryClient) })
  try {
    await act(() => result.current.mutateAsync([{ habitId: 'h-1' }]))
    expect(store.getState().activeCelebration).toBeNull()
    expect(store.getState().dailyStreakMomentDate).toBe('')
  } finally {
    unmount()
    queryClient.clear()
  }
})

it('does not attribute another bulk log extension to a cached no-op habit', async () => {
  const { useUIStore: store } = await vi.importActual<typeof import('@/stores/ui-store')>('@/stores/ui-store')
  store.setState({ activeCelebration: null, queuedCelebrations: [], dailyStreakMomentDate: '' })
  const { bulkLogHabits } = await import('@/lib/actions/habits')
  vi.mocked(bulkLogHabits).mockResolvedValue({ previousStreak: 4, currentStreak: 5, results: [
    { index: 0, status: 'Success', habitId: 'h-1', logId: null, error: null },
    { index: 1, status: 'Success', habitId: 'uncached', logId: 'confirmed-log', error: null },
  ] })
  const queryClient = createQueryClient()
  queryClient.setQueryData(habitKeys.list({}), [makeScheduleItem()])
  queryClient.setQueryData(profileKeys.detail(), { currentStreak: 4 })
  const { result, unmount } = renderHook(() => useBulkLogHabits(), { wrapper: createWrapper(queryClient) })
  try {
    await act(() => result.current.mutateAsync([{ habitId: 'h-1' }, { habitId: 'uncached' }]))
    expect(store.getState().activeCelebration).toBeNull()
    expect(store.getState().dailyStreakMomentDate).toBe('')
  } finally {
    unmount()
    queryClient.clear()
  }
})

describe('useBulkMoveHabitParent', () => {
  it('sends the selected set through one action and refreshes every habit view', async () => {
    const { bulkMoveHabitParent } = await import('@/lib/actions/habits')
    const request = { habitIds: ['one', 'two', 'three'], parentId: 'parent' }
    const response = { results: request.habitIds.map((habitId, index) => ({ index, habitId, status: 'Success' as const })) }
    vi.mocked(bulkMoveHabitParent).mockResolvedValue(response)
    const queryClient = createQueryClient()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    const { result } = renderHook(() => useBulkMoveHabitParent(), { wrapper: createWrapper(queryClient) })
    await act(() => result.current.mutateAsync(request))
    expect(bulkMoveHabitParent).toHaveBeenCalledExactlyOnceWith(request, 'account-a')
    expect(invalidate).toHaveBeenCalledWith({ queryKey: habitKeys.all })
    queryClient.clear()
  })
})


describe('API-owned bad parent slips', () => {
  it.each([
    { name: 'first child', childId: 'first', intent: 'log' as const, before: 0, after: 0 },
    { name: 'last child', childId: 'second', intent: 'log' as const, before: 0, after: 1 },
    { name: 'undo child', childId: 'first', intent: 'unlog' as const, before: 1, after: 0 },
  ])('refreshes parent reads after $name without logging the parent from the client', async (scenario) => {
    const { logHabit } = await import('@/lib/actions/habits')
    vi.mocked(logHabit).mockResolvedValue({ logId: 'child-log', isFirstCompletionToday: false, currentStreak: 0 })
    const client = createQueryClient()
    const date = '2025-01-15'
    const parentLog = { id: 'parent-slip', date, value: 1, createdAtUtc: '2025-01-15T12:00:00Z' }
    client.setQueryData(habitKeys.list({ dateFrom: date, dateTo: date }), [makeScheduleItem({
      id: 'parent', isBadHabit: true, isLoggedInRange: scenario.before > 0,
      children: ['first', 'second'].map((id) => {
        const slipped = scenario.intent === 'unlog' || (scenario.name === 'last child' && id === 'first')
        return makeScheduleChild({ id, isBadHabit: true, isLoggedInRange: slipped,
          instances: [{ date, status: slipped ? 'Completed' : 'Pending', logId: slipped ? `slip:${id}` : null }],
        })
      }),
    })])
    const readParentLogs = vi.fn(() => Promise.resolve(scenario.after ? [parentLog] : []))
    const observer = new QueryObserver(client, {
      queryKey: habitKeys.logs('parent'), queryFn: readParentLogs,
      initialData: scenario.before ? [parentLog] : [], staleTime: Infinity,
    })
    const unsubscribe = observer.subscribe(() => {})
    const parentKeys = [habitKeys.detail('parent'), habitKeys.fullDetail('parent'), habitKeys.metrics('parent'), profileKeys.detail(), gamificationKeys.profile()]
    for (const key of parentKeys) client.setQueryData(key, {})
    const { result, unmount } = renderHook(() => useLogHabit(), { wrapper: createWrapper(client) })
    try {
      await act(() => result.current.mutateAsync({ habitId: scenario.childId, date, intent: scenario.intent }))
      await waitFor(() => {
        expect(readParentLogs).toHaveBeenCalledTimes(1)
        expect(client.getQueryData(habitKeys.logs('parent'))).toEqual(scenario.after ? [parentLog] : [])
      })
      for (const key of parentKeys) expect(client.getQueryState(key)?.isInvalidated).toBe(true)
      expect(vi.mocked(logHabit).mock.calls.at(-1)?.[0]).toBe(scenario.childId)
      expect(vi.mocked(logHabit).mock.calls.some(([id]) => id === 'parent')).toBe(false)
    } finally {
      unmount()
      unsubscribe()
      client.clear()
    }
  })

  it('invalidates parent detail and log reads after a bulk child log', async () => {
    const { bulkLogHabits } = await import('@/lib/actions/habits')
    vi.mocked(bulkLogHabits).mockResolvedValue({ results: [{ index: 0, status: 'Success', habitId: 'child', logId: 'child-log', error: null }] })
    const client = createQueryClient()
    const parentKeys = [habitKeys.detail('parent'), habitKeys.logs('parent'), habitKeys.metrics('parent')]
    for (const key of parentKeys) client.setQueryData(key, {})
    const { result, unmount } = renderHook(() => useBulkLogHabits(), { wrapper: createWrapper(client) })
    try {
      await act(() => result.current.mutateAsync([{ habitId: 'child', date: '2025-01-15' }]))
      for (const key of parentKeys) expect(client.getQueryState(key)?.isInvalidated).toBe(true)
    } finally {
      unmount()
      client.clear()
    }
  })
})


describe('habit optimism after account replacement', () => {
  it.each([
    { name: 'update', useWrite: useUpdateHabit, input: { habitId: 'h-1', data: { title: 'Private A update', isBadHabit: false } } },
    { name: 'delete', useWrite: useDeleteHabit, input: 'h-1' },
    { name: 'reorder', useWrite: useReorderHabits, input: { positions: [{ habitId: 'h-1', position: 4 }] } },
    { name: 'checklist', useWrite: useUpdateChecklist, input: { habitId: 'h-1', items: [] } },
    { name: 'sub-habit', useWrite: useCreateSubHabit, input: { parentId: 'h-1', data: { title: 'Private A child' } } },
    { name: 'skip', useWrite: useSkipHabit, input: { habitId: 'h-1' } },
    { name: 'bulk delete', useWrite: useBulkDeleteHabits, input: ['h-1'] },
    { name: 'bulk log', useWrite: useBulkLogHabits, input: [{ habitId: 'h-1' }] },
    { name: 'bulk skip', useWrite: useBulkSkipHabits, input: [{ habitId: 'h-1' }] },
  ])('stops $name before touching the new account when cancellation resumes', async ({ useWrite, input }) => {
    const client = createQueryClient()
    let release!: () => void
    const cancelled = new Promise<void>(resolve => { release = resolve })
    const cancel = vi.spyOn(client, 'cancelQueries').mockReturnValue(cancelled)
    const { result, unmount } = renderHook(() => useWrite(), { wrapper: createWrapper(client) })
    const mutation = result.current as { mutateAsync: (input: unknown) => Promise<unknown> }
    let pending!: Promise<unknown>
    act(() => { pending = mutation.mutateAsync(input).catch(error => error) })
    await waitFor(() => expect(cancel).toHaveBeenCalled())
    useAuthStore.getState().setAuth({ userId: 'account-b', name: 'B', email: 'b@example.com' })
    client.clear()
    const replacement = [makeScheduleItem({ title: 'Private B habit' })]
    client.setQueryData(habitKeys.list({}), replacement)
    client.setQueryData(profileKeys.detail(), createMockProfile())
    const before = client.getQueryCache().getAll().map(query => [query.queryKey, query.state])
    let outcome: unknown
    await act(async () => { release(); outcome = await pending })
    expect(client.getQueryCache().getAll().map(query => [query.queryKey, query.state])).toEqual(before)
    expect(outcome).toEqual(new Error('Account changed'))
    unmount()
    client.clear()
  })
})


it('stops later bulk delete batches after account replacement while returning completed writes', async () => {
  const { deleteHabit } = await import('@/lib/actions/habits')
  const finishes: (() => void)[] = []
  vi.mocked(deleteHabit).mockReset()
  vi.mocked(deleteHabit).mockImplementation(() => finishes.length < 4
    ? new Promise<void>(resolve => { finishes.push(resolve) }) : Promise.resolve())
  const client = createQueryClient()
  const { result, unmount } = renderHook(() => useBulkDeleteHabits(), { wrapper: createWrapper(client) })
  const ids = Array.from({ length: 5 }, (_, index) => `habit-${index}`)
  let pending!: ReturnType<typeof result.current.mutateAsync>
  act(() => { pending = result.current.mutateAsync(ids) })
  await waitFor(() => expect(finishes).toHaveLength(4))
  useAuthStore.getState().setAuth({ userId: 'account-b', name: 'B', email: 'b@example.com' })
  let outcome!: Awaited<typeof pending>
  await act(async () => { for (const finish of finishes) finish(); outcome = await pending })
  expect(deleteHabit).toHaveBeenCalledTimes(4)
  expect(outcome.results.map(result => result.habitId)).toEqual(ids.slice(0, 4))
  unmount()
  client.clear()
})
