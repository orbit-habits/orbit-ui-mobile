import {
  addDays,
  endOfMonth,
  endOfWeek,
  getDate,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from 'date-fns'
import type { CalendarDayEntry } from '../types/calendar'
import { calendarEntryOutcome } from './calendar-entries'
import { formatAPIDate, parseAPIDate } from './dates'

export function calendarMonthForDay(dayKey: string): Date {
  return startOfMonth(parseAPIDate(dayKey))
}

export interface CalendarMonthDay {
  date: Date
  dateStr: string
  day: number
  isCurrentMonth: boolean
  isToday: boolean
  entries: CalendarDayEntry[]
  completedCount: number
  totalCount: number
  completionRatio: number
}

export interface CalendarMonthStats {
  totalLogs: number
  missed: number
  bestStreak: number
  hasEntries: boolean
}

export interface CalendarMonthModel {
  gridDays: CalendarMonthDay[]
  monthStats: CalendarMonthStats
}

export function buildCalendarMonthModel(
  currentMonth: Date,
  dayMap: Map<string, CalendarDayEntry[]>,
  weekStartsOn: 0 | 1,
  todayKey: string,
  dateRange?: { from: string; to: string },
): CalendarMonthModel {
  const gridDays = buildMonthGridDays(currentMonth, dayMap, weekStartsOn, todayKey, dateRange)
  const monthDays = gridDays.filter((day) => day.isCurrentMonth)
  const monthStats = { ...deriveCalendarStats(monthDays, todayKey), hasEntries: monthDays.some((day) => day.totalCount > 0) }
  return { gridDays, monthStats }
}

/** A slip is not a win, a resisted day is not a miss, and an entry that is not over yet counts for nothing. */
export function deriveCalendarStats(
  days: ReadonlyArray<CalendarMonthDay>,
  todayKey: string,
): CalendarMonthStats {
  const countedDays = days.filter((day) => day.dateStr <= todayKey && day.totalCount > 0)
  let totalLogs = 0
  let missed = 0
  let bestStreak = 0
  let currentStreak = 0

  for (const day of countedDays) {
    const outcomes = day.entries.map((entry) => calendarEntryOutcome(entry).labelKey)
    const count = (labelKey: (typeof outcomes)[number]) => outcomes.filter((outcome) => outcome === labelKey).length
    const logged = count('calendar.status.completed')
    const missedToday = count('calendar.status.missed')
    totalLogs += logged
    missed += missedToday
    if (logged > 0) currentStreak += 1
    else if (missedToday > 0 || count('calendar.status.indulged') > 0) currentStreak = 0
    bestStreak = Math.max(bestStreak, currentStreak)
  }

  return {
    totalLogs,
    missed,
    bestStreak,
    hasEntries: countedDays.length > 0,
  }
}

function buildMonthGridDays(
  currentMonth: Date,
  dayMap: Map<string, CalendarDayEntry[]>,
  weekStartsOn: 0 | 1,
  todayKey: string,
  dateRange?: { from: string; to: string },
): CalendarMonthDay[] {
  const monthStart = startOfMonth(currentMonth)
  const monthEnd = endOfMonth(currentMonth)
  const gridStart = startOfWeek(monthStart, { weekStartsOn })
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn })
  const days: CalendarMonthDay[] = []

  for (let date = gridStart; date <= gridEnd; date = addDays(date, 1)) {
    const dateStr = formatAPIDate(date)
    const entries = dayMap.get(dateStr) ?? []
    const completedCount = entries.filter((entry) => entry.status === 'completed').length
    const totalCount = entries.length
    days.push({
      date,
      dateStr,
      day: getDate(date),
      isCurrentMonth: isSameMonth(date, currentMonth) && (!dateRange || (dateStr >= dateRange.from && dateStr <= dateRange.to)),
      isToday: dateStr === todayKey,
      entries,
      completedCount,
      totalCount,
      completionRatio: totalCount > 0 ? completedCount / totalCount : 0,
    })
  }

  return days
}
