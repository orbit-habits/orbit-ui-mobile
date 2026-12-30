'use client'

import { useState, useCallback, useEffect, type Dispatch, type SetStateAction } from 'react'
import { addDays, isMatch, isValid } from 'date-fns'
import { useRouter, useSearchParams } from 'next/navigation'
import { formatAPIDate, parseAPIDate, MAX_RANGE_DAYS } from '@orbit/shared/utils'
import { useAccountBoundRouteRequest, useAccountScopedState, useAccountGeneration } from '@/hooks/use-session-reset'

import { useToday } from '@/app/(app)/today-provider'
import { getAccountGeneration } from '@/lib/session-epoch'

import type { CalendarView } from '@orbit/shared/utils/calendar-navigation'
export type { CalendarView } from '@orbit/shared/utils/calendar-navigation'

interface CalendarDates {
  selectedDay: string
  weekAnchor: Date | null
  agendaOffset: number
  rangeOffset: number
}

function readDate(value: string | null): string | null {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) && isMatch(value, 'yyyy-MM-dd') ? value : null
}

function readOffset(value: string | null, today: string, daysPerPage: number, maximum = Infinity): number {
  if (!value || !/^-?\d+$/.test(value)) return 0
  const offset = Number(value)
  const date = addDays(parseAPIDate(today), offset * daysPerPage)
  return Number.isSafeInteger(offset) && offset <= maximum && isValid(date) && date.getFullYear() > 0 && date.getFullYear() < 10000 ? offset : 0
}

function readView(value: string | null): CalendarView {
  return value === 'week' || value === 'range' || value === 'agenda' ? value : 'month'
}

function readDates(search: string, acceptDates: boolean, today: string): CalendarDates {
  const params = new URLSearchParams(acceptDates ? search : '')
  const week = readDate(params.get('week'))
  return {
    selectedDay: readDate(params.get('date')) ?? today,
    weekAnchor: week ? parseAPIDate(week) : null,
    agendaOffset: readOffset(params.get('agenda'), today, 7),
    rangeOffset: readOffset(params.get('range'), today, MAX_RANGE_DAYS, 0),
  }
}

function calendarHref(search: string, view: CalendarView, dates: CalendarDates): string {
  const params = new URLSearchParams(search)
  params.set('view', view)
  params.set('date', dates.selectedDay)
  if (dates.weekAnchor) params.set('week', formatAPIDate(dates.weekAnchor))
  else params.delete('week')
  for (const [key, offset] of [['agenda', dates.agendaOffset], ['range', dates.rangeOffset]] as const) {
    if (offset) params.set(key, String(offset))
    else params.delete(key)
  }
  return `/calendar?${params}`
}

function calendarImportReturnHref(search: string): string {
  const params = new URLSearchParams(search)
  params.delete('mode')
  params.delete('import')
  params.delete('event')
  return params.size ? `/calendar?${params}` : '/calendar'
}

export function useCalendarNavigation() {
  const router = useRouter()
  const today = useToday()
  const accountGeneration = useAccountGeneration()
  const search = useSearchParams().toString()
  const params = new URLSearchParams(search)
  const dateParams = new URLSearchParams()
  for (const key of ['date', 'week', 'agenda', 'range']) {
    const value = params.get(key)
    if (value !== null) dateParams.set(key, value)
  }
  const dateRequest = dateParams.toString()
  const acceptDates = useAccountBoundRouteRequest(dateRequest)
  const [dates, setDates] = useAccountScopedState(() => readDates(search, acceptDates, today))
  const [view, setLocalView] = useState(() => readView(params.get('view')))
  const [observedRoute, setObservedRoute] = useState({ search, acceptDates, today })
  if (observedRoute.search !== search || observedRoute.acceptDates !== acceptDates || observedRoute.today !== today) {
    setObservedRoute({ search, acceptDates, today })
    setDates(readDates(search, acceptDates, today))
    setLocalView(readView(params.get('view')))
  }

  const importReturnHref = calendarImportReturnHref(dateRequest ? calendarHref(search, view, dates).split('?')[1]! : search)
  useEffect(() => {
    if (dateRequest && !acceptDates) router.replace(importReturnHref, { scroll: false })
  }, [acceptDates, dateRequest, importReturnHref, router])

  const setView = useCallback<Dispatch<SetStateAction<CalendarView>>>((next) => {
    if (getAccountGeneration() !== accountGeneration) return
    const nextView = typeof next === 'function' ? next(view) : next
    setLocalView(nextView)
    window.history.replaceState(null, '', calendarHref(search, nextView, dates))
  }, [accountGeneration, dates, search, view])

  function dateSetter<Key extends keyof CalendarDates>(key: Key): Dispatch<SetStateAction<CalendarDates[Key]>> {
    return (next) => {
      if (getAccountGeneration() !== accountGeneration) return
      const value = typeof next === 'function' ? next(dates[key]) : next
      const nextDates = { ...dates, [key]: value }
      setDates(nextDates)
      window.history.replaceState(null, '', calendarHref(search, view, nextDates))
    }
  }

  function showMonthDay(selectedDay: string) {
    if (getAccountGeneration() !== accountGeneration) return
    const nextDates = { ...dates, selectedDay }
    setDates(nextDates)
    setLocalView('month')
    window.history.replaceState(null, '', calendarHref(search, 'month', nextDates))
  }

  return {
    showMonthDay, ...dates, view, setView, importReturnHref,
    setSelectedDay: dateSetter('selectedDay'),
    setWeekAnchor: dateSetter('weekAnchor'),
    setAgendaOffset: dateSetter('agendaOffset'),
    setRangeOffset: dateSetter('rangeOffset'),
  }
}
