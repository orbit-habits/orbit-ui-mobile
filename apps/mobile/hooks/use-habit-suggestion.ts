import { getFriendlyErrorKey } from '@orbit/shared/utils'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { profileKeys, subscriptionKeys } from '@orbit/shared/query'
import {
  habitSetupSuggestionSchema,
  type HabitSetupSuggestion,
} from '@orbit/shared/types/habit'
import { runHabitSetupStages, type HabitSetupRunInput } from '@orbit/shared/hooks'
import { apiClient } from '@/lib/api-client'

/**
 * Requests an AI setup suggestion (emoji, schedule, sub-habit breakdown) for a habit title and
 * parses each answer. Called directly (never through the offline queue — a suggestion has no offline
 * value). The stages of one run consume one AI message, so the subscription status and profile are
 * invalidated once per run to refresh the remaining-allowance UI, also when the run fails after its
 * first answer.
 */
export function useHabitSuggestion() {
  const queryClient = useQueryClient()

  function refreshAllowance() {
    void queryClient.invalidateQueries({ queryKey: subscriptionKeys.status() })
    void queryClient.invalidateQueries({ queryKey: profileKeys.detail() })
  }

  return useMutation<HabitSetupSuggestion, Error, HabitSetupRunInput>({
    mutationFn: async (data) => {
      const firstAnswer = { charged: false }
      const onSchedule = (schedule: HabitSetupSuggestion) => {
        firstAnswer.charged = true
        data.onSchedule?.(schedule)
      }
      try {
        return await runHabitSetupStages({ ...data, onSchedule }, (request) =>
          apiClient<HabitSetupSuggestion>(
            API.habits.suggestSetup,
            {
              method: 'POST',
              body: JSON.stringify(request),
            },
            habitSetupSuggestionSchema,
          ))
      } catch (error) {
        if (firstAnswer.charged) refreshAllowance()
        throw error
      }
    },
    onError: (error) => {
      if (getFriendlyErrorKey(error, 'habits.form.aiSuggestError') === 'errors.api.astraLimit') {
        refreshAllowance()
      }
    },
    onSuccess: refreshAllowance,
  })
}
