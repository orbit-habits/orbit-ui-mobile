'use client'

import { PADDING, SPACING } from '@orbit/shared/theme'


import { PersonalText } from '@/components/ui/personal-text'

import { useOpenHabit } from '@/hooks/use-open-habit'
import { useUIStore } from '@/stores/ui-store'
import { Switch } from '@/components/ui/switch'
import { HabitRowLeading } from '@/components/habits/habit-row-leading'
import { Fragment, useMemo } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useTimeFormat } from '@/hooks/use-time-format'
import {
  formatCalendarDayTitle,
  filterRecurringEntries,
  type CalendarEventsDisplayState,
} from '@orbit/shared/utils'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import type { CalendarSyncEvent } from '@orbit/shared'
import type { StatusRingProps } from '@orbit/shared/contracts/lists'
import { getCalendarEntryMutationKey } from '@orbit/shared/hooks'
import { CheckRow } from '@/components/ui/check-row'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import { PillButton } from '@/components/ui/pill-button'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'
import { CalendarDayEvents } from '@/components/calendar/calendar-day-events'
import { ListRow } from '@/components/ui/list-row'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusRing } from '@/components/ui/status-ring'

interface CalendarDayDetailProps {
  loadingLabel?: string
  dateStr: string | null
  today: string
  entries: CalendarDayEntry[]
  calendarEvents: CalendarSyncEvent[]
  showEventSource?: boolean
  calendarEventsState: CalendarEventsDisplayState
  onRetryCalendarEvents: () => void
  onReconnectCalendarEvents: () => void
  onOpenCalendarImport: (eventId: string | null) => void
  onViewPro: () => void
  onOpenEvents?: () => void
  onOpenHabit?: (habitId: string) => void
  loggable: boolean
  showRecurring: boolean
  pendingEntryStates: ReadonlyMap<string, boolean>
  onEntryChange: (entry: CalendarDayEntry, checked: boolean) => Promise<unknown> | null
  showTitle?: boolean
}

function CalendarEventsSection({ calendarEvents, showEventSource, state, onRetry, onReconnect, onOpenImport, onOpenEvents, onViewPro }: Readonly<{
  calendarEvents: CalendarSyncEvent[]
  showEventSource: boolean
  state: CalendarEventsDisplayState
  onRetry: () => void
  onReconnect: () => void
  onOpenImport: (eventId: string | null) => void
  onViewPro: () => void
  onOpenEvents?: () => void
}>) {
  const t = useTranslations()
  const wide = useIsWideDesktop()
  if (state === 'pro-boundary') return <CapacityNotice
    message={t('calendar.proBoundary.title')}
    body={t('calendar.proBoundary.body')}
    // eslint-disable-next-line local/max-button-words -- #1341 requires the granted calendar boundary action.
    action={<PillButton size="sm" variant={wide ? 'secondary' : 'primary'} onClick={onViewPro}>{t('calendar.proBoundary.action')}</PillButton>}
  />
  if (state === 'not-connected') return <div>
    <ListRow textMode="label" title={t('calendar.calendars.title')} onClick={onReconnect} />
  </div>
  return <div className="flex flex-col gap-2">
    <p className="text-sm font-medium text-[var(--fg-2)]" style={{ margin: SPACING.s0, lineHeight: 1.4 }}>{t('calendar.dayDetail.eventsTitle')}</p>
    {state === 'loading' ? <div className="relative">
      <p aria-hidden="true" className="invisible m-0 text-sm">{t('calendar.dayDetail.noEventsToImport')}</p>
      <div className="absolute inset-0"><Skeleton variant="fill" label={t('calendar.fetchingEvents')} /></div>
    </div> : null}
    {state === 'failed' ? <div className="flex flex-col gap-2"><p role="alert" className="m-0 text-base text-[var(--fg-1)]">{t('calendar.fetchError')}</p><ListRow textMode="label" title={t('common.retry')} onClick={onRetry} /></div> : null}
    {state === 'ready' && calendarEvents.length === 0 ? <p className="m-0 text-sm text-[var(--fg-3)]">{t('calendar.dayDetail.noEventsToImport')}</p> : null}
    {state === 'ready' && calendarEvents.length > 0 ? <CalendarDayEvents calendarEvents={calendarEvents} showEventSource={showEventSource} onOpenImport={onOpenImport} onOpenEvents={onOpenEvents} /> : null}
  </div>
}

type EntryOutcome = {
  ringLabel: string
  status: NonNullable<StatusRingProps['status']>
}

function getEntryOutcome(
  entry: CalendarDayEntry,
  t: ReturnType<typeof useTranslations>,
): EntryOutcome {
  const completed = entry.status === 'completed'

  if (entry.isBadHabit) {
    const label = t(completed ? 'calendar.status.indulged' : 'calendar.status.resisted')
    return {
      ringLabel: entry.status === 'upcoming' ? t('calendar.status.missed') : label,
      status: completed ? 'bad' : entry.status === 'upcoming' ? 'empty' : 'done',
    }
  }

  const label = t(completed ? 'calendar.status.completed' : 'calendar.status.missed')
  return {
    ringLabel: label,
    status: completed ? 'done' : 'empty',
  }
}

function CalendarDayCheckRow({
  disabled,
  entry,
  value,
  isPending,
  pendingChecked,
  onEntryChange,
  onOpenHabit,
}: Readonly<{
  disabled?: boolean
  entry: CalendarDayEntry
  value: string
  isPending: boolean
  pendingChecked: boolean | undefined
  onEntryChange: (entry: CalendarDayEntry, checked: boolean) => Promise<unknown> | null
  onOpenHabit: (habitId: string) => void
}>) {
  const sourceChecked = entry.status === 'completed'
  const displayedChecked = pendingChecked === undefined || pendingChecked === sourceChecked
    ? null
    : pendingChecked
  const checked = displayedChecked ?? sourceChecked

  async function changeChecked(nextChecked: boolean) {
    const entryChange = onEntryChange(entry, nextChecked)
    if (!entryChange) return
    await entryChange.catch(() => {
      // WHY: The log mutation rolls the row back and shows the error toast in its onError: https://github.com/thomasluizon/orbit-tickets/issues/2704
    })
  }

  return (
    <CheckRow
      disabled={disabled}
      leading={<HabitRowLeading title={entry.title} emoji={entry.emoji} emojiSize={22} wellSize={46} wellRadius={12} />}
      label={entry.title}
      textMode="personal"
      variant="calendar-day"
      onOpenLabel={() => onOpenHabit(entry.habitId)}
      checked={checked}
      value={value}
      loading={isPending}
      onChange={(nextChecked) => void changeChecked(nextChecked)}
    />
  )
}

function CalendarDayRows({
  dateStr,
  entries,
  loadingLabel,
  loggable,
  displayTime,
  pendingEntryStates,
  onEntryChange,
  onOpenHabit,
  t,
}: Readonly<{
  dateStr: string
  entries: CalendarDayEntry[]
  loadingLabel?: string
  loggable: boolean
  displayTime: (time: string) => string
  pendingEntryStates: ReadonlyMap<string, boolean>
  onEntryChange: (entry: CalendarDayEntry, checked: boolean) => Promise<unknown> | null
  onOpenHabit: (habitId: string) => void
  t: ReturnType<typeof useTranslations>
}>) {
  return entries.map((entry) => {
    const entryKey = getCalendarEntryMutationKey(dateStr, entry.habitId)
    const outcome = getEntryOutcome(entry, t)
    const value = entry.dueTime ? displayTime(entry.dueTime) : t('calendar.timeGrid.noSetTime')

    const row = loggable ? (
        <CalendarDayCheckRow
          disabled={Boolean(loadingLabel)}
          entry={entry}
          value={value}
          isPending={pendingEntryStates.has(entryKey)}
          pendingChecked={pendingEntryStates.get(entryKey)}
          onEntryChange={onEntryChange}
          onOpenHabit={onOpenHabit}
        />
      ) : (
      // eslint-disable-next-line local/max-button-words -- #1342 requires the existing no-set-time metadata beneath the personal title.
      <button disabled={Boolean(loadingLabel)} type="button" aria-label={`${entry.title}, ${outcome.ringLabel}`} onClick={() => onOpenHabit(entry.habitId)} className="orbit-calendar-day-disclosure relative min-h-[68px] w-full overflow-hidden rounded-[12px] border-0 p-0 bg-transparent text-start">
        <span className="relative flex min-w-0 items-start" style={{ gap: 8, paddingInline: SPACING.s16, paddingBlock: SPACING.s12 }}>
          <HabitRowLeading title={entry.title} emoji={entry.emoji} emojiSize={22} wellSize={46} wellRadius={12} />
          <span className="flex min-w-0 flex-1 flex-col" style={{ gap: 4 }}>
            <PersonalText size="base" tone="fg1">{entry.title}</PersonalText>
            <span className="font-mono text-xs tabular-nums text-[var(--fg-2)]">{value}</span>
          </span>
          <StatusRing status={outcome.status} size={24} label={outcome.ringLabel} />
        </span>
      </button>
    )
    return loadingLabel ? <div key={`${dateStr}:${entry.habitId}`} className="relative">
      <div inert aria-hidden="true" className="invisible">{row}</div>
      <div className="absolute inset-0 flex items-center"><Skeleton variant="settings" rows={1} label={loadingLabel} /></div>
    </div> : <Fragment key={`${dateStr}:${entry.habitId}`}>{row}</Fragment>
  })
}

export function CalendarDayDetail({
  loadingLabel,
  dateStr,
  today,
  entries,
  calendarEvents,
  showEventSource = false,
  calendarEventsState,
  onRetryCalendarEvents,
  onReconnectCalendarEvents,
  onOpenCalendarImport,
  onViewPro,
  onOpenEvents,
  onOpenHabit,
  loggable,
  showRecurring,
  pendingEntryStates,
  onEntryChange,
  showTitle = true,
}: Readonly<CalendarDayDetailProps>) {
  const openHabit = useOpenHabit()
  const setShowRecurring = useUIStore(state => state.setCalendarShowRecurring)
  const t = useTranslations()
  const { displayTime } = useTimeFormat()
  const locale = useLocale()

  const formattedDate = useMemo(() => {
    if (!dateStr) return ''
    return formatCalendarDayTitle(dateStr, locale, today, (date) => t('dates.todayWithDate', { date }))
  }, [dateStr, locale, today, t])

  const filteredEntries = useMemo(
    () => filterRecurringEntries(entries, showRecurring),
    [entries, showRecurring],
  )

  if (!dateStr) return null

  const completedCount = filteredEntries.filter((entry) => entry.status === 'completed').length
  const summary = filteredEntries.length > 0
    ? t('calendar.dayDetail.completionSummary', {
        done: completedCount,
        total: filteredEntries.length,
      })
    : t('calendar.dayDetail.nothingDue')

  const goToDay = (
    // eslint-disable-next-line local/max-button-words -- #927 follows the granted calendar drawing.
    <ListRow
      compact
      href={`/?date=${dateStr}`}
      accessibilityLabel={t('calendar.goToDay')}
      icon="external-link"
      title={t('calendar.goToDay')}
      textMode="label"
      chevron={false}
    />
  )

  const body = (
    <div className="flex flex-col" style={{ gap: 16 }}>
      <div className="flex flex-col" style={{ gap: 4 }}>
        {showTitle ? <h2 className="text-xl font-medium text-[var(--fg-1)]" style={{ margin: SPACING.s0 }}>{formattedDate}</h2> : null}
        <p className="font-mono text-xs text-[var(--fg-3)]" style={{ margin: SPACING.s0, visibility: loadingLabel ? 'hidden' : undefined }}>
          {summary}
        </p>
      </div>
      <Switch label={t('calendar.showRecurringShort')} checked={showRecurring} onChange={setShowRecurring} />
      {!loadingLabel && filteredEntries.length === 0 ? (
        <p className="m-0 text-sm text-[var(--fg-3)]">{t('calendar.noHabitsScheduled')}</p>
      ) : null}
      {loadingLabel || filteredEntries.length > 0 ? (
        <div data-testid={loadingLabel ? 'calendar-day-skeleton' : undefined} className="flex flex-col">
          {loadingLabel && filteredEntries.length === 0 ? <div className="relative">
            <p aria-hidden="true" className="invisible m-0 text-sm">{t('calendar.noHabitsScheduled')}</p>
            <div className="absolute inset-0"><Skeleton variant="fill" label={loadingLabel} /></div>
          </div> : <CalendarDayRows
            dateStr={dateStr}
            entries={filteredEntries}
            loadingLabel={loadingLabel}
            loggable={loggable}
            displayTime={displayTime}
            pendingEntryStates={pendingEntryStates}
            onEntryChange={onEntryChange}
            onOpenHabit={onOpenHabit ?? ((id) => openHabit(id, dateStr))}
            t={t}
          />}
        </div>
      ) : null}
      {goToDay}
      <CalendarEventsSection
        key={dateStr}
        calendarEvents={calendarEvents}
        showEventSource={showEventSource}
        state={calendarEventsState}
        onRetry={onRetryCalendarEvents}
        onReconnect={onReconnectCalendarEvents}
        onOpenImport={onOpenCalendarImport}
        onOpenEvents={onOpenEvents}
        onViewPro={onViewPro}
      />

    </div>
  )



  return (
    <section
      aria-label={formattedDate}
      aria-busy={loadingLabel ? true : undefined}
      data-field-surface="card"
      className="[--habit-row-meta-color:var(--fg-3)] rounded-[var(--r-card)] bg-[var(--bg-card)] shadow-[inset_0_0_0_1px_var(--hairline-ghost)]"
      style={{ padding: PADDING.cardInset }}
    >
      {body}
    </section>
  )
}
