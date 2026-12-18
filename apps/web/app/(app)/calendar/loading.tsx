'use client'

import { useTranslations } from 'next-intl'
import { ShellHeader } from '@/components/shell/shell-header'
import { CalendarGridSkeleton, CalendarHeaderSkeleton, CalendarOptionsSkeleton } from './_components/calendar-loading-skeleton'
import { calendarPageLayout } from './_components/calendar-page-layout'

export default function CalendarLoading() {
  const t = useTranslations()
  const pageLayout = calendarPageLayout('month', false, false, false, <CalendarHeaderSkeleton />, false)
  return (
    <div {...pageLayout.viewportProps} data-calendar-page="" data-route-loading="" className={pageLayout.pageClass}>
      <h1 className="sr-only" tabIndex={-1}>{t('nav.calendar')}</h1>
      <div className={pageLayout.contentClass}>
        <ShellHeader><CalendarOptionsSkeleton /></ShellHeader>
        {pageLayout.header}
        <CalendarGridSkeleton />
      </div>
    </div>
  )
}
