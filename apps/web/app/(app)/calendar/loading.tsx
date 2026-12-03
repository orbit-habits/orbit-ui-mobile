'use client'

import { useTranslations } from 'next-intl'
import { calendarMonthForDay } from '@orbit/shared/utils'
import { resolveCalendarProfileSettings } from '@orbit/shared/utils/calendar-navigation'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import { CalendarGrid } from '@/components/calendar/calendar-grid'
import { useProfile } from '@/hooks/use-profile'
import { useToday } from '../today-provider'

const NO_DAYS = new Map<string, CalendarDayEntry[]>()

export default function CalendarLoading() {
  const t = useTranslations()
  const { profile } = useProfile()
  const todayKey = useToday(profile?.timeZone)
  const { weekStartsOn } = resolveCalendarProfileSettings(profile)
  return (
    <div data-calendar-page="" data-route-loading="" className="relative">
      <h1 className="sr-only" tabIndex={-1}>{t('nav.calendar')}</h1>
      <CalendarGrid isLoading currentMonth={calendarMonthForDay(todayKey)} dayMap={NO_DAYS} onSelectDay={() => {}} weekStartsOn={weekStartsOn} todayKey={todayKey} />
    </div>
  )
}
