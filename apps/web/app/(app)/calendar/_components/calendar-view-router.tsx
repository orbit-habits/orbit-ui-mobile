import { useTranslations } from 'next-intl'
import { resolveMotionPreset } from '@orbit/shared/theme'
import { calendarDayLoadingLabel, calendarStatState } from '@orbit/shared/utils/calendar-navigation'
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useAccountClockSeed } from '@/lib/account-clock'
import { useViewportMatch } from '@/hooks/use-viewport-match'
import { format } from 'date-fns'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { CalendarGrid } from '@/components/calendar/calendar-grid'
import { CalendarSlide } from '@/components/calendar/calendar-slide'
import { CalendarDayDetail } from '@/components/calendar/calendar-day-detail'
import { CalendarStats } from '@/components/calendar/calendar-stats'
import { CalendarWeekView } from '@/components/calendar/calendar-week-view'
import { CalendarRangeDay, CalendarRangeView } from '@/components/calendar/calendar-range-view'
import { CalendarAgendaView } from '@/components/calendar/calendar-agenda-view'
import { Lead } from '@/components/kit/words'
import { PillButton } from '@/components/ui/pill-button'
import type { CalendarScreenState } from './use-calendar-screen-state'

function nowIn(timeZone: string | null, at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: timeZone ?? undefined }).format(at)
}

const MINUTE = 60_000
const subscribeToMinutes = (onChange: () => void) => {
  const tick = window.setInterval(onChange, MINUTE)
  return () => window.clearInterval(tick)
}

function useNowTime(timeZone: string | null): string | null {
  const seed = useAccountClockSeed()
  const seeded = seed ? nowIn(timeZone, new Date(seed.now)) : null
  return useSyncExternalStore(subscribeToMinutes, () => nowIn(timeZone), () => seeded)
}

/** The day that the person chose, with its habits and its events. */
export function CalendarDayPanel({ state, showTitle = true, onOpenEvents, onOpenHabit }: Readonly<{ state: CalendarScreenState; showTitle?: boolean; onOpenEvents?: () => void; onOpenHabit?: (habitId: string) => void }>) {
  const t = useTranslations()
  const { selectedDay, todayKey, monthDayEntries, selectedCalendarEvents, showEventSource, calendarEventsState, refetchCalendarEvents, openImport, openOrbitPro, selectedDayLoggable, showRecurring, pendingEntryStates, changeSelectedEntry, monthDisplayState, openHabitCreation, showCreateRefusal } = state
  return (
    <CalendarDayDetail
      loadingLabel={calendarDayLoadingLabel(monthDisplayState, t('calendar.loading'))}
      dateStr={selectedDay}
      today={todayKey}
      showTitle={showTitle}
      entries={state.view === 'month' ? monthDayEntries : state.selectedEntries}
      calendarEvents={selectedCalendarEvents}
      showEventSource={showEventSource}
      calendarEventsState={calendarEventsState}
      onRetryCalendarEvents={() => void refetchCalendarEvents()}
      onReconnectCalendarEvents={() => openImport(null)}
      onOpenCalendarImport={openImport}
      onOpenEvents={onOpenEvents}
      onOpenHabit={onOpenHabit}
      onViewPro={openOrbitPro}
      onCreateHabit={() => openHabitCreation(selectedDay)}
      createRefused={showCreateRefusal}
      loggable={selectedDayLoggable}
      showRecurring={showRecurring}
      pendingEntryStates={pendingEntryStates}
      onEntryChange={changeSelectedEntry}
    />
  )
}

function MonthBody({ state }: Readonly<{ state: CalendarScreenState }>) {
  const t = useTranslations()
  const { currentMonth, selectedDay, todayKey, weekStartsOn, displayMonthDayMap, openDay, openDayPage, monthDisplayState, monthSlide, handleTouchStart, handleTouchEnd, openHabitCreation, showCreateRefusal } = state
  if (monthDisplayState === 'future' || monthDisplayState === 'empty') {
    return (
      <div className="flex flex-1 flex-col" data-testid="calendar-month-empty" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd} style={{ touchAction: 'pan-y' }}>
        <div data-scene="sky" className="k-sky k-grow" />
        <div className="k-body flex flex-col items-start gap-3 lg:px-0">
          <Lead>{t(monthDisplayState === 'future' ? 'calendar.futureMonth' : 'calendar.emptyMonth')}</Lead>
          {monthDisplayState === 'empty' ? <PillButton variant="ghost" onClick={() => openHabitCreation(selectedDay)}>{t('habits.createHabit')}</PillButton> : null}
          {monthDisplayState === 'empty' && showCreateRefusal ? <p role="alert" className="k-cap">{t('offline.create.reason')}</p> : null}
        </div>
        <footer className="k-foot k-tabbed" />
      </div>
    )
  }
  const monthKey = format(currentMonth, 'yyyy-MM')
  return (
    <CalendarSlide direction={monthSlide} stepKey={monthKey} onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd} style={{ touchAction: 'pan-y' }}>
      <CalendarGrid key={monthKey} currentMonth={currentMonth} dayMap={displayMonthDayMap} onSelectDay={(date) => { openDay(date); if (date !== todayKey) openDayPage() }} selectedDateStr={selectedDay} weekStartsOn={weekStartsOn} todayKey={todayKey} />
    </CalendarSlide>
  )
}

function MonthStats({ state }: Readonly<{ state: CalendarScreenState }>) {
  const t = useTranslations()
  if (state.monthDisplayState === 'future' || state.monthDisplayState === 'empty') return null
  return <CalendarStats stats={state.monthStatTiles} state={calendarStatState(state.monthDisplayState)} emptyLabel={t('calendar.emptyStat')} />
}

const VIEW_ORDER: readonly CalendarScreenState['view'][] = ['month', 'week', 'range', 'agenda']

function CalendarViewSwitch({ view, children }: Readonly<{ view: CalendarScreenState['view']; children: ReactNode }>) {
  const viewRef = useRef<HTMLDivElement>(null)
  const reducedMotion = useViewportMatch('(prefers-reduced-motion: reduce)')
  const shownView = useRef(view)
  useEffect(() => {
    const before = shownView.current
    if (before === view) return undefined
    shownView.current = view
    const element = viewRef.current
    if (reducedMotion || !element || typeof element.animate !== 'function') return undefined
    const preset = resolveMotionPreset('tab-switch')
    const shift = (VIEW_ORDER.indexOf(view) > VIEW_ORDER.indexOf(before) ? 1 : -1) * preset.shift
    const enter = element.animate([{ opacity: 0, transform: `translateX(${shift}px)` }, { opacity: 1, transform: 'translateX(0)' }],
      { duration: preset.enterDuration, easing: `cubic-bezier(${preset.enterEasing.join(', ')})` })
    return () => enter.cancel()
  }, [view, reducedMotion])
  return <div ref={viewRef} data-calendar-view={view} className="flex min-h-full flex-1 flex-col">{children}</div>
}

/** What Orbit does on the shown view: it stands on today, on the line of now, or on the path. */
export function calendarScene(state: CalendarScreenState): SceneSpec {
  if (state.view === 'week') return { act: 'perch', options: { target: 'wire-now', x: 0.5, size: 0.5, dy: 0.02, jump: 0.5, looks: [['string-now', 0.5, 0.5, 0], ['event', 0.5, 0.5]] } }
  if (state.view === 'range') return { act: 'walk', options: { target: 'snake-day', size: 0.44, step: 1, to: Math.max(0, state.rangeModel.days.findIndex((day) => day.isToday)), high: 0.6, beat: 0.7 } }
  if (state.view === 'agenda') return { act: 'perch', options: { target: 'nowline', x: 0.8, size: 0.6, looks: [['hour', 0.3, 0.5, 0], ['hour', 0.3, 0.5, 1]] } }
  if (state.monthDisplayState === 'future') return { act: 'search', options: { target: 'sky', size: 1.4 } }
  if (state.monthDisplayState === 'empty') return { act: 'beside', options: { target: 'sky', name: 'plant', thing: 1.8, tall: 1.12, size: 1.15 } }
  return { act: 'perch', options: { target: 'day-now', x: 0.5, size: state.isWideDesktop ? 0.62 : 0.4, jump: state.isWideDesktop ? 0.6 : 0.5, looks: [['day', 0.5, 0.5, 6], ['day', 0.5, 0.5, 17], ['row', 0.4, 0.5]] } }
}

/** The body of the shown view, and what stands beside it in a window. */
export function useCalendarViewParts(state: CalendarScreenState): { main: ReactNode; side: ReactNode } {
  const { view, timeZone, todayKey, weekSlide, displayTime, agendaStart, displayRangeDayMap, gridColumns, openDay, openImport, rangeModel, rangeLabel, rangeStatTiles, allCalendarEvents, showEventSource, selectedDay, isWideDesktop } = state
  const nowTime = useNowTime(timeZone)
  const [rangeDay, setRangeDay] = useState<string | null>(null)
  const day = <CalendarDayPanel state={state} showTitle />
  if (view === 'month') return { main: <CalendarViewSwitch view={view}><MonthBody state={state} />{isWideDesktop ? null : <><div className="k-s16" /><MonthStats state={state} />{state.monthDisplayState === 'future' || state.monthDisplayState === 'empty' ? null : day}</>}</CalendarViewSwitch>, side: <><MonthStats state={state} />{state.monthDisplayState === 'future' || state.monthDisplayState === 'empty' ? null : day}</> }
  if (view === 'week') return {
    main: <CalendarViewSwitch view={view}><CalendarWeekView columns={gridColumns} dayMap={displayRangeDayMap} events={allCalendarEvents} selectedDay={selectedDay} nowTime={nowTime} slideDirection={weekSlide} onSelectDay={openDay} onOpenEvent={openImport} showEventSource={showEventSource} displayTime={displayTime} /></CalendarViewSwitch>,
    side: day,
  }
  if (view === 'range') return {
    main: <CalendarViewSwitch view={view}><CalendarRangeView model={rangeModel} rangeLabel={rangeLabel} dayMap={displayRangeDayMap} todayKey={todayKey} displayTime={displayTime} onPick={state.openPicker} chosen={rangeDay} onChoose={setRangeDay} showDay={!isWideDesktop} />{isWideDesktop ? null : <><div className="k-s16" /><CalendarStats stats={rangeStatTiles} /></>}</CalendarViewSwitch>,
    side: <><CalendarStats stats={rangeStatTiles} /><CalendarRangeDay model={rangeModel} dayMap={displayRangeDayMap} todayKey={todayKey} displayTime={displayTime} chosen={rangeDay} /></>,
  }
  return {
    main: <CalendarViewSwitch view={view}><CalendarAgendaView startDate={agendaStart} dayMap={displayRangeDayMap} events={allCalendarEvents} displayTime={displayTime} todayKey={todayKey} nowTime={nowTime} showEventSource={showEventSource} onImportEvent={openImport} /></CalendarViewSwitch>,
    side: day,
  }
}
