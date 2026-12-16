'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { restoreDeletedHabitQueries, habitKeys, habitListMutationKey } from '@orbit/shared/query'
import { getFriendlyErrorMessage } from '@orbit/shared/utils'
import { bulkRestoreHabits as bulkRestoreHabitsAction } from '@/lib/actions/habits'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useAppToast } from '@/hooks/use-app-toast'
import { invalidateHabitDeleteQueries } from './use-habit-mutation-shared'

/** Restores many deleted habits with one request and shows one toast for the whole undo. */
export function useBulkRestoreHabits() {
  const queryClient = useQueryClient()
  const t = useTranslations()
  const { showSuccess, showError } = useAppToast()

  return useAccountScopedMutation({
    mutationKey: habitListMutationKey,
    mutationFn: (habitIds: string[], intendedAccountId) => bulkRestoreHabitsAction(habitIds, intendedAccountId),

    onSuccess: (result) => {
      const restored = result.results.filter((item) => item.status === 'Success')
      for (const item of restored) restoreDeletedHabitQueries(queryClient, item.habitId)
      void queryClient.invalidateQueries({ queryKey: habitKeys.all, predicate: ({ queryKey }) => queryKey[1] !== 'list' })
      invalidateHabitDeleteQueries(queryClient)
      const gone = result.results.length - restored.length
      if (restored.length === 0) showError(t('undo.restoreFailed'))
      else if (gone === 0) showSuccess(t('undo.habitsRestored', { count: restored.length }))
      else showSuccess(t('undo.habitsRestoredPartial', { restored: restored.length, gone }))
    },

    onError: (error) => {
      showError(getFriendlyErrorMessage(error, t, 'undo.restoreFailed'))
    },
  })
}
