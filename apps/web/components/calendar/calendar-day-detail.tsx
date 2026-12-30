'use client'

import { useMemo } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { habitHref, useOpenHabit } from '@/hooks/use-open-habit'
import { useTimeFormat } from '@/hooks/use-time-format'
import { calendarEntryOutcome, formatCalendarDayTitle, filterRecurringEntries, type CalendarEventsDisplayState } from '@orbit/shared/utils'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import type { CalendarSyncEvent } from '@orbit/shared'
import { getCalendarEntryMutationKey } from '@orbit/shared/hooks'
import { PillButton } from '@/components/ui/pill-button'
import { CalendarDayEvents } from '@/components/calendar/calendar-day-events'
import { CalendarHabitRow } from '@/components/calendar/calendar-habit-row'
import { RetryWay } from '@/components/kit/ways'
import { ListRow } from '@/components/ui/list-row'
import { VirtualRows } from '@/components/ui/virtual-rows'
import { dayHabitHeight } from '@/lib/row-heights'
import type { RowRoom } from '@/lib/text-lines'

const rowHeight = ({ entry }: { entry: CalendarDayEntry }, room: RowRoom) => dayHabitHeight({ title: entry.title, timed: Boolean(entry.dueTime) }, room)

interface CalendarDayDetailProps {
  loadingLabel?: string
  onRetryDay?: () => void
  dateStr: string | null
  today: string
  entries: CalendarDayEntry[]
  calendarEvents: CalendarSyncEvent[]
  showEventSource?: boolean
  calendarEventsState: CalendarEventsDisplayState
  onRetryCalendarEvents: () => void
  onOpenCalendarImport: (eventId: string | null) => void
  onViewPro: () => void
  onCreateHabit?: () => void
  createRefused?: boolean
  onOpenEvents?: () => void
  onOpenHabit?: (habitId: string) => void
  loggable: boolean
  showRecurring: boolean
  pendingEntryStates: ReadonlyMap<string, boolean>
  onEntryChange: (entry: CalendarDayEntry, checked: boolean) => Promise<unknown> | null
  showTitle?: boolean
}

function CalendarEventsSection({ calendarEvents, showEventSource, state, onRetry, onOpenImport, onOpenEvents, onViewPro }: Readonly<{
  calendarEvents: CalendarSyncEvent[]
  showEventSource: boolean
  state: CalendarEventsDisplayState
  onRetry: () => void
  onOpenImport: (eventId: string | null) => void
  onViewPro: () => void
  onOpenEvents?: () => void
}>) {
  const t = useTranslations()
  if (state === 'pro-boundary') return <div className="flex flex-col items-start gap-3 pb-4 lg:order-first">
    <p className="k-cap">{t('calendar.proBoundary.title')} {t('calendar.proBoundary.body')}</p>
    <PillButton size="sm" onClick={onViewPro}>{t('calendar.proBoundary.action')}</PillButton>
  </div>
  if (state === 'not-connected') return null
  return <div>
    <p className="k-where">{t('calendar.dayDetail.eventsTitle')}</p>
    {state === 'loading' ? <p role="status" className="k-cap">{t('calendar.fetchingEvents')}</p> : null}
    {state === 'failed' ? <><p role="alert" className="k-err">{t('calendar.fetchError')}</p><RetryWay label={t('common.retry')} onRetry={onRetry} /></> : null}
    {state === 'ready' && calendarEvents.length === 0 ? <p className="k-cap">{t('calendar.dayDetail.noEventsToImport')}</p> : null}
    {state === 'ready' && calendarEvents.length > 0 ? <CalendarDayEvents calendarEvents={calendarEvents} showEventSource={showEventSource} onOpenImport={onOpenImport} onOpenEvents={onOpenEvents} /> : null}
  </div>
}

/** The day that the person chose: its habits with the round check, then what is on the calendar of Google. */
export function CalendarDayDetail({
  loadingLabel, onRetryDay, dateStr, today, entries, calendarEvents, showEventSource = false, calendarEventsState, onRetryCalendarEvents,
  onOpenCalendarImport, onViewPro, onCreateHabit, createRefused = false, onOpenEvents, onOpenHabit, loggable, showRecurring, pendingEntryStates, onEntryChange, showTitle = true,
}: Readonly<CalendarDayDetailProps>) {
  const openHabit = useOpenHabit()
  const t = useTranslations()
  const { displayTime } = useTimeFormat()
  const locale = useLocale()
  const formattedDate = useMemo(() => (dateStr ? formatCalendarDayTitle(dateStr, locale, today, (date) => t('dates.todayWithDate', { date })) : ''), [dateStr, locale, today, t])
  const filteredEntries = useMemo(() => filterRecurringEntries(entries, showRecurring), [entries, showRecurring])
  const rows = useMemo(() => filteredEntries.map((entry) => ({ key: `${dateStr}:${entry.habitId}`, entry })), [filteredEntries, dateStr])
  if (!dateStr) return null
  const completedCount = filteredEntries.filter((entry) => entry.status === 'completed').length
  const summary = filteredEntries.length > 0 ? t('calendar.dayDetail.completionSummary', { done: completedCount, total: filteredEntries.length }) : t('calendar.dayDetail.nothingDue')
  const waiting = Boolean(loadingLabel || onRetryDay)
  const open = onOpenHabit ?? ((id: string) => openHabit(id, dateStr))
  return (
    <section aria-label={formattedDate} aria-busy={loadingLabel ? true : undefined} data-testid="calendar-day-detail" className="lg:flex lg:flex-col">
      {showTitle ? <p className="k-where">{formattedDate}</p> : null}
      {loadingLabel ? <p role="status" className="k-cap">{loadingLabel}</p> : onRetryDay ? null : <p className="sr-only">{summary}</p>}
      {onRetryDay && !loadingLabel ? <><p role="alert" className="k-err">{t('calendar.loadError')}</p><RetryWay label={t('common.retry')} onRetry={onRetryDay} /></> : null}
      {!waiting && filteredEntries.length === 0 ? <p className="k-cap">{t('calendar.noHabitsScheduled')}</p> : null}
      {!waiting && filteredEntries.length === 0 && onCreateHabit ? <PillButton variant="ghost" onClick={onCreateHabit}>{t('habits.createHabit')}</PillButton> : null}
      {!waiting && filteredEntries.length === 0 && createRefused ? <p role="alert" className="k-cap">{t('offline.create.reason')}</p> : null}
      <div className="k-list">
        <VirtualRows still rows={rows} estimate={rowHeight} renderRow={({ entry }) => {
          const key = getCalendarEntryMutationKey(dateStr, entry.habitId)
          const outcome = calendarEntryOutcome(entry)
          return (
            <CalendarHabitRow
              href={habitHref(entry.habitId, dateStr)}
              title={entry.title}
              emoji={entry.emoji}
              meta={entry.dueTime ? displayTime(entry.dueTime) : ''}
              checked={pendingEntryStates.get(key) ?? entry.status === 'completed'}
              bad={outcome.status === 'bad'}
              statusLabel={t(outcome.labelKey)}
              loading={pendingEntryStates.has(key)}
              disabled={Boolean(loadingLabel)}
              onCheck={loggable ? (next) => { void onEntryChange(entry, next)?.catch(() => null) } : undefined}
              onOpen={() => open(entry.habitId)}
            />
          )
        }} />
      </div>
      {/* eslint-disable-next-line local/max-button-words -- follows the calendar day detail layout. */}
      <ListRow compact href={`/?date=${dateStr}`} accessibilityLabel={t('calendar.goToDay')} icon="external-link" title={t('calendar.goToDay')} textMode="label" chevron={false} />
      <CalendarEventsSection
        key={dateStr}
        calendarEvents={calendarEvents}
        showEventSource={showEventSource}
        state={calendarEventsState}
        onRetry={onRetryCalendarEvents}
        onOpenImport={onOpenCalendarImport}
        onOpenEvents={onOpenEvents}
        onViewPro={onViewPro}
      />
    </section>
  )
}
