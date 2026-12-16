'use client'

import { useRestoreHabit } from './use-restore-habit'

import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { habitKeys,isCachedHabitDeleted,cachedHabitDeletionIds,removeDeletedHabitQueries,habitListMutationKey,removeCachedHabitDetailChild,restoreCachedDeletedHabits,restoreCachedHabitDetails } from '@orbit/shared/query'
import { optimisticRemoveHabits } from '@orbit/shared/utils'
import { snapshotHabitLists,updateHabitLists } from '@/lib/habit-mutation-helpers'
import { deleteHabit as deleteHabitAction } from '@/lib/actions/habits'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { captureAccountIntent } from '@/lib/client-action'
import { useUndoToast } from '@/hooks/use-undo-toast'
import { invalidateHabitDeleteQueries } from './use-habit-mutation-shared'



export function useDeleteHabit() {
  const queryClient = useQueryClient()
  const t = useTranslations()
  const restoreHabit = useRestoreHabit()
  const showUndoToast = useUndoToast()

  return useAccountScopedMutation({
    mutationKey: habitListMutationKey,
    mutationFn: (habitId: string, intendedAccountId) =>
      isCachedHabitDeleted(queryClient, habitId) ? Promise.resolve() : deleteHabitAction(habitId, intendedAccountId),

    onMutate: async (habitId) => {
      const account = captureAccountIntent()
      await queryClient.cancelQueries({ queryKey: habitKeys.all })
      if (!account.stillCurrent()) throw new Error('Account changed')
      const deletedIds = cachedHabitDeletionIds(queryClient, [habitId])
      const previousLists = snapshotHabitLists(queryClient)
      updateHabitLists(queryClient, (items) => optimisticRemoveHabits(items, [habitId]))
      const detailUpdates = removeCachedHabitDetailChild(queryClient, habitId)
      return { previousLists, detailUpdates, deletedIds }
    },

    onError: (_error, habitId, context) => {
      if (context?.previousLists) restoreCachedDeletedHabits(queryClient, context.previousLists, new Set([habitId]))
      if (context?.detailUpdates) restoreCachedHabitDetails(queryClient, context.detailUpdates)
    },

    onSuccess: async (_data, habitId, context) => {
      const account = captureAccountIntent()
      await removeDeletedHabitQueries(queryClient, habitId, context.deletedIds, account.stillCurrent)
      if (!account.stillCurrent()) return
      showUndoToast(t('undo.habitDeleted'), () => {
        if (account.stillCurrent()) restoreHabit.mutate(habitId)
      })
    },

    onSettled: (_response, error) => {
      if (error) return
      invalidateHabitDeleteQueries(queryClient)
    },
  })
}
