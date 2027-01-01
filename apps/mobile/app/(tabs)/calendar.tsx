import { calendarSwipeActions } from '@orbit/shared/utils/date-swipe'
import { DateSwipe } from '@/components/kit/date-swipe'
import { useCalendarNavigation } from './calendar/_components/use-calendar-navigation'
import { useCalendarScreenState, type CalendarScreenContentProps, type CalendarScreenState } from './calendar/_components/use-calendar-screen-state'

import { CalendarViewRouter, calendarScene } from './calendar/_components/calendar-view-router'
import { PageScreen } from '@/components/kit/screens'
import { LongScroll } from '@/components/kit/long-rows'
import { TopBar } from '@/components/kit/top-bar'
import { CalendarLoading } from './calendar/_components/calendar-loading'
import { useScreen } from '@/components/kit/use-screen'
import { useShellScrollerClearance } from '@/components/shell/shell-scroller-clearance'
import { SIZES } from '@/components/kit/sizes'
import { NotificationBell } from '@/components/navigation/notification-bell'
import { CalendarLoadError } from './calendar/_components/calendar-load-error'

import { calendarImportInitialEventId } from '@orbit/shared/utils/calendar-sync'

import { CalendarOptions } from './calendar/_components/calendar-options'


import { CalendarDayPage } from './calendar/_components/calendar-day-page'

import { useMemo, type ReactNode } from "react"

import { View } from "react-native"

import { ScreenReaderHeading } from '@/components/ui/screen-reader-heading'


import { calendarKeys, habitKeys, pickQueryFields, profileKeys } from '@orbit/shared/query'

import { calendarMonthForDay } from "@orbit/shared/utils"


import { useCalendarData } from '@/hooks/use-calendar-data'
import { useCurrentDate } from './use-today-date'

import { useRefreshOnFocus } from '@/hooks/use-refresh-on-focus'

import { useProfile } from "@/hooks/use-profile"


import { Sheet } from '@/components/ui/sheet'

import { CalendarDayDetail } from "./calendar/_components/calendar-day-detail"

import { CalendarDayEvents } from './calendar/_components/calendar-day-events'

import { CalendarImportContent } from '@/components/calendar-sync/calendar-import-content'

const SHOWN_QUERY_KEYS = [profileKeys.all, habitKeys.calendarPrefix(), calendarKeys.all]

export default function CalendarScreen() {
  useRefreshOnFocus(SHOWN_QUERY_KEYS)
  const { profile, error: profileError, refetch: refetchProfile } = useProfile()
  const navigation = useCalendarNavigation()
  const { selectedDay, setSelectedDay, view, setView } = navigation
  const monthKey = selectedDay.slice(0, 7)
  const currentMonth = useMemo(() => calendarMonthForDay(`${monthKey}-01`), [monthKey])
  const monthQuery = useCalendarData(currentMonth, useCurrentDate(profile?.timeZone), view === 'month')

  return (
    <CalendarScreenContent
      navigation={navigation}
      profile={profile}
      profileError={profileError}
      onRetryProfile={() => void refetchProfile()}
      currentMonth={currentMonth}
      selectedDay={selectedDay}
      setSelectedDay={setSelectedDay}
      monthQuery={pickQueryFields(monthQuery, ['dayMap', 'error', 'isFetching', 'refresh', 'loadingDayMap'], {
        isLoading: !profile || monthQuery.isLoading,
      })}
      view={view}
      setView={setView}
    />
  )
}

function QuietMonth({ header, children }: Readonly<{ header: ReactNode; children: ReactNode }>) {
  const { margin } = useScreen()
  const clearance = useShellScrollerClearance()
  return (
    <View style={{ flex: 1, paddingHorizontal: margin, paddingTop: SIZES.scroll.top, paddingBottom: clearance === 0 ? SIZES.scroll.bottom : clearance }}>
      {header}
      {children}
    </View>
  )
}

function CalendarScreenBody({ state, top }: Readonly<{ state: CalendarScreenState; top: ReactNode }>) {
  const { profile, profileError, onRetryProfile, view, t, activeError, activeRefresh, calendarHeader, isLoading, rangeLoading, monthSlide, quietMonth } = state
  if (!profile && profileError) return <CalendarLoadError top={top} onRetry={onRetryProfile} error={profileError} />
  if (profile && activeError) return <CalendarLoadError top={top} head={calendarHeader} onRetry={() => void activeRefresh()} error={new Error(activeError)} />
  if (!profile || (view === 'month' ? isLoading && !monthSlide : rangeLoading)) return <CalendarLoading view={view} label={t('calendar.loading')} top={top} head={profile ? calendarHeader : undefined} weekdays={state.weekdayHeaders.map((header) => header.label)} />
  return (
    <PageScreen top={top} head={quietMonth ? undefined : calendarHeader} scene={calendarScene(state)} talk fill={quietMonth} long={!quietMonth} scrollKey={view} rootId="calendario">
      {quietMonth ? <QuietMonth header={calendarHeader}><CalendarViewRouter state={state} /></QuietMonth> : <CalendarViewRouter state={state} />}
    </PageScreen>
  )
}

function CalendarScreenContent(props: Readonly<CalendarScreenContentProps>) {
  const state = useCalendarScreenState(props)
  const { profile, selectedDay, view, router, t, openImport, displayTime, styles, isDayDetailOpen, sheetRef, openDayDisclosure, setIsEventsOpen, openHabit, disclosedWeekDay, isEventsOpen, showImportSheet, closeImport, reviewRequested, importRequested, params, initialImportEventId, importStart, setIsImportOpen, showEventSource, calendarEventsState, refetchCalendarEvents, openOrbitPro, rangeLoadingLabel, closeDayDetail, formattedSelectedDate, selectedCalendarEvents, completedCount, selectedDayLoggable, pendingEntryStates, changeSelectedEntry, filteredEntries, goToSelectedDay, openGoogleCalendar, viewSelector, openPicker } = state

  const top = <TopBar views={viewSelector} tools={<><CalendarOptions onGoogleCalendar={profile ? openGoogleCalendar : undefined} onPickMonth={openPicker} /><NotificationBell /></>} />

  return (
    <View style={{ flex: 1 }}>
      <ScreenReaderHeading title={t('nav.calendar')} />
      {state.calendarPicker ?? (showImportSheet ? <CalendarImportContent
        reviewMode={reviewRequested}
        initialEventId={calendarImportInitialEventId(importRequested, params.event ?? null, initialImportEventId)}
        start={importStart}
        onClose={(afterClose) => { closeImport(); afterClose?.() }}
        onGoToHabits={() => { setIsImportOpen(false); router.push('/(tabs)') }}
        onViewPro={openOrbitPro}
      /> : (
        <DateSwipe enabled={!isEventsOpen && !(view === 'week' && isDayDetailOpen)} {...calendarSwipeActions(state, state.period)}>
          {state.dayPageOpen ? <CalendarDayPage state={state} /> : <CalendarScreenBody state={state} top={top} />}
        </DateSwipe>
      ))}

      {isDayDetailOpen && view === 'week' && selectedDay ? (<Sheet
        ref={sheetRef}
        open
        onClose={closeDayDetail}
        title={formattedSelectedDate}
        key={selectedDay}
        virtualizedBody
      >
        <LongScroll style={styles.sheetScroll} contentContainerStyle={styles.sheetContent}>
          <CalendarDayDetail
            loadingLabel={rangeLoadingLabel}
            selectedDate={selectedDay}
            title={formattedSelectedDate}
            showTitle={false}
            filteredEntries={filteredEntries}
            calendarEvents={selectedCalendarEvents}
            showEventSource={showEventSource}
            calendarEventsState={calendarEventsState}
            onRetryCalendarEvents={() => void refetchCalendarEvents()}
            onOpenCalendarImport={openImport}
            onOpenEvents={() => openDayDisclosure(() => setIsEventsOpen(true))}
            onOpenHabit={(id) => openDayDisclosure(() => openHabit(id, selectedDay))}
            onViewPro={openOrbitPro}
            completedCount={completedCount}
            loggable={selectedDayLoggable}
            pendingEntryStates={pendingEntryStates}
            onEntryChange={changeSelectedEntry}
            onGoToDay={goToSelectedDay}
            displayTime={displayTime}
            t={t}
          />
        </LongScroll>
      </Sheet>) : null}
      {disclosedWeekDay ? <CalendarDayEvents key={disclosedWeekDay} sheetOnly open={isEventsOpen} onClose={() => setIsEventsOpen(false)} calendarEvents={selectedCalendarEvents} showEventSource={showEventSource} onOpenImport={openImport} t={t} displayTime={displayTime} /> : null}
    </View>
  )
}
