'use client'

import { mediaQueryMatches } from '@/lib/media-query'

import { useEffect, useCallback, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { useQueryClient } from '@tanstack/react-query'
import { profileKeys } from '@orbit/shared/query'
import type { Profile } from '@orbit/shared/types/profile'
import {
  type ColorScheme,
  type ThemeMode,
} from '@orbit/shared'
import { createLastChoiceSaver } from '@orbit/shared/utils'
import {
  updateThemePreference as updateThemePreferenceAction,
} from '@/lib/actions/profile'
import {
  applyThemeTokensToDOM,
} from '@/lib/theme-dom'
import { getHeldAccountId } from '@/stores/auth-store'
import { accountIntentWithOrigin } from '@/lib/client-action'
import { reportsAccountChanged } from '@/app/actions/action-result'
import { useAppToast } from '@/hooks/use-app-toast'
import { useSaveFailure } from '@/hooks/use-save-failure'
import { getAccountGeneration } from '@/lib/session-epoch'
import { getCurrentTheme, getSavedTheme, useCurrentTheme, setCurrentTheme } from '@/stores/theme-store'

function setCookie(name: string, value: string, maxAge = 60 * 60 * 24 * 365) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAge}; SameSite=Strict; Secure`
}

const saveLastTheme = createLastChoiceSaver<ThemeMode>()

export function useColorScheme() {
  const queryClient = useQueryClient()
  const t = useTranslations()
  const { showPersistentError, showError } = useAppToast()
  const reportSaveFailure = useSaveFailure()
  const currentScheme: ColorScheme = 'orange'
  const currentTheme = useCurrentTheme()

  useEffect(() => {
    if (currentTheme !== getCurrentTheme()) return
    setCookie('orbit_color_scheme', currentScheme)
    applyThemeTokensToDOM(currentScheme, currentTheme)
  }, [currentScheme, currentTheme])

  const applyTheme = useCallback((theme: ThemeMode, persistToDb = true) => {
    // WHY: with no connection the web cannot keep the choice, so the theme stays and the person reads why at once: https://github.com/orbit-habits/orbit-tickets/issues/3145
    if (persistToDb && typeof navigator !== 'undefined' && navigator.onLine === false) {
      showError(t('errors.offlineChange'))
      return
    }
    const intendedAccountId = getHeldAccountId()
    const accountGeneration = getAccountGeneration()
    const previous = currentTheme
    queryClient.setQueryData<Profile>(profileKeys.detail(), (profile) =>
      profile ? { ...profile, themePreference: theme } : profile,
    )
    setCurrentTheme(theme)
    applyThemeTokensToDOM(currentScheme, theme)

    if (persistToDb) {
      saveLastTheme({
        value: theme,
        previous,
        save: (themePreference) => updateThemePreferenceAction({ themePreference }, accountIntentWithOrigin(intendedAccountId)),
        onFail: (held, error) => {
          if (reportsAccountChanged(error)) {
            showPersistentError(t('errors.api.accountChanged'), t('errorScreen.reload'))
            return
          }
          if (getHeldAccountId() !== intendedAccountId || getAccountGeneration() !== accountGeneration) return
          queryClient.setQueryData<Profile>(profileKeys.detail(), (profile) =>
            profile ? { ...profile, themePreference: held } : profile,
          )
          setCurrentTheme(held)
          applyThemeTokensToDOM(currentScheme, held)
          reportSaveFailure(error)
        },
      })
    }
  }, [currentScheme, currentTheme, queryClient, reportSaveFailure, showError, showPersistentError, t])

  const toggleTheme = useCallback(() => {
    const next: ThemeMode = currentTheme === 'dark' ? 'light' : 'dark'
    applyTheme(next)
  }, [currentTheme, applyTheme])


  const syncThemeFromProfile = useCallback((dbThemePreference: string | null | undefined) => {
    const dbTheme: ThemeMode | null =
      dbThemePreference === 'dark' || dbThemePreference === 'light'
        ? dbThemePreference
        : null
    if (dbTheme && dbTheme !== currentTheme) {
      setCurrentTheme(dbTheme)
      applyThemeTokensToDOM(currentScheme, dbTheme)
    }
  }, [currentScheme, currentTheme])

  const seededAccountKeyRef = useRef<string | null>(null)

  const detectAndSaveThemeIfNeeded = useCallback((dbThemePreference: string | null | undefined) => {
    if (dbThemePreference === 'dark' || dbThemePreference === 'light' || getSavedTheme()) return
    const accountId = getHeldAccountId()
    const accountKey = `${getAccountGeneration()}:${accountId ?? ''}`
    if (seededAccountKeyRef.current === accountKey) return
    seededAccountKeyRef.current = accountKey
    const detected: ThemeMode =
      mediaQueryMatches('(prefers-color-scheme: light)') ? 'light' : 'dark'
    queryClient.setQueryData<Profile>(profileKeys.detail(), (profile) =>
      profile ? { ...profile, themePreference: detected } : profile,
    )
    setCurrentTheme(detected, false)
    applyThemeTokensToDOM(currentScheme, detected)
    updateThemePreferenceAction({ themePreference: detected }, accountIntentWithOrigin(accountId)).catch((error: unknown) => {
      if (seededAccountKeyRef.current === accountKey) seededAccountKeyRef.current = null
      if (reportsAccountChanged(error)) {
        showPersistentError(t('errors.api.accountChanged'), t('errorScreen.reload'))
      }
    })
  }, [currentScheme, queryClient, showPersistentError, t])

  return {
    currentScheme,
    currentTheme,
    applyTheme,
    toggleTheme,
    syncThemeFromProfile,
    detectAndSaveThemeIfNeeded,
  }
}
