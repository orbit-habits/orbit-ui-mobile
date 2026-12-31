import { memo, useCallback, useEffect, useMemo, useRef } from 'react'
import { Pressable, StyleSheet, Text, View, type ListRenderItemInfo } from 'react-native'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import type { CalendarSyncEvent } from '@orbit/shared'
import { CALENDAR_WIRE_MARKS, calendarWeekCountWidth, parseAPIDate, calendarWireNotes, calendarWirePart, eventsByDay, getDateTimeFormat, type CalendarSlideDirection } from '@orbit/shared/utils'
import { useTranslation } from 'react-i18next'
import { LongRows } from '@/components/kit/long-rows'
import { usePaperTokens } from '@/components/kit/paper'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { kitType } from '@/lib/theme'
import { CalendarSlide } from './calendar-slide'
import { EventLine } from './calendar-parts'

export interface TimeGridColumn {
  date: Date
  dateStr: string
  isToday: boolean
  isFuture: boolean
}

interface CalendarWeekViewProps {
  columns: readonly TimeGridColumn[]
  dayMap: Map<string, CalendarDayEntry[]>
  events: readonly CalendarSyncEvent[]
  selectedDay: string | null
  nowTime: string | null
  slideDirection: CalendarSlideDirection | null
  onSelectDay: (dateStr: string) => void
  onOpenEvent: (eventId: string) => void
  showEventSource: boolean
  displayTime: (time: string) => string
  language: string
}

const ORBIT_CLEAR_OF_DAY_NAME = 0.1
const percent = (part: number) => `${Math.round(part * 1000) / 10}%` as const

const eventKey = (event: CalendarSyncEvent) => event.id

const Wire = memo(function Wire({ column, entries, events, now }: Readonly<{ column: TimeGridColumn; entries: CalendarDayEntry[]; events: readonly CalendarSyncEvent[]; now: number | null }>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('wire-now')
  const string = useSceneAnchor(column.isToday ? 'string-now' : 'string')
  const notes = useMemo(() => calendarWireNotes(entries), [entries])
  return (
    <View ref={string} collapsable={false} style={[styles.wire, { backgroundColor: column.isToday ? tokens.fg1 : tokens.bgElev2 }]}>
      {notes.map((note) => <View key={note.habitId} style={[styles.note, { left: percent(note.part), backgroundColor: note.done ? tokens.fg1 : tokens.bg, borderColor: note.done ? tokens.fg1 : tokens.fg3 }]} />)}
      {events.map((event) => {
        const start = calendarWirePart(event.startTime)
        if (start === null) return null
        const end = calendarWirePart(event.endTime) ?? start
        return <View key={event.id} style={[styles.event, { left: percent(start), width: percent(Math.max(0.03, end - start)), backgroundColor: tokens.primaryText }]} />
      })}
      {column.isToday && now !== null ? <View ref={anchor} collapsable={false} style={[styles.now, { left: percent(Math.max(now, ORBIT_CLEAR_OF_DAY_NAME)) }]} /> : null}
    </View>
  )
})

const NO_ENTRIES: CalendarDayEntry[] = []
const NO_EVENTS: CalendarSyncEvent[] = []

const DayString = memo(function DayString({ column, entries, events, selected, now, language, onSelect, countWidth }: Readonly<{ countWidth: number; column: TimeGridColumn; entries: CalendarDayEntry[]; events: readonly CalendarSyncEvent[]; selected: boolean; now: number | null; language: string; onSelect: (dateStr: string) => void }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const done = entries.filter((entry) => entry.status === 'completed').length
  const count = entries.length > 0 ? `${done}/${entries.length}` : ''
  const summary = [
    entries.length > 0 ? t('calendar.dayDetail.completionSummary', { done, total: entries.length }) : t('calendar.dayDetail.nothingDue'),
    events.length > 0 ? t('calendar.eventsFound', { count: events.length }) : null,
  ].filter(Boolean).join(', ')
  return (
    <Pressable testID={`calendar-week-${column.dateStr}-${count}`} accessibilityRole="button" accessibilityLabel={`${getDateTimeFormat(language, { weekday: 'long', day: 'numeric', month: 'long' }).format(column.date)}: ${summary}`} accessibilityState={{ selected }} onPress={() => onSelect(column.dateStr)} style={styles.string}>
      <View style={styles.label}>
        <Text style={[kitType.note, { color: column.isToday ? tokens.primaryText : tokens.fg3, lineHeight: 14 }]}>{getDateTimeFormat(language, { weekday: 'short' }).format(column.date).replace('.', '')}</Text>
        <Text style={[kitType.dayNumber, { color: tokens.fg1 }]}>{column.date.getDate()}</Text>
      </View>
      <Wire column={column} entries={entries} events={events} now={now} />
      <Text style={[kitType.note, styles.count, { width: countWidth, color: done === entries.length ? tokens.fg1 : tokens.fg3 }]}>{count}</Text>
    </Pressable>
  )
})

/** The week as one string for each day. Each habit is a note at its hour, and Orbit walks along the string of today. */
export function CalendarWeekView({ columns, dayMap, events, selectedDay, nowTime, slideDirection, onSelectDay, onOpenEvent, showEventSource, displayTime, language }: Readonly<CalendarWeekViewProps>) {
  const { t, i18n } = useTranslation()
  const tokens = usePaperTokens()
  const select = useRef(onSelectDay)
  useEffect(() => { select.current = onSelectDay })
  const onSelect = useCallback((date: string) => select.current(date), [])
  const dayEvents = useMemo(() => eventsByDay(events), [events])
  const countWidth = calendarWeekCountWidth(columns, dayMap)
  const first = columns[0]?.dateStr ?? ''
  const last = columns.at(-1)?.dateStr ?? ''
  const weekEvents = useMemo(() => events.filter((event) => event.startDate && event.startDate >= first && event.startDate <= last), [events, first, last])
  const renderEvent = ({ item: event }: ListRenderItemInfo<CalendarSyncEvent>) => <EventLine title={event.title} dash note={[[event.startDate ? getDateTimeFormat(i18n.language, { weekday: 'long' }).format(parseAPIDate(event.startDate)) : null, event.startTime ? displayTime(event.startTime) : t('calendar.timeGrid.allDay')].filter(Boolean).join(', '), showEventSource ? event.calendarName : null].filter(Boolean).join(', ')} onOpen={() => onOpenEvent(event.id)} />
  const now = calendarWirePart(nowTime)
  return (
    <CalendarSlide direction={slideDirection} stepKey={first} testID="calendar-week-strings">
      <View style={[styles.marks, { marginRight: countWidth }]} accessible={false}>
        <View style={styles.label} />
        <View style={styles.markWire}>{CALENDAR_WIRE_MARKS.map((hour) => <Text key={hour} style={[kitType.note, styles.mark, hour === 24 && styles.markEnd, { left: percent(calendarWirePart(`${hour}:00`) ?? 0), color: tokens.fg3 }]}>{displayTime(`${String(hour % 24).padStart(2, '0')}:00`)}</Text>)}</View>
      </View>
      {columns.map((column) => <DayString countWidth={countWidth} key={column.dateStr} column={column} entries={dayMap.get(column.dateStr) ?? NO_ENTRIES} events={dayEvents.get(column.dateStr) ?? NO_EVENTS} selected={selectedDay === column.dateStr} now={column.isToday ? now : null} language={language} onSelect={onSelect} />)}
      {weekEvents.length > 0 ? <View style={styles.events}><LongRows rows={weekEvents} keyOf={eventKey} renderRow={renderEvent} /></View> : null}
    </CalendarSlide>
  )
}

const styles = StyleSheet.create({
  marks: { flexDirection: 'row', alignItems: 'center', height: 26 },
  label: { width: 34, marginRight: 16 },
  markWire: { flex: 1, height: 14 },
  mark: { position: 'absolute', top: 0, width: 48, marginLeft: -24, textAlign: 'center' },
  markEnd: { marginLeft: -48, textAlign: 'right' },
  string: { flexDirection: 'row', alignItems: 'center', height: 52 },
  count: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  wire: { flex: 1, height: 2, borderRadius: 1 },
  note: { position: 'absolute', top: -4, width: 10, height: 10, marginLeft: -4, borderRadius: 5, borderWidth: 2 },
  event: { position: 'absolute', top: -1, height: 4, borderRadius: 2 },
  now: { position: 'absolute', top: 0, width: 1, height: 1 },
  events: { marginTop: 24 },
})
