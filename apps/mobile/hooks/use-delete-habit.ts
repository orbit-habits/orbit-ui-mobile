import { useRestoreHabit } from './use-restore-habit'
import { type HabitAccount } from './use-habit-mutation-shared'
import type { HabitListSnapshots,HabitDetailUpdates } from '@orbit/shared/query'
import { useQueryClient } from '@tanstack/react-query'
import { useHabitMutation } from './use-habit-mutation'
import { habitKeys,isCachedHabitDeleted,cachedHabitDeletionIds,removeDeletedHabitQueries,refetchHabitLists,habitListMutationKey,removeCachedHabitDetailChild,restoreCachedDeletedHabits,restoreCachedHabitDetails,updateCachedHabitLists } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import { afterToastNavigation } from '@orbit/shared/hooks'
import { type QueuedMarker,isQueuedResult,cancelQueuedDeleteForUndo } from '@/lib/offline-mutations'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { optimisticRemoveHabits } from '@/lib/habit-optimistic-helpers'
import { finalizeHabitMutation,snapshotHabitLists } from '@/lib/habit-mutation-helpers'
import { useOfflineSyncStore } from '@/stores/offline-sync-store'
import { useTranslation } from 'react-i18next'
import { useUndoToast } from '@/hooks/use-undo-toast'


/** Deletes a habit and offers its undo. `leavesPage` holds the notice until the next page, because a page change dismisses the notices. */
export function useDeleteHabit({ requiresConnection = false, leavesPage = false }: { requiresConnection?: boolean; leavesPage?: boolean } = {}) {
  const queryClient = useQueryClient()
  const { t } = useTranslation()
  const restoreHabit = useRestoreHabit()
  const showUndoToast = useUndoToast()

  return useHabitMutation<
    void | QueuedMarker,
    Error,
    string,
    { previousLists: HabitListSnapshots; detailUpdates: HabitDetailUpdates; deletedIds: string[]; account: HabitAccount }
  >({
    mutationKey: habitListMutationKey,
    mutationFn: (habitId) =>
      isCachedHabitDeleted(queryClient, habitId) ? Promise.resolve() : performQueuedApiMutation<void>({
        type: requiresConnection ? 'bulkCascadeDeleteHabits' : 'deleteHabit',
        scope: 'habits',
        endpoint: API.habits.delete(habitId),
        method: 'DELETE',
        payload: null,
        entityType: 'habit',
        targetEntityId: habitId,
      }),

    onMutate: async (habitId, _context, account) => {
      await queryClient.cancelQueries({ queryKey: habitKeys.all })
      account.assertCurrent()

      const deletedIds = cachedHabitDeletionIds(queryClient, [habitId])
      const previousLists = snapshotHabitLists(queryClient)
      updateCachedHabitLists(queryClient, (items) => optimisticRemoveHabits(items, [habitId]))
      const detailUpdates = removeCachedHabitDetailChild(queryClient, habitId)

      return { previousLists, detailUpdates, deletedIds, account }
    },

    onError: (_err, habitId, context) => {
      if (!context) return
      restoreCachedDeletedHabits(queryClient, context.previousLists, new Set([habitId]))
      restoreCachedHabitDetails(queryClient, context.detailUpdates)
    },

    onSuccess: async (data, habitId, context) => {
      if (!isQueuedResult(data)) await removeDeletedHabitQueries(queryClient, habitId, context.deletedIds, context.account.stillCurrent)
      if (!context.account.stillCurrent()) return
      const showUndo = () => showUndoToast(t('undo.habitDeleted'), () => {
        if (!context.account.stillCurrent()) return
        if (isQueuedResult(data)) {
          void cancelQueuedDeleteForUndo(data.queuedMutationId).then((outcome) => {
            if (!context.account.stillCurrent()) return
            if (outcome !== 'replayed') {
              restoreCachedDeletedHabits(queryClient, context.previousLists, new Set([habitId]))
              void refetchHabitLists(queryClient)
              void queryClient.invalidateQueries({ queryKey: habitKeys.count() })
            }
            if (outcome === 'dropped') {
              useOfflineSyncStore.getState().dismissDrop(data.queuedMutationId)
              restoreHabit.mutate({ habitId, reconcileNotFound: true })
            }
            else if (outcome === 'replayed' || outcome === 'uncertain') restoreHabit.mutate(habitId)
          })
          return
        }
        restoreHabit.mutate(habitId)
      }, isQueuedResult(data) ? data.queuedMutationId : undefined)
      if (leavesPage) afterToastNavigation(showUndo)
      else showUndo()
    },

    onSettled: (data, error) => {
      if (error) return
      finalizeHabitMutation(queryClient, data, error, {
        includeGoals: true,
        includeCount: true,
        includeProfile: true,
      })
    },
  })
}
