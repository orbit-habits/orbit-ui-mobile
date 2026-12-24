'use client'

import { addDays, eachDayOfInterval } from 'date-fns'
import { useLocale, useTranslations } from 'next-intl'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import type { CalendarSyncEvent } from '@orbit/shared'
import { calendarEntryOutcome, formatCalendarAgendaHeading, formatAPIDate, formatLocaleDate, orderCalendarDayEntries, parseAPIDate } from '@orbit/shared/utils'
import { Sheet } from '@/components/ui/sheet'
import { PillButton } from '@/components/ui/pill-button'
import { PersonalText } from '@/components/ui/personal-text'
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

type AgendaItem =
  | { kind: 'habit'; key: string; time: string | null; entry: CalendarDayEntry }
  | { kind: 'event'; key: string; time: string | null; event: CalendarSyncEvent }

const byTime = (a: AgendaItem, b: AgendaItem) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99')

function itemsOf(dateKey: string, dayMap: ReadonlyMap<string, CalendarDayEntry[]>, events: readonly CalendarSyncEvent[]): AgendaItem[] {
  const habits: AgendaItem[] = orderCalendarDayEntries(dayMap.get(dateKey) ?? []).map((entry) => ({ kind: 'habit', key: entry.habitId, time: entry.dueTime ?? null, entry }))
  const dated: AgendaItem[] = events.filter((event) => event.startDate === dateKey).map((event) => ({ kind: 'event', key: `event-${event.id}`, time: event.startTime, event }))
  return [...habits, ...dated].sort(byTime)
}

/** The week as a list of hours. Today has a line at the hour of now. */
export function CalendarAgendaView({ startDate, dayMap, events, displayTime, todayKey, nowTime, showEventSource, onImportEvent }: Readonly<CalendarAgendaViewProps>) {
  const t = useTranslations()
  const locale = useLocale()
  const [selectedEntry, setSelectedEntry] = useAccountScopedState<CalendarDayEntry | null>(null)
  const [selectedEvent, setSelectedEvent] = useAccountScopedState<CalendarSyncEvent | null>(null)
  const dates = eachDayOfInterval({ start: startDate, end: addDays(startDate, 6) })
  return (
    <div data-testid="calendar-agenda-view">
      {dates.map((date) => {
        const key = formatAPIDate(date)
        const items = itemsOf(key, dayMap, events)
        const line = key === todayKey && nowTime ? items.findIndex((item) => (item.time ?? '99:99') > nowTime) : -2
        const nowLine = <div key="now" className="k-nowline" data-scene="nowline"><time>{displayTime(nowTime ?? '00:00')}</time></div>
        return (
          <section key={key} data-testid="calendar-agenda-day" aria-label={formatCalendarAgendaHeading(key, locale, todayKey, (value) => t('dates.todayWithDate', { date: value }))}>
            <p className="k-where">{formatCalendarAgendaHeading(key, locale, todayKey, (value) => t('dates.todayWithDate', { date: value }))}</p>
            {items.length === 0 && line === -2 ? <p className="k-cap">{t('calendar.agenda.empty')}</p> : null}
            {items.map((item, index) => {
              const time = item.time ? displayTime(item.time) : t('calendar.timeGrid.noSetTime')
              const row = item.kind === 'habit'
                ? <button key={item.key} type="button" className="k-hour k-press text-start" data-scene="hour" aria-label={t('calendar.entryLabel', { title: item.entry.title, time, status: t(calendarEntryOutcome(item.entry).labelKey) })} onClick={() => setSelectedEntry(item.entry)}><time style={{ width: 96 }}>{time}</time><span className="k-txt"><b><PersonalText unclamped>{item.entry.title}</PersonalText></b></span></button>
                : <button key={item.key} type="button" className="k-hour k-event k-press text-start" data-scene="hour" onClick={() => setSelectedEvent(item.event)}><time style={{ width: 96 }}>{time}</time><span className="k-txt"><b><PersonalText unclamped>{item.event.title}</PersonalText></b><small>{[t('calendar.googleCalendar'), showEventSource ? item.event.calendarName : null].filter(Boolean).join(', ')}</small></span></button>
              return line === index ? [nowLine, row] : row
            })}
            {line === -1 ? nowLine : null}
          </section>
        )
      })}
      {selectedEntry ? <CalendarEntryDetails entries={[selectedEntry]} title={t('calendar.entryDetails')} displayTime={displayTime} onClose={() => setSelectedEntry(null)} /> : null}
      {selectedEvent ? (
        <Sheet title={selectedEvent.title} onClose={() => setSelectedEvent(null)}>
          <div className="flex flex-col items-start gap-3">
            <p className="k-lead">{[selectedEvent.startDate ? formatLocaleDate(parseAPIDate(selectedEvent.startDate), locale, { weekday: 'long', day: 'numeric', month: 'long' }) : null, selectedEvent.startTime ? `${displayTime(selectedEvent.startTime)}${selectedEvent.endTime ? ` - ${displayTime(selectedEvent.endTime)}` : ''}` : t('calendar.timeGrid.allDay')].filter(Boolean).join(', ')}</p>
            <p className="k-cap">{[t('calendar.googleCalendar'), showEventSource ? selectedEvent.calendarName : null].filter(Boolean).join(', ')}</p>
            <PillButton size="sm" onClick={() => { const id = selectedEvent.id; setSelectedEvent(null); onImportEvent(id) }}>{t('calendar.dayDetail.importEvents')}</PillButton>
          </div>
        </Sheet>
      ) : null}
    </div>
  )
}
