'use client'

import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { addDays, subDays } from 'date-fns'
import { useTranslations, useLocale } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import { canNavigateToNextDay, formatAPIDate, formatDayRowDate, formatLocaleDate, formatLocaleDayMonth, resolveHabitDetailRouteDate } from '@orbit/shared/utils'
import { useUIStore } from '@/stores/ui-store'
import { useProfile } from '@/hooks/use-profile'
import { useToday } from './today-provider'

export interface TodayDateNavBundle {
  dayName: string
  numericDate: string
  rowDate: Readonly<{ weekday: string; date: string }>
  isTodaySelected: boolean
  isTomorrow: boolean
  nextDisabled: boolean
  onGoToPreviousDay: () => void
  onGoToToday: () => void
  onGoToNextDay: () => void
  previousLabel: string
  goToTodayLabel: string
  nextLabel: string
}

export interface TodayNavigation {
  today: string
  selectedDate: Date
  dateStr: string
  isTodaySelected: boolean
  pinnedDateStr: string | null
  goToNextDay: () => void
  dateNav: TodayDateNavBundle
}

function subscribeToHydrationToday() {
  return () => {}
}

const dayChangeListeners = new Set<() => void>()
let shownDayUrl: string | null = null

function noteShownDay() {
  shownDayUrl = window.location.pathname === '/' ? window.location.href : null
}

function onHistoryStep() {
  noteShownDay()
  for (const listener of dayChangeListeners) listener()
}

function subscribeToDayChange(listener: () => void) {
  if (dayChangeListeners.size === 0) window.addEventListener('popstate', onHistoryStep)
  dayChangeListeners.add(listener)
  return () => {
    dayChangeListeners.delete(listener)
    if (dayChangeListeners.size === 0) window.removeEventListener('popstate', onHistoryStep)
  }
}

/**
 * WHY: Next.js renders a `pushState` URL in a transition, so the rows and the tap handlers of the old day stay until that render ends.
 * Today reads the day of the URL that it showed at once, so the screen never shows one day under the URL of another. https://nextjs.org/docs/app/api-reference/functions/use-router#windowhistorypushstate
 * https://react.dev/reference/react/useSyncExternalStore
 */
function showDay(url: string) {
  window.history.pushState(null, '', url)
  onHistoryStep()
}

function readDateParam(routerDate: string | null) {
  return shownDayUrl !== null && shownDayUrl === window.location.href ? new URLSearchParams(window.location.search).get('date') : routerDate
}

function moveSelectedDay(offset: number, today: string) {
  const dateParam = new URLSearchParams(window.location.search).get('date')
  const selectedDay = resolveHabitDetailRouteDate(dateParam) ?? today
  if (offset > 0 && !canNavigateToNextDay(selectedDay, today)) return
  const destination = addDays(new Date(`${selectedDay}T00:00:00`), offset)
  showDay(`/?date=${formatAPIDate(destination)}`)
}

/**
 * Owns the Today screen's selected day and its navigation controls: resolves the
 * `?date=` deep link over the rolling `today`, derives the humanised date label,
 * and exposes the prev/today/next handlers plus the shared prop bundle consumed by
 * both the mobile and desktop date-navigation rows. Pure extraction of TodayPage.
 */
export function useTodayNavigation(initialToday: string): TodayNavigation {
  const t = useTranslations()
  const locale = useLocale()
  const searchParams = useSearchParams()
  const setActiveView = useUIStore((s) => s.setActiveView)
  const { profile } = useProfile()

  const routerDate = searchParams.get('date')
  const dateParam = useSyncExternalStore(subscribeToDayChange, () => readDateParam(routerDate), () => routerDate)
  const pinnedDateStr = resolveHabitDetailRouteDate(dateParam)

  const localToday = useToday(profile?.timeZone)
  const today = useSyncExternalStore(
    subscribeToHydrationToday,
    () => localToday,
    () => initialToday,
  )
  const selectedDateStr = pinnedDateStr ?? today
  const selectedDate = useMemo(
    () => new Date(selectedDateStr + 'T00:00:00'),
    // react-doctor-disable-next-line exhaustive-deps -- selectedDateStr is derived from pinnedDateStr/today every render and already listed; no staleness possible https://github.com/orbit-habits/orbit-ui-mobile/issues/243
    [selectedDateStr],
  )

  const goToPreviousDay = useCallback(() => {
    moveSelectedDay(-1, today)
  }, [today])

  const goToNextDay = useCallback(() => {
    moveSelectedDay(1, today)
  }, [today])

  const goToToday = useCallback(() => {
    setActiveView('today')
    showDay('/')
  }, [setActiveView])

  const dayName = useMemo(() => {
    if (selectedDateStr === today) return t('dates.today')
    const todayDate = new Date(`${today}T00:00:00`)
    if (selectedDateStr === formatAPIDate(subDays(todayDate, 1))) return t('dates.yesterday')
    if (selectedDateStr === formatAPIDate(addDays(todayDate, 1))) return t('dates.tomorrow')
    const weekday = formatLocaleDate(selectedDate, locale, { weekday: 'long' })
    return weekday.charAt(0).toLocaleUpperCase(locale) + weekday.slice(1)
  }, [selectedDateStr, today, selectedDate, locale, t])
  const numericDate = useMemo(
    () => formatLocaleDayMonth(selectedDate, locale),
    [selectedDate, locale],
  )

  const isTodaySelected = selectedDateStr === today
  const isTomorrow = selectedDateStr === formatAPIDate(addDays(new Date(`${today}T00:00:00`), 1))

  const rowDate = useMemo(() => formatDayRowDate(selectedDate, locale, { isToday: isTodaySelected, isTomorrow }), [selectedDate, locale, isTodaySelected, isTomorrow])

  const dateNav = useMemo<TodayDateNavBundle>(
    () => ({
      dayName,
      numericDate,
      rowDate,
      isTodaySelected,
      isTomorrow,
      nextDisabled: !canNavigateToNextDay(formatAPIDate(selectedDate), today),
      onGoToPreviousDay: goToPreviousDay,
      onGoToToday: goToToday,
      onGoToNextDay: goToNextDay,
      previousLabel: t('dates.previousDay'),
      goToTodayLabel: t('dates.goToToday'),
      nextLabel: t('dates.nextDay'),
    }),
    [
      dayName,
      numericDate,
      rowDate,
      isTodaySelected,
      isTomorrow,
      goToPreviousDay,
      goToToday,
      goToNextDay,
      t,
      selectedDate,
      today,
    ],
  )

  return {
    today,
    selectedDate,
    dateStr: formatAPIDate(selectedDate),
    isTodaySelected,
    pinnedDateStr,
    goToNextDay,
    dateNav,
  }
}
