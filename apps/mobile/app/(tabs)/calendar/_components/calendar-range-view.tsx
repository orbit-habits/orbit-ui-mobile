import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import { calendarDayShare, calendarRangeDayKey, formatCalendarSpanLong, type CalendarMonthDay, type CalendarRangeModel } from '@orbit/shared/utils'
import { usePaperTokens } from '@/components/kit/paper'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { Calendar } from '@/components/ui/icons'
import { kitType } from '@/lib/theme'

interface CalendarRangeViewProps {
  model: CalendarRangeModel
  rangeLabel: string
  todayKey: string
  language: string
  onPick: () => void
  chosen: string | null
  onChoose: (dateStr: string) => void
}

const entryKey = (entry: CalendarDayEntry) => entry.habitId

function RangeDay({ day, index, state, share, selected, label, onPress }: Readonly<{ day: CalendarMonthDay; index: number; state: 'now' | 'done' | 'rest'; share: number | null; selected: boolean; label: string; onPress: () => void }>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('snake-day', index)
  const full = state === 'done' && share === 1
  const paint = state === 'now' ? { backgroundColor: tokens.primary } : state === 'done' ? { backgroundColor: tokens.fg1, transform: [{ scale: full ? 1 : 0.6 }] } : { borderWidth: 2, borderColor: tokens.trackEmpty }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }} onPress={onPress} style={styles.cell}>
      <View ref={anchor} collapsable={false} style={[styles.circle, paint]} />
      <Text style={[styles.number, { color: selected ? tokens.fg1 : tokens.fg3 }]}>{day.day}</Text>
    </Pressable>
  )
}

/** Fourteen days as one path: seven days to the right and seven back. Orbit walks along it, day by day. */
export function CalendarRangeView({ model, rangeLabel, todayKey, language, onPick, chosen, onChoose }: Readonly<CalendarRangeViewProps>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const dayKey = calendarRangeDayKey(model, chosen)
  const long = new Intl.DateTimeFormat(language, { weekday: 'long', day: 'numeric', month: 'long' })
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
              return <RangeDay key={day.dateStr} day={day} index={dayOrder.indexOf(day.dateStr)} state={state} share={share} selected={day.dateStr === dayKey} label={[long.format(day.date), ...(day.totalCount > 0 ? [t('calendar.dayDetail.completionSummary', { done: day.completedCount, total: day.totalCount })] : [])].join(', ')} onPress={() => onChoose(day.dateStr)} />
            })}
          </View>
        ))}
      </View>
      {/* eslint-disable-next-line local/max-button-words -- the label is a date range, not an action */}
      <Pressable accessibilityRole="button" accessibilityLabel={rangeLabel} onPress={onPick} style={styles.pick}>
        <Calendar size={20} color={tokens.fg3} strokeWidth={2} />
        <Text style={[kitType.row, { color: tokens.fg1 }]}>{t('calendar.range.label', formatCalendarSpanLong(model.start, model.end, language))}</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  snake: { marginTop: 32, gap: 48 },
  line: { flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'center', gap: 4 },
  circle: { width: 24, height: 24, borderRadius: 12 },
  number: { fontSize: 12, lineHeight: 16 },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, marginTop: 16 },
})
