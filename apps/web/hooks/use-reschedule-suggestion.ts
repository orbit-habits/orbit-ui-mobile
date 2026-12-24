'use client'

import { fetchWithThrottle } from '@/lib/throttle-fetch'
import { CancelledError, useQuery, useQueryClient } from '@tanstack/react-query'
import { habitKeys, isCachedHabitDeleted, shouldRetryQuery, isUpstreamStarting } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import { createApiClientError, extractBackendStatus } from '@orbit/shared/utils'
import type {
  RescheduleSuggestion,
  RescheduleSuggestionResponse,
} from '@orbit/shared/types/habit'

interface UseRescheduleSuggestionOptions {
  habitId: string
  locale: string
  enabled: boolean
}

/**
 * Fetches the AI reschedule suggestion for an overdue habit from
 * GET /api/habits/{id}/reschedule-suggestion. Only fetches when enabled,
 * when the habit is overdue and the user has Pro access.
 */
export function useRescheduleSuggestion({
  habitId,
  locale,
  enabled,
}: UseRescheduleSuggestionOptions) {
  'use no memo' // WHY: React Compiler would cache the deleted check, so a restored habit would stay disabled. https://react.dev/reference/react-compiler/directives/use-no-memo
  const queryClient = useQueryClient()
  const query = useQuery({
    networkMode: 'online',
    queryKey: habitKeys.rescheduleSuggestion(habitId),
    queryFn: async ({ signal }): Promise<RescheduleSuggestion> => {
      if (isCachedHabitDeleted(queryClient, habitId)) throw new CancelledError({ silent: true })
      const params = new URLSearchParams({ language: locale })
      const res = await fetchWithThrottle(
        `${API.habits.rescheduleSuggestion(habitId)}?${params.toString()}`,
        { signal },
      )
      if (!res.ok) {
        const body: unknown = await res.json().catch(() => null)
        throw createApiClientError(res.status, body, 'Failed to fetch reschedule suggestion')
      }
      const data = (await res.json()) as RescheduleSuggestionResponse
      return data.suggestion
    },
    enabled: enabled && !!habitId && !isCachedHabitDeleted(queryClient, habitId),
    retry: (failureCount, error) => {
      const status = extractBackendStatus(error)
      return status === 429 || isUpstreamStarting(error) ? (typeof navigator === 'undefined' || navigator.onLine) && shouldRetryQuery(failureCount, error) : failureCount < 3 && shouldRetryQuery(failureCount, error) && (status === undefined || status < 400 || status >= 500)
    },
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  })

  return {
    suggestion: query.data ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isPaused: query.isPaused,
    error: query.error,
    refetch: query.refetch,
  }
}
