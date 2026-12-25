'use client'

import { fetchWithThrottle } from '@/lib/throttle-fetch'
import { useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  startOfMonth,
  endOfMonth,
} from 'date-fns'
import { habitKeys, pickQueryFields, QUERY_STALE_TIMES, getCachedCalendarDayMap } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import {
  ApiClientError,
  buildCalendarDayMap,
  formatAPIDate,
  parseAPIDate,
} from '@orbit/shared/utils'
import { calendarMonthResponseSchema, type CalendarMonthResponse } from '@orbit/shared/types/habit'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'

async function fetchCalendarMonth(
  monthStart: string,
  monthEnd: string,
): Promise<CalendarMonthResponse> {
  const url = `${API.habits.calendarMonth}?dateFrom=${monthStart}&dateTo=${monthEnd}`
  const res = await fetchWithThrottle(url)
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    throw new ApiClientError(res.status, body?.error ?? `Failed with status ${res.status}`)
  }
  return calendarMonthResponseSchema.parse(await res.json())
}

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
    return buildCalendarDayMap(query.data, { from: rangeStart, to: rangeEnd }, parseAPIDate(today))
  }, [query.data, rangeStart, rangeEnd, today])

  return pickQueryFields(query, ['isLoading', 'isFetching'], {
    dayMap,
    error: query.data ? null : query.error?.message ?? null,
    refresh: () => query.refetch(),
  })
}

export function useCalendarData(currentMonth: Date, todayKey?: string) {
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

/** Calendar entries for an arbitrary contiguous date range, powering the
 *  web-only week and custom-range time-grid views. Disabled in month view. */
export function useCalendarRange(rangeStart: Date, rangeEnd: Date, enabled = true, todayKey?: string) {
  return useCalendarRangeQuery(
    formatAPIDate(rangeStart),
    formatAPIDate(rangeEnd),
    enabled,
    todayKey,
  )
}
