'use client'

import { mediaQueryMatches } from '@/lib/media-query'

import { useEffect, useCallback } from 'react'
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
import { reportsAccountChanged } from '@/app/actions/action-result'
import { useAppToast } from '@/hooks/use-app-toast'
import { getAccountGeneration } from '@/lib/session-epoch'
import { getCurrentTheme, getSavedTheme, useCurrentTheme, setCurrentTheme } from '@/stores/theme-store'

function setCookie(name: string, value: string, maxAge = 60 * 60 * 24 * 365) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAge}; SameSite=Strict; Secure`
}

const saveLastTheme = createLastChoiceSaver<ThemeMode>()

export function useColorScheme() {
  const queryClient = useQueryClient()
  const t = useTranslations()
  const { showPersistentError } = useAppToast()
  const currentScheme: ColorScheme = 'orange'
  const currentTheme = useCurrentTheme()

  useEffect(() => {
    if (currentTheme !== getCurrentTheme()) return
    setCookie('orbit_color_scheme', currentScheme)
    applyThemeTokensToDOM(currentScheme, currentTheme)
  }, [currentScheme, currentTheme])

  const applyTheme = useCallback((theme: ThemeMode, persistToDb = true) => {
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
        save: (themePreference) => updateThemePreferenceAction({ themePreference }, intendedAccountId),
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
        },
      })
    }
  }, [currentScheme, currentTheme, queryClient, showPersistentError, t])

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

  const detectAndSaveThemeIfNeeded = useCallback((dbThemePreference: string | null | undefined) => {
    if (dbThemePreference === 'dark' || dbThemePreference === 'light' || getSavedTheme()) return
    const detected: ThemeMode =
      mediaQueryMatches('(prefers-color-scheme: light)') ? 'light' : 'dark'
    setCurrentTheme(detected, false)
    applyThemeTokensToDOM(currentScheme, detected)
    updateThemePreferenceAction({ themePreference: detected }, getHeldAccountId()).catch((error: unknown) => {
      if (reportsAccountChanged(error)) {
        showPersistentError(t('errors.api.accountChanged'), t('errorScreen.reload'))
      }
    })
  }, [currentScheme, showPersistentError, t])

  return {
    currentScheme,
    currentTheme,
    applyTheme,
    toggleTheme,
    syncThemeFromProfile,
    detectAndSaveThemeIfNeeded,
  }
}
