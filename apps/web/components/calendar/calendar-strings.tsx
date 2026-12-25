'use client'

import { useLocale, useTranslations } from 'next-intl'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import type { CalendarSyncEvent } from '@orbit/shared'
import { CALENDAR_WIRE_MARKS, calendarEntryOutcome, calendarWireNotes, calendarWirePart, orderCalendarDayEntries } from '@orbit/shared/utils'

export interface TimeGridColumn {
  date: Date
  dateStr: string
  isToday: boolean
  isFuture: boolean
}

interface CalendarStringsProps {
  columns: ReadonlyArray<TimeGridColumn>
  dayMap: Map<string, CalendarDayEntry[]>
  events: readonly CalendarSyncEvent[]
  selectedDay: string | null
  nowTime: string | null
  onSelectDay: (dateStr: string) => void
  displayTime: (time: string) => string
}

const ORBIT_CLEAR_OF_DAY_NAME = 0.1
const percent = (part: number) => `${Math.round(part * 1000) / 10}%`

function hourOf(time: string) {
  const [hours, minutes] = time.split(':').map(Number)
  return (hours ?? 0) + (minutes ?? 0) / 60
}

function eventSpan(event: CalendarSyncEvent): { left: number; width: number } | null {
  const start = calendarWirePart(event.startTime)
  if (start === null) return null
  const end = calendarWirePart(event.endTime ?? `${Math.min(24, Math.floor(hourOf(event.startTime!)) + 1)}:00`) ?? start
  return { left: start, width: Math.max(0.03, end - start) }
}

/** The week as one string for each day. Each habit is a note at its hour, and Orbit walks along the string of today. */
export function CalendarStrings({ columns, dayMap, events, selectedDay, nowTime, onSelectDay, displayTime }: Readonly<CalendarStringsProps>) {
  const t = useTranslations()
  const locale = useLocale()
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' })
  const now = calendarWirePart(nowTime)
  const statusWords = new Map<string, string>()
  const hourWords = new Map<string, string>()
  const wordOnce = (words: Map<string, string>, key: string, read: (key: string) => string) => {
    const word = words.get(key) ?? read(key)
    words.set(key, word)
    return word
  }
  return (
    <div className="k-strings" data-testid="calendar-strings">
      <div className="k-string" aria-hidden="true">
        <small />
        <span className="k-wire k-bare">{CALENDAR_WIRE_MARKS.map((hour) => <em key={hour} style={{ left: percent(calendarWirePart(`${hour}:00`)!) }}>{displayTime(`${String(hour % 24).padStart(2, '0')}:00`)}</em>)}</span>
      </div>
      {columns.map((column) => {
        const entries = orderCalendarDayEntries(dayMap.get(column.dateStr) ?? [])
        const dayEvents = events.filter((event) => event.startDate === column.dateStr)
        const label = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(column.date)
        const summary = entries.map((entry) => `${entry.title}${entry.dueTime ? ` ${wordOnce(hourWords, entry.dueTime, displayTime)}` : ''}, ${wordOnce(statusWords, calendarEntryOutcome(entry).labelKey, t)}`).join('; ')
        return (
          <button
            key={column.dateStr}
            type="button"
            className={`k-string${column.isToday ? ' k-now' : ''}`}
            data-scene={column.isToday ? 'string-now' : 'string'}
            aria-label={[label, summary].filter(Boolean).join(': ')}
            aria-pressed={selectedDay === column.dateStr}
            data-calendar-date={column.dateStr}
            onClick={() => onSelectDay(column.dateStr)}
          >
            <small>{weekday.format(column.date).replace('.', '')}<b>{column.date.getDate()}</b></small>
            <span className="k-wire">
              {calendarWireNotes(entries).map((note) => <i key={note.habitId} className={note.done ? 'k-on' : undefined} style={{ left: percent(note.part) }} />)}
              {dayEvents.map((event) => {
                const span = eventSpan(event)
                return span ? <i key={event.id} className="k-event" data-scene="event" style={{ left: percent(span.left), width: percent(span.width), marginLeft: 0 }} /> : null
              })}
              {column.isToday && now !== null ? <u data-scene="wire-now" style={{ left: percent(Math.max(now, ORBIT_CLEAR_OF_DAY_NAME)) }} /> : null}
            </span>
          </button>
        )
      })}
    </div>
  )
}
