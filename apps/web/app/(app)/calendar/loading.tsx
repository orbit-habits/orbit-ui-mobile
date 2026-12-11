'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { calendarMonthForDay } from '@orbit/shared/utils'
import { resolveCalendarProfileSettings, type CalendarView } from '@orbit/shared/utils/calendar-navigation'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import { CalendarGrid } from '@/components/calendar/calendar-grid'
import { ShellHeader } from '@/components/shell/shell-header'
import { useProfile } from '@/hooks/use-profile'
import { useToday } from '../today-provider'
import { CalendarOptionsButton, CalendarOptionsRow } from './_components/calendar-options-row'
import { CalendarHeaderGroup, CalendarMonthTitleRow, CalendarViewRow } from './_components/calendar-month-title-row'
import { CalendarViewSelector } from './_components/calendar-view-selector'
import { calendarPageLayout } from './_components/calendar-page-layout'

const NO_DAYS = new Map<string, CalendarDayEntry[]>()
const MONTH: CalendarView = 'month'
const noop = () => {}

export default function CalendarLoading() {
  const t = useTranslations()
  const { profile } = useProfile()
  const todayKey = useToday(profile?.timeZone)
  const { weekStartsOn } = resolveCalendarProfileSettings(profile)
  const month = useMemo(() => calendarMonthForDay(todayKey), [todayKey])
  const header = <div inert><CalendarHeaderGroup>
    <CalendarMonthTitleRow currentMonth={month} todayKey={todayKey} isTodaySelected previousMonthLabel={t('common.previousMonth')} nextMonthLabel={t('common.nextMonth')}
      onPreviousMonth={noop} onNextMonth={noop} pickerId="calendar-loading-picker" pickerOpen={false} onReturn={noop} onOpenPicker={noop} />
    <CalendarViewRow><CalendarViewSelector view={MONTH} onChange={noop} /></CalendarViewRow>
  </CalendarHeaderGroup></div>
  const pageLayout = calendarPageLayout(MONTH, false, false, false, header, false)
  return (
    <div {...pageLayout.viewportProps} data-calendar-page="" data-route-loading="" className={pageLayout.pageClass}>
      <h1 className="sr-only" tabIndex={-1}>{t('nav.calendar')}</h1>
      <div className={pageLayout.contentClass}>
        <ShellHeader><div inert><CalendarOptionsRow><CalendarOptionsButton aria-label={t('calendar.options')} /></CalendarOptionsRow></div></ShellHeader>
        {pageLayout.header}
        <CalendarGrid isLoading currentMonth={month} dayMap={NO_DAYS} onSelectDay={noop} weekStartsOn={weekStartsOn} todayKey={todayKey} />
      </div>
    </div>
  )
}
