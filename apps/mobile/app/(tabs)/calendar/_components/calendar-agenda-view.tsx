/* eslint-disable local/max-button-words -- a row label holds the name of an item, not a command */
import { useCallback, useMemo } from 'react'
import { addDays, eachDayOfInterval } from 'date-fns'
import { Pressable, StyleSheet, Text, View, type ListRenderItemInfo } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import type { CalendarSyncEvent } from '@orbit/shared'
import { calendarEntryOutcome, formatAPIDate, formatCalendarAgendaHeading, formatLocaleDate, orderCalendarDayEntries, parseAPIDate } from '@orbit/shared/utils'
import { LongRows } from '@/components/kit/long-rows'
import { usePaperTokens, useSheetTokens } from '@/components/kit/paper'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { PillButton } from '@/components/ui/pill-button'
import { Sheet } from '@/components/ui/sheet'
import { kitType } from '@/lib/theme'
import { CalendarEntryDetails } from './calendar-entry-details'
import { Note, Where } from './calendar-parts'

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
  | { kind: 'now'; key: string; time: string }

const keyOf = (item: AgendaItem) => item.key

const byTime = (a: AgendaItem, b: AgendaItem) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99')

function itemsOf(dateKey: string, dayMap: ReadonlyMap<string, CalendarDayEntry[]>, events: readonly CalendarSyncEvent[]): AgendaItem[] {
  const habits: AgendaItem[] = orderCalendarDayEntries(dayMap.get(dateKey) ?? []).map((entry) => ({ kind: 'habit', key: entry.habitId, time: entry.dueTime ?? null, entry }))
  const dated: AgendaItem[] = events.filter((event) => event.startDate === dateKey).map((event) => ({ kind: 'event', key: `event-${event.id}`, time: event.startTime, event }))
  return [...habits, ...dated].sort(byTime)
}

function withNow(items: AgendaItem[], nowTime: string | null): AgendaItem[] {
  if (!nowTime) return items
  const next = items.findIndex((item) => (item.time ?? '99:99') > nowTime)
  const line: AgendaItem = { kind: 'now', key: 'now', time: nowTime }
  return next === -1 ? [...items, line] : [...items.slice(0, next), line, ...items.slice(next)]
}

function NowLine({ time }: Readonly<{ time: string }>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('nowline')
  return <View ref={anchor} collapsable={false} style={styles.now}><Text style={[styles.time, { color: tokens.primaryText }]}>{time}</Text><View style={[styles.rule, { backgroundColor: tokens.primaryText }]} /></View>
}

/** The week as a list of hours. Today has a line at the hour of now. */
export function CalendarAgendaView({ startDate, dayMap, events, displayTime, todayKey, nowTime, showEventSource, onImportEvent }: Readonly<CalendarAgendaViewProps>) {
  const { t, i18n } = useTranslation()
  const tokens = usePaperTokens()
  const sheet = useSheetTokens()
  const [selectedEntry, setSelectedEntry] = useAccountScopedState<CalendarDayEntry | null>(null)
  const [selectedEvent, setSelectedEvent] = useAccountScopedState<CalendarSyncEvent | null>(null)
  const days = useMemo(() => eachDayOfInterval({ start: startDate, end: addDays(startDate, 6) }).map((date) => {
    const key = formatAPIDate(date)
    return { key, items: itemsOf(key, dayMap, events) }
  }), [startDate, dayMap, events])
  const renderItem = useCallback(({ item }: ListRenderItemInfo<AgendaItem>) => {
    if (item.kind === 'now') return <NowLine time={displayTime(item.time)} />
    const time = item.time ? displayTime(item.time) : t(item.kind === 'event' ? 'calendar.timeGrid.allDay' : 'calendar.timeGrid.noSetTime')
    const habit = item.kind === 'habit'
    const title = habit ? item.entry.title : item.event.title
    const label = habit ? t('calendar.entryLabel', { title, time, status: t(calendarEntryOutcome(item.entry).labelKey) }) : `${title}, ${time}`
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => (habit ? setSelectedEntry(item.entry) : setSelectedEvent(item.event))} style={styles.hour}>
        <Text style={[styles.time, { color: tokens.fg3 }]}>{time}</Text>
        <View style={styles.text}>
          <Text style={[kitType.row, { color: habit ? tokens.fg1 : tokens.primaryText }]}>{title}</Text>
          {habit ? null : <Text style={[kitType.note, { color: tokens.fg3 }]}>{[t('calendar.googleCalendar'), showEventSource ? item.event.calendarName : null].filter(Boolean).join(', ')}</Text>}
        </View>
      </Pressable>
    )
  }, [displayTime, setSelectedEntry, setSelectedEvent, showEventSource, t, tokens])
  return (
    <View testID="calendar-agenda-view">
      {days.map(({ key, items }) => {
        const now = key === todayKey ? nowTime : null
        return (
          <View key={key} testID="calendar-agenda-day">
            <Where>{formatCalendarAgendaHeading(key, i18n.language, todayKey, (value) => t('dates.todayWithDate', { date: value }))}</Where>
            {items.length === 0 && !now ? <Note>{t('calendar.agenda.empty')}</Note> : null}
            <LongRows rows={now ? withNow(items, now) : items} keyOf={keyOf} renderRow={renderItem} />
          </View>
        )
      })}
      {selectedEntry ? <CalendarEntryDetails entries={[selectedEntry]} title={t('calendar.entryDetails')} displayTime={displayTime} onClose={() => setSelectedEntry(null)} /> : null}
      {selectedEvent ? (
        <Sheet title={selectedEvent.title} onClose={() => setSelectedEvent(null)}>
          <View style={styles.details}>
            <Text style={[kitType.lead, { color: sheet.fg1 }]}>{[selectedEvent.startDate ? formatLocaleDate(parseAPIDate(selectedEvent.startDate), i18n.language, { weekday: 'long', day: 'numeric', month: 'long' }) : null, selectedEvent.startTime ? `${displayTime(selectedEvent.startTime)}${selectedEvent.endTime ? ` - ${displayTime(selectedEvent.endTime)}` : ''}` : t('calendar.timeGrid.allDay')].filter(Boolean).join(', ')}</Text>
            <Text style={[kitType.note, { color: sheet.fg3 }]}>{[t('calendar.googleCalendar'), showEventSource ? selectedEvent.calendarName : null].filter(Boolean).join(', ')}</Text>
            <PillButton size="sm" onClick={() => { const id = selectedEvent.id; setSelectedEvent(null); onImportEvent(id) }}>{t('calendar.dayDetail.importEvents')}</PillButton>
          </View>
        </Sheet>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  hour: { flexDirection: 'row', alignItems: 'center', minHeight: 58 },
  time: { width: 96, fontFamily: 'Geist_400Regular', fontSize: 14, fontVariant: ['tabular-nums'] },
  text: { flex: 1, gap: 0 },
  now: { flexDirection: 'row', alignItems: 'center', height: 18, marginTop: 24, marginBottom: 8 },
  rule: { flex: 1, height: 2, borderRadius: 1 },
  details: { gap: 12, alignItems: 'flex-start' },
})
