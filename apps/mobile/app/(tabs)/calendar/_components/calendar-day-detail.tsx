/* eslint-disable local/max-button-words -- a row label holds the name of an item, not a command */
import { useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { TFunction } from 'i18next'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import type { CalendarSyncEvent } from '@orbit/shared'
import { getCalendarEntryMutationKey } from '@orbit/shared/hooks'
import { calendarEntryOutcome, type CalendarEventsDisplayState } from '@orbit/shared/utils'
import { useOpenHabit } from '@/hooks/use-open-habit'
import { ListRow } from '@/components/ui/list-row'
import { PillButton } from '@/components/ui/pill-button'
import type { createTokensV2 } from '@/lib/theme'
import { CalendarDayEvents } from './calendar-day-events'
import { HabitLine, Note, Where } from './calendar-parts'

interface CalendarDayDetailProps {
  loadingLabel?: string
  selectedDate: string
  title: string
  showTitle?: boolean
  filteredEntries: CalendarDayEntry[]
  calendarEvents: CalendarSyncEvent[]
  showEventSource?: boolean
  calendarEventsState: CalendarEventsDisplayState
  onRetryCalendarEvents: () => void
  onReconnectCalendarEvents?: () => void
  onOpenCalendarImport: (eventId: string | null) => void
  onViewPro: () => void
  onCreateHabit?: () => void
  createRefused?: boolean
  onOpenEvents?: () => void
  onOpenHabit?: (habitId: string) => void
  completedCount: number
  loggable: boolean
  pendingEntryStates: ReadonlyMap<string, boolean>
  onEntryChange: (entry: CalendarDayEntry, checked: boolean) => Promise<unknown> | null
  onGoToDay: () => void
  displayTime: (time: string) => string
  t: TFunction
  tokens: ReturnType<typeof createTokensV2>
}

function EventsSection({ calendarEvents, showEventSource, state, onRetry, onOpenImport, onOpenEvents, onViewPro, displayTime, t }: Readonly<Pick<CalendarDayDetailProps, 'calendarEvents' | 'onRetryCalendarEvents' | 'onOpenCalendarImport' | 'onOpenEvents' | 'onViewPro' | 'displayTime' | 't'> & { showEventSource: boolean; state: CalendarEventsDisplayState; onRetry: () => void; onOpenImport: (eventId: string | null) => void }>) {
  if (state === 'pro-boundary') return (
    <View style={{ gap: 12, alignItems: 'flex-start' }}>
      <Note>{`${t('calendar.proBoundary.title')} ${t('calendar.proBoundary.body')}`}</Note>
      <PillButton size="sm" onClick={onViewPro}>{t('calendar.proBoundary.action')}</PillButton>
    </View>
  )
  if (state === 'not-connected') return null
  return (
    <View>
      <Where>{t('calendar.dayDetail.eventsTitle')}</Where>
      {state === 'loading' ? <Note>{t('calendar.fetchingEvents')}</Note> : null}
      {state === 'failed' ? <><Note>{t('calendar.fetchError')}</Note><ListRow textMode="label" title={t('common.retry')} accessibilityLabel={t('common.retry')} onClick={onRetry} /></> : null}
      {state === 'ready' && calendarEvents.length === 0 ? <Note>{t('calendar.dayDetail.noEventsToImport')}</Note> : null}
      {state === 'ready' && calendarEvents.length > 0 ? <CalendarDayEvents calendarEvents={calendarEvents} showEventSource={showEventSource} onOpenImport={onOpenImport} onOpenEvents={onOpenEvents} t={t} displayTime={displayTime} /> : null}
    </View>
  )
}

/** The day that the person chose: its habits with the round check, then what is on the calendar of Google. */
export function CalendarDayDetail({
  loadingLabel, selectedDate, title, showTitle = true, filteredEntries, calendarEvents, showEventSource = false, calendarEventsState, onRetryCalendarEvents,
  onOpenCalendarImport, onViewPro, onCreateHabit, createRefused = false, onOpenEvents, onOpenHabit, completedCount, loggable, pendingEntryStates, onEntryChange, onGoToDay, displayTime, t,
}: Readonly<CalendarDayDetailProps>) {
  const openHabit = useOpenHabit()
  const summary = filteredEntries.length > 0 ? t('calendar.dayDetail.completionSummary', { done: completedCount, total: filteredEntries.length }) : t('calendar.dayDetail.nothingDue')
  const open = onOpenHabit ?? ((id: string) => openHabit(id, selectedDate))
  const rows = useMemo(() => filteredEntries, [filteredEntries])
  return (
    <View accessibilityLabel={title} accessibilityState={{ busy: Boolean(loadingLabel) }} testID="calendar-day-detail">
      {showTitle ? <Where>{title}</Where> : null}
      {loadingLabel ? <Note>{loadingLabel}</Note> : <Text accessible style={styles.summary}>{summary}</Text>}
      {!loadingLabel && rows.length === 0 ? <Note>{t('calendar.noHabitsScheduled')}</Note> : null}
      {!loadingLabel && rows.length === 0 && onCreateHabit ? <PillButton variant="ghost" onClick={onCreateHabit}>{t('habits.createHabit')}</PillButton> : null}
      {!loadingLabel && rows.length === 0 && createRefused ? <Note>{t('offline.create.reason')}</Note> : null}
      {rows.map((entry) => {
        const key = getCalendarEntryMutationKey(selectedDate, entry.habitId)
        const outcome = calendarEntryOutcome(entry)
        const checked = pendingEntryStates.get(key) ?? entry.status === 'completed'
        return (
          <HabitLine
            key={`${selectedDate}:${entry.habitId}`}
            title={entry.title}
            emoji={entry.emoji}
            meta={entry.dueTime ? displayTime(entry.dueTime) : ''}
            checked={checked}
            bad={outcome.status === 'bad'}
            statusLabel={t(outcome.labelKey)}
            loading={pendingEntryStates.has(key)}
            disabled={Boolean(loadingLabel)}
            onCheck={loggable ? (next) => { void onEntryChange(entry, next)?.catch(() => undefined) } : undefined}
            onOpen={() => open(entry.habitId)}
          />
        )
      })}
      <ListRow compact textMode="label" icon="external-link" title={t('calendar.goToDay')} accessibilityLabel={t('calendar.goToDay')} chevron={false} onClick={onGoToDay} />
      <EventsSection calendarEvents={calendarEvents} showEventSource={showEventSource} state={calendarEventsState} onRetry={onRetryCalendarEvents} onOpenImport={onOpenCalendarImport} onOpenEvents={onOpenEvents} onViewPro={onViewPro} displayTime={displayTime} t={t} onRetryCalendarEvents={onRetryCalendarEvents} onOpenCalendarImport={onOpenCalendarImport} />
    </View>
  )
}

const styles = StyleSheet.create({
  summary: { position: 'absolute', width: 1, height: 1, opacity: 0 },
})
