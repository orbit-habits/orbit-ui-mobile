import type { QueryClient } from '@tanstack/query-core'
import { endOfMonth, startOfMonth } from 'date-fns'
import { getCachedCalendarDayMap } from '../query/habit-cache'
import { habitKeys } from '../query/keys'
import { QUERY_STALE_TIMES } from '../query/options'
import { pickQueryFields } from '../query/pick-query-fields'
import type { CalendarDayEntry } from '../types/calendar'
import type { CalendarMonthResponse } from '../types/habit'
import { formatAPIDate } from '../utils/dates'
import { calendarDayMapOf } from '../utils/habits'

export function createCalendarDataHooks<TQuery extends {
  data: CalendarMonthResponse | undefined
  error: Error | null
  isLoading: boolean
  isFetching: boolean
  refetch: () => Promise<unknown>
}>({
  useMemo,
  useQueryClient,
  useQuery,
  fetchCalendarMonth,
}: {
  useMemo: <Value>(calculate: () => Value, dependencies: readonly unknown[]) => Value
  useQueryClient: () => QueryClient
  useQuery: (options: {
    queryKey: ReturnType<typeof habitKeys.calendar>
    queryFn: () => Promise<CalendarMonthResponse>
    staleTime: number
    enabled: boolean
  }) => TQuery
  fetchCalendarMonth: (rangeStart: string, rangeEnd: string) => Promise<CalendarMonthResponse>
}) {
  function useCalendarRangeQuery(rangeStart: string, rangeEnd: string, enabled = true, todayKey?: string) {
    'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
    const query = useQuery({
      queryKey: habitKeys.calendar(rangeStart, rangeEnd),
      queryFn: () => fetchCalendarMonth(rangeStart, rangeEnd),
      staleTime: QUERY_STALE_TIMES.habits,
      enabled,
    })

    const today = todayKey ?? formatAPIDate(new Date())
    const dayMap = useMemo<Map<string, CalendarDayEntry[]>>(() => {
      if (!query.data) return new Map()
      return calendarDayMapOf(query.data, { from: rangeStart, to: rangeEnd }, today)
    }, [query.data, rangeStart, rangeEnd, today])

    return pickQueryFields(query, ['isLoading', 'isFetching'], {
      dayMap,
      error: query.data ? null : query.error?.message ?? null,
      refresh: () => query.refetch(),
    })
  }

  function useCalendarData(currentMonth: Date, todayKey?: string) {
    'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
    const monthStart = formatAPIDate(startOfMonth(currentMonth))
    const monthEnd = formatAPIDate(endOfMonth(currentMonth))
    const queryClient = useQueryClient()
    const query = useCalendarRangeQuery(monthStart, monthEnd, true, todayKey)
    const loadingDayMap = useMemo(
      () => query.isLoading ? getCachedCalendarDayMap(queryClient, monthStart, monthEnd) : undefined,
      [query.isLoading, queryClient, monthStart, monthEnd],
    )
    return pickQueryFields(query, ['dayMap', 'error', 'isFetching', 'isLoading', 'refresh'], { loadingDayMap })
  }

  function useCalendarRange(rangeStart: Date, rangeEnd: Date, enabled = true, todayKey?: string) {
    return useCalendarRangeQuery(
      formatAPIDate(rangeStart),
      formatAPIDate(rangeEnd),
      enabled,
      todayKey,
    )
  }

  return { useCalendarData, useCalendarRange }
}
