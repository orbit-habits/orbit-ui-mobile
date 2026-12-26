import { applyHabitChecklistDetails,rollbackHabitChecklistDetails } from '@orbit/shared/hooks'
import type { HabitListSnapshots } from '@orbit/shared/query'
import { useQueryClient } from '@tanstack/react-query'
import { useHabitMutation } from './use-habit-mutation'
import { habitKeys,rollbackCachedHabitPatch,habitListMutationKey,updateCachedHabitLists } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import type { ChecklistItem,HabitDetail } from '@orbit/shared/types/habit'
import { type QueuedMarker } from '@/lib/offline-mutations'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { optimisticPatchHabit } from '@/lib/habit-optimistic-helpers'
import { snapshotHabitLists,finalizeHabitMutation } from '@/lib/habit-mutation-helpers'

export function useUpdateChecklist() {
  const queryClient = useQueryClient()

  return useHabitMutation<
    void | QueuedMarker,
    Error,
    { habitId: string; items: ChecklistItem[] },
    {
      previousLists: HabitListSnapshots
      previousDetail: HabitDetail | undefined
    }
  >({
    mutationKey: habitListMutationKey,
    mutationFn: ({ habitId, items }) =>
      performQueuedApiMutation<void>({
        type: 'updateChecklist',
        scope: 'habits',
        endpoint: API.habits.checklist(habitId),
        method: 'PUT',
        payload: { checklistItems: items },
        entityType: 'habit',
        targetEntityId: habitId,
      }),

    onMutate: async ({ habitId, items }, _context, account) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: habitKeys.lists() }),
        queryClient.cancelQueries({ queryKey: habitKeys.detail(habitId) }),
      ])
      account.assertCurrent()

      const previousLists = snapshotHabitLists(queryClient)


      updateCachedHabitLists(queryClient, (oldItems) =>
        optimisticPatchHabit(oldItems, habitId, { checklistItems: items }),
      )
      const { previousDetail } = applyHabitChecklistDetails(queryClient, habitId, items)

      return { previousLists, previousDetail }
    },

    onError: (_err, { habitId, items }, context) => {
      if (!context) return
      rollbackCachedHabitPatch(queryClient, context.previousLists, habitId, { checklistItems: items })
      rollbackHabitChecklistDetails(queryClient, habitId, items, context)
    },

    onSettled: (data, error, variables) =>
      finalizeHabitMutation(queryClient, data, error, { habitId: variables.habitId, includeProfile: true }),
  })
}
