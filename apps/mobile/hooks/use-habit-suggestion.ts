import { getFriendlyErrorKey } from '@orbit/shared/utils'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { profileKeys, subscriptionKeys } from '@orbit/shared/query'
import {
  habitSetupSuggestionSchema,
  type HabitSetupSuggestion,
} from '@orbit/shared/types/habit'
import { runHabitSetupStages, type HabitSetupRun, type HabitSetupRunInput } from '@orbit/shared/hooks'
import { apiClient } from '@/lib/api-client'

/**
 * Requests an AI setup suggestion (emoji, schedule, sub-habit breakdown) for a habit title and
 * parses each answer. Called directly (never through the offline queue — a suggestion has no offline
 * value). The stages of one run consume one AI message, so the subscription status and profile are
 * invalidated once per run to refresh the remaining-allowance UI.
 */
export function useHabitSuggestion() {
  const queryClient = useQueryClient()

  return useMutation<HabitSetupRun, Error, HabitSetupRunInput>({
    mutationFn: (data) =>
      runHabitSetupStages(data, (request) =>
        apiClient<HabitSetupSuggestion>(
          API.habits.suggestSetup,
          {
            method: 'POST',
            body: JSON.stringify(request),
          },
          habitSetupSuggestionSchema,
        )),
    onError: (error) => {
      if (getFriendlyErrorKey(error, 'habits.form.aiSuggestError') === 'errors.api.astraLimit') {
        void queryClient.invalidateQueries({ queryKey: profileKeys.detail() })
        void queryClient.invalidateQueries({ queryKey: subscriptionKeys.status() })
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: subscriptionKeys.status() })
      void queryClient.invalidateQueries({ queryKey: profileKeys.detail() })
    },
  })
}
