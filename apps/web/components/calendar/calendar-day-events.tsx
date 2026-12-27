'use client'

import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useLocale, useTranslations } from 'next-intl'
import { getDateTimeFormat, parseAPIDate } from '@orbit/shared/utils'
import type { CalendarSyncEvent } from '@orbit/shared'
import { Input } from '@/components/ui/input'
import { ListRow } from '@/components/ui/list-row'
import { Sheet } from '@/components/ui/sheet'
import { useSheetHost } from '@/hooks/use-sheet-host'
import { useTimeFormat } from '@/hooks/use-time-format'
import { plural } from '@orbit/shared/utils/plural'

interface CalendarEventLineProps {
  event: CalendarSyncEvent
  showSource: boolean
  onOpen: () => void
  variant?: 'day' | 'week'
}

/** One event of the calendar of Google: its name at the left and its hour at the right. */
export function CalendarEventLine({ event, showSource, onOpen, variant = 'day' }: Readonly<CalendarEventLineProps>) {
  const t = useTranslations()
  const locale = useLocale()
  const { displayTime } = useTimeFormat()
  const when = event.startTime ? displayTime(event.startTime) : t('calendar.timeGrid.allDay')
  const weekday = event.startDate ? getDateTimeFormat(locale, { weekday: 'long' }).format(parseAPIDate(event.startDate)) : null
  const weekNote = [[weekday, when].filter(Boolean).join(', '), showSource ? event.calendarName : null].filter(Boolean).join(', ')
  return (
    <div data-scene="row" className="k-row">
      <button type="button" className="k-open text-start" onClick={onOpen}>
        {variant === 'week' ? <span aria-hidden="true" className="k-dash" /> : null}
        <span className="k-txt"><b>{event.title}</b>{variant === 'week' ? <small>{weekNote}</small> : showSource && event.calendarName ? <small>{event.calendarName}</small> : null}</span>
        {variant === 'week' ? null : <span className="k-val">{when}</span>}
      </button>
    </div>
  )
}

export function CalendarDayEvents({ calendarEvents, showEventSource, onOpenImport, onOpenEvents, sheetOnly = false, open: controlledOpen, onClose }: Readonly<{
  calendarEvents: CalendarSyncEvent[]
  showEventSource: boolean
  onOpenImport: (eventId: string | null) => void
  onOpenEvents?: () => void
  sheetOnly?: boolean
  open?: boolean
  onClose?: () => void
}>) {
  const t = useTranslations()
  const { sheetRef, closeSheet } = useSheetHost()
  const [localOpen, setLocalOpen] = useAccountScopedState(false)
  const open = controlledOpen ?? localOpen
  const finishClose = () => { setLocalOpen(false); onClose?.() }
  const [query, setQuery] = useAccountScopedState('')
  const [visibleCount, setVisibleCount] = useAccountScopedState(20)
  const matchingEvents = calendarEvents.filter((event) => event.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  const openEvent = (eventId: string) => {
    if (open) closeSheet(() => { finishClose(); onOpenImport(eventId) })
    else onOpenImport(eventId)
  }
  const eventRows = (events: CalendarSyncEvent[]) => events.map((event) => <CalendarEventLine key={event.id} event={event} showSource={showEventSource} onOpen={() => openEvent(event.id)} />)
  return <>
    <div className="k-list">{sheetOnly ? null : eventRows(calendarEvents.slice(0, 3))}</div>
    {!sheetOnly && calendarEvents.length > 3 ? <ListRow textMode="label" title={t('calendar.dayDetail.viewAllEventsLabel')} value={`(${calendarEvents.length})`} accessibilityLabel={t('calendar.dayDetail.viewAllEvents', { count: calendarEvents.length })} onClick={() => (onOpenEvents ?? (() => setLocalOpen(true)))()} /> : null}
    {open ? <Sheet ref={sheetRef} open title={t('calendar.dayDetail.eventsTitle')} onClose={finishClose}>
      <div className="flex flex-col gap-2">
        {calendarEvents.length >= 8 ? <p className="k-cap">{plural(t('calendar.eventsFound', { count: calendarEvents.length }), calendarEvents.length)}</p> : null}
        {calendarEvents.length > 20 ? <Input label={t('calendar.dayDetail.searchEvents')} value={query} onChange={(value) => { setQuery(value); setVisibleCount(20) }} autoComplete="off" name="calendar-event-search" /> : null}
        <div className="k-list">{eventRows(matchingEvents.slice(0, visibleCount))}</div>
        {matchingEvents.length === 0 ? <>
          <p className="k-cap">{t('calendar.dayDetail.noMatchingEvents', { query: query.trim() })}</p>
          <ListRow textMode="label" title={t('calendar.dayDetail.clearEventSearch')} onClick={() => setQuery('')} />
        </> : null}
        {matchingEvents.length > visibleCount ? <ListRow textMode="label" title={t('calendar.showMore')} onClick={() => setVisibleCount((count) => count + 20)} /> : null}
      </div>
    </Sheet> : null}
  </>
}
