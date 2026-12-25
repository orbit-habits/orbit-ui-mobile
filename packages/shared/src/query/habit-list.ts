import { CancelledError, replaceEqualDeep, skipToken, type QueryClient, type FetchQueryOptions } from '@tanstack/query-core'
import type { HabitsFilter, HabitScheduleChild, HabitScheduleItem, PaginatedResponse } from '../types/habit'
import { formatAPIDate, parseAPIDate } from '../utils/dates'
import { habitListQueryFilters, shouldFetchAllHabitPages } from '../utils/habit-list-pagination-core'
import { loadHabitListSchedule } from '../utils/habit-list-schedule'
import { fetchAllPaginatedItems } from '../utils/pagination'
import { countHabitListWrites, deduplicateHabitList, refetchHabitLists } from './habit-cache'
import { habitKeys } from './keys'
import { QUERY_STALE_TIMES } from './options'

export interface HabitListOptions {
  completeDay?: boolean
  scheduleDate?: string
  enabled?: boolean
  prefetchAroundToday?: string
}

interface HabitListAdapters {
  readPage: (filters: HabitsFilter) => Promise<PaginatedResponse<HabitScheduleItem>>
  getAccountGeneration: () => number
}

/**
 * TanStack Query shares array entries by index, so a removed or moved habit gives each later habit a new object.
 * This shares each level by id. An observer also passes its selected data here, which the normalizer shares itself.
 * https://tanstack.com/query/v5/docs/framework/react/reference/useQuery
 */
function shareById<T extends HabitScheduleItem | HabitScheduleChild>(previous: T[], next: T[]): T[] {
  const previousById = new Map(previous.map((node) => [node.id, node]))
  const shared = next.map((node) => {
    const before = previousById.get(node.id)
    if (!before) return node
    const { children: beforeChildren, ...beforeFields } = before
    const { children: nextChildren, ...nextFields } = node
    const fields = replaceEqualDeep<object>(beforeFields, nextFields)
    const children = shareById(beforeChildren, nextChildren)
    return fields === beforeFields && children === beforeChildren ? before : { ...fields, children } as T
  })
  const unchanged = shared.length === previous.length && shared.every((node, index) => node === previous[index])
  return unchanged ? previous : shared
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
      /** https://github.com/thomasluizon/orbit-tickets/issues/1985: a new read consumes the prior invalidation so another write can invalidate it. */
      query.setState({ isInvalidated: false })
      const unsubscribe = queryClient.getQueryCache().subscribe(event => {
        if (event.type !== 'updated' || event.action.type !== 'invalidate' || event.query !== query) return
        unsubscribe()
        /** https://github.com/thomasluizon/orbit-tickets/issues/1985: invalidation must also fence inactive, empty prefetches. */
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
        const requestFilters = filters.dateFrom || filters.pageSize ? filters : { ...filters, pageSize: 200 }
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
        return await loadHabitListSchedule(readList(), scheduleDate, readPage)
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

const NO_SAVED_DAY_KEY = [...habitKeys.all, 'no-saved-day'] as const

/**
 * Reads Today from the list that `adjacentHabitDayFilters` loaded while Today was still the next day. That list has no overdue
 * habits, so it has a key of its own, and Today has no list yet on the first open of a day. Every other list gets an empty key.
 * A screen shows only a saved day with rows, and makes no count, no question and no "all done" of it: an overdue habit can still come.
 */
export function savedHabitDayQueryOptions(filters: HabitsFilter, { completeDay = false, prefetchAroundToday }: HabitListOptions) {
  const isToday = prefetchAroundToday !== undefined && filters.dateFrom === prefetchAroundToday && filters.dateTo === prefetchAroundToday
  return {
    queryKey: isToday ? habitKeys.list(habitListQueryFilters({ ...filters, includeOverdue: false }, completeDay)) : NO_SAVED_DAY_KEY,
    queryFn: skipToken,
    structuralSharing: false,
  } as const
}
