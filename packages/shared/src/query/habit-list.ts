import { CancelledError, replaceEqualDeep, type QueryClient, type FetchQueryOptions } from '@tanstack/query-core'
import type { HabitsFilter, HabitScheduleChild, HabitScheduleItem, PaginatedResponse } from '../types/habit'
import { formatAPIDate, parseAPIDate } from '../utils/dates'
import { HABIT_LIST_PAGE_SIZE, habitListQueryFilters, shouldFetchAllHabitPages } from '../utils/habit-list-pagination-core'
import { loadHabitListSchedule } from '../utils/habit-list-schedule'
import { nextTask } from '../utils/next-task'
import { fetchAllPaginatedItems } from '../utils/pagination'
import { countHabitListWrites, deduplicateHabitList, refetchHabitLists } from './habit-cache'
import { habitKeys } from './keys'
import { QUERY_STALE_TIMES } from './options'

export interface HabitListOptions {
  completeDay?: boolean
  scheduleDate?: string
  enabled?: boolean
  prefetchAroundToday?: string
  initialDataUpdatedAt?: number
}

interface HabitListAdapters {
  readPage: (filters: HabitsFilter) => Promise<PaginatedResponse<HabitScheduleItem>>
  getAccountGeneration: () => number
}

function hasSameData(first: unknown, second: unknown): boolean {
  if (Object.is(first, second)) return true
  if (typeof first !== 'object' || typeof second !== 'object' || first === null || second === null) return false
  if (Array.isArray(first) !== Array.isArray(second)) return false
  const left = first as Record<string, unknown>
  const right = second as Record<string, unknown>
  const keys = Object.keys(left)
  return keys.length === Object.keys(right).length && keys.every((key) => key in right && hasSameData(left[key], right[key]))
}

/**
 * TanStack Query shares array entries by index, so a removed or moved habit gives each later habit a new object.
 * This shares each level by id. An observer also passes its selected data here, which the normalizer shares itself.
 * https://tanstack.com/query/v5/docs/framework/react/reference/useQuery
 */
function shareById<T extends HabitScheduleItem | HabitScheduleChild>(previous: T[], next: T[]): T[] {
  if (previous === next) return previous
  const shared = next.map(createShare(previous))
  const unchanged = shared.length === previous.length && shared.every((node, index) => node === previous[index])
  return unchanged ? previous : shared
}

function createShare<T extends HabitScheduleItem | HabitScheduleChild>(previous: T[]): (node: T, index: number) => T {
  let previousById: Map<string, T> | undefined
  return (node, index) => {
    if (previous[index]?.id !== node.id) previousById ??= new Map(previous.map((entry) => [entry.id, entry]))
    const before = previous[index]?.id === node.id ? previous[index] : previousById?.get(node.id)
    if (!before) return node
    if (hasSameData(before, node)) return before
    const { children: beforeChildren, ...beforeFields } = before
    const { children: nextChildren, ...nextFields } = node
    const fields = replaceEqualDeep<object>(beforeFields, nextFields)
    const children = shareById(beforeChildren, nextChildren)
    return fields === beforeFields && children === beforeChildren ? before : { ...fields, children } as T
  }
}

const HABITS_IN_ONE_TASK = 100

/**
 * WHY: one comparison of a long list holds the next press, so a long answer meets the list on the screen in short tasks.
 * The query then finds each equal habit already shared. https://web.dev/articles/optimize-long-tasks
 */
async function shareInShortTasks(previous: unknown, next: HabitScheduleItem[], assertCurrent: () => void): Promise<HabitScheduleItem[]> {
  if (!Array.isArray(previous) || next.length <= HABITS_IN_ONE_TASK) return next
  const share = createShare(previous as HabitScheduleItem[])
  const shared: HabitScheduleItem[] = []
  while (shared.length < next.length) {
    await nextTask()
    assertCurrent()
    for (const node of next.slice(shared.length, shared.length + HABITS_IN_ONE_TASK)) shared.push(share(node, shared.length))
  }
  return shared
}

export function habitListQueryOptions(
  filters: HabitsFilter,
  { completeDay = false, scheduleDate }: HabitListOptions,
  queryClient: QueryClient,
  adapters: HabitListAdapters,
): FetchQueryOptions<HabitScheduleItem[]> {
  const queryKey = habitKeys.list(habitListQueryFilters(filters, completeDay, scheduleDate))
  return {
    queryKey,
    staleTime: QUERY_STALE_TIMES.habits,
    structuralSharing: (previous, next) => Array.isArray(previous) && Array.isArray(next)
      ? shareById(previous as HabitScheduleItem[], next as HabitScheduleItem[])
      : next,
    queryFn: async ({ signal }): Promise<HabitScheduleItem[]> => {
      const generation = adapters.getAccountGeneration()
      const query = queryClient.getQueryCache().find({ queryKey, exact: true })!
      /** https://tkdodo.eu/blog/concurrent-optimistic-updates-in-react-query: a read that starts beside a habit write answers without it, so the last write to end makes the read. */
      if (query.state.data !== undefined && countHabitListWrites(queryClient) > 0) {
        void refetchHabitLists(queryClient)
        /** WHY: a silent cancel keeps `fetching` until another read replaces it, and a day with no screen gets none. https://tanstack.com/query/v5/docs/reference/QueryClient#queryclientcancelqueries */
        if (query.getObserversCount() === 0) void queryClient.cancelQueries({ queryKey, exact: true })
        throw new CancelledError({ silent: true })
      }
      /** https://github.com/orbit-habits/orbit-tickets/issues/1985: a new read consumes the prior invalidation so another write can invalidate it. */
      query.setState({ isInvalidated: false })
      const unsubscribe = queryClient.getQueryCache().subscribe(event => {
        if (event.type !== 'updated' || event.action.type !== 'invalidate' || event.query !== query) return
        unsubscribe()
        /** https://github.com/orbit-habits/orbit-tickets/issues/1985: invalidation must also fence inactive, empty prefetches. */
        void queryClient.cancelQueries({ queryKey, exact: true })
        event.query.invalidate()
      })
      signal.addEventListener('abort', unsubscribe, { once: true })
      const assertCurrent = () => {
        if (signal.aborted || adapters.getAccountGeneration() !== generation) throw new CancelledError({ silent: true })
      }
      const readPage = async (pageFilters: HabitsFilter) => {
        const page = await adapters.readPage(pageFilters)
        assertCurrent()
        return page
      }
      const readList = async () => {
        const requestFilters = filters.pageSize ? filters : { ...filters, pageSize: HABIT_LIST_PAGE_SIZE }
        const firstPage = await readPage(requestFilters)
        const items = shouldFetchAllHabitPages(requestFilters, completeDay, firstPage.totalPages)
          ? deduplicateHabitList(await fetchAllPaginatedItems<HabitScheduleItem, PaginatedResponse<HabitScheduleItem>>(
            page => page === 1 ? Promise.resolve(firstPage) : readPage({ ...requestFilters, page }),
          ))
          : firstPage.items
        assertCurrent()
        queryClient.setQueryData(habitKeys.listTotalCount(filters), firstPage.totalCount)
        return items
      }
      try {
        const list = await loadHabitListSchedule(readList(), scheduleDate, readPage)
        return await shareInShortTasks(query.state.data, list, assertCurrent)
      } finally {
        unsubscribe()
        signal.removeEventListener('abort', unsubscribe)
      }
    },
  }
}

export function adjacentHabitDayFilters(filters: HabitsFilter, today: string): HabitsFilter[] {
  if (!filters.dateFrom || filters.dateFrom !== filters.dateTo || filters.isGeneral) return []
  return [-1, 1].map(offset => {
    const day = parseAPIDate(filters.dateFrom!)
    day.setDate(day.getDate() + offset)
    const date = formatAPIDate(day)
    return { ...filters, dateFrom: date, dateTo: date, includeOverdue: date === today }
  })
}
