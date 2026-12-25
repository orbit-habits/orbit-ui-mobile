import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { buildHabitViewFilters, habitViewQueryOptions } from '@orbit/shared/utils'
import { habitKeys, invalidateAccountEvent, resetAccountQueries, rollbackDatedHabitLists } from '@orbit/shared/query'
import { settleHabitLogLists, writeOptimisticHabitLog } from '@orbit/shared/hooks'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { useHabits } from '@/hooks/use-habit-queries'
import { invalidateHabitMutationQueries } from '@/lib/habit-mutation-helpers'

const requests = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock('@/lib/api-client', () => ({ apiClient: (url: string) => requests.read(url) }))
vi.mock('@/lib/orbit-widget', () => ({ syncWidgetData: vi.fn() }))
vi.mock('@/stores/auth-store', () => ({ useAuthStore: () => true }))

const today = '2026-09-12'
let client: QueryClient
let tree: ReactTestRenderer | undefined
let current: ReturnType<typeof useHabits>

function Day({ date, enabled = true, accountToday = today }: { date: string; enabled?: boolean; accountToday?: string }) {
  const filters = buildHabitViewFilters({ dateStr: date, isTodayDate: date === accountToday,
    searchQuery: '', selectedFrequency: null, selectedTagIds: [], showGeneralOnToday: false })
  const query = useHabits(filters, { ...habitViewQueryOptions('today', accountToday), enabled })
  React.useEffect(() => { current = query })
  return React.createElement('output', null, query.data?.topLevelHabits.map(habit => habit.title).join(','))
}

function renderDay(date: string, enabled = true, accountToday = today) {
  const content = <QueryClientProvider client={client}><Day date={date} enabled={enabled} accountToday={accountToday} /></QueryClientProvider>
  void act(() => { if (tree) tree.update(content); else tree = create(content) })
}

async function advance(milliseconds = 1) {
  await act(async () => { await vi.advanceTimersByTimeAsync(milliseconds) })
}

beforeEach(() => {
  vi.useFakeTimers()
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  requests.read.mockReset()
  requests.read.mockImplementation(async (url: string) => {
    const date = new URL(url, 'https://fixture.invalid').searchParams.get('dateFrom')!
    await new Promise(resolve => setTimeout(resolve, 3_000))
    const items = Array.from({ length: 50 }, (_, index) => createMockHabitScheduleItem({
      id: `${date}-${index}`, title: `${date} habit ${index}`, scheduledDates: [date],
    }))
    return { items, page: 1, pageSize: 50, totalCount: 50, totalPages: 1 }
  })
})

afterEach(() => {
  void act(() => tree?.unmount())
  tree = undefined
  client.clear()
  vi.useRealTimers()
})

describe('Today day cache', () => {
  it.each(['2026-09-11', '2026-09-13'])('renders settled neighbour %s synchronously without requesting it again', async neighbour => {
    renderDay(today)
    expect(requests.read).toHaveBeenCalledTimes(1)
    await advance(3_010)
    expect(current.isSuccess).toBe(true)
    await advance(3_010)
    const readsBefore = requests.read.mock.calls.filter(([url]) => String(url).includes(`dateFrom=${neighbour}`)).length
    expect(readsBefore).toBe(1)
    renderDay(neighbour)
    expect(current.isSuccess).toBe(true)
    expect(tree?.root.findAllByType('output')[0]!.props.children).toContain(`${neighbour} habit 0`)
    expect(requests.read.mock.calls.filter(([url]) => String(url).includes(`dateFrom=${neighbour}`))).toHaveLength(readsBefore)
    renderDay(today)
    expect(tree?.root.findAllByType('output')[0]!.props.children).toContain(`${today} habit 0`)
  })

  it.each(['2026-09-11', '2026-09-13'])('reads the stale neighbour %s when it opens, not when Today changes', async neighbour => {
    const readsOf = (date: string) => requests.read.mock.calls.filter(([url]) => String(url).includes(`dateFrom=${date}`)).length
    renderDay(today)
    await advance(3_010)
    await advance(3_010)
    expect([readsOf('2026-09-11'), readsOf('2026-09-13')]).toEqual([1, 1])
    await act(() => client.invalidateQueries({ queryKey: habitKeys.lists(), refetchType: 'none' }))
    await advance(1_000)
    const [todayKey, items] = client.getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })
      .find(([, data]) => data?.[0]?.id === `${today}-0`)!
    void act(() => { client.setQueryData(todayKey, [{ ...items![0]!, title: 'Changed habit' }, ...items!.slice(1)]) })
    await advance(3_010)
    expect(tree?.root.findAllByType('output')[0]!.props.children).toContain('Changed habit')
    expect([readsOf('2026-09-11'), readsOf('2026-09-13')]).toEqual([1, 1])
    renderDay(neighbour)
    await advance(3_010)
    expect(readsOf(neighbour)).toBe(2)
  })

  it('warms every page for a 450-habit day before publishing the neighbour', async () => {
    requests.read.mockImplementation(async (url: string) => {
      const parameters = new URL(url, 'https://fixture.invalid').searchParams
      const date = parameters.get('dateFrom')!
      const page = Number(parameters.get('page') ?? 1)
      await new Promise(resolve => setTimeout(resolve, 3_000))
      const items = Array.from({ length: 50 }, (_, index) => createMockHabitScheduleItem({
        id: `${date}-${(page - 1) * 50 + index}`, title: `${date} habit ${(page - 1) * 50 + index}`,
        dueDate: date, scheduledDates: [date],
      }))
      return { items, page, pageSize: 50, totalCount: 450, totalPages: 9 }
    })
    renderDay(today)
    await advance(3_010)
    expect(current.data).toBeUndefined()
    await advance(3_010)
    expect(current.data?.topLevelHabits).toHaveLength(450)
    await advance(6_010)
    renderDay('2026-09-13')
    expect(current.data?.topLevelHabits).toHaveLength(450)
    expect(tree?.root.findAllByType('output')[0]!.props.children).toContain('2026-09-13 habit 449')
    expect(requests.read.mock.calls.filter(([url]) => String(url).includes('dateFrom=2026-09-13'))).toHaveLength(9)
  })

  it('fences pending neighbour pages across an account reset', async () => {
    renderDay(today)
    await advance(3_010)
    expect(requests.read).toHaveBeenCalledTimes(3)
    renderDay(today, false)
    await act(async () => { advanceAccountGeneration(); await resetAccountQueries(client, 'signed-out') })
    await advance(3_010)
    expect(current.data).toBeUndefined()
    expect(client.getQueriesData({ queryKey: habitKeys.lists() }).every(([, items]) => items === undefined)).toBe(true)
    expect(client.getQueriesData({ queryKey: habitKeys.all }).every(([, count]) => count === undefined)).toBe(true)
  })

  it.each(['write', 'account event'])('discards a pending neighbour snapshot after %s invalidation', async source => {
    let created = false
    requests.read.mockImplementation(async (url: string) => {
      const date = new URL(url, 'https://fixture.invalid').searchParams.get('dateFrom')!
      const items = created ? [createMockHabitScheduleItem({ id: 'created', title: 'Created habit', scheduledDates: [date] })] : []
      await new Promise(resolve => setTimeout(resolve, 3_000))
      return { items, page: 1, pageSize: 50, totalCount: items.length, totalPages: 1 }
    })
    renderDay(today)
    await advance(3_010)
    expect(requests.read).toHaveBeenCalledTimes(3)
    created = true
    await act(() => {
      if (source === 'write') invalidateHabitMutationQueries(client)
      else invalidateAccountEvent(client, { type: 'resync', payload: { v: 1, changes: [], origin: null } }, null)
    })
    await advance(3_010)
    expect(current.data?.topLevelHabits.map(habit => habit.id)).toEqual(['created'])
    await advance(3_010)
    renderDay('2026-09-13')
    expect(current.isSuccess).toBe(true)
    expect(current.isFetching).toBe(false)
    expect(tree?.root.findAllByType('output')[0]!.props.children).toBe('Created habit')
    expect(requests.read.mock.calls.filter(([url]) => String(url).includes('dateFrom=2026-09-13'))).toHaveLength(2)
  })

  it('never replaces the newest day with a late result', async () => {
    renderDay(today)
    await advance(3_010)
    renderDay('2026-09-01')
    await advance(1_000)
    renderDay('2026-09-02')
    expect(current.data).toBeUndefined()
    await advance(2_010)
    expect(current.data).toBeUndefined()
    expect(tree?.root.findAllByType('output')[0]!.props.children).toBeUndefined()
    await advance(1_000)
    expect(tree?.root.findAllByType('output')[0]!.props.children).toContain('2026-09-02 habit 0')
    expect(tree?.root.findAllByType('output')[0]!.props.children).not.toContain('2026-09-01 habit 0')
  })

  it('does not prefetch before the selected day settles or when disabled', async () => {
    renderDay(today, false)
    await advance(4_000)
    expect(requests.read).not.toHaveBeenCalled()
    renderDay(today)
    await advance(2_000)
    expect(requests.read).toHaveBeenCalledTimes(1)
  })

  it('keeps a visible loading state when the day changes while the first day is still pending', async () => {
    renderDay(today)
    expect(current.showLoading).toBe(true)
    await advance(300)
    renderDay('2026-09-01')
    expect(current.showLoading).toBe(true)
    expect(current.data).toBeUndefined()
    await advance(3_010)
    expect(current.showLoading).toBe(false)
  })

  it('shows loading on the first frame of the first day and only after 300 ms on a new day after it settled', async () => {
    renderDay(today)
    expect(current.showLoading).toBe(true)
    await advance(3_010)
    expect(current.showLoading).toBe(false)
    renderDay('2026-09-01')
    expect(current.showLoading).toBe(false)
    expect(current.data).toBeUndefined()
    await advance(300)
    expect(current.showLoading).toBe(true)
    await advance(3_010)
    expect(current.showLoading).toBe(false)
  })

  it('keeps a failed prefetch retryable when that day is selected', async () => {
    const read = requests.read.getMockImplementation()!
    requests.read.mockImplementation((url: string) => url.includes('dateFrom=2026-09-13')
      ? Promise.reject(new Error('unavailable neighbour')) : read(url))
    renderDay(today)
    await advance(3_010)
    await advance(1)
    requests.read.mockImplementation(read)
    renderDay('2026-09-13')
    await advance(3_010)
    expect(tree?.root.findAllByType('output')[0]!.props.children).toContain('2026-09-13 habit 0')
  })
})

describe('the first open of a day', () => {
  const tomorrow = '2026-09-13'
  const readsOfTomorrow = () => requests.read.mock.calls.map(([url]) => new URL(String(url), 'https://fixture.invalid').searchParams)
    .filter(query => query.get('dateFrom') === tomorrow).map(query => query.get('includeOverdue') === 'true')
  const shownIds = () => current.data?.topLevelHabits.map(habit => habit.id)

  function answer(itemsOf: (date: string, includeOverdue: boolean) => ReturnType<typeof createMockHabitScheduleItem>[]) {
    requests.read.mockImplementation(async (url: string) => {
      const query = new URL(url, 'https://fixture.invalid').searchParams
      const items = itemsOf(query.get('dateFrom')!, query.get('includeOverdue') === 'true')
      await new Promise(resolve => setTimeout(resolve, 3_000))
      return { items, page: 1, pageSize: 50, totalCount: items.length, totalPages: 1 }
    })
  }
  const planned = (date: string) => createMockHabitScheduleItem({ id: 'planned', title: 'Planned', dueDate: date, scheduledDates: [date] })
  const overdue = createMockHabitScheduleItem({ id: 'late', title: 'Late', isOverdue: true })

  async function settleTheDayBefore() {
    renderDay(today)
    await advance(3_010)
    await advance(3_010)
    expect(readsOfTomorrow()).toEqual([false])
  }

  it('shows the day that was loaded ahead on the first frame, then the list with the overdue habits', async () => {
    answer((date, includeOverdue) => includeOverdue ? [planned(date), overdue] : [planned(date)])
    await settleTheDayBefore()
    renderDay(tomorrow, true, tomorrow)
    expect(tree?.root.findAllByType('output')[0]!.props.children).toBe('Planned')
    expect(current).toMatchObject({ isSavedDay: true, isLoading: false, showLoading: false, isPending: false, isFetching: true })
    expect(current.dataUpdatedAt).toBeGreaterThan(0)
    await advance(3_010)
    expect(shownIds()).toEqual(expect.arrayContaining(['planned', 'late']))
    expect(current).toMatchObject({ isSavedDay: false, isSuccess: true })
    expect(readsOfTomorrow()).toEqual([false, true])
  })

  it('waits for the list when the saved day is empty, because an overdue habit can still come', async () => {
    answer((_date, includeOverdue) => includeOverdue ? [overdue] : [])
    await settleTheDayBefore()
    renderDay(tomorrow, true, tomorrow)
    expect(current).toMatchObject({ isSavedDay: false, isLoading: true })
    expect(current.data).toBeUndefined()
    await advance(3_010)
    expect(shownIds()).toEqual(['late'])
  })

  it('never shows the saved day of another date', async () => {
    await settleTheDayBefore()
    renderDay('2026-09-14', true, '2026-09-14')
    expect(current).toMatchObject({ isSavedDay: false, isLoading: true })
    expect(current.data).toBeUndefined()
  })

  it('keeps the saved day when the first read of the day fails', async () => {
    answer(date => [planned(date)])
    await settleTheDayBefore()
    requests.read.mockRejectedValue(new Error('no connection'))
    renderDay(tomorrow, true, tomorrow)
    await advance(10)
    expect(shownIds()).toEqual(['planned'])
    expect(current).toMatchObject({ isSavedDay: true, isError: true, isLoading: false, isPending: false })
  })

  it('shows a log on the saved day, takes a refused one back, and reads the list again after it', async () => {
    answer((date, includeOverdue) => includeOverdue ? [planned(date), overdue] : [planned(date)])
    await settleTheDayBefore()
    renderDay(tomorrow, true, tomorrow)
    const log = { habitId: 'planned', date: tomorrow, intent: 'log' as const }
    const isDone = () => current.data?.habitsById.get('planned')?.isLoggedInRange
    let write!: ReturnType<typeof writeOptimisticHabitLog>
    void act(() => { write = writeOptimisticHabitLog(client, log) })
    await advance()
    expect(isDone()).toBe(true)
    void act(() => { rollbackDatedHabitLists(client, write, log) })
    await advance()
    expect(isDone()).toBe(false)
    void act(() => { settleHabitLogLists(client, 'planned', write.previousLists) })
    await advance()
    expect(shownIds()).toEqual(['planned'])
    await advance(3_010)
    expect(shownIds()).toEqual(expect.arrayContaining(['planned', 'late']))
    expect(readsOfTomorrow()).toEqual([false, true, true])
  })
})
