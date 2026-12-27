'use client'

import { useCallback, useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useQueryClient } from '@tanstack/react-query'
import { calendarKeys, gamificationKeys, habitKeys, refetchHabitLists } from '@orbit/shared/query'
import { resolveSystemLocale } from '@orbit/shared/utils'
import { readShowGeneralOnToday, writeShowGeneralOnToday } from '@/lib/show-general-on-today-storage'
import { useAccountId } from '@/lib/account-scope'
import type { SupportedLocale } from '@orbit/shared/types/profile'
import { useProfile } from '@/hooks/use-profile'
import { useMascotMotionSwitch } from '@/hooks/use-mascot-motion'
import { accountIntentWithOrigin } from '@/lib/client-action'
import { getHeldAccountId, useAuthStore } from '@/stores/auth-store'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import {
  updateWeekStartDay,
  updateClockFormat,
  updateLanguage,
  updateTimezone,
} from '@/lib/actions/profile'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { reportsAccountChanged } from '@/app/actions/action-result'
import { useAppToast } from '@/hooks/use-app-toast'
import { useSaveFailure } from '@/hooks/use-save-failure'
import type { PreferencePicker } from '@orbit/shared/utils'

function writeLocaleCookie(value: string) {
  if (typeof document !== 'undefined') {
    document.cookie = `i18n_locale=${encodeURIComponent(value)};max-age=${365 * 24 * 60 * 60};path=/;samesite=strict`
  }
}

export function usePreferenceControls() {
  const accountId = useAccountId()
  const t = useTranslations()
  const { showPersistentError } = useAppToast()
  const reportSaveFailure = useSaveFailure()
  const queryClient = useQueryClient()
  const { profile, patchProfile } = useProfile()
  const mascotMotion = useMascotMotionSwitch(profile, patchProfile)
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)

  const [activePicker, setActivePicker] = useAccountScopedState<PreferencePicker | null>(null)

  useEffect(() => {
    localStorage.removeItem('orbit_time_format')
    document.cookie = 'orbit_time_format=;max-age=0;path=/;samesite=strict'
  }, [])

  const locale = useLocale()
  const [selectedLanguage, setSelectedLanguage] = useState<SupportedLocale>(() =>
    resolveSystemLocale(locale),
  )

  const handleLanguageChange = useCallback(
    async (nextLocale: SupportedLocale) => {
      const previousLocale = selectedLanguage
      const intendedAccountId = getHeldAccountId()
      setSelectedLanguage(nextLocale)
      writeLocaleCookie(nextLocale)
      if (isAuthenticated) {
        try {
          await updateLanguage({ language: nextLocale }, accountIntentWithOrigin(intendedAccountId))
        } catch (error) {
          if (reportsAccountChanged(error)) {
            showPersistentError(t('errors.api.accountChanged'), t('errorScreen.reload'))
            return
          }
          if (getHeldAccountId() !== intendedAccountId) return
          setSelectedLanguage(previousLocale)
          writeLocaleCookie(previousLocale)
          reportSaveFailure(error)
          return
        }
      }
      globalThis.location.reload()
    },
    [isAuthenticated, reportSaveFailure, selectedLanguage, showPersistentError, t],
  )

  const weekStartMutation = useAccountScopedMutation({
    scope: { id: 'profile-week-start-day' },
    mutationFn: (day: 0 | 1, intendedAccountId) =>
      updateWeekStartDay({ weekStartDay: day }, intendedAccountId),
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
      void queryClient.invalidateQueries({ queryKey: habitKeys.calendarPrefix() })
      void refetchHabitLists(queryClient)
      void queryClient.invalidateQueries({ queryKey: habitKeys.summaryPrefix() })
    },
  })

  const clockFormatMutation = useAccountScopedMutation({
    scope: { id: 'profile-clock-format' },
    mutationFn: (uses24HourClock: boolean, intendedAccountId) =>
      updateClockFormat({ uses24HourClock }, intendedAccountId),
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
    mutationFn: (timeZone: string, intendedAccountId) =>
      updateTimezone({ timeZone }, intendedAccountId),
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

  const [showGeneralPreference, setShowGeneralPreference] = useState(() => ({
    accountId,
    value: readShowGeneralOnToday(),
  }))
  const showGeneralOnToday = showGeneralPreference.accountId === accountId
    ? showGeneralPreference.value
    : readShowGeneralOnToday()

  function toggleShowGeneral() {
    const next = !showGeneralOnToday
    setShowGeneralPreference({ accountId, value: next })
    writeShowGeneralOnToday(next)
  }

  return {
    profile,
    activePicker,
    setActivePicker,
    selectedLanguage,
    showGeneralOnToday,
    handleLanguageChange,
    toggleShowGeneral,
    timeZoneMutation,
    weekStartMutation,
    clockFormatMutation,
    mascotMotion,
  }
}
