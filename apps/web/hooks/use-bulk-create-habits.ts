'use client'

import { useQueryClient } from '@tanstack/react-query'
import type { BulkCreateRequest } from '@orbit/shared/types/habit'
import { bulkCreateHabits as bulkCreateHabitsAction } from '@/lib/actions/habits'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { invalidateHabitInventoryQueries } from './use-habit-mutation-shared'
import { gamificationKeys, habitListMutationKey, profileKeys } from '@orbit/shared/query'

export function useBulkCreateHabits() {
  const queryClient = useQueryClient()

  return useAccountScopedMutation({
    mutationKey: habitListMutationKey,
    mutationFn: (data: BulkCreateRequest, intendedAccountId) =>
      bulkCreateHabitsAction(data, intendedAccountId),

    onSettled: () => {
      invalidateHabitInventoryQueries(queryClient)
      void queryClient.invalidateQueries({ queryKey: profileKeys.all })
      void queryClient.invalidateQueries({ queryKey: gamificationKeys.all })
    },
  })
}
