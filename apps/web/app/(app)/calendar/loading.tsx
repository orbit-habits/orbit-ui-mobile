'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { calendarMonthForDay } from '@orbit/shared/utils'
import { resolveCalendarProfileSettings, type CalendarView } from '@orbit/shared/utils/calendar-navigation'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import { CalendarGrid } from '@/components/calendar/calendar-grid'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useFlag } from '@/hooks/use-flag'
import { useOffline } from '@/hooks/use-offline'
import { useProfile } from '@/hooks/use-profile'
import { useToday } from '../today-provider'
import { CalendarOptions } from './_components/calendar-options'
import { CalendarHeader } from './_components/calendar-shell'
import { CalendarOrbitLine } from './_components/calendar-orbit-line'
import { calendarPageLayout, calendarViewOptions } from './_components/use-calendar-screen-state'

const NO_DAYS = new Map<string, CalendarDayEntry[]>()
const MONTH: CalendarView = 'month'
const noop = () => {}

export default function CalendarLoading() {
  const t = useTranslations()
  const guided = useFlag('orbit_guided_flows')
  const { isOnline } = useOffline()
  const { profile } = useProfile()
  const todayKey = useToday(profile?.timeZone)
  const { weekStartsOn } = resolveCalendarProfileSettings(profile)
  const month = useMemo(() => calendarMonthForDay(todayKey), [todayKey])
  const viewOptions = useMemo(() => calendarViewOptions(t), [t])
  const orbitLine = <CalendarOrbitLine view={MONTH} currentMonth={month} monthDisplayState="loading" selectedDay={todayKey} todayKey={todayKey}
    displayMonthDayMap={NO_DAYS} displayRangeDayMap={NO_DAYS} rangeLoading weekStart={month} weekEnd={month} agendaStart={month} agendaEnd={month} rangeModel={{ start: month, end: month }} isOnline={isOnline} />
  const header = <div inert><CalendarHeader currentMonth={month} todayKey={todayKey} isTodaySelected previousMonthLabel={t('common.previousMonth')} nextMonthLabel={t('common.nextMonth')}
    onPreviousMonth={noop} onNextMonth={noop} onCurrentMonth={noop} onSelectMonth={noop} orbitLine={orbitLine} guided={guided}
    viewSelector={<SegmentedControl<CalendarView> fullWidth options={viewOptions} value={MONTH} onChange={noop} label={t('calendar.view.switchLabel')} />} /></div>
  const pageLayout = calendarPageLayout(MONTH, false, false, false, header, guided)
  return (
    <div {...pageLayout.viewportProps} data-calendar-page="" data-route-loading="" className={pageLayout.pageClass}>
      <h1 className="sr-only" tabIndex={-1}>{t('nav.calendar')}</h1>
      <div className={pageLayout.contentClass}>
        <CalendarOptions guided={guided} />
        {pageLayout.header}
        <CalendarGrid isLoading currentMonth={month} dayMap={NO_DAYS} onSelectDay={noop} weekStartsOn={weekStartsOn} todayKey={todayKey} />
      </div>
    </div>
  )
}
