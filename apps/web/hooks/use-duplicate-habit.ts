'use client'

import { useQueryClient } from '@tanstack/react-query'
import { duplicateHabit as duplicateHabitAction } from '@/lib/actions/habits'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { invalidateHabitStructureQueries } from './use-habit-mutation-shared'
import { habitListMutationKey } from '@orbit/shared/query'

export function useDuplicateHabit() {
  const queryClient = useQueryClient()

  return useAccountScopedMutation({
    mutationKey: habitListMutationKey,
    mutationFn: (habitId: string, intendedAccountId) =>
      duplicateHabitAction(habitId, intendedAccountId),

    onSettled: () => {
      invalidateHabitStructureQueries(queryClient)
    },
  })
}
