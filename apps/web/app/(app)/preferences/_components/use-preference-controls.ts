'use client'

import { useEffect } from 'react'
import { useLocale } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { calendarKeys, gamificationKeys, habitKeys, refetchHabitLists } from '@orbit/shared/query'
import { resolveSystemLocale } from '@orbit/shared/utils'
import type { SupportedLocale } from '@orbit/shared/types/profile'
import { useProfile } from '@/hooks/use-profile'
import { useMascotMotionSwitch } from '@/hooks/use-mascot-motion'
import { useShowGeneralOnTodaySwitch } from '@/hooks/use-show-general-on-today'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import {
  updateWeekStartDay,
  updateClockFormat,
  updateLanguage,
  updateTimezone,
} from '@/lib/actions/profile'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useSaveFailure } from '@/hooks/use-save-failure'
import { useAuthStore } from '@/stores/auth-store'
import { writeClientCookie } from '@/lib/client-cookie'
import type { PreferencePicker } from '@orbit/shared/utils'

export function usePreferenceControls() {
  const reportSaveFailure = useSaveFailure()
  const queryClient = useQueryClient()
  const { profile, patchProfile } = useProfile()
  const mascotMotion = useMascotMotionSwitch(profile, patchProfile)

  const [activePicker, setActivePicker] = useAccountScopedState<PreferencePicker | null>(null)

  useEffect(() => {
    localStorage.removeItem('orbit_time_format')
    document.cookie = 'orbit_time_format=;max-age=0;path=/;samesite=strict'
  }, [])

  const locale = useLocale()
  const router = useRouter()
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const selectedLanguage = resolveSystemLocale(profile?.language ?? locale)
  const languageMutation = useAccountScopedMutation({
    scope: { id: 'profile-language' },
    mutationFn: (language: SupportedLocale, intendedAccountId) =>
      updateLanguage({ language }, intendedAccountId),
    onSuccess: (_data, language) => { patchProfile({ language }) },
    onError: reportSaveFailure,
  })

  function handleLanguageChange(language: SupportedLocale) {
    if (isAuthenticated) languageMutation.mutate(language)
    else {
      writeClientCookie('i18n_locale', language)
      router.refresh()
    }
  }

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

  const general = useShowGeneralOnTodaySwitch(profile, patchProfile)

  return {
    profile,
    activePicker,
    setActivePicker,
    selectedLanguage,
    showGeneralOnToday: general.enabled,
    handleLanguageChange,
    toggleShowGeneral: general.toggle,
    timeZoneMutation,
    weekStartMutation,
    clockFormatMutation,
    mascotMotion,
  }
}
