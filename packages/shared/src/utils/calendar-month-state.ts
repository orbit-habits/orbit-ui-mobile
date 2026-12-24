import { getDateTimeFormat } from './intl-format-cache'
import { format } from 'date-fns'
import { enUS, ptBR } from 'date-fns/locale'
import { capitalizeFirstLetter, formatLocaleDate } from './locale-format'

export type CalendarMonthDisplayState = 'loading' | 'empty' | 'future' | 'ready'

interface CalendarMonthDisplayStateInput {
  currentMonth: Date
  today: string
  hasEntries: boolean
  isLoading: boolean
}

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export function resolveCalendarMonthDisplayState({
  currentMonth,
  today,
  hasEntries,
  isLoading,
}: Readonly<CalendarMonthDisplayStateInput>): CalendarMonthDisplayState {
  if (isLoading) return 'loading'
  if (monthKey(currentMonth) > today.slice(0, 7)) return 'future'
  return hasEntries ? 'ready' : 'empty'
}

export function formatCalendarMonthHeading(month: Date, todayKey: string, locale: string): { month: string; year: string | undefined } {
  const isCurrentYear = month.getFullYear() === Number(todayKey.slice(0, 4))
  const label = formatLocaleDate(month, locale, { month: isCurrentYear ? 'long' : 'short' })
  return { month: isCurrentYear ? capitalizeFirstLetter(label) : label, year: isCurrentYear ? undefined : String(month.getFullYear()) }
}

/** The ends of a span as a title: the day numbers when both ends are in one month, else the month and the day. */
export function formatCalendarSpanTitle(start: Date, end: Date, locale: string): { start: string; end: string } {
  if (start.getFullYear() !== end.getFullYear() || start.getMonth() !== end.getMonth()) return formatCalendarSpanEnds(start, end, locale)
  return { start: format(start, 'd'), end: format(end, 'd') }
}

/** The ends of a span with the full names of the months, as the line under the range reads. */
export function formatCalendarSpanLong(start: Date, end: Date, locale: string): { start: string; end: string } {
  const long = getDateTimeFormat(locale, { day: 'numeric', month: 'long' })
  return { start: long.format(start), end: long.format(end) }
}

export function formatCalendarSpanEnds(start: Date, end: Date, locale: string): { start: string; end: string } {
  const dateLocale = locale === 'pt-BR' ? ptBR : enUS
  const pattern = locale === 'pt-BR' ? 'd MMM' : 'MMM d'
  return { start: format(start, pattern, { locale: dateLocale }), end: format(end, pattern, { locale: dateLocale }) }
}
