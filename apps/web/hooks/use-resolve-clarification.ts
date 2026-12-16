'use client'

import { useQueryClient } from '@tanstack/react-query'
import { resolveClarification } from '@/app/actions/chat'
import { habitKeys, refetchHabitLists } from '@orbit/shared/query'
import { accountIntentWithOrigin, runServerActionResult } from '@/lib/client-action'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'

export function useResolveClarification() {
  const queryClient = useQueryClient()

  return useAccountScopedMutation({
    mutationFn: async (
      { operationId, value }: { operationId: string; value: string },
      intendedAccountId,
    ) => {
      return runServerActionResult(resolveClarification(operationId, value, accountIntentWithOrigin(intendedAccountId)))
    },

    onSuccess: (result) => {
      if (!result.ok) return
      if (result.data.operation.status !== 'Succeeded') return

      void refetchHabitLists(queryClient)
      void queryClient.invalidateQueries({ queryKey: habitKeys.searches() })
      void queryClient.invalidateQueries({ queryKey: habitKeys.count() })
      void queryClient.invalidateQueries({ queryKey: habitKeys.summaryPrefix() })
    },
  })
}
