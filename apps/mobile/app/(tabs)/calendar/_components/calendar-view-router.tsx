import { useEffect, useRef, useState, type ReactNode } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useTranslation } from 'react-i18next'
import { format } from 'date-fns'
import { resolveMotionPreset, WIDE_DESKTOP_BREAKPOINT } from '@orbit/shared/theme'
import { getDateTimeFormat, isCalendarMonthToCome } from '@orbit/shared/utils'
import { calendarDayLoadingLabel } from '@orbit/shared/utils/calendar-navigation'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { usePrefersReducedMotion } from '@/lib/motion'
import { Sky } from '@/components/kit/screens'
import { Ways } from '@/components/kit/ways'
import { Caption, Lead } from '@/components/kit/words'
import { PillButton } from '@/components/ui/pill-button'
import { useCalendarCreateHabit } from './use-create-habit'
import { CalendarGrid } from './calendar-grid'
import { CalendarDayDetail } from './calendar-day-detail'
import { CalendarStats } from './calendar-stats'
import { CalendarWeekView } from './calendar-week-view'
import { CalendarRangeView } from './calendar-range-view'
import { CalendarAgendaView } from './calendar-agenda-view'
import type { CalendarScreenState } from './use-calendar-screen-state'

function nowIn(timeZone: string | null): string {
  return getDateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: timeZone ?? undefined }).format(new Date())
}

function useNowTime(timeZone: string | null): string {
  const [now, setNow] = useState(() => nowIn(timeZone))
  useEffect(() => {
    const tick = setInterval(() => setNow(nowIn(timeZone)), 60_000)
    return () => clearInterval(tick)
  }, [timeZone])
  return now
}

export function CalendarDayPanel({ state, showTitle = true }: Readonly<{ state: CalendarScreenState; showTitle?: boolean }>) {
  const { t } = useTranslation()
  const { create, refused } = useCalendarCreateHabit()
  const { selectedDay, formattedSelectedDate, monthDayEntries, filteredEntries, selectedCalendarEvents, showEventSource, calendarEventsState, refetchCalendarEvents, openImport, router, completedCount, selectedDayLoggable, pendingEntryStates, changeSelectedEntry, displayTime, monthDisplayState, view, dayFailed, refresh } = state
  return (
    <CalendarDayDetail
      loadingLabel={view === 'range' ? undefined : calendarDayLoadingLabel(monthDisplayState, t('calendar.loading'))}
      onRetryDay={dayFailed && view !== 'range' ? () => void refresh() : undefined}
      selectedDate={selectedDay}
      title={formattedSelectedDate}
      showTitle={showTitle}
      filteredEntries={view === 'month' ? monthDayEntries : filteredEntries}
      calendarEvents={selectedCalendarEvents}
      showEventSource={showEventSource}
      calendarEventsState={calendarEventsState}
      onRetryCalendarEvents={() => void refetchCalendarEvents()}
      onOpenCalendarImport={openImport}
      onViewPro={() => router.push('/upgrade')}
      onCreateHabit={() => create(selectedDay)}
      createRefused={refused}
      completedCount={completedCount}
      loggable={selectedDayLoggable}
      pendingEntryStates={pendingEntryStates}
      onEntryChange={changeSelectedEntry}
      onGoToDay={() => router.push(`/?date=${selectedDay}`)}
      displayTime={displayTime}
      t={t}
    />
  )
}

function MonthView({ state }: Readonly<{ state: CalendarScreenState }>) {
  const { width } = useWindowDimensions()
  const { t, i18n } = useTranslation()
  const { create, refused } = useCalendarCreateHabit()
  const { currentMonth, selectedDay, todayKey, calendarGridRef, selectedDayRef, swipeGesture, selectMonthDay, openDayPage, gridDays, weekdayHeaders, monthDisplayState, monthSlide, monthStatTiles, quietMonth } = state
  if (quietMonth) {
    return (
      <View style={styles.empty} testID="calendar-month-empty">
        <Sky />
        <Lead>{t(monthDisplayState === 'future' ? 'calendar.futureMonth' : 'calendar.emptyMonth')}</Lead>
        {monthDisplayState === 'empty' ? <Ways><PillButton onClick={() => create(selectedDay)}>{t('habits.createHabit')}</PillButton></Ways> : null}
        {monthDisplayState === 'empty' && refused ? <Lead>{t('offline.create.reason')}</Lead> : null}
      </View>
    )
  }
  const dayFormat = getDateTimeFormat(i18n.language, { weekday: 'long', day: 'numeric', month: 'long' })
  const sentence = isCalendarMonthToCome(currentMonth, todayKey) ? 'calendar.futureMonth' : monthDisplayState === 'empty' ? 'calendar.emptyMonth' : null
  return (
    <>
      {sentence ? <Caption>{t(sentence)}</Caption> : null}
      <CalendarGrid gridDays={gridDays} weekdayHeaders={weekdayHeaders} selectedDay={selectedDay} monthKey={format(currentMonth, 'yyyy-MM')} slideDirection={monthSlide} swipeGesture={width >= WIDE_DESKTOP_BREAKPOINT ? swipeGesture : undefined} gridRef={calendarGridRef} selectedRef={selectedDayRef} onSelectDay={(date) => { selectMonthDay(date); if (date !== todayKey) openDayPage() }} dayLabel={(date) => dayFormat.format(date)} todayKey={todayKey} />
      {sentence ? null : <View style={styles.stats}><CalendarStats stats={monthStatTiles} /></View>}
      <CalendarDayPanel state={state} />
    </>
  )
}

const VIEW_ORDER: readonly CalendarScreenState['view'][] = ['month', 'week', 'range', 'agenda']

function useViewSwitchMotion(view: CalendarScreenState['view']) {
  const reduced = usePrefersReducedMotion()
  const progress = useSharedValue(1)
  const shift = useSharedValue(0)
  const shownView = useRef(view)
  useEffect(() => {
    const before = shownView.current
    if (before === view) return undefined
    shownView.current = view
    if (reduced) return undefined
    const preset = resolveMotionPreset('tab-switch')
    shift.value = (VIEW_ORDER.indexOf(view) > VIEW_ORDER.indexOf(before) ? 1 : -1) * preset.shift
    progress.value = 0
    progress.value = withTiming(1, { duration: preset.enterDuration, easing: Easing.bezier(...preset.enterEasing) })
    return () => { cancelAnimation(progress); progress.value = 1 }
  }, [progress, shift, reduced, view])
  return useAnimatedStyle(() => ({ opacity: progress.value, transform: [{ translateX: (1 - progress.value) * shift.value }] }))
}

/** What Orbit does on the shown view: it stands on today, on the line of now, or on the path. */
export function calendarScene(state: CalendarScreenState): SceneSpec {
  if (state.view === 'week') return { act: 'perch', options: { target: 'wire-now', x: 0.5, size: 0.5, dy: 0.02, jump: 0.5, looks: [['string-now', 0.5, 0.5, 0]] } }
  if (state.view === 'range') return { act: 'walk', options: { target: 'snake-day', size: 0.44, step: 1, to: Math.max(0, state.rangeModel.days.findIndex((day) => day.isToday)), high: 0.6, beat: 0.7 } }
  if (state.view === 'agenda') return { act: 'perch', options: { target: 'nowline', x: 0.8, size: 0.4, jump: 0.2 } }
  if (state.quietMonth && state.monthDisplayState === 'future') return { act: 'search', options: { target: 'sky', size: 1.4 } }
  if (state.quietMonth) return { act: 'beside', options: { target: 'sky', name: 'plant', thing: 1.8, tall: 1.12, size: 1.15 } }
  return { act: 'perch', options: { target: 'day-now', x: 0.5, size: 0.26, jump: 0.5, looks: [['day', 0.5, 0.5, 6], ['day', 0.5, 0.5, 17], ['row', 0.4, 0.5]] } }
}

export function CalendarViewRouter({ state }: Readonly<{ state: CalendarScreenState }>) {
  const { i18n } = useTranslation()
  const switchStyle = useViewSwitchMotion(state.view)
  const { view, timeZone, todayKey, displayTime, weekSlide, agendaStart, displayRangeDayMap, gridColumns, onSelectDay, rangeModel, rangeLabel, rangeStatTiles, allCalendarEvents, showEventSource, selectedDay, openImport, openPicker } = state
  const nowTime = useNowTime(timeZone)
  let body: ReactNode
  if (view === 'month') body = <MonthView state={state} />
  else if (view === 'week') body = <CalendarWeekView columns={gridColumns} dayMap={displayRangeDayMap} events={allCalendarEvents} selectedDay={selectedDay} nowTime={nowTime} slideDirection={weekSlide} onSelectDay={onSelectDay} onOpenEvent={openImport} showEventSource={showEventSource} displayTime={displayTime} language={i18n.language} />
  else if (view === 'range') body = <><CalendarRangeView model={rangeModel} rangeLabel={rangeLabel} todayKey={todayKey} language={i18n.language} onPick={openPicker} chosen={selectedDay} onChoose={state.setSelectedDay} /><CalendarDayPanel state={state} /><View style={styles.stats}><CalendarStats stats={rangeStatTiles} /></View></>
  else body = <CalendarAgendaView startDate={agendaStart} dayMap={displayRangeDayMap} events={allCalendarEvents} displayTime={displayTime} todayKey={todayKey} nowTime={nowTime} showEventSource={showEventSource} onImportEvent={openImport} />
  return <Animated.View testID="calendar-view-switch" style={[styles.switch, switchStyle]}>{body}</Animated.View>
}

const styles = StyleSheet.create({
  empty: { flex: 1, alignItems: 'stretch', gap: 12 },
  stats: { marginTop: 16 },
  switch: { flex: 1 },
})
