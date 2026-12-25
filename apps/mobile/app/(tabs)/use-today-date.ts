import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { AppState, useWindowDimensions } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { addDays, subDays } from 'date-fns'
import { useTranslation } from 'react-i18next'
import {
  canNavigateToNextDay,
  formatAPIDate,
  getAccountDay,
  formatDayRowDate,
  formatLocaleDate,
  formatLocaleDayMonth,
  millisecondsUntilNextDay,
  resolveHabitDetailRouteDate,
} from '@orbit/shared/utils'
import { isSmallScreen } from '@orbit/shared/theme'
import { useProfile } from '@/hooks/use-profile'

function getMillisecondsUntilNextLocalMidnight(): number {
  const now = new Date()
  const nextMidnight = new Date(now)
  nextMidnight.setHours(24, 0, 0, 0)
  return Math.max(nextMidnight.getTime() - now.getTime(), 1_000)
}

function getTodayDate(timeZone?: string | null): string {
  return getAccountDay(new Date(), timeZone)
}

export interface TodayDate {
  pinnedDateStr: string | null
  today: string
  selectedDateStr: string
  selectedDate: Date
  dateStr: string
  dayName: string
  numericDate: string
  rowDate: Readonly<{ weekday: string; date: string }>
  isTomorrow: boolean
  nextDisabled: boolean
  goToPreviousDay: () => void
  goToNextDay: () => void
  goToToday: () => void
}

/** The current day as a `YYYY-MM-DD` string, optionally in the account timezone. */
export function useCurrentDate(timeZone?: string | null): string {
  const subscribe = useCallback((onDayMayChange: () => void) => {
    let rolloverTimer: ReturnType<typeof globalThis.setTimeout> | null = null
    const reset = () => {
      if (rolloverTimer) globalThis.clearTimeout(rolloverTimer)
      rolloverTimer = globalThis.setTimeout(() => {
        onDayMayChange()
        reset()
      }, timeZone === undefined ? getMillisecondsUntilNextLocalMidnight() : millisecondsUntilNextDay(new Date(), timeZone))
    }
    reset()
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        onDayMayChange()
        reset()
      }
    })
    return () => {
      if (rolloverTimer) globalThis.clearTimeout(rolloverTimer)
      subscription.remove()
    }
  }, [timeZone])

  // WHY: React calls the snapshot on each render and renders again only when the day string changes. https://react.dev/reference/react/useSyncExternalStore
  return useSyncExternalStore(subscribe, () => getTodayDate(timeZone))
}

export function useTodayDate(): TodayDate {
  const { t, i18n } = useTranslation()
  const { width, height, fontScale } = useWindowDimensions()
  const { profile } = useProfile()
  const router = useRouter()
  const { date } = useLocalSearchParams<{ date?: string | string[] }>()
  const dateParam = Array.isArray(date) ? date[0] : date
  const pinnedDateStr = resolveHabitDetailRouteDate(dateParam)
  const today = useCurrentDate(profile?.timeZone)
  const selectedDateStr = pinnedDateStr ?? today
  const selectedDate = useMemo(
    () => new Date(`${selectedDateStr}T00:00:00`),
    [selectedDateStr],
  )

  const goToPreviousDay = useCallback(() => {
    router.push(`/?date=${formatAPIDate(subDays(selectedDate, 1))}`)
  }, [router, selectedDate])
  const goToNextDay = useCallback(() => {
    if (!canNavigateToNextDay(selectedDateStr, today)) return
    router.push(`/?date=${formatAPIDate(addDays(selectedDate, 1))}`)
  }, [router, selectedDate, selectedDateStr, today])
  const goToToday = useCallback(() => router.navigate('/(tabs)'), [router])

  const todayDate = new Date(`${today}T00:00:00`)
  const weekday = formatLocaleDate(selectedDate, i18n.language, { weekday: 'long' })
  const dayName = selectedDateStr === today
    ? t('dates.today')
    : selectedDateStr === formatAPIDate(subDays(todayDate, 1))
      ? t('dates.yesterday')
      : selectedDateStr === formatAPIDate(addDays(todayDate, 1))
        ? t('dates.tomorrow')
        : weekday.charAt(0).toLocaleUpperCase(i18n.language) + weekday.slice(1)

  const isTomorrow = selectedDateStr === formatAPIDate(addDays(todayDate, 1))

  return {
    pinnedDateStr,
    today,
    selectedDateStr,
    selectedDate,
    dateStr: formatAPIDate(selectedDate),
    dayName,
    numericDate: formatLocaleDayMonth(selectedDate, i18n.language),
    rowDate: formatDayRowDate(selectedDate, i18n.language, { isToday: selectedDateStr === today, isTomorrow, tight: fontScale > 1 && isSmallScreen(width, height) }),
    isTomorrow,
    nextDisabled: !canNavigateToNextDay(selectedDateStr, today),
    goToPreviousDay,
    goToNextDay,
    goToToday,
  }
}
