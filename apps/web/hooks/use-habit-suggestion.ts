'use client'

import { getFriendlyErrorKey } from '@orbit/shared/utils'

import { useQueryClient } from '@tanstack/react-query'
import { profileKeys, subscriptionKeys } from '@orbit/shared/query'
import {
  habitSetupSuggestionSchema,
} from '@orbit/shared/types/habit'
import { runHabitSetupStages, type HabitSetupRun, type HabitSetupRunInput } from '@orbit/shared/hooks'
import { suggestHabitSetup } from '@/lib/actions/habits'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'

/**
 * Requests an AI setup suggestion (emoji, schedule, sub-habit breakdown) for a habit title and
 * parses each answer. The stages of one run consume one AI message, so the subscription status and
 * profile (remaining-message counts) are invalidated once per run to refresh the allowance UI.
 */
export function useHabitSuggestion() {
  const queryClient = useQueryClient()

  return useAccountScopedMutation<HabitSetupRun, Error, HabitSetupRunInput>({
    mutationFn: (data, intendedAccountId) =>
      runHabitSetupStages(data, async (request) =>
        habitSetupSuggestionSchema.parse(await suggestHabitSetup(request, intendedAccountId))),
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
