import type { QueryClient } from '@tanstack/query-core'
import { addMonths, endOfMonth, startOfMonth } from 'date-fns'
import { getCachedCalendarDayMap } from '../query/habit-cache'
import { habitKeys } from '../query/keys'
import { QUERY_STALE_TIMES } from '../query/options'
import { pickQueryFields } from '../query/pick-query-fields'
import type { CalendarDayEntry } from '../types/calendar'
import type { CalendarMonthResponse } from '../types/habit'
import { formatAPIDate, parseAPIDate } from '../utils/dates'
import { calendarDayMapOf } from '../utils/habits'

function monthBounds(date: Date) {
  return { from: formatAPIDate(startOfMonth(date)), to: formatAPIDate(endOfMonth(date)) }
}

type Bounds = ReturnType<typeof monthBounds>

export function calendarRangeDayMap(first: CalendarMonthResponse, last: CalendarMonthResponse | undefined, range: Bounds, today: string): Map<string, CalendarDayEntry[]> {
  const days = new Map<string, CalendarDayEntry[]>()
  function includeMonth(answer: CalendarMonthResponse, day: string) {
    const month = calendarDayMapOf(answer, monthBounds(parseAPIDate(day)), today)
    for (const [date, entries] of month) {
      if (date >= range.from && date <= range.to) days.set(date, entries)
    }
  }
  includeMonth(first, range.from)
  if (last) includeMonth(last, range.to)
  return days
}

export function createCalendarDataHooks<TQuery extends {
  data: CalendarMonthResponse | undefined
  error: Error | null
  isLoading: boolean
  isFetching: boolean
  isSuccess: boolean
  refetch: () => Promise<unknown>
}>({
  useEffect,
  useMemo,
  useQueryClient,
  useQuery,
  fetchCalendarMonth,
}: {
  useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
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
  function monthOptions({ from, to }: Bounds) {
    return {
      queryKey: habitKeys.calendar(from, to),
      queryFn: () => fetchCalendarMonth(from, to),
      staleTime: QUERY_STALE_TIMES.habits,
    }
  }

  function monthError(month?: TQuery) {
    return month?.data ? null : month?.error?.message ?? null
  }

  function useCalendarData(currentMonth: Date, todayKey?: string, enabled = true) {
    'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
    const { from, to } = monthBounds(currentMonth)
    const queryClient = useQueryClient()
    const query = useQuery({ ...monthOptions({ from, to }), enabled })
    const today = todayKey ?? formatAPIDate(new Date())
    const dayMap = useMemo<Map<string, CalendarDayEntry[]>>(
      () => query.data ? calendarDayMapOf(query.data, { from, to }, today) : new Map<string, CalendarDayEntry[]>(),
      [query.data, from, to, today],
    )
    const loadingDayMap = useMemo(
      () => query.isLoading ? getCachedCalendarDayMap(queryClient, from, to) : undefined,
      [query.isLoading, queryClient, from, to],
    )

    const ready = enabled && query.isSuccess
    useEffect(() => {
      if (!ready) return
      const current = parseAPIDate(from)
      const prefetch = () => {
        for (const offset of [-1, 1]) {
          void queryClient.prefetchQuery(monthOptions(monthBounds(addMonths(current, offset))))
        }
      }
      const cache = queryClient.getQueryCache()
      const month = cache.find({ queryKey: habitKeys.calendar(from, to) })
      if (!month) return
      if (month.state.fetchStatus === 'idle') return prefetch()
      const unsubscribe = cache.subscribe(event => {
        if (event.query !== month || month.state.fetchStatus !== 'idle') return
        unsubscribe()
        if (month.state.status === 'success') prefetch()
      })
      return unsubscribe
    }, [queryClient, ready, from, to])

    return pickQueryFields(query, ['isFetching', 'isLoading'], {
      dayMap, loadingDayMap,
      error: monthError(query),
      refresh: () => query.refetch(),
    })
  }

  function useCalendarRange(rangeStart: Date, rangeEnd: Date, enabled = true, todayKey?: string) {
    'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
    const from = formatAPIDate(rangeStart)
    const to = formatAPIDate(rangeEnd)
    const today = todayKey ?? formatAPIDate(new Date())
    const start = monthBounds(rangeStart)
    const end = monthBounds(rangeEnd)
    const crosses = start.from !== end.from
    const first = useQuery({ ...monthOptions(start), enabled })
    const second = useQuery({ ...monthOptions(end), enabled: enabled && crosses })
    const last = crosses ? second : undefined
    const dayMap = useMemo<Map<string, CalendarDayEntry[]>>(() => {
      if (!enabled || !first.data || (crosses && !last?.data)) return new Map()
      return calendarRangeDayMap(first.data, last?.data, { from, to }, today)
    }, [enabled, first.data, crosses, last?.data, from, to, today])

    return {
      dayMap,
      isLoading: enabled && (first.isLoading || Boolean(last?.isLoading)),
      isFetching: enabled && (first.isFetching || Boolean(last?.isFetching)),
      error: enabled ? monthError(first) ?? monthError(last) : null,
      refresh: () => Promise.all(last ? [first.refetch(), last.refetch()] : [first.refetch()]),
    }
  }

  return { useCalendarData, useCalendarRange }
}
