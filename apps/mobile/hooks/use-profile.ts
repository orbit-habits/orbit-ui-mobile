import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { API } from '@orbit/shared/api'
import { pickQueryFields, profileKeys, QUERY_STALE_TIMES } from '@orbit/shared/query'
import type { Profile } from '@orbit/shared/types/profile'
import {
  getCurrentPlan,
  getTrialExpired,
  getTrialUrgent,
} from '@orbit/shared/utils'
import { apiClient } from '@/lib/api-client'
import { useAuthStore } from '@/stores/auth-store'

export async function fetchProfile(): Promise<Profile> {
  return apiClient<Profile>(API.profile.get)
}

export function useProfile(options?: { enabled?: boolean }) {
  const queryClient = useQueryClient()
  const { i18n } = useTranslation()
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)

  const query = useQuery({
    queryKey: profileKeys.detail(),
    queryFn: fetchProfile,
    enabled: options?.enabled ?? true,
    staleTime: QUERY_STALE_TIMES.profile,
    gcTime: 24 * 60 * 60 * 1000,
  })

  const profile = isAuthenticated ? query.data : undefined

  useEffect(() => {
    const language = profile?.language
    if (!language) return
    if (i18n.language === language) return
    void i18n.changeLanguage(language)
  }, [profile?.language, i18n])

  const invalidate = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: profileKeys.all })
  }, [queryClient])

  const patchProfile = useCallback(
    (patch: Partial<Profile>) => {
      queryClient.setQueryData<Profile>(profileKeys.detail(), (old) =>
        old ? { ...old, ...patch } : old,
      )
    },
    [queryClient],
  )

  return pickQueryFields(query, ['error', 'isError', 'isFetching', 'isLoading', 'refetch'], {
    profile,
    invalidate,
    patchProfile,
  })
}

/** Computed: does the user currently have Pro-level access? */
export function useHasProAccess(): boolean {
  const { profile } = useProfile()
  return profile?.hasProAccess ?? false
}

/** Computed: can the user see gamification surfaces (Pro, or the free-tier flag is on)? */
export function useCanViewGamification(): boolean {
  const { profile } = useProfile()
  return profile?.canViewGamification ?? false
}

/** Computed: readable plan label. */
export function useCurrentPlan(): 'Free' | 'Pro' | 'Trial' {
  const { profile } = useProfile()
  return useMemo(() => getCurrentPlan(profile), [profile])
}

/** Computed: trial has ended and user is on free plan. */
export function useTrialExpired(): boolean {
  const { profile } = useProfile()
  return useMemo(() => getTrialExpired(profile), [profile])
}

/** Computed: trial is ending within 2 days. */
export function useTrialUrgent(): boolean {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { profile } = useProfile()
  return useMemo(() => getTrialUrgent(profile), [profile])
}
