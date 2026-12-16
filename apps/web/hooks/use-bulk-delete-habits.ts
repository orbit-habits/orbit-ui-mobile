'use client'

import { selectedDescendantsInSnapshots } from '@orbit/shared/hooks'

import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { isCachedHabitDeleted,removeDeletedHabitQueries,habitKeys,goalKeys,profileKeys,habitListMutationKey } from '@orbit/shared/query'
import { chunkBulkItems, plural } from '@orbit/shared/utils'
import { snapshotHabitLists } from '@/lib/habit-mutation-helpers'
import type { BulkMutationOutcome, BulkDeleteResponse } from '@orbit/shared/types/habit'
import { bulkDeleteHabits as bulkDeleteHabitsAction } from '@/lib/actions/habits'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { reportsAccountChanged } from '@/app/actions/action-result'
import { useUndoToast } from '@/hooks/use-undo-toast'
import { captureAccountIntent } from '@/lib/client-action'
import { invalidateHabitInventoryQueries } from './use-habit-mutation-shared'
import { useBulkRestoreHabits } from './use-bulk-restore-habits'

export function useBulkDeleteHabits() {
  const queryClient = useQueryClient()
  const t = useTranslations()
  const restoreHabits = useBulkRestoreHabits()
  const showUndoToast = useUndoToast()

  return useAccountScopedMutation({
    mutationKey: habitListMutationKey,
    mutationFn: async (
      habitIds: string[],
      intendedAccountId,
    ): Promise<BulkMutationOutcome<BulkDeleteResponse>> => {
      const account = captureAccountIntent()
      const results: BulkDeleteResponse['results'] = []
      const ambiguousIds: string[] = []
      const alreadyDeleted = habitIds.filter((habitId) => isCachedHabitDeleted(queryClient, habitId))
      for (const habitId of alreadyDeleted) {
        results.push({ index: results.length, status: 'Success', habitId, error: null })
      }
      const pendingIds = habitIds.filter((habitId) => !alreadyDeleted.includes(habitId))
      for (const chunk of chunkBulkItems(pendingIds)) {
        if (!account.stillCurrent()) break
        let response: BulkDeleteResponse
        try {
          response = await bulkDeleteHabitsAction(chunk, intendedAccountId)
        } catch (error) {
          if (reportsAccountChanged(error)) throw error
          ambiguousIds.push(...chunk)
          continue
        }
        for (const item of response.results) {
          results.push({ ...item, index: results.length })
          if (item.status === 'Success' && account.stillCurrent()) {
            await removeDeletedHabitQueries(queryClient, item.habitId, undefined, account.stillCurrent)
          }
        }
      }
      return { results, ambiguousIds }
    },

    onMutate: async () => {
      const account = captureAccountIntent()
      await queryClient.cancelQueries({ queryKey: habitKeys.all })
      if (!account.stillCurrent()) throw new Error('Account changed')
      return { previousLists: snapshotHabitLists(queryClient) }
    },

    onSuccess: (result, _habitIds, context) => {
      const account = captureAccountIntent()
      const deleted = result.results.filter((item) => item.status === 'Success')
      if (deleted.length === 0) return
      const selectedIds = new Set(deleted.map((item) => item.habitId))
      const selectedDescendants = selectedDescendantsInSnapshots(context.previousLists, selectedIds)
      const restoreIds = deleted.map((item) => item.habitId)
        .filter((id) => !selectedDescendants.has(id))
      const message = plural(t('undo.habitsDeleted', { count: deleted.length }), deleted.length)
      showUndoToast(message, () => {
        if (!account.stillCurrent()) return
        if (restoreIds.length > 0) restoreHabits.mutate(restoreIds)
      })
    },

    onSettled: () => {
      invalidateHabitInventoryQueries(queryClient)
      void queryClient.invalidateQueries({ queryKey: goalKeys.lists() })
      void queryClient.invalidateQueries({ queryKey: profileKeys.all })
    },
  })
}
