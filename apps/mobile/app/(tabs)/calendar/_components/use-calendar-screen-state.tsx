import { createUseCalendarEventState,createUseCalendarRangeState,buildCalendarGridColumns,createCalendarDateActions,getCalendarEntryMutationKey } from '@orbit/shared/hooks'
import type { useCalendarNavigation } from './use-calendar-navigation'
import { useOpenHabit } from '@/hooks/use-open-habit'
import { buildCalendarHeaderState,resolveCalendarProfileSettings,type CalendarProfile,type CalendarView } from '@orbit/shared/utils/calendar-navigation'
import { useCalendars } from '@/hooks/use-calendars'
import { useState,useMemo,useCallback,useEffect,useLayoutEffect,useRef,type Dispatch,type ReactNode,type SetStateAction } from "react"
import { View } from "react-native"
import { useTranslation } from "react-i18next"
import { useLocalSearchParams,useRouter } from "expo-router"
import { formatCalendarSpanEnds,formatCalendarSpanTitle,formatCalendarDayTitle,orderCalendarDayEntries,buildCalendarRangeModel,calendarRangeDayKey,CALENDAR_MONTH_SWIPE_THRESHOLD,filterRecurringDayMap,filterRecurringEntries,filterCalendarSyncEventsByDate,isCalendarDayLoggable,isQuietCalendarMonth,buildCalendarMonthModel,formatWeekdayLabels,resolveCalendarMonthDisplayState,shouldOpenCalendarImportSheet,calendarImportRouteRequestKey } from "@orbit/shared/utils"
import { useCalendarEntryMutationLock } from '@/hooks/use-calendar-entry-mutation-lock'
import type { CalendarDayEntry } from "@orbit/shared/types/calendar"
import type { CalendarSlideDirection } from '@orbit/shared/utils'
import { useCalendarData, useCalendarRange } from '@/hooks/use-calendar-data'
import { useLogHabit } from '@/hooks/use-habit-logging'
import { useCalendarEvents } from "@/hooks/use-calendar-events"
import { useCalendarAutoSyncState } from "@/hooks/use-calendar-auto-sync"
import { useAccountBoundRouteRequest,useAccountScopedState } from '@/hooks/use-session-reset'
import { useTimeFormat } from "@/hooks/use-time-format"
import { useHorizontalSwipe } from "@/hooks/use-horizontal-swipe"
import { createTokensV2 } from "@/lib/theme"
import { useShellScrollerClearance } from '@/components/shell/shell-scroller-clearance'
import { useAppTheme } from "@/lib/use-app-theme"
import { useSheetHost } from '@/components/ui/sheet'
import { SegmentedControl } from "@/components/ui/segmented-control"
import { CalendarHeader } from "./calendar-shell"
import { CalendarPicker } from "./calendar-picker"
import { CalendarOrbitLine } from './calendar-orbit-line'
import { useCurrentDate } from "../../use-today-date"
import { useUIStore } from "@/stores/ui-store"
import { useScreen } from '@/components/kit/use-screen'
import { createStyles } from './calendar-screen-styles'
import { takeCalendarImportLeftForGoogle } from '@/lib/calendar-import-return'

type MonthSlide = CalendarSlideDirection | null

function useClearStaleCalendarImportRoute(routeRequestKey: string, importRequested: boolean) {
  const router = useRouter()
  useEffect(() => {
    if (routeRequestKey && !importRequested) router.replace('/calendar')
  }, [routeRequestKey, importRequested, router])
}

export interface CalendarScreenContentProps {
  navigation: ReturnType<typeof useCalendarNavigation>
  profile: CalendarProfile | undefined
  profileError: Error | null
  onRetryProfile: () => void
  currentMonth: Date
  selectedDay: string
  setSelectedDay: Dispatch<SetStateAction<string>>
  monthQuery: ReturnType<typeof useCalendarData>
  view: CalendarView
  setView: Dispatch<SetStateAction<CalendarView>>
}

type CalendarScreenSessionInputs = Pick<CalendarScreenContentProps, 'navigation' | 'profile' | 'view' | 'selectedDay'>

function useCalendarScreenSession({ navigation, profile, view, selectedDay }: CalendarScreenSessionInputs) {
  const { t, i18n } = useTranslation()
  const clearance = useShellScrollerClearance()
  const router = useRouter()
  const params = useLocalSearchParams<{ mode?: string; import?: string; event?: string }>()
  const { sheetRef, closeSheet } = useSheetHost()
  const { displayTime } = useTimeFormat()
  const { weekStartsOn, hasProAccess, timeZone, autoSyncState } = resolveCalendarProfileSettings(profile)
  const todayKey = useCurrentDate(profile?.timeZone)
  const setCalendarHasError = useUIStore((state) => state.setCalendarHasError)
  const logHabit = useLogHabit()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(
    () => createTokensV2(currentScheme, currentTheme),
    [currentScheme, currentTheme],
  )
  const { margin } = useScreen()
  const styles = useMemo(() => createStyles(margin), [margin])
  const calendarGridRef = useRef<View>(null)
  const selectedDayRef = useRef<View>(null)
  const [monthSlide, setMonthSlide] = useState<MonthSlide>(null)
  const { weekAnchor, setWeekAnchor, agendaOffset, setAgendaOffset, rangeOffset, setRangeOffset } = navigation
  const [weekSlide, setWeekSlide] = useState<MonthSlide>(null)
  const [isDayDetailOpen, setIsDayDetailOpen] = useAccountScopedState(false)
  const [isEventsOpen, setIsEventsOpen] = useAccountScopedState(false)
  const openHabit = useOpenHabit()
  const disclosedWeekDay = view === 'week' ? selectedDay : null
  const openDayDisclosure = (open: () => void) => closeSheet(() => { setIsDayDetailOpen(false); open() })
  const [isImportOpen, setIsImportOpen] = useAccountScopedState(false)
  const [importStart, setImportStart] = useAccountScopedState<'list' | 'pick'>('pick')
  const [initialImportEventId, setInitialImportEventId] = useAccountScopedState<string | null>(null)
  const reviewRequested = params.mode === 'review'
  const routeRequestKey = calendarImportRouteRequestKey(reviewRequested, params.import === '1')
  const importRequested = useAccountBoundRouteRequest(routeRequestKey)
  useClearStaleCalendarImportRoute(routeRequestKey, importRequested)
  const showImportSheet = shouldOpenCalendarImportSheet(Boolean(profile), isImportOpen, importRequested)
  const openImport = useCallback((eventId: string | null, start: 'list' | 'pick' = 'pick') => {
    const open = () => {
      setIsDayDetailOpen(false)
      setInitialImportEventId(eventId)
      setImportStart(start)
      setIsImportOpen(true)
    }
    if (isDayDetailOpen && view === 'week') closeSheet(open)
    else open()
  }, [closeSheet, isDayDetailOpen, setImportStart, setInitialImportEventId, setIsImportOpen, view, setIsDayDetailOpen])
  const closeImport = useCallback(() => {
    setIsImportOpen(false)
    setInitialImportEventId(null)
    if (!importRequested) return
    clearImportParamsOfTab(router)
    if (!takeCalendarImportLeftForGoogle() && router.canGoBack()) router.back()
    else router.replace('/calendar')
  }, [importRequested, router, setInitialImportEventId, setIsImportOpen])
  return { hasProAccess, timeZone, autoSyncState, closeSheet, setIsDayDetailOpen, router, weekAnchor, todayKey, weekStartsOn, rangeOffset, agendaOffset, t, i18n, setMonthSlide, setWeekSlide, setWeekAnchor, setRangeOffset, setCalendarHasError, logHabit, monthSlide, openImport, setAgendaOffset, tokens, calendarGridRef, selectedDayRef, displayTime, styles, weekSlide, clearance, isDayDetailOpen, sheetRef, openDayDisclosure, setIsEventsOpen, openHabit, disclosedWeekDay, isEventsOpen, showImportSheet, closeImport, reviewRequested, importRequested, params, initialImportEventId, importStart, setIsImportOpen }
}

const useCalendarEventState = createUseCalendarEventState({
  useCalendars, useCalendarEvents, useCalendarAutoSyncState, useCallback,
  useShowRecurring: () => useUIStore((state) => state.calendarShowRecurring),
})

const useCalendarRangeState = createUseCalendarRangeState({ useMemo, useCalendarRange })

type CalendarDisplayStateInputs = Pick<ReturnType<typeof useCalendarRangeState>, 'weekStart' | 'weekEnd' | 'dayMap' | 'rangeDayMap'> & Pick<ReturnType<typeof useCalendarScreenSession>, 'todayKey' | 't' | 'i18n'> & Pick<ReturnType<typeof useCalendarEventState>, 'showRecurring'>

function useCalendarDisplayState({ weekStart, weekEnd, todayKey, dayMap, showRecurring, rangeDayMap, t, i18n }: CalendarDisplayStateInputs) {
  const gridColumns = useMemo(() => buildCalendarGridColumns(weekStart, weekEnd, todayKey), [weekStart, weekEnd, todayKey])

  const displayMonthDayMap = useMemo(
    () => filterRecurringDayMap(dayMap, showRecurring),
    [dayMap, showRecurring],
  )
  const displayRangeDayMap = useMemo(
    () => filterRecurringDayMap(rangeDayMap, showRecurring),
    [rangeDayMap, showRecurring],
  )

  const weekLabel = t('calendar.range.label', formatCalendarSpanTitle(weekStart, weekEnd, i18n.language))
  return { displayMonthDayMap, displayRangeDayMap, weekLabel, gridColumns }
}

type CalendarDateActionsInputs = Pick<ReturnType<typeof useCalendarScreenSession>, 'setMonthSlide' | 'todayKey' | 'setWeekSlide' | 'setWeekAnchor' | 'setIsDayDetailOpen' | 'setRangeOffset'> & Pick<CalendarScreenContentProps, 'currentMonth' | 'setSelectedDay' | 'navigation'>

function useCalendarDateActions(inputs: CalendarDateActionsInputs) {
  const actions = useMemo(() => createCalendarDateActions({ ...inputs, showMonthDay: inputs.navigation.showMonthDay, openEveryDay: true }), [inputs])
  const swipeGesture = useHorizontalSwipe({ onSwipeLeft: actions.nextMonth, onSwipeRight: actions.prevMonth, minDistance: CALENDAR_MONTH_SWIPE_THRESHOLD, minVelocity: 0 })
  return { ...actions, onSelectDay: actions.openDay, swipeGesture, selectMonthDay: inputs.setSelectedDay, closeDayDetail: () => inputs.setIsDayDetailOpen(false) }
}

type CalendarViewModelInputs = Pick<ReturnType<typeof useCalendarScreenSession>, 't' | 'i18n' | 'weekStartsOn' | 'todayKey' | 'setCalendarHasError'> & Pick<CalendarScreenContentProps, 'currentMonth' | 'view'> & Pick<ReturnType<typeof useCalendarDisplayState>, 'displayMonthDayMap' | 'displayRangeDayMap'> & Pick<ReturnType<typeof useCalendarRangeState>, 'isLoading' | 'rangeEnd' | 'dayMap' | 'error' | 'refresh' | 'rangeDayMap' | 'rangeError' | 'rangeRefresh'>

function useCalendarViewModel({ t, i18n, weekStartsOn, currentMonth, displayMonthDayMap, todayKey, isLoading, rangeEnd, displayRangeDayMap, view, dayMap, error, refresh, rangeDayMap, rangeError, rangeRefresh, setCalendarHasError }: CalendarViewModelInputs) {
  const viewOptions = useMemo(
    () => [
      { value: "month" as const, label: t("calendar.view.month") },
      { value: "week" as const, label: t("calendar.view.week") },
      { value: "range" as const, label: t("calendar.view.range") },
      { value: "agenda" as const, label: t("calendar.view.agenda") },
    ] as const,
    [t],
  )

  const weekdayHeaders = useMemo(
    () => formatWeekdayLabels(i18n.language, weekStartsOn).map((label, index) => ({ key: String(index), label })),
    [i18n.language, weekStartsOn],
  )

  const { gridDays, monthStats } = useMemo(
    () => buildCalendarMonthModel(currentMonth, displayMonthDayMap, weekStartsOn, todayKey),
    [currentMonth, displayMonthDayMap, weekStartsOn, todayKey],
  )
  const monthDisplayState = resolveCalendarMonthDisplayState({
    currentMonth,
    today: todayKey,
    hasEntries: monthStats.hasEntries,
    isLoading,
  })

  const rangeModel = useMemo(
    () => buildCalendarRangeModel(rangeEnd, displayRangeDayMap, weekStartsOn, todayKey),
    [rangeEnd, displayRangeDayMap, weekStartsOn, todayKey],
  )

  const rangeLabel = t('calendar.range.label', formatCalendarSpanEnds(rangeModel.start, rangeModel.end, i18n.language))
  const rangeTitle = t('calendar.range.label', formatCalendarSpanTitle(rangeModel.start, rangeModel.end, i18n.language))

  const {
    dayMap: activeDayMap,
    error: activeError,
    refresh: activeRefresh,
  } =
    view === "month"
      ? { dayMap, error, refresh }
      : {
        dayMap: rangeDayMap,
        error: rangeError,
        refresh: rangeRefresh,
      }

  useLayoutEffect(() => {
    setCalendarHasError(Boolean(activeError))
    return () => setCalendarHasError(false)
  }, [activeError, setCalendarHasError])
  return { activeDayMap, monthStats, rangeModel, rangeLabel, rangeTitle, viewOptions, gridDays, weekdayHeaders, monthDisplayState, activeError, activeRefresh }
}

type CalendarEntryStateInputs = Pick<CalendarScreenContentProps, 'selectedDay' | 'monthQuery'> & Pick<ReturnType<typeof useCalendarViewModel>, 'activeDayMap'> & Pick<ReturnType<typeof useCalendarScreenSession>, 'hasProAccess' | 'i18n' | 'todayKey' | 't' | 'logHabit' | 'closeSheet' | 'setIsDayDetailOpen' | 'router'> & Pick<ReturnType<typeof useCalendarEventState>, 'calendarEventsResult' | 'showRecurring'>

function useCalendarEntryState({ selectedDay, activeDayMap, hasProAccess, calendarEventsResult, showRecurring, monthQuery, i18n, todayKey, t, logHabit, closeSheet, setIsDayDetailOpen, router }: CalendarEntryStateInputs) {
  const selectedEntries = useMemo(() => {
    if (!selectedDay) return []
    return orderCalendarDayEntries(activeDayMap.get(selectedDay) ?? monthQuery.dayMap.get(selectedDay) ?? [])
  }, [selectedDay, activeDayMap, monthQuery.dayMap])

  const allCalendarEvents = useMemo(
    () => (hasProAccess && calendarEventsResult?.status === 'connected' ? calendarEventsResult.events : []),
    [calendarEventsResult, hasProAccess],
  )
  const selectedCalendarEvents = useMemo(
    () =>
      hasProAccess && calendarEventsResult?.status === "connected"
        ? filterCalendarSyncEventsByDate(calendarEventsResult.events, selectedDay)
        : [],
    [calendarEventsResult, hasProAccess, selectedDay],
  )

  const filteredEntries = useMemo(
    () => filterRecurringEntries(selectedEntries, showRecurring),
    [selectedEntries, showRecurring],
  )

  const monthDayEntries = useMemo(
    () => filterRecurringEntries(orderCalendarDayEntries(monthQuery.loadingDayMap?.get(selectedDay) ?? selectedEntries), showRecurring),
    [monthQuery.loadingDayMap, selectedDay, showRecurring, selectedEntries],
  )

  const formattedSelectedDate = useMemo(() => {
    if (!selectedDay) return ""
    return formatCalendarDayTitle(selectedDay, i18n.language, todayKey, (date) => t('dates.todayWithDate', { date }))
  }, [i18n.language, selectedDay, todayKey, t])

  const completedCount = filteredEntries.filter(
    (entry: CalendarDayEntry) => entry.status === "completed",
  ).length

  const selectedDayLoggable = isCalendarDayLoggable(selectedDay, todayKey)

  const selectedEntrySourceStates = useMemo(() => {
    const sourceStates = new Map<string, boolean>()
    if (!selectedDay) return sourceStates
    for (const entry of selectedEntries) {
      sourceStates.set(
        getCalendarEntryMutationKey(selectedDay, entry.habitId),
        entry.status === "completed",
      )
    }
    return sourceStates
  }, [selectedDay, selectedEntries])
  const { pendingEntryStates, startEntryMutation } = useCalendarEntryMutationLock(
    selectedEntrySourceStates,
  )

  const changeSelectedEntry = (entry: CalendarDayEntry, checked: boolean) => {
    if (!selectedDay) return null
    const entryKey = getCalendarEntryMutationKey(selectedDay, entry.habitId)
    return startEntryMutation(entryKey, checked, () => logHabit.mutateAsync({
      habitId: entry.habitId,
      date: selectedDay,
      intent: checked ? "log" : "unlog",
    }))
  }

  const goToSelectedDay = () => {
    if (!selectedDay) return
    closeSheet(() => {
      setIsDayDetailOpen(false)
      router.push(`/?date=${selectedDay}`)
    })
  }
  return { formattedSelectedDate, monthDayEntries, selectedCalendarEvents, allCalendarEvents, completedCount, selectedDayLoggable, pendingEntryStates, changeSelectedEntry, filteredEntries, goToSelectedDay }
}

function calendarStatTiles(stats: { bestStreak: number; totalLogs: number; missed: number }, t: ReturnType<typeof useTranslation>['t']) {
  return [
    { key: 'bestStreak', value: stats.bestStreak, label: t('calendar.bestStreak') },
    { key: 'totalLogs', value: stats.totalLogs, label: t('calendar.totalLogs') },
    { key: 'missed', value: stats.missed, label: t('calendar.missedCount') },
  ] as const
}

type CalendarStatsStateInputs = Pick<ReturnType<typeof useCalendarViewModel>, 'monthStats' | 'rangeModel'> & Pick<ReturnType<typeof useCalendarScreenSession>, 't' | 'openImport'>

function useCalendarStatsState({ monthStats, t, rangeModel, openImport }: CalendarStatsStateInputs) {
  const monthStatTiles = useMemo(() => calendarStatTiles(monthStats, t), [monthStats, t])
  const rangeStatTiles = useMemo(() => calendarStatTiles(rangeModel.stats, t), [rangeModel.stats, t])

  const openGoogleCalendar = () => {
    openImport(null, 'list')
  }
  return { monthStatTiles, rangeStatTiles, openGoogleCalendar }
}

type CalendarHeaderStateInputs = { orbitLine: ReactNode; openDayPage: () => void } & Pick<CalendarScreenContentProps, 'currentMonth' | 'view' | 'selectedDay' | 'setView'> & Pick<ReturnType<typeof useCalendarScreenSession>, 'todayKey' | 'weekStartsOn' | 'rangeOffset' | 'agendaOffset' | 'i18n' | 't' | 'setRangeOffset' | 'setAgendaOffset' | 'tokens'> & Pick<ReturnType<typeof useCalendarRangeState>, 'weekStart' | 'agendaStart' | 'agendaEnd'> & Pick<ReturnType<typeof useCalendarDisplayState>, 'weekLabel'> & Pick<ReturnType<typeof useCalendarViewModel>, 'rangeLabel' | 'rangeTitle' | 'viewOptions'> & Pick<ReturnType<typeof useCalendarDateActions>, 'prevWeek' | 'nextWeek' | 'goToCurrentWeek' | 'previousRange' | 'nextRange' | 'prevMonth' | 'nextMonth' | 'goToCurrentMonth' | 'selectMonth' | 'selectDate'>

function useCalendarHeaderState({ orbitLine, openDayPage, selectDate, currentMonth, todayKey, view, selectedDay, weekStart, weekStartsOn, rangeOffset, agendaOffset, weekLabel, rangeLabel, rangeTitle, agendaStart, agendaEnd, i18n, t, prevWeek, nextWeek, goToCurrentWeek, previousRange, nextRange, setRangeOffset, setAgendaOffset, prevMonth, nextMonth, goToCurrentMonth, selectMonth, tokens, viewOptions, setView }: CalendarHeaderStateInputs) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const viewSelector = <SegmentedControl<CalendarView> options={viewOptions} value={view} onChange={(nextView) => {
        setView(nextView)
      }} label={t('calendar.view.switchLabel')} />
  const header = buildCalendarHeaderState({
    view, selectedDay, todayKey, weekStart, weekStartsOn, rangeOffset, agendaOffset,
    weekLabel, rangeLabel, rangeTitle, agendaStart, agendaEnd, locale: i18n.language, translate: t,
    prevWeek, nextWeek, goToCurrentWeek, previousRange, nextRange, setRangeOffset, setAgendaOffset
  })
  const calendarHeader = (
    <CalendarHeader
      currentMonth={currentMonth}
      todayKey={todayKey}
      {...header}
      previousMonthLabel={t('common.previousMonth')}
      nextMonthLabel={t('common.nextMonth')}
      onPreviousMonth={prevMonth}
      onNextMonth={nextMonth}
      onCurrentMonth={goToCurrentMonth}
      tokens={tokens}
      orbitLine={orbitLine}
    />
  )
  const calendarPicker = pickerOpen ? <CalendarPicker currentMonth={currentMonth} todayKey={todayKey} onCurrentMonth={goToCurrentMonth} onSelectMonth={selectMonth} onSelectDate={(date) => { selectDate(date); if (date !== todayKey) openDayPage() }} onClose={() => setPickerOpen(false)} /> : null
  return { period: header.period, calendarHeader, calendarPicker, viewSelector, openPicker: () => setPickerOpen(true) }
}

export function useCalendarScreenState(props: Readonly<CalendarScreenContentProps>) {
  const [dayPageOpen, setDayPageOpen] = useState(false)
  const openDayPage = () => setDayPageOpen(true)
  const closeDayPage = () => setDayPageOpen(false)
  const calendarScreenSession = useCalendarScreenSession({ ...props })
  const calendarEventState = useCalendarEventState({ ...calendarScreenSession, ...props })
  const calendarRangeState = useCalendarRangeState({ ...props, ...calendarScreenSession })
  const calendarDisplayState = useCalendarDisplayState({ ...calendarRangeState, ...calendarScreenSession, ...calendarEventState })
  const calendarDateActions = useCalendarDateActions({ ...calendarScreenSession, ...props })
  const calendarViewModel = useCalendarViewModel({ ...calendarScreenSession, ...props, ...calendarDisplayState, ...calendarRangeState })
  const selectedDay = props.view === 'range' ? calendarRangeDayKey(calendarViewModel.rangeModel, props.selectedDay) : props.selectedDay
  const calendarEntryState = useCalendarEntryState({ ...props, ...calendarViewModel, ...calendarScreenSession, ...calendarEventState, selectedDay })
  const calendarStatsState = useCalendarStatsState({ ...calendarViewModel, ...calendarScreenSession })
  const orbitLine = <CalendarOrbitLine {...props} {...calendarScreenSession} {...calendarRangeState} {...calendarDisplayState} {...calendarViewModel} />
  const calendarHeaderState = useCalendarHeaderState({ ...props, ...calendarScreenSession, ...calendarRangeState, ...calendarDisplayState, ...calendarViewModel, ...calendarDateActions, orbitLine, openDayPage })
  const quietMonth = props.view === 'month' && isQuietCalendarMonth({ state: calendarViewModel.monthDisplayState, hasEntries: calendarViewModel.monthStats.hasEntries, currentMonth: props.currentMonth, events: calendarEntryState.allCalendarEvents })
  const dayFailed = Boolean(calendarRangeState.error) && !calendarViewModel.activeDayMap.has(props.selectedDay)
  return { quietMonth, dayFailed, dayPageOpen, closeDayPage, openDayPage, ...props, ...calendarScreenSession, ...calendarEventState, ...calendarRangeState, ...calendarDisplayState, ...calendarDateActions, ...calendarViewModel, ...calendarEntryState, ...calendarStatsState, ...calendarHeaderState, selectedDay }
}

export type CalendarScreenState = ReturnType<typeof useCalendarScreenState>

/** The Calendar is a tab, and a tab keeps its params, so the next visit would open the import again. */
export function clearImportParamsOfTab(router: Readonly<{ setParams: (params: Record<string, undefined>) => void }>) {
  router.setParams({ import: undefined, mode: undefined, event: undefined })
}
