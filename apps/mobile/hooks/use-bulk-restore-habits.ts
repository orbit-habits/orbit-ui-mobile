import { useQueryClient } from '@tanstack/react-query'
import { useHabitMutation } from './use-habit-mutation'
import { restoreDeletedHabitQueries, habitKeys, habitListMutationKey } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import type { BulkRestoreResponse } from '@orbit/shared/types/habit'
import { type QueuedMarker, isQueuedResult } from '@/lib/offline-mutations'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { finalizeHabitMutation } from '@/lib/habit-mutation-helpers'
import { useTranslation } from 'react-i18next'
import { useAppToast } from '@/hooks/use-app-toast'

export interface BulkRestoreInput {
  habitIds: string[]
  /** Habits whose delete may have reached the server already: a missing one is settled, not a failure. */
  reconcileNotFoundIds?: string[]
}

/** Restores many deleted habits with one request, or one queued mutation offline, and shows one toast for the whole undo. */
export function useBulkRestoreHabits() {
  const queryClient = useQueryClient()
  const { t } = useTranslation()
  const { showSuccess, showError } = useAppToast()

  return useHabitMutation<BulkRestoreResponse | QueuedMarker, Error, BulkRestoreInput>({
    mutationKey: habitListMutationKey,
    mutationFn: ({ habitIds }) =>
      performQueuedApiMutation<BulkRestoreResponse>({
        type: 'bulkRestoreHabits',
        scope: 'habits',
        endpoint: API.habits.bulkRestore,
        method: 'POST',
        payload: { habitIds },
        entityType: 'habit',
      }),

    onSuccess: (result, input) => {
      if (isQueuedResult(result)) {
        showSuccess(t('undo.habitsRestored', { count: input.habitIds.length }))
        return
      }
      const reconciled = new Set(input.reconcileNotFoundIds)
      const restored = result.results.filter((item) => item.status === 'Success')
      for (const item of restored) restoreDeletedHabitQueries(queryClient, item.habitId)
      void queryClient.invalidateQueries({ queryKey: habitKeys.all, predicate: ({ queryKey }) => queryKey[1] !== 'list' })
      const gone = result.results.filter((item) =>
        item.status !== 'Success' && !(reconciled.has(item.habitId) && item.errorCode === 'HABIT_NOT_FOUND')).length
      if (restored.length === 0) {
        if (gone > 0) showError(t('undo.restoreFailed'))
      } else if (gone === 0) showSuccess(t('undo.habitsRestored', { count: restored.length }))
      else showSuccess(t('undo.habitsRestoredPartial', { restored: restored.length, gone }))
    },

    onError: () => {
      showError(t('undo.restoreFailed'))
    },

    onSettled: (data, error) =>
      finalizeHabitMutation(queryClient, data, error, {
        includeGoals: true,
        includeCount: true,
        includeProfile: true,
      }),
  })
}
