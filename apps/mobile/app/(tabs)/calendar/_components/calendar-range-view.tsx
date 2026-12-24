import { useCallback, useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, View, type ListRenderItemInfo } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import { calendarDayShare, calendarEntryOutcome, formatCalendarDayTitle, formatCalendarSpanLong, getDateTimeFormat, orderCalendarDayEntries, type CalendarMonthDay, type CalendarRangeModel } from '@orbit/shared/utils'
import { useRouter } from 'expo-router'
import { LongRows } from '@/components/kit/long-rows'
import { usePaperTokens } from '@/components/kit/paper'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { Calendar } from '@/components/ui/icons'
import { kitType } from '@/lib/theme'
import { HabitLine, Where } from './calendar-parts'

interface CalendarRangeViewProps {
  model: CalendarRangeModel
  rangeLabel: string
  dayMap: Map<string, CalendarDayEntry[]>
  todayKey: string
  displayTime: (time: string) => string
  language: string
  onPick: () => void
}

const entryKey = (entry: CalendarDayEntry) => entry.habitId

function RangeDay({ day, index, state, share, selected, label, onPress }: Readonly<{ day: CalendarMonthDay; index: number; state: 'now' | 'done' | 'rest'; share: number | null; selected: boolean; label: string; onPress: () => void }>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('snake-day', index)
  const full = state === 'done' && share === 1
  const paint = state === 'now' ? { backgroundColor: tokens.primary } : state === 'done' ? { backgroundColor: tokens.fg1, transform: [{ scale: full ? 1 : 0.6 }] } : { borderWidth: 2, borderColor: tokens.fg4 }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }} onPress={onPress} style={styles.cell}>
      <View ref={state === 'now' ? anchor : undefined} collapsable={false} style={[styles.circle, paint]} />
      <Text style={[styles.number, { color: selected ? tokens.fg1 : tokens.fg3 }]}>{day.day}</Text>
    </Pressable>
  )
}

/** Fourteen days as one path: seven days to the right and seven back. Orbit walks along it, day by day. */
export function CalendarRangeView({ model, rangeLabel, dayMap, todayKey, displayTime, language, onPick }: Readonly<CalendarRangeViewProps>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const router = useRouter()
  const [chosen, setChosen] = useState<string | null>(null)
  const dayKey = chosen && model.days.some((day) => day.dateStr === chosen) ? chosen : (model.days.find((day) => day.isToday)?.dateStr ?? model.days[0]?.dateStr ?? '')
  const entries = useMemo(() => orderCalendarDayEntries(dayMap.get(dayKey) ?? []), [dayMap, dayKey])
  const renderEntry = useCallback(({ item: entry }: ListRenderItemInfo<CalendarDayEntry>) => {
    const outcome = calendarEntryOutcome(entry)
    return <HabitLine title={entry.title} emoji={entry.emoji} meta={entry.dueTime ? displayTime(entry.dueTime) : ''} checked={entry.status === 'completed'} bad={outcome.status === 'bad'} statusLabel={t(outcome.labelKey)} onOpen={() => router.push({ pathname: '/habits/[id]', params: { id: entry.habitId, date: dayKey } })} />
  }, [dayKey, displayTime, router, t])
  const long = getDateTimeFormat(language, { weekday: 'long', day: 'numeric', month: 'long' })
  const rows = [model.days.slice(0, 7), model.days.slice(7).reverse()]
  const dayOrder = model.days.map((day) => day.dateStr)
  return (
    <View testID="calendar-range-view" accessibilityLabel={rangeLabel}>
      <View style={styles.snake}>
        {rows.map((row, index) => (
          <View key={index} style={styles.line}>
            {row.map((day) => {
              const share = calendarDayShare(day.completedCount, day.totalCount)
              const state = day.isToday ? 'now' : day.dateStr < todayKey && share !== null && share > 0 ? 'done' : 'rest'
              return <RangeDay key={day.dateStr} day={day} index={dayOrder.indexOf(day.dateStr)} state={state} share={share} selected={day.dateStr === dayKey} label={long.format(day.date)} onPress={() => setChosen(day.dateStr)} />
            })}
          </View>
        ))}
      </View>
      {/* eslint-disable-next-line local/max-button-words -- the label is a date range, not an action */}
      <Pressable accessibilityRole="button" accessibilityLabel={rangeLabel} onPress={onPick} style={styles.pick}>
        <Calendar size={20} color={tokens.fg3} strokeWidth={2} />
        <Text style={[kitType.row, { color: tokens.fg1 }]}>{t('calendar.range.label', formatCalendarSpanLong(model.start, model.end, language))}</Text>
      </Pressable>
      <Where>{formatCalendarDayTitle(dayKey, language, todayKey, (date) => t('dates.todayWithDate', { date }))}</Where>
      <LongRows key={dayKey} rows={entries} keyOf={entryKey} renderRow={renderEntry} />
      {entries.length === 0 ? <Text style={[kitType.note, { color: tokens.fg3 }]}>{t('calendar.agenda.empty')}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  snake: { marginTop: 32, gap: 32 },
  line: { flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'center', gap: 4 },
  circle: { width: 24, height: 24, borderRadius: 12 },
  number: { fontSize: 12, lineHeight: 16 },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, marginTop: 16 },
})
