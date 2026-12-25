'use client'

import { useEffect, useRef } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { calendarDayPageTitle, calendarDayPageWeekday } from '@orbit/shared/utils'
import { PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { Caption } from '@/components/kit/words'
import { CalendarDayPanel } from './calendar-view-router'
import { CalendarDaySync } from './calendar-day-sync'
import type { CalendarScreenState } from './use-calendar-screen-state'

function useDayPageFocus(onClose: () => void) {
  const page = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    page.current?.querySelector<HTMLElement>('.k-top button')?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      const inPage = event.target === document.body || (event.target instanceof Node && page.current?.contains(event.target) === true)
      if (event.key === 'Escape' && inPage && !event.defaultPrevented) close.current()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      if (document.activeElement === document.body) document.querySelector<HTMLElement>('.k-day[data-selected="true"]')?.focus()
    }
  }, [])
  return page
}

/** One day of the month as a page of its own: its date, how it went, its habits and its events. */
export function CalendarDayPage({ state }: Readonly<{ state: CalendarScreenState }>) {
  const t = useTranslations()
  const locale = useLocale()
  const { selectedDay, todayKey, monthDayEntries, closeDayPage, isLoading, dayFailed } = state
  const completed = monthDayEntries.filter((entry) => entry.status === 'completed').length
  const total = monthDayEntries.length
  const title = calendarDayPageTitle({ dateKey: selectedDay, todayKey, locale, completed, total, known: total > 0 || !(isLoading || dayFailed), labels: { done: t('calendar.dayDone'), progress: t('calendar.dayDetail.completionSummary', { done: completed, total }), nothing: t('calendar.dayDetail.nothingDue') } })
  const page = useDayPageFocus(closeDayPage)
  return (
    <div ref={page} className="contents">
      <PageScreen top={<TopBar onBack={closeDayPage} backLabel={t('common.goBack')} />} title={title} scene={{ act: 'home' }} talk>
      <CalendarDayPanel state={state} showTitle={false} />
      <CalendarDaySync state={state} />
      {selectedDay > todayKey && total > 0 ? <Caption>{t('calendar.orbit.dayFuture', { weekday: calendarDayPageWeekday(selectedDay, locale), count: total })}</Caption> : null}
      </PageScreen>
    </div>
  )
}
