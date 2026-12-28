'use client'

import { useQueryClient } from '@tanstack/react-query'
import type { CreateHabitRequest } from '@orbit/shared/types/habit'
import { createHabit as createHabitAction } from '@/lib/actions/habits'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useUIStore } from '@/stores/ui-store'
import { invalidateHabitInventoryQueries } from './use-habit-mutation-shared'
import { gamificationKeys, habitListMutationKey, profileKeys } from '@orbit/shared/query'

/** A create that the person can press again: the same key gives back the habit of the first press, https://github.com/orbit-habits/orbit-tickets/issues/3167 */
export interface KeyedCreateHabit {
  request: CreateHabitRequest
  idempotencyKey: string
}

export function useCreateHabit() {
  const queryClient = useQueryClient()

  return useAccountScopedMutation({
    mutationKey: habitListMutationKey,
    mutationFn: (input: CreateHabitRequest | KeyedCreateHabit, intendedAccountId) =>
      'request' in input
        ? createHabitAction(input.request, intendedAccountId, input.idempotencyKey)
        : createHabitAction(input, intendedAccountId),

    onSuccess: (result) => {
      useUIStore.getState().setLastCreatedHabitId(result.id)
    },

    onSettled: () => {
      invalidateHabitInventoryQueries(queryClient)
      void queryClient.invalidateQueries({ queryKey: profileKeys.all })
      void queryClient.invalidateQueries({ queryKey: gamificationKeys.all })
    },
  })
}
