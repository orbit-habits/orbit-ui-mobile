/** The part of a day that is done, from 0 to 1. A day with nothing due has no value. */
export function calendarDayShare(completed: number, total: number): number | null {
  return total > 0 ? Math.min(1, Math.max(0, completed / total)) : null
}

export type CalendarDayDotKind = 'now' | 'done' | 'none' | 'next'

export interface CalendarDayDot {
  kind: CalendarDayDotKind
  /** The size of the point in pixels. The more of the day is done, the larger it is. */
  size: number
}

export const CALENDAR_DOT_NOW = 22
export const CALENDAR_DOT_NEXT = 5
const CALENDAR_DOT_SMALLEST = 8
const CALENDAR_DOT_RANGE = 14

/** The point of one day of the month: orange for today, large for a day that is done, hollow for a day with nothing logged, small for a day that has nothing yet. */
export function calendarDayDot(input: Readonly<{ completed: number; total: number; today: boolean; future: boolean }>): CalendarDayDot {
  if (input.today) return { kind: 'now', size: CALENDAR_DOT_NOW }
  const share = calendarDayShare(input.completed, input.total)
  if (input.future || share === null) return { kind: 'next', size: CALENDAR_DOT_NEXT }
  if (share === 0) return { kind: 'none', size: CALENDAR_DOT_NEXT }
  return { kind: 'done', size: Math.round(CALENDAR_DOT_SMALLEST + CALENDAR_DOT_RANGE * share) }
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

/** The column and the row of a day on the path of a period of fourteen days: seven days to the right, then seven back. */
export function calendarSnakePlace(index: number, perRow = 7): { column: number; row: number } {
  const row = Math.floor(index / perRow) + 1
  const offset = index % perRow
  return { column: row % 2 === 1 ? offset + 1 : perRow - offset, row }
}
