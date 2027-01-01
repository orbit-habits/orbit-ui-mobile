'use client'

import { useDateSwipe } from '@/hooks/use-date-swipe'
import { calendarSwipeActions } from '@orbit/shared/utils/date-swipe'
import { useCalendarScreenState, type CalendarPageContentProps } from './_components/use-calendar-screen-state'
import { calendarImportInitialEventId } from '@orbit/shared/utils/calendar-sync'
import { useMemo, Suspense, type ReactNode } from 'react'
import type { CalendarScreenState } from './_components/use-calendar-screen-state'
import { pickQueryFields } from '@orbit/shared/query'
import { calendarMonthForDay } from '@orbit/shared/utils'
import { useCalendarData } from '@/hooks/use-calendar-data'
import { useProfile } from '@/hooks/use-profile'
import { useToday } from '../today-provider'
import { CalendarDayEvents } from '@/components/calendar/calendar-day-events'
import { CalendarImportContent } from '@/components/calendar-sync/calendar-import-content'
import { Sheet } from '@/components/ui/sheet'
import { CalendarOptions } from './_components/calendar-options'
import { CalendarDayPage } from './_components/calendar-day-page'
import { useCalendarNavigation } from '@/hooks/use-calendar-navigation'
import { PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { CALENDAR_LOADING_SCENE, CalendarLoadingBody, CalendarLoadingSide, CalendarLoadingTurn } from '@/components/calendar-loading'
import { CalendarLoadError } from '@/components/calendar/calendar-load-error'
import { CalendarTurn, CalendarPicker } from './_components/calendar-shell'
import { CalendarViewSelector } from './_components/calendar-view-selector'
import { NotificationBell } from '@/components/navigation/notification-bell'
import { CalendarDayPanel, calendarScene, useCalendarViewParts } from './_components/calendar-view-router'

export default function CalendarPage() {
  return <Suspense fallback={null}><CalendarPageState /></Suspense>
}

function CalendarPageState() {
  const { profile, error: profileError, refetch: refetchProfile } = useProfile()
  const navigation = useCalendarNavigation()
  const { selectedDay, setSelectedDay, view, setView } = navigation
  const monthKey = selectedDay.slice(0, 7)
  const currentMonth = useMemo(() => calendarMonthForDay(`${monthKey}-01`), [monthKey])
  const monthQuery = useCalendarData(currentMonth, useToday(profile?.timeZone), view === 'month')

  return (
    <CalendarPageContent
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

function CalendarScreenBody({ state, top, side, children }: Readonly<{ state: CalendarScreenState; top: ReactNode; side: ReactNode; children: ReactNode }>) {
  const { profile, profileError, onRetryProfile, view, t, activeError, activeRefresh, turn, orbitLine, isLoading, rangeLoading, monthSlide, quietMonth } = state
  if (!profile && profileError) return <CalendarLoadError top={top} onRetry={onRetryProfile} error={profileError} />
  if (profile && activeError) return <CalendarLoadError top={top} head={<CalendarTurn {...turn} />} onRetry={() => void activeRefresh()} error={new Error(activeError)} />
  const loading = !profile || (view === 'month' ? isLoading && !monthSlide : rangeLoading)
  const head = <>
    {profile ? <CalendarTurn {...turn} /> : <CalendarLoadingTurn />}
    {loading || quietMonth ? null : orbitLine}
  </>
  return (
    <PageScreen
      name={t('nav.calendar')}
      top={top}
      head={head}
      scene={loading ? CALENDAR_LOADING_SCENE : calendarScene(state)}
      talk
      side={loading ? <CalendarLoadingSide /> : side}
      scrollKey={view}
      fill={!loading && quietMonth}
    >
      {loading ? <CalendarLoadingBody label={t('calendar.loading')} view={view} /> : children}
    </PageScreen>
  )
}

function CalendarPageContent(props: Readonly<CalendarPageContentProps>) {
  const state = useCalendarScreenState(props)
  const { dayPageOpen, openDayPage, profile, selectedDay, view, setView, setIsDayDetailOpen, router, openGoogleCalendar, openImport, isDayDetailOpen, sheetRef, openDayDisclosure, setIsEventsOpen, openHabit, disclosedWeekDay, isEventsOpen, showImportSheet, closeImport, reviewRequested, importRequested, searchParams, initialImportEventId, importStart, setIsImportOpen, openOrbitPro, selectedCalendarEvents, showEventSource, dayDetailTitle, turn, isWideDesktop, pickerOpen, openPicker, closePicker } = state
  const parts = useCalendarViewParts(state)
  const swipe = useDateSwipe({
    enabled: !pickerOpen && !showImportSheet && !isEventsOpen && !(view === 'week' && isDayDetailOpen),
    ...calendarSwipeActions(state, turn.period),
  })

  const top = <TopBar
    views={<CalendarViewSelector view={view} onChange={setView} />}
    tools={<><CalendarOptions onGoogleCalendar={profile ? openGoogleCalendar : undefined} onPickMonth={openPicker} /><span className="lg:hidden"><NotificationBell /></span></>}
  />
  const screen = <CalendarScreenBody state={state} top={top} side={isWideDesktop ? parts.side : undefined}>{parts.main}</CalendarScreenBody>

  return (
    <div data-calendar-page="" data-date-swipe="" {...swipe} className="contents">
      {pickerOpen ? <CalendarPicker currentMonth={turn.currentMonth} todayKey={turn.todayKey} onCurrentMonth={turn.onCurrentMonth} onSelectMonth={turn.onSelectMonth} onSelectDate={(date) => { turn.onSelectDate(date); if (date !== turn.todayKey) openDayPage() }} onClose={closePicker} /> : showImportSheet ? <CalendarImportContent
        reviewMode={reviewRequested}
        initialEventId={calendarImportInitialEventId(importRequested, searchParams.get('event'), initialImportEventId)}
        start={importStart}
        onClose={closeImport}
        onGoToHabits={() => { setIsImportOpen(false); router.push('/') }}
        onViewPro={openOrbitPro}
      /> : dayPageOpen ? <CalendarDayPage state={state} /> : screen}
      {isDayDetailOpen && view === 'week' && !isWideDesktop ? (<Sheet
        ref={sheetRef}
        open
        onClose={() => (setIsDayDetailOpen)(false)}
        title={dayDetailTitle}
      >
        <CalendarDayPanel state={state} showTitle={false} onOpenEvents={() => openDayDisclosure(() => setIsEventsOpen(true))} onOpenHabit={(id) => openDayDisclosure(() => openHabit(id, selectedDay))} />
      </Sheet>) : null}
      {disclosedWeekDay ? <CalendarDayEvents key={disclosedWeekDay} sheetOnly open={isEventsOpen} onClose={() => setIsEventsOpen(false)} calendarEvents={selectedCalendarEvents} showEventSource={showEventSource} onOpenImport={openImport} /> : null}
    </div>
  )
}
