import { CancelledError, useQuery, useQueryClient } from '@tanstack/react-query'
import { habitKeys, isCachedHabitDeleted, shouldRetryQuery } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import { extractBackendStatus } from '@orbit/shared/utils'
import type {
  RescheduleSuggestion,
  RescheduleSuggestionResponse,
} from '@orbit/shared/types/habit'
import { apiClient } from '@/lib/api-client'

interface UseRescheduleSuggestionOptions {
  habitId: string
  locale: string
  enabled: boolean
}

/**
 * AI reschedule suggestion for an overdue habit. Mirrors apps/web/hooks/use-reschedule-suggestion.ts
 * via apiClient; only fetches when enabled (sheet open, habit overdue, user has Pro access).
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
      const data = await apiClient<RescheduleSuggestionResponse>(
        `${API.habits.rescheduleSuggestion(habitId)}?${params.toString()}`,
        { signal },
      )
      return data.suggestion
    },
    enabled: enabled && !!habitId && !isCachedHabitDeleted(queryClient, habitId),
    retry: (failureCount, error) => {
      const status = extractBackendStatus(error)
      return status === 429 ? shouldRetryQuery(failureCount, error) : failureCount < 3 && shouldRetryQuery(failureCount, error) && (status === undefined || status < 400 || status >= 500)
    },
    staleTime: 5 * 60 * 1000,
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
