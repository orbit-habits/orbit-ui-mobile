import { format } from 'date-fns'

/**
 * Current instant. Single source for "now" so callers don't construct `new Date()` directly.
 */
export function nowDate(): Date {
  return new Date()
}

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
const YEAR_MONTH_DAY = /^(\d{1,4})-(\d{1,2})-(\d{1,2})\s*$/

function parseYearMonthDay(dateStr: string): Date {
  const match = YEAR_MONTH_DAY.exec(dateStr)
  if (!match) return new Date(Number.NaN)
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const leap = year % 400 === 0 || (year % 4 === 0 && year % 100 !== 0)
  const lastDay = month === 2 && leap ? 29 : DAYS_IN_MONTH[month - 1]
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > lastDay!) return new Date(Number.NaN)
  const date = new Date(0)
  date.setFullYear(year, month - 1, day)
  date.setHours(0, 0, 0, 0)
  return date
}

/**
 * Parse a date string from the API (YYYY-MM-DD format) as a local date.
 * NEVER use new Date(dateStr) directly - it parses as UTC and causes timezone bugs.
 * Throws a descriptive error when the input is not a valid YYYY-MM-DD date.
 */
export function parseAPIDate(dateStr: string): Date {
  const parsed = parseYearMonthDay(dateStr)
  if (Number.isNaN(parsed.getTime())) {
    throw new TypeError(`parseAPIDate: invalid YYYY-MM-DD date string "${dateStr}"`)
  }
  return parsed
}

/**
 * Format a Date object as an API-compatible date string (YYYY-MM-DD format).
 */
export function formatAPIDate(date: Date): string {
  return format(date, 'yyyy-MM-dd')
}

export interface AccountDateTime {
  date: string
  minutes: number
}

const accountClocks = new Map<string, Intl.DateTimeFormat>()

function accountClockOf(timeZone: string): Intl.DateTimeFormat {
  const known = accountClocks.get(timeZone)
  if (known) return known
  const clock = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    calendar: 'iso8601',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  accountClocks.set(timeZone, clock)
  return clock
}

/** Resolve an instant to the account calendar values used by the API. */
export function getAccountDateTime(date: Date, timeZone?: string | null): AccountDateTime {
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = accountClockOf(timeZone || 'UTC').formatToParts(date)
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    return getAccountDateTime(date, 'UTC')
  }
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((candidate) => candidate.type === type)?.value
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    minutes: Number(part('hour')) * 60 + Number(part('minute')),
  }
}

/** Format an instant as the calendar date used by an account's API timezone. */
export function formatAPIDateInTimeZone(date: Date, timeZone?: string | null): string {
  return getAccountDateTime(date, timeZone).date
}

export function getAccountDay(date: Date, timeZone?: string | null): string {
  return timeZone === undefined ? formatAPIDate(date) : formatAPIDateInTimeZone(date, timeZone)
}

export function millisecondsUntilNextDay(now: Date, timeZone?: string | null): number {
  const currentDay = getAccountDay(now, timeZone)
  const dayAt = (offset: number) => getAccountDay(new Date(now.getTime() + offset), timeZone)
  let before = 0
  let after = 48 * 60 * 60 * 1000
  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2)
    if (dayAt(middle) === currentDay) before = middle
    else after = middle
  }
  return after
}

export function resolveHabitDetailRouteDate(
  value: string | readonly string[] | null | undefined,
): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  try {
    return formatAPIDate(parseAPIDate(value)) === value ? value : null
  } catch {
    return null
  }
}
