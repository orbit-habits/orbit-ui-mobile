import type { CalendarDayEntry, CalendarSyncEvent } from '../types/calendar'

export type CalendarEventsDisplayState =
  | 'pro-boundary'
  | 'loading'
  | 'failed'
  | 'not-connected'
  | 'ready'

export const CALENDAR_MONTH_SWIPE_THRESHOLD = 60
export const CALENDAR_HORIZONTAL_SWIPE_DIRECTION_RATIO = 1.2

/**
 * Filters a day's calendar entries by the "show recurring" toggle. When the
 * toggle is off, only one-time entries remain (recurring habits are hidden).
 * Shared by the calendar day detail and the week/interval views so the
 * recurring-filter semantics stay identical across every calendar surface.
 */
export function filterRecurringEntries(
  entries: CalendarDayEntry[],
  showRecurring: boolean,
): CalendarDayEntry[] {
  if (showRecurring) return entries
  return entries.filter((entry) => entry.isOneTime)
}

/** Applies the recurring preference to every date before month figures and
 *  rings are derived, so every month surface reads the same filtered source. */
export function filterRecurringDayMap(
  dayMap: Map<string, CalendarDayEntry[]>,
  showRecurring: boolean,
): Map<string, CalendarDayEntry[]> {
  if (showRecurring) return dayMap

  const filtered = new Map<string, CalendarDayEntry[]>()
  for (const [date, entries] of dayMap) {
    filtered.set(date, filterRecurringEntries(entries, false))
  }
  return filtered
}

export function resolveCalendarEventsDisplayState({
  profileReady = true,
  enabled,
  isPending,
  error,
  resultStatus,
}: Readonly<{
  profileReady?: boolean
  enabled: boolean
  isPending: boolean
  error: Error | null
  resultStatus: 'connected' | 'not-connected' | undefined
}>): CalendarEventsDisplayState {
  if (!profileReady) return 'loading'
  if (!enabled) return 'pro-boundary'
  if (error !== null && resultStatus === undefined) return 'failed'
  if (isPending) return 'loading'
  if (resultStatus === 'not-connected') return 'not-connected'
  return 'ready'
}

export function calendarHabitName(title: string, time: string, status: string): string {
  return [title, time, status].filter(Boolean).join(', ')
}

export function calendarEntryOutcome(entry: CalendarDayEntry): {
  status: 'empty' | 'done' | 'bad'
  labelKey: 'calendar.status.completed' | 'calendar.status.missed' | 'calendar.status.indulged' | 'calendar.status.resisted' | 'calendar.status.upcoming'
} {
  if (entry.status === 'upcoming') return { status: 'empty', labelKey: 'calendar.status.upcoming' }
  if (entry.isBadHabit) return entry.status === 'completed'
    ? { status: 'bad', labelKey: 'calendar.status.indulged' }
    : { status: 'done', labelKey: 'calendar.status.resisted' }
  return entry.status === 'completed'
    ? { status: 'done', labelKey: 'calendar.status.completed' }
    : { status: 'empty', labelKey: 'calendar.status.missed' }
}

export function orderCalendarDayEntries(entries: readonly CalendarDayEntry[]): CalendarDayEntry[] {
  return [...entries].sort((first, second) => {
    if (!first.dueTime) return second.dueTime ? -1 : 0
    if (!second.dueTime) return 1
    return first.dueTime < second.dueTime ? -1 : first.dueTime > second.dueTime ? 1 : 0
  })
}

export type CalendarAgendaItem =
  | { kind: 'habit'; key: string; time: string | null; entry: CalendarDayEntry }
  | { kind: 'event'; key: string; time: string | null; event: CalendarSyncEvent }

/** The habits and the calendar events of one day by hour. An item with no hour comes last, and a habit comes before an event at the same hour. */
export function calendarAgendaItems(dateKey: string, dayMap: ReadonlyMap<string, CalendarDayEntry[]>, events: readonly CalendarSyncEvent[]): CalendarAgendaItem[] {
  const habits: CalendarAgendaItem[] = orderCalendarDayEntries(dayMap.get(dateKey) ?? []).map((entry) => ({ kind: 'habit', key: entry.habitId, time: entry.dueTime ?? null, entry }))
  const dated: CalendarAgendaItem[] = events.filter((event) => event.startDate === dateKey).map((event) => ({ kind: 'event', key: `event-${event.id}`, time: event.startTime, event }))
  return [...habits, ...dated].sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99'))
}
