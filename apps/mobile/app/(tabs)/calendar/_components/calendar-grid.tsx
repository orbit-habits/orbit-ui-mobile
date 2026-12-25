import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { GestureDetector, type PanGesture } from 'react-native-gesture-handler'
import { useTranslation } from 'react-i18next'
import type { CalendarMonthDay, CalendarSlideDirection } from '@orbit/shared/utils'
import { isCalendarDayLoggable } from '@orbit/shared/utils'
import { usePaperTokens } from '@/components/kit/paper'
import { useScreen } from '@/components/kit/use-screen'
import { kitType } from '@/lib/theme'
import { CalendarSlide } from './calendar-slide'
import { DayPoint } from './calendar-parts'

interface CalendarGridProps {
  gridDays: CalendarMonthDay[]
  weekdayHeaders: readonly { label: string }[]
  selectedDay: string | null
  monthKey?: string
  slideDirection?: CalendarSlideDirection | null
  swipeGesture?: PanGesture
  gridRef?: RefObject<View | null>
  selectedRef?: RefObject<View | null>
  onSelectDay: (dateStr: string) => void
  dayLabel: (date: Date) => string
  todayKey: string
}

/** The month as a grid of circles with the number of the day inside. The part of a day that is done fills the ring of its circle. */
export function CalendarGrid({ gridDays, weekdayHeaders, selectedDay, monthKey, slideDirection, swipeGesture, gridRef, onSelectDay, dayLabel, todayKey }: Readonly<CalendarGridProps>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const { small } = useScreen()
  const select = useRef(onSelectDay)
  useEffect(() => { select.current = onSelectDay })
  const onSelect = useCallback((date: string) => select.current(date), [])
  const names = useMemo(() => weekdayHeaders.map((header) => header.label), [weekdayHeaders])
  const grid = (
    <View ref={gridRef} collapsable={false} testID="calendar-grid" style={styles.grid}>
      <CalendarSlide direction={slideDirection ?? null} stepKey={monthKey ?? ''} testID="calendar-grid-card">
        <View style={styles.names}>{names.map((name, index) => <Text key={`${name}-${index}`} accessible={false} style={[kitType.note, styles.name, { color: tokens.fg3 }]}>{name}</Text>)}</View>
        <View accessibilityRole="grid" style={styles.days}>
          {gridDays.map((cell) => {
            if (!cell.isCurrentMonth) return <View key={cell.dateStr} style={[styles.blank, small && styles.blankSmall]} />
            const today = cell.dateStr === todayKey
            const future = cell.dateStr > todayKey
            const base = dayLabel(cell.date)
            const state = future ? t('calendar.dayCell.future') : cell.totalCount === 0 ? t('calendar.dayCell.notScheduled') : `${cell.completedCount} ${t('calendar.dayCell.of')} ${cell.totalCount}`
            const label = [base, today ? t('calendar.dayCell.today') : null, state, isCalendarDayLoggable(cell.dateStr, todayKey) ? null : t('calendar.dayCell.readOnly')].filter(Boolean).join(', ')
            return <DayPoint key={cell.dateStr} day={cell.day} date={cell.dateStr} label={label} completed={cell.completedCount} total={cell.totalCount} today={today} future={future} selected={cell.dateStr === selectedDay} small={small} onSelect={onSelect} />
          })}
        </View>
      </CalendarSlide>
    </View>
  )
  return swipeGesture ? <GestureDetector gesture={swipeGesture}>{grid}</GestureDetector> : grid
}

const styles = StyleSheet.create({
  grid: { marginHorizontal: -4, marginTop: 8 },
  names: { flexDirection: 'row' },
  name: { width: '14.2857%', height: 26, textAlign: 'center' },
  days: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 0 },
  blank: { width: '14.2857%', height: 56 },
  blankSmall: { height: 50 },
})
