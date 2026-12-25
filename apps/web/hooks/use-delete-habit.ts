'use client'

import { useRestoreHabit } from './use-restore-habit'

import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { afterToastNavigation } from '@orbit/shared/hooks'
import { habitKeys,isCachedHabitDeleted,cachedHabitDeletionIds,removeDeletedHabitQueries,habitListMutationKey,removeCachedHabitDetailChild,restoreCachedDeletedHabits,restoreCachedHabitDetails,updateCachedHabitLists } from '@orbit/shared/query'
import { optimisticRemoveHabits } from '@orbit/shared/utils'
import { snapshotHabitLists } from '@/lib/habit-mutation-helpers'
import { deleteHabit as deleteHabitAction } from '@/lib/actions/habits'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { captureAccountIntent } from '@/lib/client-action'
import { useUndoToast } from '@/hooks/use-undo-toast'
import { invalidateHabitDeleteQueries } from './use-habit-mutation-shared'


/** Deletes a habit and offers its undo. `leavesPage` holds the notice until the next page, because a page change dismisses the notices. */
export function useDeleteHabit({ leavesPage = false }: { leavesPage?: boolean } = {}) {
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
      updateCachedHabitLists(queryClient, (items) => optimisticRemoveHabits(items, [habitId]))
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
      const showUndo = () => showUndoToast(t('undo.habitDeleted'), () => {
        if (account.stillCurrent()) restoreHabit.mutate(habitId)
      })
      if (leavesPage) afterToastNavigation(showUndo)
      else showUndo()
    },

    onSettled: (_response, error) => {
      if (error) return
      invalidateHabitDeleteQueries(queryClient)
    },
  })
}
