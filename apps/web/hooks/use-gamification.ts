'use client'

import { useState, useMemo, useRef, useCallback, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { gamificationKeys, pickQueryFields, profileKeys, QUERY_STALE_TIMES } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import {
  gamificationProfileSchema,
  streakInfoSchema,
  type AchievementEventKey,
  type GamificationProfile,
  type StreakInfo,
} from '@orbit/shared/types/gamification'
import {
  deriveGamificationProfileState,
  deriveStreakFreezeState,
  extractBackendStatus,
} from '@orbit/shared/utils'
import { createUseGamificationMilestones } from '@orbit/shared/hooks'
import { fetchJson } from '@/lib/api-fetch'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { repairStreakGap, reportAchievementEvent } from '@/lib/actions/gamification'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'

const useGamificationMilestones = createUseGamificationMilestones({ useState, useRef, useEffect, useCallback, useAcknowledgedLevel: useAccountScopedState })

export function useGamificationProfile(enabled = true) {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: gamificationKeys.profile(),
    queryFn: () => fetchJson<GamificationProfile>(API.gamification.profile, gamificationProfileSchema, { handlesPayGate: true }),
    staleTime: QUERY_STALE_TIMES.gamification,
    enabled,
  })

  const profile = query.data ?? null
  const {
    xpProgress,
    earnedAchievements,
    lockedAchievements,
    achievementsByCategory,
    // react-doctor-disable-next-line exhaustive-deps -- profile aliases query.data and is already in deps; react-doctor does not resolve the alias; https://github.com/orbit-habits/orbit-ui-mobile/issues/243
  } = useMemo(() => deriveGamificationProfileState(profile), [profile])

  const { leveledUp, newLevel, newAchievements, crossedStreakMilestones, clearLevelUp } = useGamificationMilestones(profile)

  const invalidate = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: gamificationKeys.all })
  }, [queryClient])

  return pickQueryFields(query, ['data', 'error', 'isError', 'isFetching', 'isLoading', 'isPending', 'isSuccess', 'refetch'], {
    profile,
    xpProgress,
    earnedAchievements,
    lockedAchievements,
    achievementsByCategory,
    leveledUp,
    newLevel,
    newAchievements,
    crossedStreakMilestones,
    clearLevelUp,
    invalidate,
  })
}

export function useStreakInfo(timeZone: string | null, enabled = true) {
  return useQuery({
    queryKey: gamificationKeys.streak(timeZone),
    queryFn: () => fetchJson<StreakInfo>(API.gamification.streak, streakInfoSchema),
    staleTime: QUERY_STALE_TIMES.gamification,
    enabled,
  })
}

export function useStreakFreeze(
  profile: { streakFreezesAvailable?: number; currentStreak?: number } | null | undefined,
  timeZone: string | null,
  enabled = true,
) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const streakQuery = useStreakInfo(timeZone, enabled)
  const streakInfo = streakQuery.data ?? null

  const state = useMemo(
    () => deriveStreakFreezeState(streakInfo, profile),
    // react-doctor-disable-next-line exhaustive-deps -- streakInfo aliases streakQuery.data and is already in deps; react-doctor does not resolve the alias; https://github.com/orbit-habits/orbit-ui-mobile/issues/243
    [streakInfo, profile],
  )

  return {
    streakQuery,
    streakInfo,
    ...state,
  }
}

export function useRepairStreak(timeZone: string | null) {
  const queryClient = useQueryClient()
  return useAccountScopedMutation({
    mutationFn: (dates: string[], intendedAccountId) => repairStreakGap(dates, intendedAccountId),
    onMutate: () => ({ accountGeneration: getAccountGeneration() }),
    onSuccess: (streakInfo) => {

      queryClient.setQueryData(gamificationKeys.streak(timeZone), streakInfo)
      void queryClient.invalidateQueries({ queryKey: gamificationKeys.profile() })
      void queryClient.invalidateQueries({ queryKey: profileKeys.all })
    },
    onError: async (error, _dates, context) => {
      if (context?.accountGeneration !== getAccountGeneration() || extractBackendStatus(error) !== 409) return
      const queryKey = gamificationKeys.streak(timeZone)
      await queryClient.cancelQueries({ queryKey })
      if (context.accountGeneration !== getAccountGeneration()) return
      await queryClient.invalidateQueries({ queryKey, refetchType: 'none' })
      if (context.accountGeneration !== getAccountGeneration()) return
      const refreshed = await fetchJson<StreakInfo>(API.gamification.streak, streakInfoSchema)
      if (context.accountGeneration !== getAccountGeneration()) return
      queryClient.setQueryData(queryKey, refreshed)
      void queryClient.invalidateQueries({ queryKey: gamificationKeys.profile() })
      void queryClient.invalidateQueries({ queryKey: profileKeys.all })
    },
  })
}

/**
 * Reports a whitelisted client gamification event (a shared card or a viewed Wrapped) to the backend,
 * which idempotently grants the mapped achievement and refreshes the gamification profile.
 */
export function useReportEvent() {
  const queryClient = useQueryClient()

  return useAccountScopedMutation({
    mutationFn: (eventKey: AchievementEventKey, intendedAccountId) =>
      reportAchievementEvent(eventKey, intendedAccountId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: gamificationKeys.all })
    },
  })
}
