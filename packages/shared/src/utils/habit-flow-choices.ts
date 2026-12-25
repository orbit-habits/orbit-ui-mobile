import { habitFormSchemaForType } from '../validation/habit-form'
import { formHoldsTimelessReminder } from './habit-flow-answers'
import { toTime24 } from './time-field'

const DAY_MINUTES = 24 * 60

/** The lengths that the duration step offers, in minutes. */
export const HABIT_LENGTHS = [15, 30, 60] as const

/** The end of a length that starts at an hour. Null when the length passes midnight or the start is unknown: an item ends on its own day. */
export function endTimeAfter(start: string, minutes: number): string | null {
  const time = toTime24(start)
  if (time === '') return null
  const [hours = 0, mins = 0] = time.split(':').map(Number)
  const total = hours * 60 + mins + minutes
  if (total >= DAY_MINUTES) return null
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

/** The answer of the duration step that the end time holds: a length, no end, or a time that the person chose. */
export function habitLengthChoice(start: string, end: string, choosingTime: boolean): string {
  if (choosingTime) return 'time'
  if (end === '') return 'none'
  return HABIT_LENGTHS.find((minutes) => endTimeAfter(start, minutes) === toTime24(end))?.toString() ?? 'time'
}

/** The day from which the end date counts: the start of the item when it is later than today. Null while the account day is unknown. */
export function endDateBase(today: string | null, start: string): string | null {
  return today !== null && start > today ? start : today
}

/** The same day some months later, or the last day of a shorter month. */
export function endDateAfterMonths(date: string, months: number): string {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number)
  const target = new Date(Date.UTC(year, month - 1 + months, 1))
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`
}

/** The answer of the end date step that the form holds. */
export function habitEndDateChoice(endDate: string, base: string | null, choosingDay: boolean): string {
  if (endDate === '') return choosingDay ? 'day' : 'none'
  if (base && !choosingDay && endDate === endDateAfterMonths(base, 1)) return '1'
  if (base && !choosingDay && endDate === endDateAfterMonths(base, 3)) return '3'
  return 'day'
}

/** A press on a quick reminder. It replaces a repeat, and the switch stays on while a clock reminder remains. */
export function habitReminderChange(times: readonly number[], pressed: number, held: Readonly<{ repeatReminder?: unknown; scheduledReminders?: readonly unknown[] | null | undefined }>): { times: number[]; enabled: boolean; dropsRepeat: boolean } {
  const next = times.includes(pressed) ? times.filter((time) => time !== pressed) : [...times, pressed].sort((a, b) => a - b)
  return { times: next, enabled: next.length > 0 || formHoldsTimelessReminder({ scheduledReminders: held.scheduledReminders }), dropsRepeat: Boolean(held.repeatReminder) }
}

/** The first text that a save refuses, with the key of its reason. The flow opens the step of that field. */
export function invalidHabitText(values: Readonly<{ itemType?: 'task' | 'habit' | null; title?: string | null; description?: string | null }>): { field: 'title' | 'description'; key: string } | null {
  const result = habitFormSchemaForType(values.itemType).pick({ title: true, description: true }).safeParse({ title: values.title ?? '', description: values.description ?? '' })
  const issue = result.success ? undefined : result.error.issues[0]
  return issue ? { field: issue.path[0] === 'title' ? 'title' : 'description', key: issue.message } : null
}
