'use client'

import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import type { CalendarSyncEvent } from '@orbit/shared'
import { CalendarSlide } from './calendar-slide'
import { CalendarStrings, type TimeGridColumn } from './calendar-strings'
import { CalendarEventLine } from './calendar-day-events'
import type { CalendarSlideDirection } from '@orbit/shared/utils'

interface CalendarWeekViewProps {
  columns: ReadonlyArray<TimeGridColumn>
  dayMap: Map<string, CalendarDayEntry[]>
  events: readonly CalendarSyncEvent[]
  selectedDay: string | null
  nowTime: string | null
  slideDirection: CalendarSlideDirection | null
  onSelectDay: (dateStr: string) => void
  onOpenEvent: (eventId: string) => void
  showEventSource: boolean
  displayTime: (time: string) => string
}

/** Week view: one string for each day, and below it the events of the week. */
export function CalendarWeekView({ columns, dayMap, events, selectedDay, nowTime, slideDirection, onSelectDay, onOpenEvent, showEventSource, displayTime }: Readonly<CalendarWeekViewProps>) {
  const weekKey = columns[0]?.dateStr ?? 'week'
  const first = columns[0]?.dateStr ?? ''
  const last = columns.at(-1)?.dateStr ?? ''
  const weekEvents = events.filter((event) => event.startDate && event.startDate >= first && event.startDate <= last)
  return (
    <CalendarSlide direction={slideDirection} stepKey={weekKey}>
      <CalendarStrings key={weekKey} columns={columns} dayMap={dayMap} events={events} selectedDay={selectedDay} nowTime={nowTime} onSelectDay={onSelectDay} displayTime={displayTime} />
      {weekEvents.length > 0 ? <div className="k-list" style={{ marginTop: 24 }}>{weekEvents.map((event) => <CalendarEventLine key={event.id} variant="week" event={event} showSource={showEventSource} onOpen={() => onOpenEvent(event.id)} />)}</div> : null}
    </CalendarSlide>
  )
}
