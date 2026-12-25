import { getDateTimeFormat } from './intl-format-cache'

export interface CalendarDayPageInput {
  dateKey: string
  todayKey: string
  locale: string
  completed: number
  total: number
  labels: { done: string; progress: string; nothing: string }
  /** False while the habits of the day load, or when they did not load. */
  known?: boolean
}

function dateOf(dateKey: string): Date {
  const [year = 1970, month = 1, day = 1] = dateKey.split('-').map(Number)
  return new Date(year, month - 1, day)
}

function capital(text: string, locale: string): string {
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1)
}

/** The weekday of a day, in a long form that starts with a capital. */
export function calendarDayPageWeekday(dateKey: string, locale: string): string {
  return capital(getDateTimeFormat(locale, { weekday: 'long' }).format(dateOf(dateKey)), locale)
}

/** The two lines of the title of a day page: a day to come has its weekday and its date, and a day that came has its date and how it went. */
export function calendarDayPageTitle({ dateKey, todayKey, locale, completed, total, labels, known = true }: Readonly<CalendarDayPageInput>): string {
  const date = capital(getDateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(dateOf(dateKey)), locale)
  if (dateKey > todayKey) return `${calendarDayPageWeekday(dateKey, locale)}|${date}`
  if (!known) return date
  if (total === 0) return `${date}|${labels.nothing}`
  return `${date}|${completed === total ? labels.done : labels.progress}`
}
