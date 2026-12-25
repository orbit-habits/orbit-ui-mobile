import { useEffect } from 'react'
import { BackHandler } from 'react-native'
import { useIsFocused } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { calendarDayPageTitle, calendarDayPageWeekday } from '@orbit/shared/utils'
import { PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { Caption } from '@/components/kit/words'
import { CalendarDayPanel } from './calendar-view-router'
import { CalendarDaySync } from './calendar-day-sync'
import type { CalendarScreenState } from './use-calendar-screen-state'

/** One day of the month as a page of its own: its date, how it went, its habits and its events. */
export function CalendarDayPage({ state }: Readonly<{ state: CalendarScreenState }>) {
  const { t, i18n } = useTranslation()
  const { selectedDay, todayKey, monthDayEntries, closeDayPage, isLoading, dayFailed } = state
  const focused = useIsFocused()
  useEffect(() => {
    if (!focused) return undefined
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { closeDayPage(); return true })
    return () => subscription.remove()
  })
  const completed = monthDayEntries.filter((entry) => entry.status === 'completed').length
  const total = monthDayEntries.length
  const title = calendarDayPageTitle({ dateKey: selectedDay, todayKey, locale: i18n.language, completed, total, known: total > 0 || !(isLoading || dayFailed), labels: { done: t('calendar.dayDone'), progress: t('calendar.dayDetail.completionSummary', { done: completed, total }), nothing: t('calendar.dayDetail.nothingDue') } })
  return (
    <PageScreen top={<TopBar onBack={closeDayPage} backLabel={t('common.goBack')} />} title={title} scene={{ act: 'home' }} talk long>
      <CalendarDayPanel state={state} showTitle={false} />
      <CalendarDaySync state={state} />
      {selectedDay > todayKey && total > 0 ? <Caption>{t('calendar.orbit.dayFuture', { weekday: calendarDayPageWeekday(selectedDay, i18n.language), count: total })}</Caption> : null}
    </PageScreen>
  )
}
