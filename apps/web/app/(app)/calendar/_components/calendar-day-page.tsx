'use client'

import { useLocale, useTranslations } from 'next-intl'
import { calendarDayPageTitle, calendarDayPageWeekday } from '@orbit/shared/utils'
import { PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { Caption } from '@/components/kit/words'
import { CalendarDayPanel } from './calendar-view-router'
import { CalendarDaySync } from './calendar-day-sync'
import type { CalendarScreenState } from './use-calendar-screen-state'

/** One day of the month as a page of its own: its date, how it went, its habits and its events. */
export function CalendarDayPage({ state }: Readonly<{ state: CalendarScreenState }>) {
  const t = useTranslations()
  const locale = useLocale()
  const { selectedDay, todayKey, monthDayEntries, closeDayPage } = state
  const completed = monthDayEntries.filter((entry) => entry.status === 'completed').length
  const total = monthDayEntries.length
  const title = calendarDayPageTitle({ dateKey: selectedDay, todayKey, locale, completed, total, labels: { done: t('calendar.dayDone'), progress: t('calendar.dayDetail.completionSummary', { done: completed, total }), nothing: t('calendar.dayDetail.nothingDue') } })
  return (
    <PageScreen top={<TopBar onBack={closeDayPage} backLabel={t('common.goBack')} />} title={title} scene={{ act: 'home' }} talk>
      <CalendarDayPanel state={state} showTitle={false} />
      <CalendarDaySync state={state} />
      {selectedDay > todayKey && total > 0 ? <Caption>{t('calendar.orbit.dayFuture', { weekday: calendarDayPageWeekday(selectedDay, locale), count: total })}</Caption> : null}
    </PageScreen>
  )
}
