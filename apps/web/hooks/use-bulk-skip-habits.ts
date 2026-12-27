'use client'

import { useTranslations } from 'next-intl'
import { useQueryClient } from '@tanstack/react-query'
import { getBulkActionFailures } from '@orbit/shared/hooks'
import {
  applyCachedHabitSkips,
  gamificationKeys,
  goalKeys,
  habitKeys,
  habitListMutationKey,
  profileKeys,
  restoreCachedHabitLists,
  restoreCachedHabitSkips,
  type HabitListSnapshots,
} from '@orbit/shared/query'
import { checkCompletionAfterSkip, settleBulkSkippedHabits } from '@orbit/shared/query/skip-completion'
import type {
  BulkSkipItemRequest,
  BulkSkipResult,
  BulkUndoSkipItemRequest,
  BulkUndoSkipResult,
} from '@orbit/shared/types/habit'
import type { Profile } from '@orbit/shared/types/profile'
import {
  chunkBulkItems,
  findHabitsInList,
  formatLocaleDate,
  getAccountDay,
  getBulkCompletionReplay,
  getFriendlyErrorMessage,
  normalizeBulkCompletionInput,
  plural,
  type BulkCompletionInput,
  type BulkRetryChunk,
  type HabitTreeNode,
} from '@orbit/shared/utils'
import { reportsAccountChanged } from '@/app/actions/action-result'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useAppToast } from '@/hooks/use-app-toast'
import { useUndoToast } from '@/hooks/use-undo-toast'
import { bulkSkipHabits as bulkSkipHabitsAction, bulkUndoSkipHabits as bulkUndoSkipHabitsAction } from '@/lib/actions/habits'
import { captureAccountIntent, reportAccountChanged } from '@/lib/client-action'
import { snapshotHabitLists } from '@/lib/habit-mutation-helpers'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useUIStore } from '@/stores/ui-store'
import { invalidateHabitStructureQueries } from './use-habit-mutation-shared'

interface BulkUndoSkipVariables {
  items: BulkUndoSkipItemRequest[]
  confirmed: BulkSkipItemRequest[]
  previousLists: HabitListSnapshots
  occurrenceDate: string
  intent: ReturnType<typeof captureAccountIntent>
}

function restoreConfirmedSkips(
  queryClient: ReturnType<typeof useQueryClient>,
  previousLists: HabitListSnapshots,
  restored: readonly BulkSkipItemRequest[],
  occurrenceDate: string,
): void {
  if (restored.length === 0) return
  const previous = new Map<string, HabitTreeNode>()
  for (const [, habits] of previousLists) {
    const unknown = restored.flatMap(({ habitId }) => (previous.has(habitId) ? [] : [habitId]))
    if (habits && unknown.length > 0) {
      for (const [habitId, habit] of findHabitsInList(habits, unknown)) previous.set(habitId, habit)
    }
  }
  restoreCachedHabitSkips(
    queryClient,
    previousLists,
    restored.map((skip) => ({
      habitId: skip.habitId,
      date: skip.date ?? occurrenceDate,
      postponed: previous.get(skip.habitId)?.frequencyUnit === null,
      ...(skip.toDate ? { toDate: skip.toDate } : {}),
    })),
  )
}

export function useBulkSkipHabits() {
  const queryClient = useQueryClient()
  const t = useTranslations()
  const showUndoToast = useUndoToast()
  const { showError } = useAppToast()

  const undoBulkSkip = useAccountScopedMutation<BulkUndoSkipResult, Error, BulkUndoSkipVariables>({
    mutationKey: habitListMutationKey,
    mutationFn: async (input, intendedAccountId) => {
      const results: BulkUndoSkipResult['results'] = []
      for (const chunk of chunkBulkItems(input.items)) {
        if (!input.intent.stillCurrent()) break
        const response = await bulkUndoSkipHabitsAction(chunk, intendedAccountId)
        for (const entry of response.results) results.push({ ...entry, index: results.length })
      }
      return { results }
    },
    onSuccess: (result, input) => {
      const restoredIds = new Set(
        result.results.filter((entry) => entry.status === 'Success').map((entry) => entry.habitId),
      )
      const restored = input.confirmed.filter((item) => restoredIds.has(item.habitId))
      restoreConfirmedSkips(queryClient, input.previousLists, restored, input.occurrenceDate)
      if (restored.length === 0 && input.items.length > 0) showError(t('undo.restoreFailed'))
      invalidateHabitStructureQueries(queryClient)
      void queryClient.invalidateQueries({ queryKey: goalKeys.lists() })
      void queryClient.invalidateQueries({ queryKey: gamificationKeys.all })
      void queryClient.invalidateQueries({ queryKey: profileKeys.all })
    },
    onError: (error, input) => {
      showUndoToast(getFriendlyErrorMessage(error, t, 'undo.restoreFailed'), () => {
        if (!input.intent.stillCurrent()) {
          reportAccountChanged()
          return
        }
        undoBulkSkip.mutate(input)
      })
    },
  })

  return useAccountScopedMutation({
    mutationKey: habitListMutationKey,
    mutationFn: async (
      input: BulkCompletionInput<BulkSkipItemRequest>,
      intendedAccountId,
    ): Promise<
      BulkSkipResult & {
        ambiguousIds: string[]
        retryChunks: BulkRetryChunk<BulkSkipItemRequest>[]
        sentItems: BulkSkipItemRequest[]
        undoShown?: boolean
      }
    > => {
      const account = captureAccountIntent()
      const { items } = normalizeBulkCompletionInput(input)
      const sentByIndex = new Map<number, BulkSkipItemRequest>()
      const retryChunks: BulkRetryChunk<BulkSkipItemRequest>[] = []
      const results: BulkSkipResult['results'] = []
      const ambiguousIds: string[] = []
      const replay = getBulkCompletionReplay(queryClient, getAccountGeneration(), 'skip')
      for (const chunk of replay.prepare(input, () => crypto.randomUUID(), () => crypto.randomUUID())) {
        chunk.items.forEach((item, chunkIndex) => {
          const originalIndex = chunk.indices[chunkIndex]
          if (originalIndex !== undefined && originalIndex >= 0) sentByIndex.set(originalIndex, item)
        })
        if (!account.stillCurrent()) break
        try {
          replay.markAttempted(chunk)
          const response = await bulkSkipHabitsAction(chunk.items, intendedAccountId, chunk.idempotencyKey)
          replay.resolve(chunk.idempotencyKey)
          results.push(...response.results.map((result) => ({ ...result, index: chunk.indices[result.index]! })))
        } catch (error) {
          if (reportsAccountChanged(error)) throw error
          retryChunks.push({ items: chunk.items, idempotencyKey: chunk.idempotencyKey })
          ambiguousIds.push(...chunk.items.map((item) => item.habitId))
        }
      }
      const sentItems = items.map((item, index) => sentByIndex.get(index) ?? item)
      return { results, ambiguousIds, retryChunks, sentItems }
    },

    onMutate: async (input) => {
      const { items } = normalizeBulkCompletionInput(input)
      const account = captureAccountIntent()
      await queryClient.cancelQueries({ queryKey: habitKeys.lists() })
      if (!account.stillCurrent()) throw new Error('Account changed')
      const previousLists = snapshotHabitLists(queryClient)
      const occurrenceDate = getAccountDay(new Date(), queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone)
      applyCachedHabitSkips(
        queryClient,
        items.map((item) => ({
          habitId: item.habitId,
          date: item.date ?? occurrenceDate,
          ...(item.toDate ? { toDate: item.toDate } : {}),
        })),
      )

      return { previousLists, occurrenceDate }
    },

    onError: (_error, _items, context) => {
      if (context?.previousLists) restoreCachedHabitLists(queryClient, context.previousLists)
    },

    onSuccess: (result, _input, context) => {
      const items = result.sentItems
      const acceptedIds = new Set(result.results.filter((entry) => entry.status === 'Success').map((entry) => entry.habitId))
      const rejectedIds = new Set([
        ...result.ambiguousIds,
        ...items.filter((item) => !acceptedIds.has(item.habitId)).map((item) => item.habitId),
      ])
      const confirmed = settleBulkSkippedHabits(
        queryClient,
        items,
        context.previousLists,
        rejectedIds,
        context.occurrenceDate,
      )
      const profile = queryClient.getQueryData<Profile>(profileKeys.detail())
      checkCompletionAfterSkip(
        queryClient,
        confirmed,
        profile?.timeZone,
        useUIStore.getState().checkAllDoneCelebration,
        context.previousLists,
      )

      const { retryIds, reasonKeys } = getBulkActionFailures(result.results)
      const undoItems = confirmed.flatMap((item) =>
        item.skipId ? [{ habitId: item.habitId, skipId: item.skipId }] : [],
      )
      if (undoItems.length > 0 && retryIds.length === 0 && result.ambiguousIds.length === 0) {
        const intent = captureAccountIntent()
        const locale = t('undo.action') === 'Desfazer' ? 'pt-BR' : (profile?.language ?? 'en')
        const toDate = confirmed[0]?.toDate
        const summary = toDate
          ? plural(
            t('undo.habitsMovedToDate', {
              count: confirmed.length,
              date: formatLocaleDate(toDate, locale, { weekday: 'long', day: 'numeric', month: 'long' }),
            }),
            confirmed.length,
          )
          : plural(t('undo.habitsSkipped', { count: confirmed.length }), confirmed.length)
        const message = [summary, ...reasonKeys.map((key) => t(key))].join('\n')
        result.undoShown = true
        showUndoToast(message, () => {
          if (!intent.stillCurrent()) {
            reportAccountChanged()
            return
          }
          undoBulkSkip.mutate({
            items: undoItems,
            confirmed,
            previousLists: context.previousLists,
            occurrenceDate: context.occurrenceDate,
            intent,
          })
        })
      }
    },

    onSettled: () => {
      invalidateHabitStructureQueries(queryClient)
      void queryClient.invalidateQueries({ queryKey: profileKeys.all })
    },
  })
}
