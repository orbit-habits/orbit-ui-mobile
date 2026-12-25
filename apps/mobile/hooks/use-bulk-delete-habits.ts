
import { selectedDescendantsInSnapshots } from '@orbit/shared/hooks'
import { type HabitAccount,withAccountGuard } from './use-habit-mutation-shared'
import type { UseMutationOptions } from '@tanstack/react-query'
import type { HabitListSnapshots } from '@orbit/shared/query'
import { useQueryClient } from '@tanstack/react-query'
import { useHabitMutation } from './use-habit-mutation'
import { isCachedHabitDeleted,removeDeletedHabitQueries,habitKeys,cachedHabitDeletionIds,refetchHabitLists,habitListMutationKey,updateCachedHabitLists,restoreCachedHabitLists } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import { chunkBulkItems,findHabitInList,plural,restoreDeletedHabits } from '@orbit/shared/utils'
import { bulkDeleteResponseSchema,type BulkDeleteResponse,type HabitScheduleItem } from '@orbit/shared/types/habit'
import { isQueuedResult,OfflineMutationPreflightError,createQueuedAck,cancelQueuedDeleteForUndo } from '@/lib/offline-mutations'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { optimisticRemoveHabits } from '@/lib/habit-optimistic-helpers'
import { snapshotHabitLists,finalizeHabitMutation } from '@/lib/habit-mutation-helpers'
import { refusedHabitIdsOfBulkDelete } from '@/lib/bulk-delete-refusal'
import { useOfflineSyncStore } from '@/stores/offline-sync-store'
import { useTranslation } from 'react-i18next'
import { useUndoToast } from '@/hooks/use-undo-toast'
import { apiClient } from '@/lib/api-client'
import { useBulkRestoreHabits } from './use-bulk-restore-habits'
import { z } from 'zod'

const bulkDeleteConnectionRequirements = new WeakMap<string[], boolean>()

type OfflineBulkMutationOutcome<TResponse> = TResponse & {
  ambiguousIds: string[]
  offlineFailureIds: string[]
}

type BulkDeleteMutationOutcome = OfflineBulkMutationOutcome<BulkDeleteResponse> & {
  queuedDeletes: { habitId: string; mutationId: string }[]
}

function recordBulkFailure(
  error: unknown,
  habitIds: string[],
  failures: { ambiguousIds: string[]; offlineFailureIds: string[] },
): void {
  const rejectedIds = error instanceof OfflineMutationPreflightError ? failures.offlineFailureIds : failures.ambiguousIds
  rejectedIds.push(...habitIds)
}



function selectionRequiresCascadeDelete(snapshots: HabitListSnapshots, habitIds: string[]): boolean {
  return habitIds.some((habitId) => {
    const matches = snapshots.flatMap(([, habits]) => {
      const habit = habits && findHabitInList(habits, habitId)
      return habit ? [habit] : []
    })
    return matches.length === 0 || matches.some((habit) => habit.hasSubHabits || habit.children.length > 0)
  })
}

export function useBulkDeleteHabits() {
  const context = useBulkDeleteHabitsContext()
  const { queryClient } = context
  return useHabitMutation<
    BulkDeleteMutationOutcome,
    Error,
    string[],
    { previousLists: HabitListSnapshots; account: HabitAccount }
  >({
    mutationKey: habitListMutationKey,
    mutationFn: createBulkDeleteHabitsMutationFn(context),

    onMutate: async (habitIds, _context, account) => {
      await queryClient.cancelQueries({ queryKey: habitKeys.all })
      account.assertCurrent()

      const previousLists = snapshotHabitLists(queryClient)
      bulkDeleteConnectionRequirements.set(habitIds, selectionRequiresCascadeDelete(previousLists, habitIds))
      updateCachedHabitLists(queryClient, (items) => optimisticRemoveHabits(items, habitIds))

      return { previousLists, account }
    },

    onError: (_err, _vars, context) => {
      if (!context) return
      restoreCachedHabitLists(queryClient, context.previousLists)
    },

    onSuccess: createBulkDeleteHabitsOnSuccess(context),

    onSettled: (data, error) =>
      finalizeHabitMutation(queryClient, data, error, {
        includeGoals: true,
        includeCount: true,
        includeProfile: true,
      }),
  })
}

function useBulkDeleteHabitsContext() {
  const queryClient = useQueryClient()
  const { t } = useTranslation()
  const restoreHabits = useBulkRestoreHabits()
  const showUndoToast = useUndoToast()
  return { queryClient, t, restoreHabits, showUndoToast }
}

type BulkDeleteOptions = UseMutationOptions<BulkDeleteMutationOutcome, Error, string[], { previousLists: HabitListSnapshots; account: HabitAccount }>

function recordCachedDeletion(
  queryClient: ReturnType<typeof useQueryClient>,
  habitId: string,
  results: BulkDeleteResponse['results'],
): boolean {
  if (!isCachedHabitDeleted(queryClient, habitId)) return false
  results.push({ index: results.length, status: 'Success', habitId, error: null })
  return true
}

function sendBulkDeleteChunk(chunk: string[], requiresConnection: boolean) {
  return performQueuedApiMutation<BulkDeleteResponse>({
    type: requiresConnection ? 'bulkCascadeDeleteHabits' : 'bulkDeleteHabits',
    scope: 'habits',
    endpoint: API.habits.bulk,
    method: 'DELETE',
    payload: requiresConnection ? { habitIds: chunk } : { habitIds: chunk, queuedAsChildless: true },
    entityType: 'habit',
    execute: (mutation) => apiClient<BulkDeleteResponse>(mutation.endpoint, {
      method: 'DELETE',
      body: JSON.stringify(bulkDeleteBody(mutation.payload, chunk)),
      idempotencyKey: mutation.id,
    }, bulkDeleteResponseSchema),
  })
}

function createBulkDeleteHabitsMutationFn(context: ReturnType<typeof useBulkDeleteHabitsContext>) {
  const { queryClient } = context
  const callback: NonNullable<BulkDeleteOptions['mutationFn']> = async (habitIds) => {
    return withAccountGuard(async (guardedAccount) => {
      const account = guardedAccount
      const requiresConnection = bulkDeleteConnectionRequirements.get(habitIds) ?? true
      bulkDeleteConnectionRequirements.delete(habitIds)
      const results: BulkDeleteResponse['results'] = []
      const ambiguousIds: string[] = []
      const offlineFailureIds: string[] = []
      const queuedDeletes: BulkDeleteMutationOutcome['queuedDeletes'] = []
      const pendingIds = habitIds.filter((habitId) => !recordCachedDeletion(queryClient, habitId, results))
      for (const chunk of chunkBulkItems(pendingIds)) {
        if (!account.stillCurrent()) break
        try {
          const result = await sendBulkDeleteChunk(chunk, requiresConnection)
          if (isQueuedResult(result)) {
            for (const habitId of chunk) {
              queuedDeletes.push({ habitId, mutationId: result.queuedMutationId })
              results.push({ index: results.length, status: 'Success', habitId, error: null })
            }
            continue
          }
          for (const item of result.results) results.push({ ...item, index: results.length })
        } catch (error) {
          recordBulkFailure(error, chunk, { ambiguousIds, offlineFailureIds })
        }
      }
      const queuedDelete = queuedDeletes[0]
      return {
        results, ambiguousIds, offlineFailureIds, queuedDeletes,
        ...(queuedDelete ? createQueuedAck(queuedDelete.mutationId) : {}),
      }

    })
  }
  return callback
}

function bulkDeleteBody(payload: unknown, fallback: string[]): { habitIds: string[] } {
  const parsed = z.object({ habitIds: z.array(z.string()) }).safeParse(payload)
  return { habitIds: parsed.success ? parsed.data.habitIds : fallback }
}

type BulkDeleteUndoContext = { previousLists: HabitListSnapshots; account: HabitAccount }
type QueuedDeleteUndoOutcome = Awaited<ReturnType<typeof cancelQueuedDeleteForUndo>>

function planUndoRestores(
  deleted: BulkDeleteResponse['results'],
  queuedByHabit: Map<string, string>,
  outcomes: Map<string, QueuedDeleteUndoOutcome>,
  refusedByMutation: Map<string, Set<string>>,
) {
  const locallyRestored = new Set<string>()
  const serverRestoreIds = new Set<string>()
  const droppedRestoreIds = new Set<string>()
  for (const item of deleted) {
    const mutationId = queuedByHabit.get(item.habitId)
    const outcome = mutationId ? outcomes.get(mutationId) : undefined
    const refusedByReplay = Boolean(mutationId) && outcome === 'replayed' && refusedByMutation.get(mutationId!)?.has(item.habitId)
    if (refusedByReplay) continue
    if (!outcome) {
      serverRestoreIds.add(item.habitId)
      continue
    }
    if (outcome !== 'replayed') locallyRestored.add(item.habitId)
    if (outcome === 'dropped') droppedRestoreIds.add(item.habitId)
    if (outcome === 'dropped' || outcome === 'replayed' || outcome === 'uncertain') serverRestoreIds.add(item.habitId)
  }
  return { locallyRestored, serverRestoreIds, droppedRestoreIds }
}

function restoreLocalDeletes(
  queryClient: ReturnType<typeof useQueryClient>,
  previousLists: HabitListSnapshots,
  locallyRestored: Set<string>,
): void {
  if (locallyRestored.size === 0) return
  for (const [key, snapshot] of previousLists) {
    if (!snapshot) continue
    queryClient.setQueryData<HabitScheduleItem[]>(key, (current) =>
      current ? restoreDeletedHabits(current, snapshot, locallyRestored) : current,
    )
  }
  void refetchHabitLists(queryClient)
  void queryClient.invalidateQueries({ queryKey: habitKeys.count() })
}

async function undoBulkDelete({ queryClient, context, deleted, queuedDeletes, restoreHabits }: {
  queryClient: ReturnType<typeof useQueryClient>
  context: BulkDeleteUndoContext
  deleted: BulkDeleteResponse['results']
  queuedDeletes: BulkDeleteMutationOutcome['queuedDeletes']
  restoreHabits: ReturnType<typeof useBulkRestoreHabits>
}): Promise<void> {
  const queuedByHabit = new Map(queuedDeletes.map(({ habitId, mutationId }) => [habitId, mutationId]))
  const outcomes = new Map<string, QueuedDeleteUndoOutcome>()
  await Promise.all([...new Set(queuedByHabit.values())].map(async (mutationId) => {
    outcomes.set(mutationId, await cancelQueuedDeleteForUndo(mutationId))
  }))
  if (!context.account.stillCurrent()) return
  for (const mutationId of outcomes.keys()) {
    if (outcomes.get(mutationId) === 'dropped') useOfflineSyncStore.getState().dismissDrop(mutationId)
  }
  const drops = useOfflineSyncStore.getState().drops
  const refusedByMutation = new Map([...outcomes.keys()].map((mutationId) => [mutationId, refusedHabitIdsOfBulkDelete(mutationId, drops)]))
  const { locallyRestored, serverRestoreIds, droppedRestoreIds } = planUndoRestores(deleted, queuedByHabit, outcomes, refusedByMutation)
  restoreLocalDeletes(queryClient, context.previousLists, locallyRestored)
  const selectedDescendants = selectedDescendantsInSnapshots(context.previousLists, serverRestoreIds)
  const habitIds = [...serverRestoreIds].filter((habitId) => !selectedDescendants.has(habitId))
  if (habitIds.length > 0) {
    restoreHabits.mutate({ habitIds, reconcileNotFoundIds: habitIds.filter((habitId) => droppedRestoreIds.has(habitId)) })
  }
}

function createBulkDeleteHabitsOnSuccess(context: ReturnType<typeof useBulkDeleteHabitsContext>) {
  const { queryClient, t, restoreHabits, showUndoToast } = context
  const callback: NonNullable<BulkDeleteOptions['onSuccess']> = async (result, _vars, context) => {
    const queuedIds = new Set(result.queuedDeletes.map((item) => item.habitId))
    for (const item of result.results) {
      if (!context.account.stillCurrent()) return
      if (item.status === 'Success' && !queuedIds.has(item.habitId)) {
        await removeDeletedHabitQueries(queryClient, item.habitId, cachedHabitDeletionIds(queryClient, [item.habitId], context.previousLists.flatMap(([, items]) => items ?? [])), context.account.stillCurrent)
      }
    }
    if (!context.account.stillCurrent()) return
    const failedIds = new Set(
      result.results.flatMap((item) => item.status === 'Failed' ? [item.habitId] : []),
    )
    for (const habitId of result.offlineFailureIds) failedIds.add(habitId)
    if (failedIds.size > 0) {
      for (const [key, snapshot] of context.previousLists) {
        if (!snapshot) continue
        queryClient.setQueryData<HabitScheduleItem[]>(key, (current) =>
          current ? restoreDeletedHabits(current, snapshot, failedIds) : current,
        )
      }
    }
    const deleted = result.results.filter((item) => item.status === 'Success')
    if (deleted.length === 0) return
    const message = plural(t('undo.habitsDeleted', { count: deleted.length }), deleted.length)
    showUndoToast(message, () => {
      if (!context.account.stillCurrent()) return
      void undoBulkDelete({ queryClient, context, deleted, queuedDeletes: result.queuedDeletes, restoreHabits })
    })
  }
  return callback
}
