import { useEffect, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { calendarKeys, gamificationKeys, habitKeys, refetchHabitLists, invalidateHabitFamily } from '@orbit/shared/query'
import { resolveSystemLocale } from '@orbit/shared/utils'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useProfile } from '@/hooks/use-profile'
import { useSaveFailure } from '@/hooks/use-save-failure'
import { useMascotMotionSwitch } from '@/hooks/use-mascot-motion'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { useAppTheme } from '@/lib/use-app-theme'
import type { PreferencePicker } from '@orbit/shared/utils'
import { getAccountId, useAccountId } from '@/lib/account-scope'
import { getAccountGeneration } from '@/lib/session-epoch'
import { readShowGeneralOnToday, writeShowGeneralOnToday } from '@/lib/show-general-on-today-storage'

export function usePreferenceControls() {
  const accountId = useAccountId()
  const { i18n } = useTranslation()
  const reportSaveFailure = useSaveFailure()
  const queryClient = useQueryClient()
  const { profile, patchProfile } = useProfile()
  const mascotMotion = useMascotMotionSwitch(profile, patchProfile)
  const { currentTheme, currentScheme } = useAppTheme()

  const [activePicker, setActivePicker] = useState<PreferencePicker | null>(null)

  const [selectedLanguage, setSelectedLanguage] = useState<'en' | 'pt-BR'>(() =>
    resolveSystemLocale(i18n.language),
  )
  const [previousProfileLanguage, setPreviousProfileLanguage] = useState(
    profile?.language,
  )
  if (profile?.language !== previousProfileLanguage) {
    setPreviousProfileLanguage(profile?.language)
    if (profile?.language) {
      setSelectedLanguage(profile.language === 'pt-BR' ? 'pt-BR' : 'en')
    }
  }

  async function handleLanguageChange(locale: 'en' | 'pt-BR') {
    const previousLanguage = selectedLanguage
    const accountGeneration = getAccountGeneration()
    const isCurrent = () => getAccountGeneration() === accountGeneration
    setSelectedLanguage(locale)
    void i18n.changeLanguage(locale)
    try {
      await performQueuedApiMutation({
        type: 'setLanguage',
        scope: 'profile',
        endpoint: API.profile.language,
        method: 'PUT',
        payload: { language: locale },
        dedupeKey: 'profile-language',
        isCurrent,
      })
      if (!isCurrent()) return
      patchProfile({ language: locale })
    } catch (error) {
      if (!isCurrent()) return
      setSelectedLanguage(previousLanguage)
      void i18n.changeLanguage(previousLanguage)
      reportSaveFailure(error)
    }
  }

  const weekStartMutation = useAccountScopedMutation({
    scope: { id: 'profile-week-start-day' },
    mutationFn: (day: 0 | 1) =>
      performQueuedApiMutation({
        type: 'setWeekStartDay',
        scope: 'profile',
        endpoint: API.profile.weekStartDay,
        method: 'PUT',
        payload: { weekStartDay: day },
        dedupeKey: 'profile-week-start-day',
      }),
    onMutate: (day) => {
      const previous = profile?.weekStartDay
      patchProfile({ weekStartDay: day })
      return { previous }
    },
    onError: (error, _day, context) => {
      reportSaveFailure(error)
      if (context?.previous !== undefined) {
        patchProfile({ weekStartDay: context.previous })
      }
    },
    onSettled: () => {
      void invalidateHabitFamily(queryClient, habitKeys.calendarPrefix())
      void refetchHabitLists(queryClient)
      void queryClient.invalidateQueries({ queryKey: habitKeys.summaryPrefix() })
    },
  })

  const clockFormatMutation = useAccountScopedMutation({
    scope: { id: 'profile-clock-format' },
    mutationFn: (uses24HourClock: boolean) => performQueuedApiMutation({
      type: 'setClockFormat',
      scope: 'profile',
      endpoint: API.profile.clockFormat,
      method: 'PUT',
      payload: { uses24HourClock },
      dedupeKey: 'profile-clock-format',
    }),
    onMutate: (uses24HourClock) => {
      const previous = profile?.uses24HourClock
      patchProfile({ uses24HourClock })
      return { previous }
    },
    onError: (error, _value, context) => {
      reportSaveFailure(error)
      patchProfile({ uses24HourClock: context?.previous })
    },
  })

  const timeZoneMutation = useAccountScopedMutation({
    scope: { id: 'profile-timezone' },
    mutationFn: (timeZone: string) =>
      performQueuedApiMutation({
        type: 'setTimeZone',
        scope: 'profile',
        endpoint: API.profile.timezone,
        method: 'PUT',
        payload: { timeZone },
        dedupeKey: 'profile-timezone',
      }),
    onMutate: (timeZone) => {
      const previous = profile?.timeZone ?? null
      patchProfile({ timeZone })
      return { previous }
    },
    onError: (error, _timeZone, context) => {
      reportSaveFailure(error)
      patchProfile({ timeZone: context?.previous ?? null })
    },
    onSettled: async () => {
      await queryClient.cancelQueries({ queryKey: calendarKeys.all })
      await queryClient.invalidateQueries({ queryKey: calendarKeys.all })
      await queryClient.invalidateQueries({ queryKey: gamificationKeys.all, refetchType: 'none' })
      void refetchHabitLists(queryClient, { queryKey: habitKeys.all })
    },
  })

  const [showGeneralOnToday, setShowGeneralOnToday] = useState(false)

  useEffect(() => {
    let active = true
    void AsyncStorage.removeItem('orbit_time_format')
    readShowGeneralOnToday()
      .then((saved) => {
        if (active && getAccountId() === accountId) setShowGeneralOnToday(saved)
      })
      .catch(() => {
        if (active && getAccountId() === accountId) setShowGeneralOnToday(false)
      })
    return () => { active = false }
  }, [accountId])

  async function handleShowGeneralToggle(nextValue: boolean) {
    setShowGeneralOnToday(nextValue)
    try {
      await writeShowGeneralOnToday(nextValue)
    } catch {
      if (getAccountId() === accountId) setShowGeneralOnToday(!nextValue)
    }
  }

  return {
    profile,
    currentScheme,
    currentTheme,
    activePicker,
    setActivePicker,
    selectedLanguage,
    showGeneralOnToday,
    handleLanguageChange,
    handleShowGeneralToggle,
    timeZoneMutation,
    weekStartMutation,
    clockFormatMutation,
    mascotMotion,
  }
}
