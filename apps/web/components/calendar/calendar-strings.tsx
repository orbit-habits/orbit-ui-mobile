'use client'

import { memo, useCallback, useEffect, useMemo, useRef } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import type { CalendarSyncEvent } from '@orbit/shared'
import { CALENDAR_WIRE_MARKS, calendarWeekCountWidth, calendarWireNotes, calendarWirePart, eventsByDay, getDateTimeFormat } from '@orbit/shared/utils'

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

const NO_ENTRIES: CalendarDayEntry[] = []
const NO_EVENTS: CalendarSyncEvent[] = []

const DayString = memo(function DayString({ column, entries, events, selected, now, onSelect }: Readonly<{ column: TimeGridColumn; entries: CalendarDayEntry[]; events: readonly CalendarSyncEvent[]; selected: boolean; now: number | null; onSelect: (dateStr: string) => void }>) {
  const t = useTranslations()
  const locale = useLocale()
  const done = entries.filter((entry) => entry.status === 'completed').length
  const summary = [
    entries.length > 0 ? t('calendar.dayDetail.completionSummary', { done, total: entries.length }) : t('calendar.dayDetail.nothingDue'),
    events.length > 0 ? t('calendar.eventsFound', { count: events.length }) : null,
  ].filter(Boolean).join(', ')
  return (
    <button
      type="button"
      className={`k-string${column.isToday ? ' k-now' : ''}`}
      data-scene={column.isToday ? 'string-now' : 'string'}
      aria-label={`${getDateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(column.date)}: ${summary}`}
      aria-pressed={selected}
      data-calendar-date={column.dateStr}
      onClick={() => onSelect(column.dateStr)}
    >
      <small>{getDateTimeFormat(locale, { weekday: 'short' }).format(column.date).replace('.', '')}<b>{column.date.getDate()}</b></small>
      <span className="k-wire">
        {calendarWireNotes(entries).map((note) => <i key={note.habitId} className={note.done ? 'k-on' : undefined} style={{ left: percent(note.part) }} />)}
        {events.map((event) => {
          const span = eventSpan(event)
          return span ? <i key={event.id} className="k-event" data-scene="event" style={{ left: percent(span.left), width: percent(span.width), marginLeft: 0 }} /> : null
        })}
        {now !== null ? <u data-scene="wire-now" style={{ left: percent(Math.max(now, ORBIT_CLEAR_OF_DAY_NAME)) }} /> : null}
      </span>
      <span aria-hidden="true" className="k-week-count" data-full={done === entries.length}>
        {entries.length > 0 ? `${done}/${entries.length}` : null}
      </span>
    </button>
  )
})

/** The week as one string for each day. Each habit is a note at its hour, and Orbit walks along the string of today. */
export function CalendarStrings({ columns, dayMap, events, selectedDay, nowTime, onSelectDay, displayTime }: Readonly<CalendarStringsProps>) {
  const now = calendarWirePart(nowTime)
  const select = useRef(onSelectDay)
  useEffect(() => { select.current = onSelectDay })
  const onSelect = useCallback((date: string) => select.current(date), [])
  const dayEvents = useMemo(() => eventsByDay(events), [events])
  return (
    <div className="k-strings" data-testid="calendar-strings" style={{ '--count-width': `${calendarWeekCountWidth(columns, dayMap)}px` } as React.CSSProperties}>
      <div className="k-string" aria-hidden="true">
        <small />
        <span className="k-wire k-bare">{CALENDAR_WIRE_MARKS.map((hour) => <em key={hour} style={{ left: percent(calendarWirePart(`${hour}:00`)!) }}>{displayTime(`${String(hour % 24).padStart(2, '0')}:00`)}</em>)}</span>
      </div>
      {columns.map((column) => <DayString key={column.dateStr} column={column} entries={dayMap.get(column.dateStr) ?? NO_ENTRIES} events={dayEvents.get(column.dateStr) ?? NO_EVENTS} selected={selectedDay === column.dateStr} now={column.isToday ? now : null} onSelect={onSelect} />)}
    </div>
  )
}
