'use client'

import { getFriendlyErrorKey } from '@orbit/shared/utils'

import { useQueryClient } from '@tanstack/react-query'
import { profileKeys, subscriptionKeys } from '@orbit/shared/query'
import { habitSetupSuggestionSchema, type HabitSetupSuggestion } from '@orbit/shared/types/habit'
import { runHabitSetupStages, type HabitSetupRunInput } from '@orbit/shared/hooks'
import { suggestHabitSetup } from '@/lib/actions/habits'
import { reportsAccountChanged } from '@/app/actions/action-result'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'

/**
 * Requests an AI setup suggestion (emoji, schedule, sub-habit breakdown) for a habit title and
 * parses each answer. The stages of one run consume one AI message, so the subscription status and
 * profile (remaining-message counts) are invalidated once per run to refresh the allowance UI, also
 * when the run fails after its first answer.
 */
export function useHabitSuggestion() {
  const queryClient = useQueryClient()

  function refreshAllowance() {
    void queryClient.invalidateQueries({ queryKey: subscriptionKeys.status() })
    void queryClient.invalidateQueries({ queryKey: profileKeys.detail() })
  }

  return useAccountScopedMutation<HabitSetupSuggestion, Error, HabitSetupRunInput>({
    mutationFn: async (data, intendedAccountId) => {
      const firstAnswer = { charged: false }
      const onSchedule = (schedule: HabitSetupSuggestion) => {
        firstAnswer.charged = true
        data.onSchedule?.(schedule)
      }
      try {
        return await runHabitSetupStages({ ...data, onSchedule }, async (request) =>
          habitSetupSuggestionSchema.parse(await suggestHabitSetup(request, intendedAccountId)), reportsAccountChanged)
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
