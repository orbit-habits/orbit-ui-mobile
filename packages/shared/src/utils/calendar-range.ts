import { addDays, getDate, getDay } from 'date-fns'
import type { CalendarDayEntry } from '../types/calendar'
import { formatAPIDate } from './dates'
import {
  deriveCalendarStats,
  type CalendarMonthDay,
  type CalendarMonthStats,
} from './calendar-month'

export const MAX_RANGE_DAYS = 14

export interface CalendarRangeModel {
  start: Date
  end: Date
  startKey: string
  endKey: string
  leadingEmptyDays: number
  days: CalendarMonthDay[]
  stats: CalendarMonthStats
}

/** Builds the fixed fourteen-day orientation span used by both calendar apps. */
export function buildCalendarRangeModel(
  end: Date,
  dayMap: Map<string, CalendarDayEntry[]>,
  weekStartsOn: 0 | 1,
  todayKey: string,
): CalendarRangeModel {
  const start = addDays(end, -(MAX_RANGE_DAYS - 1))
  const days: CalendarMonthDay[] = []

  for (let date = start; date <= end; date = addDays(date, 1)) {
    const dateStr = formatAPIDate(date)
    const entries = dayMap.get(dateStr) ?? []
    const completedCount = entries.filter((entry) => entry.status === 'completed').length
    const totalCount = entries.length
    days.push({
      date,
      dateStr,
      day: getDate(date),
      isCurrentMonth: true,
      isToday: dateStr === todayKey,
      entries,
      completedCount,
      totalCount,
      completionRatio: totalCount > 0 ? completedCount / totalCount : 0,
    })
  }

  return {
    start,
    end,
    startKey: formatAPIDate(start),
    endKey: formatAPIDate(end),
    leadingEmptyDays: (getDay(start) - weekStartsOn + 7) % 7,
    days,
    stats: deriveCalendarStats(days, todayKey),
  }
}

export function resolveCalendarRangeEnd(anchor: Date, pageOffset: number): Date {
  return addDays(anchor, pageOffset * MAX_RANGE_DAYS)
}

/** The day that the period shows below its path: the chosen one while it is in the period, or else today, or else the first day. */
export function calendarRangeDayKey(model: Pick<CalendarRangeModel, 'days'>, chosen: string | null): string {
  if (chosen && model.days.some((day) => day.dateStr === chosen)) return chosen
  return (model.days.find((day) => day.isToday) ?? model.days[0])?.dateStr ?? ''
}
