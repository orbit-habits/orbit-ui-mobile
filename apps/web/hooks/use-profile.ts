'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useContext, useCallback, useMemo, useState } from 'react'
import { pickQueryFields, profileKeys, QUERY_STALE_TIMES } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import type { Profile } from '@orbit/shared/types/profile'
import { getTrialExpired } from '@orbit/shared/utils'
import { fetchJson } from '@/lib/api-fetch'
import { PreloadedAccountContext, PreloadedProfileContext } from '@/lib/account-preload'
import { getQueryGcTime } from '@/lib/query-gc-time'
import { useIsClient } from '@/hooks/use-is-client'
import { useHasNoSessionCookie } from '@/lib/session-cookie-provider'
import { useAccountGeneration } from '@/hooks/use-session-reset'
import { useAuthStore } from '@/stores/auth-store'

export { PreloadedProfileContext }

export function useProfile(options?: { enabled?: boolean; initialData?: Profile; initialDataUpdatedAt?: number }) {
  const queryClient = useQueryClient()
  const isClient = useIsClient()
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const hasNoSessionCookie = useHasNoSessionCookie()
  // WHY: a browser with no session gets only a 401 for the profile, and Chrome logs it on the first use and the sign-in: https://github.com/orbit-habits/orbit-tickets/issues/3237
  const mayHoldSession = isAuthenticated || !hasNoSessionCookie
  const preloadedAccount = useContext(PreloadedAccountContext)
  const contextProfile = useContext(PreloadedProfileContext)
  const accountGeneration = useAccountGeneration()
  const [preloadAccountGeneration] = useState(accountGeneration)
  const isPreloadGeneration = accountGeneration === preloadAccountGeneration
  const initialData = isPreloadGeneration
    ? options?.initialData ?? contextProfile
    : undefined
  const initialDataUpdatedAt = isPreloadGeneration
    ? options?.initialDataUpdatedAt ?? (options?.initialData === undefined ? preloadedAccount?.profile?.updatedAt : undefined)
    : undefined

  const query = useQuery({
    queryKey: profileKeys.detail(),
    queryFn: () => fetchJson<Profile>(API.profile.get),
    initialData,
    initialDataUpdatedAt,
    staleTime: QUERY_STALE_TIMES.profile,
    gcTime: getQueryGcTime(24 * 60 * 60 * 1000),
    enabled: (options?.enabled ?? true) && mayHoldSession,
  })

  const profile = isClient ? query.data : initialData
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

  return pickQueryFields(query, ['error', 'isError', 'isFetching', 'refetch'], {
    profile,
    isLoading: (!isClient && !initialData) || query.isLoading,
    invalidate,
    patchProfile,
  })
}

/** Computed: does the user currently have Pro-level access? */
export function useHasProAccess(): boolean {
  const { profile } = useProfile()
  return profile?.hasProAccess ?? false
}

/** Computed: trial has ended and user is on free plan. */
export function useTrialExpired(): boolean {
  const { profile } = useProfile()
  return useMemo(() => getTrialExpired(profile), [profile])
}
