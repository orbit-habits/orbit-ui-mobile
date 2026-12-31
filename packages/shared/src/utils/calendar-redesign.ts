import type { CalendarDayEntry } from '../types/calendar'

/** The part of a day that is done, from 0 to 1. A day with nothing due has no value. */
export function calendarDayShare(completed: number, total: number): number | null {
  return total > 0 ? Math.min(1, Math.max(0, completed / total)) : null
}

export type CalendarDayMarkKind = 'now' | 'full' | 'part' | 'none' | 'quiet'

export interface CalendarDayMark {
  kind: CalendarDayMarkKind
  /** The part of the day that is done, from 0 to 1. A `part` or `full` day draws it, as the arc of a ring. */
  share: number
}

/** The circle of one day of the month: orange for today, a whole ring for a day that is done, a ring that fills for a part, a thin ring for a day with nothing logged, and only the number for a day with no habits or a day to come. */
export function calendarDayMark(input: Readonly<{ completed: number; total: number; today: boolean; future: boolean }>): CalendarDayMark {
  if (input.today) return { kind: 'now', share: 0 }
  const share = calendarDayShare(input.completed, input.total)
  if (input.future || share === null) return { kind: 'quiet', share: 0 }
  if (share === 0) return { kind: 'none', share: 0 }
  return share === 1 ? { kind: 'full', share: 1 } : { kind: 'part', share }
}

export function calendarWeekCountWidth(columns: readonly { dateStr: string }[], days: ReadonlyMap<string, readonly CalendarDayEntry[]>): number {
  const largest = Math.max(0, ...columns.map(day => days.get(day.dateStr)?.length ?? 0))
  return 44 + (String(largest).length - 1) * 16
}

export const CALENDAR_WIRE_FIRST_HOUR = 6
export const CALENDAR_WIRE_LAST_HOUR = 24
export const CALENDAR_WIRE_MARKS = [6, 12, 18, 24] as const

/** The place of an hour on the wire of a day, from 0 to 1. An hour before the first one stands at the start. A missing time has no place. */
export function calendarWirePart(time: string | null | undefined): number | null {
  if (!time) return null
  const [hours, minutes] = time.split(':').map(Number)
  if (hours === undefined || Number.isNaN(hours)) return null
  const hour = hours + (minutes ?? 0) / 60
  const span = CALENDAR_WIRE_LAST_HOUR - CALENDAR_WIRE_FIRST_HOUR
  return Math.min(1, Math.max(0, (hour - CALENDAR_WIRE_FIRST_HOUR) / span))
}

interface CalendarWireNote { habitId: string; part: number; done: boolean }

/** The notes of a day on its wire. Notes at one place cover each other, so only the top one stays: the count follows the hours, never the habits. */
export function calendarWireNotes(entries: readonly Pick<CalendarDayEntry, 'habitId' | 'dueTime' | 'status'>[]): CalendarWireNote[] {
  const notes = new Map<number, CalendarWireNote>()
  for (const entry of entries) {
    const part = calendarWirePart(entry.dueTime)
    if (part === null) continue
    const place = Math.round(part * 1000)
    notes.delete(place)
    notes.set(place, { habitId: entry.habitId, part, done: entry.status === 'completed' })
  }
  return [...notes.values()]
}

/** The events of each day, by the date that they start. */
export function eventsByDay<Event extends { startDate: string | null }>(events: readonly Event[]): Map<string, Event[]> {
  const days = new Map<string, Event[]>()
  for (const event of events) {
    if (!event.startDate) continue
    const day = days.get(event.startDate)
    if (day) day.push(event)
    else days.set(event.startDate, [event])
  }
  return days
}

/** The column and the row of a day on the path of a period of fourteen days: seven days to the right, then seven back. */
export function calendarSnakePlace(index: number, perRow = 7): { column: number; row: number } {
  const row = Math.floor(index / perRow) + 1
  const offset = index % perRow
  return { column: row % 2 === 1 ? offset + 1 : perRow - offset, row }
}
