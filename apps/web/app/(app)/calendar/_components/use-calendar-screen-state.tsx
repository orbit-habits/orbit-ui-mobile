import { createUseCalendarEventState,createUseCalendarRangeState,buildCalendarGridColumns,createCalendarDateActions } from '@orbit/shared/hooks'
import { buildCalendarHeaderState,resolveCalendarProfileSettings,type CalendarProfile } from '@orbit/shared/utils/calendar-navigation'
import { useOpenHabit } from '@/hooks/use-open-habit'
import { useCalendars } from '@/hooks/use-calendars'
import { useState,useMemo,useCallback,useEffect,useLayoutEffect,useRef,type Dispatch,type SetStateAction,type ReactNode } from 'react'
import { enUS } from 'date-fns/locale/en-US'
import { ptBR } from 'date-fns/locale/pt-BR'
import { useLocale,useTranslations } from 'next-intl'
import { useRouter,useSearchParams } from 'next/navigation'
import { buildHabitCreateHref } from '@orbit/shared/utils'
import { formatWeekdayLabels,formatCalendarSpanEnds,formatCalendarSpanTitle,formatCalendarDayTitle,orderCalendarDayEntries,filterCalendarSyncEventsByDate,isCalendarDayLoggable,isQuietCalendarMonth,filterRecurringEntries,buildCalendarRangeModel,calendarRangeDayKey,CALENDAR_HORIZONTAL_SWIPE_DIRECTION_RATIO,CALENDAR_MONTH_SWIPE_THRESHOLD,filterRecurringDayMap,resolveCalendarMonthDisplayState,shouldOpenCalendarImportSheet,calendarImportRouteRequestKey,canReturnFromCalendarImportTo } from '@orbit/shared/utils'
import { getCalendarEntryMutationKey } from '@orbit/shared/hooks'
import { useCalendarEntryMutationLock } from '@/hooks/use-calendar-entry-mutation-lock'
import { useCalendarData,useCalendarRange } from '@/hooks/use-calendar-data'
import { useCalendarEvents } from '@/hooks/use-calendar-events'
import { useAccountBoundRouteRequest,useAccountScopedState } from '@/hooks/use-session-reset'
import { useCalendarAutoSyncState } from '@/hooks/use-calendar-auto-sync'
import { useLogHabit } from '@/hooks/use-habit-logging'
import { useTimeFormat } from '@/hooks/use-time-format'
import { buildCalendarMonthModel, type CalendarSlideDirection } from '@orbit/shared/utils'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import { useSheetHost } from '@/hooks/use-sheet-host'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'
import { useUIStore } from '@/stores/ui-store'
import { useOffline } from '@/hooks/use-offline'
import { useToday } from '../../today-provider'
import { useDayPageHistory } from './use-day-page-history'
import { useAccountClockSeed } from '@/lib/account-clock'
import { CalendarOrbitLine } from './calendar-orbit-line'
import { useCalendarNavigation,type CalendarView } from '@/hooks/use-calendar-navigation'
import { getPreviousAppEntry } from '@/lib/back-navigation'

type MonthSlide = CalendarSlideDirection | null

function calendarDateFnsLocale(locale: string) {
  return locale === 'pt-BR' ? ptBR : enUS
}

function useClearStaleCalendarImportRoute(routeRequestKey: string, importRequested: boolean, returnHref: string) {
  const router = useRouter()
  useEffect(() => {
    if (routeRequestKey && !importRequested) router.replace(returnHref, { scroll: false })
  }, [routeRequestKey, importRequested, returnHref, router])
}

export interface CalendarPageContentProps {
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

type CalendarScreenSessionInputs = Pick<CalendarPageContentProps, 'profile' | 'navigation' | 'view' | 'selectedDay'>

function useCalendarScreenSession({ profile, navigation, view, selectedDay }: CalendarScreenSessionInputs) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const t = useTranslations()
  const { sheetRef, closeSheet } = useSheetHost()
  const locale = useLocale()
  const dateFnsLocale = calendarDateFnsLocale(locale)
  const { displayTime } = useTimeFormat()
  const accountClockSeed = useAccountClockSeed()
  const { weekStartsOn, hasProAccess, autoSyncState } = resolveCalendarProfileSettings(profile)
  const timeZone = (profile ?? accountClockSeed)?.timeZone ?? null
  const isWideDesktop = useIsWideDesktop()
  const todayKey = useToday(profile?.timeZone)
  const setCalendarHasError = useUIStore((state) => state.setCalendarHasError)
  const { isOnline } = useOffline()
  const [showCreateRefusal, setShowCreateRefusal] = useAccountScopedState(false)
  useEffect(() => { if (isOnline) setShowCreateRefusal(false) }, [isOnline, setShowCreateRefusal])
  const logHabit = useLogHabit()

  const [monthSlide, setMonthSlide] = useState<MonthSlide>(null)
  const { weekAnchor, setWeekAnchor, agendaOffset, setAgendaOffset, rangeOffset, setRangeOffset } = navigation
  const [weekSlide, setWeekSlide] = useState<MonthSlide>(null)
  const [isDayDetailOpen, setIsDayDetailOpen] = useAccountScopedState(false)
  const [isEventsOpen, setIsEventsOpen] = useAccountScopedState(false)
  const openHabit = useOpenHabit()
  const disclosedWeekDay = view === 'week' ? selectedDay : null
  const openGoogleCalendar = () => {
    openImport(null, 'list')
  }
  const openDayDisclosure = (open: () => void) => closeSheet(() => { setIsDayDetailOpen(false); open() })
  const [isImportOpen, setIsImportOpen] = useAccountScopedState(false)
  const [importStart, setImportStart] = useAccountScopedState<'list' | 'pick'>('pick')
  const [initialImportEventId, setInitialImportEventId] = useAccountScopedState<string | null>(null)
  const reviewRequested = searchParams.get('mode') === 'review'
  const routeRequestKey = calendarImportRouteRequestKey(reviewRequested, searchParams.get('import') === '1')
  const importRequested = useAccountBoundRouteRequest(routeRequestKey)
  useClearStaleCalendarImportRoute(routeRequestKey, importRequested, navigation.importReturnHref)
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
  }, [closeSheet, isDayDetailOpen, setIsDayDetailOpen, setInitialImportEventId, setImportStart, setIsImportOpen, view])

  const closeImport = useCallback(() => {
    setIsImportOpen(false)
    setInitialImportEventId(null)
    if (!importRequested) return
    if (canReturnFromCalendarImportTo(getPreviousAppEntry())) router.back()
    else router.replace(navigation.importReturnHref, { scroll: false })
  }, [importRequested, navigation.importReturnHref, router, setInitialImportEventId, setIsImportOpen])
  return { hasProAccess, timeZone, autoSyncState, closeSheet, setIsDayDetailOpen, router, weekAnchor, todayKey, weekStartsOn, rangeOffset, agendaOffset, t, locale, setCalendarHasError, setMonthSlide, setWeekSlide, setWeekAnchor, setRangeOffset, logHabit, monthSlide, isOnline, setShowCreateRefusal, setAgendaOffset, openGoogleCalendar, isWideDesktop, showCreateRefusal, openImport, weekSlide, displayTime, dateFnsLocale, isDayDetailOpen, sheetRef, openDayDisclosure, setIsEventsOpen, openHabit, disclosedWeekDay, isEventsOpen, showImportSheet, closeImport, reviewRequested, importRequested, searchParams, initialImportEventId, importStart, setIsImportOpen }
}

const useCalendarEventState = createUseCalendarEventState({
  useCalendars, useCalendarEvents, useCalendarAutoSyncState, useCallback,
  useShowRecurring: () => useUIStore((state) => state.calendarShowRecurring),
})

const useCalendarRangeState = createUseCalendarRangeState({ useMemo, useCalendarRange })

type CalendarDisplayStateInputs = Pick<ReturnType<typeof useCalendarRangeState>, 'weekStart' | 'weekEnd' | 'dayMap' | 'rangeDayMap' | 'error' | 'refresh' | 'rangeError' | 'rangeRefresh'> & Pick<ReturnType<typeof useCalendarScreenSession>, 'todayKey' | 't' | 'locale' | 'setCalendarHasError'> & Pick<ReturnType<typeof useCalendarEventState>, 'showRecurring'> & Pick<CalendarPageContentProps, 'view'>

function useCalendarDisplayState({ weekStart, weekEnd, todayKey, dayMap, showRecurring, rangeDayMap, t, locale, view, error, refresh, rangeError, rangeRefresh, setCalendarHasError }: CalendarDisplayStateInputs) {
  const gridColumns = useMemo(() => buildCalendarGridColumns(weekStart, weekEnd, todayKey), [weekStart, weekEnd, todayKey])

  const displayMonthDayMap = useMemo(
    () => filterRecurringDayMap(dayMap, showRecurring),
    [dayMap, showRecurring],
  )
  const displayRangeDayMap = useMemo(
    () => filterRecurringDayMap(rangeDayMap, showRecurring),
    [rangeDayMap, showRecurring],
  )

  const weekLabel = t('calendar.range.label', formatCalendarSpanTitle(weekStart, weekEnd, locale))

  const {
    dayMap: activeDayMap,
    error: activeError,
    refresh: activeRefresh,
  } =
    view === 'month'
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
  return { activeDayMap, displayMonthDayMap, displayRangeDayMap, weekLabel, activeError, activeRefresh, gridColumns }
}

type CalendarDateActionsInputs = Pick<ReturnType<typeof useCalendarScreenSession>, 'setMonthSlide' | 'todayKey' | 'setWeekSlide' | 'setWeekAnchor' | 'setIsDayDetailOpen' | 'setRangeOffset'> & Pick<CalendarPageContentProps, 'currentMonth' | 'setSelectedDay' | 'view' | 'navigation'>

function useCalendarDateActions(inputs: CalendarDateActionsInputs) {
  const actions = useMemo(() => createCalendarDateActions({ ...inputs, showMonthDay: inputs.navigation.showMonthDay }), [inputs])
  return actions
}

type CalendarEntryStateInputs = Pick<CalendarPageContentProps, 'selectedDay' | 'monthQuery'> & Pick<ReturnType<typeof useCalendarDisplayState>, 'activeDayMap'> & Pick<ReturnType<typeof useCalendarEventState>, 'showRecurring'> & Pick<ReturnType<typeof useCalendarScreenSession>, 'hasProAccess' | 'todayKey' | 'logHabit'> & Pick<ReturnType<typeof useCalendarEventState>, 'calendarEventsResult'>

function useCalendarEntryState({ selectedDay, activeDayMap, showRecurring, monthQuery, hasProAccess, calendarEventsResult, todayKey, logHabit }: CalendarEntryStateInputs) {
  const selectedEntries = useMemo(() => {
    if (!selectedDay) return []
    return orderCalendarDayEntries(activeDayMap.get(selectedDay) ?? monthQuery.dayMap.get(selectedDay) ?? [])
  }, [selectedDay, activeDayMap, monthQuery.dayMap])

  const monthDayEntries = useMemo(
    () => filterRecurringEntries(orderCalendarDayEntries(monthQuery.loadingDayMap?.get(selectedDay) ?? selectedEntries), showRecurring),
    [monthQuery.loadingDayMap, selectedDay, showRecurring, selectedEntries],
  )

  const selectedCalendarEvents = useMemo(
    () =>
      hasProAccess && calendarEventsResult?.status === 'connected'
        ? filterCalendarSyncEventsByDate(calendarEventsResult.events, selectedDay)
        : [],
    [calendarEventsResult, hasProAccess, selectedDay],
  )

  const selectedDayLoggable = isCalendarDayLoggable(selectedDay, todayKey)
  const allCalendarEvents = useMemo(
    () => (hasProAccess && calendarEventsResult?.status === 'connected' ? calendarEventsResult.events : []),
    [calendarEventsResult, hasProAccess],
  )

  const selectedEntrySourceStates = useMemo(() => {
    const sourceStates = new Map<string, boolean>()
    if (!selectedDay) return sourceStates
    for (const entry of selectedEntries) {
      sourceStates.set(
        getCalendarEntryMutationKey(selectedDay, entry.habitId),
        entry.status === 'completed',
      )
    }
    return sourceStates
  }, [selectedDay, selectedEntries])
  const { pendingEntryStates, startEntryMutation } = useCalendarEntryMutationLock(
    selectedEntrySourceStates,
  )

  function changeSelectedEntry(
    entry: CalendarDayEntry,
    checked: boolean,
  ): Promise<unknown> | null {
    if (!selectedDay) return null
    const entryKey = getCalendarEntryMutationKey(selectedDay, entry.habitId)
    return startEntryMutation(
      entryKey,
      checked,
      () => logHabit.mutateAsync({
        habitId: entry.habitId,
        date: selectedDay,
        intent: checked ? 'log' : 'unlog',
      }),
    )
  }
  return { monthDayEntries, selectedCalendarEvents, allCalendarEvents, selectedDayLoggable, pendingEntryStates, changeSelectedEntry, selectedEntries }
}

function calendarStatTiles(stats: { bestStreak: number; totalLogs: number; missed: number }, t: ReturnType<typeof useTranslations>) {
  return [
    { key: 'bestStreak', value: stats.bestStreak, label: t('calendar.bestStreak') },
    { key: 'totalLogs', value: stats.totalLogs, label: t('calendar.totalLogs') },
    { key: 'missed', value: stats.missed, label: t('calendar.missedCount') },
  ] as const
}

type CalendarViewModelInputs = Pick<CalendarPageContentProps, 'selectedDay' | 'currentMonth'> & Pick<ReturnType<typeof useCalendarScreenSession>, 'locale' | 'todayKey' | 't' | 'weekStartsOn'> & Pick<ReturnType<typeof useCalendarDisplayState>, 'displayMonthDayMap' | 'displayRangeDayMap'> & Pick<ReturnType<typeof useCalendarRangeState>, 'isLoading' | 'rangeEnd'>

function useCalendarViewModel({ selectedDay, locale, todayKey, t, currentMonth, displayMonthDayMap, weekStartsOn, isLoading, rangeEnd, displayRangeDayMap }: CalendarViewModelInputs) {
  const dayDetailTitle = useMemo(() => {
    if (!selectedDay) return ''
    return formatCalendarDayTitle(selectedDay, locale, todayKey, (date) => t('dates.todayWithDate', { date }))
  }, [selectedDay, locale, todayKey, t])

  const { monthStats } = useMemo(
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

  const weekdayLabels = useMemo(() => formatWeekdayLabels(locale, weekStartsOn), [locale, weekStartsOn])

  const rangeLabel = t('calendar.range.label', formatCalendarSpanEnds(rangeModel.start, rangeModel.end, locale))
  const rangeTitle = t('calendar.range.label', formatCalendarSpanTitle(rangeModel.start, rangeModel.end, locale))

  const monthStatTiles = useMemo(() => calendarStatTiles(monthStats, t), [monthStats, t])
  const rangeStatTiles = useMemo(() => calendarStatTiles(rangeModel.stats, t), [rangeModel.stats, t])

  return { monthStats, rangeLabel, rangeTitle, monthDisplayState, monthStatTiles, rangeModel, weekdayLabels, rangeStatTiles, dayDetailTitle }
}

type CalendarMonthSwipeInputs = Pick<ReturnType<typeof useCalendarDateActions>, 'nextMonth' | 'prevMonth'> & Pick<ReturnType<typeof useCalendarScreenSession>, 'isOnline' | 'setShowCreateRefusal' | 'router'>

function useCalendarMonthSwipe({ nextMonth, prevMonth, isOnline, setShowCreateRefusal, router }: CalendarMonthSwipeInputs) {
  const touchStart = useRef<{ x: number; y: number } | null>(null)

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    const touch = e.touches[0]
    if (touch) touchStart.current = { x: touch.clientX, y: touch.clientY }
  }, [])

  const handleTouchEnd = useCallback((e: React.TouchEvent) => {
    if (touchStart.current === null) return
    const touch = e.changedTouches[0]
    const start = touchStart.current
    touchStart.current = null
    if (!touch) return
    const deltaX = touch.clientX - start.x
    const deltaY = touch.clientY - start.y
    if (Math.abs(deltaX) <= CALENDAR_MONTH_SWIPE_THRESHOLD) return
    if (Math.abs(deltaX) <= Math.abs(deltaY) * CALENDAR_HORIZONTAL_SWIPE_DIRECTION_RATIO) return
    if (deltaX < 0) {
      nextMonth()
    } else {
      prevMonth()
    }
  }, [nextMonth, prevMonth])

  const openHabitCreation = useCallback((date?: string) => {
    if (!isOnline) { setShowCreateRefusal(true); return }
    router.push(buildHabitCreateHref({ date, from: '/calendar' }))
  }, [isOnline, setShowCreateRefusal, router])
  return { handleTouchStart, handleTouchEnd, openHabitCreation }
}

type CalendarHeaderStateInputs = { orbitLine: ReactNode } & Pick<ReturnType<typeof useCalendarViewModel>, 'rangeLabel' | 'rangeTitle'> & Pick<CalendarPageContentProps, 'view' | 'setView' | 'currentMonth' | 'selectedDay' | 'profile' | 'profileError'> & Pick<ReturnType<typeof useCalendarScreenSession>, 't' | 'todayKey' | 'weekStartsOn' | 'rangeOffset' | 'agendaOffset' | 'locale' | 'setRangeOffset' | 'setAgendaOffset'> & Pick<ReturnType<typeof useCalendarRangeState>, 'weekStart' | 'agendaStart' | 'agendaEnd'> & Pick<ReturnType<typeof useCalendarDisplayState>, 'weekLabel' | 'activeError'> & Pick<ReturnType<typeof useCalendarDateActions>, 'prevWeek' | 'nextWeek' | 'goToCurrentWeek' | 'previousRange' | 'nextRange' | 'prevMonth' | 'nextMonth' | 'goToCurrentMonth' | 'selectMonth' | 'selectDate'>

function useCalendarHeaderState({ orbitLine, selectDate, view, t, currentMonth, todayKey, selectedDay, weekStart, weekStartsOn, rangeOffset, agendaOffset, weekLabel, rangeLabel, rangeTitle, agendaStart, agendaEnd, locale, prevWeek, nextWeek, goToCurrentWeek, previousRange, nextRange, setRangeOffset, setAgendaOffset, prevMonth, nextMonth, goToCurrentMonth, selectMonth }: CalendarHeaderStateInputs) {
  const turn = {
    currentMonth,
    todayKey,
    ...buildCalendarHeaderState({
      view, selectedDay, todayKey, weekStart, weekStartsOn, rangeOffset, agendaOffset,
      weekLabel, rangeLabel, rangeTitle, agendaStart, agendaEnd, locale, translate: t,
      prevWeek, nextWeek, goToCurrentWeek, previousRange, nextRange, setRangeOffset, setAgendaOffset
    }),
    previousMonthLabel: t('common.previousMonth'),
    nextMonthLabel: t('common.nextMonth'),
    onPreviousMonth: prevMonth,
    onNextMonth: nextMonth,
    onCurrentMonth: goToCurrentMonth,
    onSelectMonth: selectMonth,
    onSelectDate: selectDate,
  }
  return { turn, orbitLine }
}

export function useCalendarScreenState(props: Readonly<CalendarPageContentProps>) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [dayPageOpen, setDayPageOpen] = useState(false)
  const calendarScreenSession = useCalendarScreenSession({ ...props })
  const calendarEventState = useCalendarEventState({ ...calendarScreenSession, ...props })
  const calendarRangeState = useCalendarRangeState({ ...props, ...calendarScreenSession })
  const calendarDisplayState = useCalendarDisplayState({ ...calendarRangeState, ...calendarScreenSession, ...calendarEventState, ...props })
  const calendarDateActions = useCalendarDateActions({ ...calendarScreenSession, ...props })
  const calendarViewModel = useCalendarViewModel({ ...props, ...calendarScreenSession, ...calendarDisplayState, ...calendarRangeState })
  const selectedDay = props.view === 'range' ? calendarRangeDayKey(calendarViewModel.rangeModel, props.selectedDay) : props.selectedDay
  const calendarEntryState = useCalendarEntryState({ ...props, ...calendarDisplayState, ...calendarScreenSession, ...calendarEventState, selectedDay })
  const calendarMonthSwipe = useCalendarMonthSwipe({ ...calendarDateActions, ...calendarScreenSession })
  const orbitLine = <CalendarOrbitLine {...props} {...calendarScreenSession} {...calendarRangeState} {...calendarDisplayState} {...calendarViewModel} />
  const calendarHeaderState = useCalendarHeaderState({ ...calendarViewModel, ...props, ...calendarScreenSession, ...calendarRangeState, ...calendarDisplayState, ...calendarDateActions, orbitLine })
  const dayIsPage = !calendarScreenSession.isWideDesktop
  const quietMonth = props.view === 'month' && isQuietCalendarMonth({ state: calendarViewModel.monthDisplayState, hasEntries: calendarViewModel.monthStats.hasEntries, currentMonth: props.currentMonth, events: calendarEntryState.allCalendarEvents })
  const closeDayPage = useDayPageHistory({ open: dayPageOpen && dayIsPage, selectedDay: props.selectedDay, onClose: () => { if (calendarScreenSession.showImportSheet) calendarScreenSession.closeImport(); setDayPageOpen(false) } })
  return { dayPageOpen: dayPageOpen && dayIsPage, openDayPage: () => { if (dayIsPage) setDayPageOpen(true) }, closeDayPage, quietMonth, dayFailed: Boolean(calendarRangeState.error) && !calendarDisplayState.activeDayMap.has(props.selectedDay), pickerOpen, openPicker: () => setPickerOpen(true), closePicker: () => setPickerOpen(false), ...props, ...calendarScreenSession, ...calendarEventState, ...calendarRangeState, ...calendarDisplayState, ...calendarDateActions, ...calendarEntryState, ...calendarViewModel, ...calendarMonthSwipe, ...calendarHeaderState, selectedDay }
}

export type CalendarScreenState = ReturnType<typeof useCalendarScreenState>
