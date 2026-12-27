import type { Time24 } from '../contracts/forms'
import { formatTimeParts, from12Hour, parseTimeParts, to12Hour, type DayPeriod, type TimeParts } from './time-parts'

const PERIOD_PATTERN = /\s*([ap])\.?\s?m\.?$/
const DIGITS_PATTERN = /^(\d{1,4})$/
const SEPARATED_PATTERN = /^(\d{1,2})\s*(?:[:.]\s*(\d{2})|h\s*(\d{2})?)$/
const API_TIME_PATTERN = /^((?:[01]\d|2[0-3]):[0-5]\d)(?::[0-5]\d(?:\.\d{1,7})?)?$/

export function toTime24(value: string | null | undefined): Time24 | '' {
  if (!value) return ''
  const match = API_TIME_PATTERN.exec(value)
  return match?.[0] === value ? match[1] as Time24 : ''
}

export function presentTimeFieldValue(value: Time24 | '', hourCycle: 'h23' | 'h12'): string {
  if (!value || hourCycle === 'h23') return value
  const [hourText, minute] = value.split(':')
  const hour = Number(hourText)
  return `${hour % 12 || 12}:${minute} ${hour < 12 ? 'am' : 'pm'}`
}

interface TypedClock { hour: number; minute: number; period: 'am' | 'pm' | null; minutesTyped: boolean }

function readTypedClock(text: string): TypedClock | null {
  const typed = text.trim().toLowerCase()
  const periodMatch = PERIOD_PATTERN.exec(typed)
  const period = periodMatch ? (periodMatch[1] === 'p' ? 'pm' : 'am') : null
  const clock = (periodMatch ? typed.slice(0, periodMatch.index) : typed).trim()
  const digits = DIGITS_PATTERN.exec(clock)?.[1]
  const separated = SEPARATED_PATTERN.exec(clock)
  let parts: [string, string | undefined] | null = null
  if (digits) parts = digits.length <= 2 ? [digits, undefined] : [digits.slice(0, -2), digits.slice(-2)]
  else if (separated) parts = [separated[1]!, separated[2] ?? separated[3]]
  if (!parts) return null
  return { hour: Number(parts[0]), minute: Number(parts[1] ?? 0), period, minutesTyped: parts[1] !== undefined }
}

/**
 * The hour in a typed text, in the ways that people write it: 730, 7:30, 0730, 19h30, 19h, 7 and 7:30 pm, in both clocks (https://www.w3.org/WAI/WCAG2/supplemental/patterns/o4p08-input-formats).
 * With the 12-hour clock and no am or pm, an hour from 1 to 12 keeps the half of the day of `from`, the hour that the field had. An hour above 12 is a 24-hour time. Null when the text is no hour.
 */
export function readTypedTime(text: string, hourCycle: 'h23' | 'h12', from: Time24 | '' = ''): Time24 | null {
  const clock = readTypedClock(text)
  if (!clock || clock.minute > 59) return null
  let hour24 = clock.hour
  if (clock.period) {
    if (clock.hour < 1 || clock.hour > 12) return null
    hour24 = (clock.hour % 12) + (clock.period === 'pm' ? 12 : 0)
  } else if (hourCycle === 'h12' && clock.hour >= 1 && clock.hour <= 12) {
    hour24 = (clock.hour % 12) + (from !== '' && Number(from.slice(0, 2)) >= 12 ? 12 : 0)
  }
  if (hour24 > 23) return null
  return `${String(hour24).padStart(2, '0')}:${String(clock.minute).padStart(2, '0')}` as Time24
}

/** The hour of a text that a person is still typing, only when it is complete: it has its minutes or its am or pm. A bare 7 may still become 730. */
export function readCompleteTypedTime(text: string, hourCycle: 'h23' | 'h12', from: Time24 | '' = ''): Time24 | null {
  const clock = readTypedClock(text)
  return clock && (clock.minutesTyped || clock.period) ? readTypedTime(text, hourCycle, from) : null
}

/** The draft of a field when the clock of the person changes: a readable hour is written again in the new clock, and any other text stays. */
export function reconcileTimeFieldInput(
  draft: string,
  previousHourCycle: 'h23' | 'h12',
  hourCycle: 'h23' | 'h12',
  from: Time24 | '' = '',
): { draft: string; parsed: Time24 | null } {
  const parsed = readTypedTime(draft, previousHourCycle, from)
  return { draft: parsed ? presentTimeFieldValue(parsed, hourCycle) : draft, parsed }
}

/** The example of the error text of an hour that Orbit cannot read, in the clock of the person. */
export function timeFieldExample(hourCycle: 'h23' | 'h12'): string {
  return hourCycle === 'h23' ? '19:30' : '7:30 pm'
}

export function initialTimeFieldPickerDraft(value: Time24 | '', now: Date): TimeParts {
  return parseTimeParts(value) ?? { hour24: now.getHours(), minute: now.getMinutes() }
}

export function commitTimeFieldPickerDraft(draft: TimeParts): Time24 {
  return formatTimeParts(draft) as Time24
}

export function selectTimeFieldHour(draft: TimeParts, hour: number, hourCycle: 'h23' | 'h12'): TimeParts {
  return {
    ...draft,
    hour24: hourCycle === 'h23' ? hour : from12Hour(hour, to12Hour(draft.hour24).period),
  }
}

export function selectTimeFieldMinute(draft: TimeParts, minute: number): TimeParts {
  return { ...draft, minute }
}

export function selectTimeFieldPeriod(draft: TimeParts, period: DayPeriod): TimeParts {
  return { ...draft, hour24: from12Hour(to12Hour(draft.hour24).hour12, period) }
}
