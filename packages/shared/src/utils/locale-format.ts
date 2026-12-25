import type { SupportedLocale } from '../types/profile'
import { parseAPIDate } from './dates'
import { getDateTimeFormat } from './intl-format-cache'

type DateInput = Date | number | string
type TimeInput = string | null | undefined

function isValidDate(date: Date): boolean {
  return !Number.isNaN(date.getTime())
}

function normalizeLocale(locale?: string | null): SupportedLocale {
  return locale === 'pt-BR' ? 'pt-BR' : 'en'
}

function isValidBcp47(locale: string): boolean {
  return /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/.test(locale)
}

function getIntlLocale(locale?: string | null): string {
  if (locale && isValidBcp47(locale)) {
    return locale
  }
  return getSystemLocale()
}

let cachedSystemLocale: string | null = null

export function getSystemLocale(): string {
  if (cachedSystemLocale !== null) {
    return cachedSystemLocale
  }
  try {
    // react-doctor-disable-next-line js-hoist-intl -- Runs at most once: the resolved system locale is memoized into `cachedSystemLocale`, so this no-arg formatter (the only way to detect the environment default, kept lazy inside try/catch to tolerate an Intl-less runtime) is never rebuilt per call. https://github.com/thomasluizon/orbit-ui-mobile/issues/243
    const resolved = new Intl.DateTimeFormat().resolvedOptions().locale
    if (resolved && isValidBcp47(resolved)) {
      cachedSystemLocale = resolved
      return resolved
    }
  } catch {
    // WHY: A runtime without Intl falls back to en-US below: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat/resolvedOptions
  }
  cachedSystemLocale = 'en-US'
  return cachedSystemLocale
}

function parseDateInput(value: DateInput): Date | null {
  if (value instanceof Date) {
    return isValidDate(value) ? value : null
  }

  if (typeof value === 'number') {
    const parsed = new Date(value)
    return isValidDate(parsed) ? parsed : null
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = parseAPIDate(value)
    return isValidDate(parsed) ? parsed : null
  }

  const parsed = new Date(value)
  return isValidDate(parsed) ? parsed : null
}

function parseTimeInput(value: TimeInput): Date | null {
  if (!value || !/^\d{2}:\d{2}(:\d{2})?$/.test(value)) {
    return null
  }

  const [hoursRaw, minutesRaw, secondsRaw] = value.split(':')
  const hours = Number(hoursRaw)
  const minutes = Number(minutesRaw)
  const seconds = Number(secondsRaw ?? '0')

  if (
    Number.isNaN(hours) ||
    Number.isNaN(minutes) ||
    Number.isNaN(seconds) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59 ||
    seconds < 0 ||
    seconds > 59
  ) {
    return null
  }

  return new Date(2000, 0, 1, hours, minutes, seconds)
}

const DEFAULT_DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}

const DEFAULT_DATE_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: 'numeric',
  minute: '2-digit',
}

const DEFAULT_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  hour: 'numeric',
  minute: '2-digit',
}

function formatIntlDateValue(
  value: Date | null,
  fallback: string,
  locale?: string | null,
  options?: Intl.DateTimeFormatOptions,
  defaultOptions?: Intl.DateTimeFormatOptions,
): string {
  if (!value) {
    return fallback
  }

  return getDateTimeFormat(
    getIntlLocale(locale),
    options ?? defaultOptions,
  ).format(value)
}

export function resolveSupportedLocale(locale?: string | null): SupportedLocale {
  return normalizeLocale(locale)
}

export function resolveSystemLocale(locale?: string | null): SupportedLocale {
  return locale?.toLowerCase().startsWith('pt') ? 'pt-BR' : 'en'
}

function detectDefaultTimeFormat(locale?: string | null): '12h' | '24h' {
  try {
    const resolved = getDateTimeFormat(getIntlLocale(locale), {
      hour: 'numeric',
    }).resolvedOptions() as { hour12?: boolean }
    return resolved.hour12 ? '12h' : '24h'
  } catch {
    return '24h'
  }
}

export function resolveHourCycle(uses24HourClock: boolean | undefined, locale?: string | null): 'h23' | 'h12' {
  return (uses24HourClock ?? (detectDefaultTimeFormat(locale) === '24h')) ? 'h23' : 'h12'
}

export function formatLocaleDate(
  value: DateInput,
  locale?: string | null,
  options?: Intl.DateTimeFormatOptions,
): string {
  const date = parseDateInput(value)
  if (date && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const calendarDate = new Date(0)
    calendarDate.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate())
    return formatIntlDateValue(calendarDate, value, locale, {
      ...(options ?? DEFAULT_DATE_OPTIONS), timeZone: 'UTC',
    })
  }
  return formatIntlDateValue(
    date,
    typeof value === 'string' ? value : '',
    locale,
    options,
    DEFAULT_DATE_OPTIONS,
  )
}

export function formatLocaleDayMonth(value: DateInput, locale?: string | null): string {
  return formatLocaleDate(value, locale, { day: 'numeric', month: 'long' })
}

/**
 * The date of the day row, in two parts. Today and tomorrow show the full month and no weekday. Another day shows the short month,
 * and its short weekday goes in front only where the screen has room. `tight` is a small screen with large letters: each day shows the short month. So the row stays on one line on a screen 360 wide.
 */
export function formatDayRowDate(value: DateInput, locale: string | null | undefined, day: Readonly<{ isToday: boolean; isTomorrow: boolean; tight?: boolean }>): Readonly<{ weekday: string; date: string }> {
  if (!day.tight && (day.isToday || day.isTomorrow)) return { weekday: '', date: formatLocaleDayMonth(value, locale) }
  return { weekday: formatLocaleDate(value, locale, { weekday: 'short' }), date: formatLocaleDate(value, locale, { day: 'numeric', month: 'short' }) }
}

/** The date inside a sentence: the day and the month, and the year only when it is not the year of `today`. */
export function formatLocaleDayInSentence(value: string, today: string, locale?: string | null): string {
  if (value.slice(0, 4) === today.slice(0, 4)) return formatLocaleDayMonth(value, locale)
  return formatLocaleDate(value, locale, { day: 'numeric', month: 'long', year: 'numeric' })
}

export function formatCalendarDayTitle(
  date: string,
  locale: string,
  today: string,
  todayWithDate: (date: string) => string,
): string {
  if (!date) return ''
  if (date === today) return capitalizeFirstLetter(todayWithDate(formatLocaleDayMonth(date, locale)))
  return capitalizeFirstLetter(formatLocaleDate(date, locale, {
    weekday: 'long', day: 'numeric', month: 'long',
  }))
}

export function formatCalendarAgendaHeading(
  date: string,
  locale: string,
  today: string,
  todayWithDate: (date: string) => string,
): string {
  const dateLabel = formatLocaleDate(date, locale, { weekday: 'long', day: 'numeric', month: 'long' })
  return capitalizeFirstLetter(date === today ? todayWithDate(dateLabel) : dateLabel)
}

export function formatWeekdayLabels(locale: string, weekStartsOn: 0 | 1): string[] {
  return Array.from({ length: 7 }, (_, offset) =>
    formatLocaleDate(new Date(2025, 0, 5 + ((weekStartsOn + offset) % 7)), locale, { weekday: 'narrow' }),
  )
}

/** Uppercases only the first character, leaving the rest untouched. Use for
 *  localized month-year labels so locale connectors (e.g. pt-BR "de") stay
 *  lowercase while the month keeps its leading capital. */
export function capitalizeFirstLetter(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value
}

/** Splits a localized long "month year" label into its leading part (the month
 *  plus any locale connector, with only the first letter capitalized) and the
 *  year digits, so the year can render as its own control.
 *  e.g. pt-BR → { lead: "Agosto de", year: "2028" }; en → { lead: "August", year: "2028" }. */
export function splitMonthYear(
  value: DateInput,
  locale?: string | null,
): { lead: string; year: string } {
  const date = parseDateInput(value)
  if (!date) {
    return { lead: typeof value === 'string' ? value : '', year: '' }
  }
  const parts = getDateTimeFormat(getIntlLocale(locale), {
    month: 'long',
    year: 'numeric',
  }).formatToParts(date)
  const yearIndex = parts.findIndex((part) => part.type === 'year')
  const year =
    yearIndex >= 0 ? parts[yearIndex]!.value : String(date.getFullYear())
  const leadParts = yearIndex > 0 ? parts.slice(0, yearIndex) : []
  const lead = leadParts
    .map((part) => part.value)
    .join('')
    .trim()
  return { lead: capitalizeFirstLetter(lead), year }
}

export function formatLocaleDateTime(
  value: DateInput,
  locale?: string | null,
  options?: Intl.DateTimeFormatOptions,
): string {
  const date = parseDateInput(value)
  return formatIntlDateValue(
    date,
    typeof value === 'string' ? value : '',
    locale,
    options,
    DEFAULT_DATE_TIME_OPTIONS,
  )
}

export function formatLocaleTime(
  value: TimeInput,
  locale?: string | null,
  options?: Intl.DateTimeFormatOptions,
): string {
  const date = parseTimeInput(value)
  return formatIntlDateValue(
    date,
    value ?? '',
    locale,
    options,
    DEFAULT_TIME_OPTIONS,
  )
}

export interface TimeDisplay {
  hourCycle: 'h23' | 'h12'
  locale: string
  displayTime: (time: string | null | undefined) => string
  displayClock: (value: Date | string) => string
}

export function createTimeDisplay(locale: string, uses24HourClock: boolean | undefined, timeZone?: string | null): TimeDisplay {
  const hourCycle = resolveHourCycle(uses24HourClock, locale)
  const options: Intl.DateTimeFormatOptions = { hour: hourCycle === 'h23' ? '2-digit' : 'numeric', minute: '2-digit', hourCycle }

  return {
    hourCycle,
    locale,
    displayTime: (time: string | null | undefined): string => time ? formatLocaleTime(time, locale, options) : '',
    displayClock: (value: Date | string): string => formatLocaleDateTime(value, locale, { ...options, ...(timeZone !== undefined ? { timeZone: timeZone || 'UTC' } : {}) }),
  }
}
