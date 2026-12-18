'use client'

import { useTranslations } from 'next-intl'
import { resolveCalendarProfileSettings } from '@orbit/shared/utils/calendar-navigation'
import { ShellHeader } from '@/components/shell/shell-header'
import { useProfile } from '@/hooks/use-profile'
import { useToday } from '../today-provider'
import { CalendarOptionsButton, CalendarOptionsRow } from './_components/calendar-options-row'
import { CalendarGridSkeleton, CalendarHeaderSkeleton, calendarWeekRows } from './_components/calendar-loading-skeleton'
import { calendarPageLayout } from './_components/calendar-page-layout'

export default function CalendarLoading() {
  const t = useTranslations()
  const { profile } = useProfile()
  const todayKey = useToday(profile?.timeZone)
  const { weekStartsOn } = resolveCalendarProfileSettings(profile)
  const pageLayout = calendarPageLayout('month', false, false, false, <CalendarHeaderSkeleton />, false)
  return (
    <div {...pageLayout.viewportProps} data-calendar-page="" data-route-loading="" className={pageLayout.pageClass}>
      <h1 className="sr-only" tabIndex={-1}>{t('nav.calendar')}</h1>
      <div className={pageLayout.contentClass}>
        <ShellHeader><div inert><CalendarOptionsRow><CalendarOptionsButton aria-label={t('calendar.options')} /></CalendarOptionsRow></div></ShellHeader>
        {pageLayout.header}
        <CalendarGridSkeleton rows={calendarWeekRows(todayKey, weekStartsOn)} />
      </div>
    </div>
  )
}
