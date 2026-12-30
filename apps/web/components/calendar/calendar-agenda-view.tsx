'use client'

import { useCallback, useMemo } from 'react'
import { addDays, eachDayOfInterval } from 'date-fns'
import { useLocale, useTranslations } from 'next-intl'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import type { CalendarSyncEvent } from '@orbit/shared'
import { calendarAgendaItems, calendarEntryOutcome, formatCalendarAgendaHeading, formatAPIDate, formatLocaleDate, parseAPIDate, type CalendarAgendaItem } from '@orbit/shared/utils'
import { Sheet } from '@/components/ui/sheet'
import { PillButton } from '@/components/ui/pill-button'
import { PersonalText } from '@/components/ui/personal-text'
import { VirtualRows } from '@/components/ui/virtual-rows'
import { useViewportMatch } from '@/hooks/use-viewport-match'
import { agendaDayHeight, agendaHourHeight } from '@/lib/row-heights'
import type { RowRoom } from '@/lib/text-lines'
import { habitHref } from '@/hooks/use-open-habit'
import { DetailLink } from '@/components/ui/detail-link'
import { CalendarEntryDetails } from './calendar-entry-details'

interface CalendarAgendaViewProps {
  startDate: Date
  dayMap: ReadonlyMap<string, CalendarDayEntry[]>
  events: readonly CalendarSyncEvent[]
  displayTime: (time: string) => string
  todayKey: string
  nowTime: string | null
  showEventSource: boolean
  onImportEvent: (eventId: string) => void
}

type AgendaRow =
  | { key: string; heading: string; empty: boolean }
  | { key: string; heading?: undefined; dateKey: string; item: CalendarAgendaItem | null }

const DAYS = 7
const NOW_HEIGHT = 68

const eventNote = (source: string, event: CalendarSyncEvent, showEventSource: boolean) => [source, showEventSource ? event.calendarName : null].filter(Boolean).join(', ')

function rowsOf(dateKey: string, heading: string, items: CalendarAgendaItem[], nowTime: string | null): AgendaRow[] {
  const hours: AgendaRow[] = items.map((item) => ({ key: `${dateKey}:${item.key}`, dateKey, item }))
  if (nowTime) {
    const next = items.findIndex((item) => (item.time ?? '99:99') > nowTime)
    hours.splice(next === -1 ? hours.length : next, 0, { key: `${dateKey}:now`, dateKey, item: null })
  }
  return [{ key: dateKey, heading, empty: hours.length === 0 }, ...hours]
}

/** The week as a list of hours. Today has a line at the hour of now. */
export function CalendarAgendaView({ startDate, dayMap, events, displayTime, todayKey, nowTime, showEventSource, onImportEvent }: Readonly<CalendarAgendaViewProps>) {
  const t = useTranslations()
  const locale = useLocale()
  const [selectedEntry, setSelectedEntry] = useAccountScopedState<CalendarDayEntry | null>(null)
  const [selectedEvent, setSelectedEvent] = useAccountScopedState<CalendarSyncEvent | null>(null)
  const start = startDate.getTime()
  const rows = useMemo(() => eachDayOfInterval({ start, end: addDays(start, DAYS - 1) }).flatMap((date) => {
    const key = formatAPIDate(date)
    const heading = formatCalendarAgendaHeading(key, locale, todayKey, (value) => t('dates.todayWithDate', { date: value }))
    return rowsOf(key, heading, calendarAgendaItems(key, dayMap, events), key === todayKey ? nowTime : null)
  }), [start, dayMap, events, locale, todayKey, nowTime, t])
  const wide = useViewportMatch('(min-width: 1024px)')
  const rowHeight = useCallback((row: AgendaRow, room: RowRoom) => {
    if (row.heading !== undefined) return agendaDayHeight({ empty: row.empty, wide })
    if (!row.item) return NOW_HEIGHT
    return row.item.kind === 'habit' ? agendaHourHeight({ title: row.item.entry.title }, room)
      : agendaHourHeight({ title: row.item.event.title, note: eventNote(t('calendar.googleCalendar'), row.item.event, showEventSource) }, room)
  }, [t, wide, showEventSource])
  const renderRow = useCallback((row: AgendaRow) => {
    if (row.heading !== undefined) return <div data-testid="calendar-agenda-day">
      <h2 className="k-where font-normal">{row.heading}</h2>
      {row.empty ? <p className="k-cap">{t('calendar.agenda.empty')}</p> : null}
    </div>
    const { item } = row
    if (!item) return <div className="k-nowline"><time>{displayTime(nowTime ?? '00:00')}</time><i data-scene="nowline" /></div>
    const time = item.time ? displayTime(item.time) : t(item.kind === 'event' ? 'calendar.timeGrid.allDay' : 'calendar.timeGrid.noSetTime')
    if (item.kind === 'habit') return <DetailLink href={habitHref(item.entry.habitId, row.dateKey)} className="k-hour k-press text-start" data-scene="hour" aria-label={t('calendar.entryLabel', { title: item.entry.title, time, status: t(calendarEntryOutcome(item.entry).labelKey) })} onClick={() => setSelectedEntry(item.entry)}><time style={{ width: 96 }}>{time}</time><span className="k-txt"><b><PersonalText unclamped>{item.entry.title}</PersonalText></b></span></DetailLink>
    return <button type="button" className="k-hour k-event k-press text-start" data-scene="hour" onClick={() => setSelectedEvent(item.event)}><time style={{ width: 96 }}>{time}</time><span className="k-txt"><b><PersonalText unclamped>{item.event.title}</PersonalText></b><small>{eventNote(t('calendar.googleCalendar'), item.event, showEventSource)}</small></span></button>
  }, [t, displayTime, nowTime, showEventSource, setSelectedEntry, setSelectedEvent])
  return (
    <div data-testid="calendar-agenda-view">
      <VirtualRows still rows={rows} estimate={rowHeight} renderRow={renderRow} keepKey={`${todayKey}:now`} />
      {selectedEntry ? <CalendarEntryDetails entries={[selectedEntry]} title={t('calendar.entryDetails')} displayTime={displayTime} onClose={() => setSelectedEntry(null)} /> : null}
      {selectedEvent ? (
        <Sheet title={selectedEvent.title} onClose={() => setSelectedEvent(null)}>
          <div className="flex flex-col items-start gap-3">
            <p className="k-lead">{[selectedEvent.startDate ? formatLocaleDate(parseAPIDate(selectedEvent.startDate), locale, { weekday: 'long', day: 'numeric', month: 'long' }) : null, selectedEvent.startTime ? `${displayTime(selectedEvent.startTime)}${selectedEvent.endTime ? ` - ${displayTime(selectedEvent.endTime)}` : ''}` : t('calendar.timeGrid.allDay')].filter(Boolean).join(', ')}</p>
            <p className="k-cap">{eventNote(t('calendar.googleCalendar'), selectedEvent, showEventSource)}</p>
            <PillButton size="sm" onClick={() => { const id = selectedEvent.id; setSelectedEvent(null); onImportEvent(id) }}>{t('calendar.dayDetail.importEvents')}</PillButton>
          </div>
        </Sheet>
      ) : null}
    </div>
  )
}
