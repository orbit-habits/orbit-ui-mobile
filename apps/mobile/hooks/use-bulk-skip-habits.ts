import { randomUUID } from 'expo-crypto'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { API } from '@orbit/shared/api'
import { getBulkActionFailures } from '@orbit/shared/hooks'
import {
  applyCachedHabitSkips,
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
import { useAppToast } from '@/hooks/use-app-toast'
import { useUndoToast } from '@/hooks/use-undo-toast'
import { finalizeHabitMutation, snapshotHabitLists } from '@/lib/habit-mutation-helpers'
import { isQueuedResult, OfflineMutationPreflightError, type QueuedMarker } from '@/lib/offline-mutations'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useUIStore } from '@/stores/ui-store'
import { useHabitMutation } from './use-habit-mutation'
import { withAccountGuard, type HabitAccount } from './use-habit-mutation-shared'

type OfflineBulkMutationOutcome<TResponse> = TResponse & {
  ambiguousIds: string[]
  offlineFailureIds: string[]
}

type BulkSkipMutationOutcome = OfflineBulkMutationOutcome<BulkSkipResult> & {
  queuedIds: string[]
  retryChunks: BulkRetryChunk<BulkSkipItemRequest>[]
  sentItems?: BulkSkipItemRequest[]
  undoShown?: boolean
}

interface BulkUndoSkipInput {
  items: BulkUndoSkipItemRequest[]
  confirmed: BulkSkipItemRequest[]
  previousLists: HabitListSnapshots
  occurrenceDate: string
  account: HabitAccount
}

function recordBulkFailure(
  error: unknown,
  habitIds: string[],
  failures: { ambiguousIds: string[]; offlineFailureIds: string[]; retryChunks: BulkRetryChunk<BulkSkipItemRequest>[] },
  chunk: BulkRetryChunk<BulkSkipItemRequest>,
): void {
  if (!(error instanceof OfflineMutationPreflightError)) {
    failures.retryChunks.push({ items: chunk.items, idempotencyKey: chunk.idempotencyKey })
  }
  const rejectedIds = error instanceof OfflineMutationPreflightError ? failures.offlineFailureIds : failures.ambiguousIds
  rejectedIds.push(...habitIds)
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

function useBulkUndoSkipHabits() {
  const queryClient = useQueryClient()
  const { t } = useTranslation()
  const { showError } = useAppToast()
  const showUndoToast = useUndoToast()

  const undoMutation = useHabitMutation<
    BulkUndoSkipResult & { queued?: true },
    Error,
    BulkUndoSkipInput
  >({
    mutationKey: habitListMutationKey,
    mutationFn: async (input) =>
      withAccountGuard(async () => {
        input.account.assertCurrent()
        const results: BulkUndoSkipResult['results'] = []
        let anyQueued = false
        for (const chunk of chunkBulkItems(input.items)) {
          if (!input.account.stillCurrent()) break
          const response = await performQueuedApiMutation<BulkUndoSkipResult>({
            isCurrent: input.account.stillCurrent,
            type: 'bulkUndoSkipHabits',
            scope: 'habits',
            endpoint: API.habits.bulkUndoSkip,
            method: 'POST',
            payload: { items: chunk },
            entityType: 'habit',
          })
          if (isQueuedResult(response)) {
            anyQueued = true
            for (const item of chunk) {
              results.push({ index: results.length, status: 'Success', habitId: item.habitId, error: null })
            }
            continue
          }
          for (const entry of response.results) results.push({ ...entry, index: results.length })
        }
        return anyQueued ? { results, queued: true as const } : { results }
      }, input.account),
    onSuccess: (result, input) => {
      if (!input.account.stillCurrent()) return
      const restoredIds = new Set(
        result.results.filter((entry) => entry.status === 'Success').map((entry) => entry.habitId),
      )
      const restored = input.confirmed.filter((item) => restoredIds.has(item.habitId))
      restoreConfirmedSkips(queryClient, input.previousLists, restored, input.occurrenceDate)
      if (restored.length === 0 && input.items.length > 0) showError(t('undo.restoreFailed'))
    },
    onError: (error, input) => {
      if (!input.account.stillCurrent()) return
      showUndoToast(getFriendlyErrorMessage(error, t, 'undo.restoreFailed'), () => {
        if (!input.account.stillCurrent()) return
        undoMutation.mutate(input)
      })
    },
    onSettled: (data, error, input) => {
      if (!input.account.stillCurrent()) return
      finalizeHabitMutation(queryClient, data?.queued ? { queued: true, queuedMutationId: 'bulk-undo-skip' } : data, error, {
        includeCount: false,
        includeGoals: true,
        includeProfile: true,
        includeGamification: true,
      })
    },
  })

  return undoMutation
}

export function useBulkSkipHabits(options: { manualRetry?: boolean } = {}) {
  const queryClient = useQueryClient()
  const translation = useTranslation()
  const { t } = translation
  const activeLanguage = (translation as { i18n?: { language?: string } }).i18n?.language
  const showUndoToast = useUndoToast()
  const undoBulkSkip = useBulkUndoSkipHabits()

  return useHabitMutation<
    BulkSkipMutationOutcome,
    Error,
    BulkCompletionInput<BulkSkipItemRequest>,
    { previousLists: HabitListSnapshots; occurrenceDate: string; account: HabitAccount }
  >({
    mutationKey: habitListMutationKey,
    mutationFn: async (input) => {
      const account = withAccountGuard((guardedAccount) => guardedAccount)
      const { items, parentPromptContinuation } = normalizeBulkCompletionInput(input)
      const sentByIndex = new Map<number, BulkSkipItemRequest>()
      const retryChunks: BulkRetryChunk<BulkSkipItemRequest>[] = []
      const results: BulkSkipResult['results'] = []
      const ambiguousIds: string[] = []
      const offlineFailureIds: string[] = []
      const queuedIds: string[] = []
      const replay = getBulkCompletionReplay(queryClient, getAccountGeneration(), 'skip')
      for (const chunk of replay.prepare({ ...normalizeBulkCompletionInput(input), items }, randomUUID, randomUUID)) {
        chunk.items.forEach((item, chunkIndex) => {
          const originalIndex = chunk.indices[chunkIndex]
          if (originalIndex !== undefined && originalIndex >= 0) sentByIndex.set(originalIndex, item)
        })
        if (!account.stillCurrent()) break
        try {
          replay.markAttempted(chunk)
          const response = await performQueuedApiMutation<BulkSkipResult, BulkSkipResult & QueuedMarker>({
            manualRetry: options.manualRetry,
            idempotencyKey: chunk.idempotencyKey,
            type: 'bulkSkipHabits',
            scope: 'habits',
            parentPromptContinuation,
            endpoint: API.habits.bulkSkip,
            method: 'POST',
            payload: { items: chunk.items },
            queuedResultFactory: (mutationId) => ({
              results: chunk.items.map((item, itemIndex) => ({
                index: itemIndex,
                status: 'Success' as const,
                habitId: item.habitId,
                error: null,
              })),
              queued: true as const,
              queuedMutationId: mutationId,
            }),
          })
          if (!isQueuedResult(response)) replay.resolve(chunk.idempotencyKey)
          if (isQueuedResult(response)) queuedIds.push(...chunk.items.map((item) => item.habitId))
          results.push(...response.results.map((result) => ({ ...result, index: chunk.indices[result.index]! })))
        } catch (error: unknown) {
          if (error instanceof OfflineMutationPreflightError) replay.resolve(chunk.idempotencyKey)
          const failedIds = chunk.items.map((item) => item.habitId)
          recordBulkFailure(error, failedIds, { ambiguousIds, offlineFailureIds, retryChunks }, chunk)
        }
      }
      const sentItems = items.map((item, index) => sentByIndex.get(index) ?? item)
      return { results, ambiguousIds, offlineFailureIds, queuedIds, retryChunks, sentItems }
    },

    onMutate: async (input) => {
      const { items } = normalizeBulkCompletionInput(input)
      return withAccountGuard(async (guardedAccount) => {
        const account = guardedAccount
        await queryClient.cancelQueries({ queryKey: habitKeys.lists() })

        account.assertCurrent()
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

        return { previousLists, occurrenceDate, account }
      })
    },

    onError: (_err, _vars, context) => {
      if (context && !context.account.stillCurrent()) return
      if (context?.previousLists) {
        restoreCachedHabitLists(queryClient, context.previousLists)
      }
    },

    onSuccess: (data, input, context) => {
      if (!context.account.stillCurrent()) return
      const items = data.sentItems ?? normalizeBulkCompletionInput(input).items
      const acceptedIds = new Set(data.results.filter((entry) => entry.status === 'Success').map((entry) => entry.habitId))
      const failedIds = new Set(items.filter((item) => !acceptedIds.has(item.habitId)).map((item) => item.habitId))
      for (const habitId of data.offlineFailureIds) failedIds.add(habitId)
      for (const habitId of data.ambiguousIds) failedIds.add(habitId)
      for (const habitId of data.queuedIds) failedIds.add(habitId)
      const confirmed = settleBulkSkippedHabits(
        queryClient,
        items,
        context.previousLists,
        failedIds,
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

      const { retryIds, reasonKeys } = getBulkActionFailures(data.results)
      const undoItems = confirmed.flatMap((item) =>
        item.skipId ? [{ habitId: item.habitId, skipId: item.skipId }] : [],
      )
      if (
        undoItems.length > 0 &&
        retryIds.length === 0 &&
        data.ambiguousIds.length === 0 &&
        data.offlineFailureIds.length === 0
      ) {
        const locale = activeLanguage ?? profile?.language ?? 'en'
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
        data.undoShown = true
        showUndoToast(message, () => {
          if (!context.account.stillCurrent()) return
          undoBulkSkip.mutate({
            items: undoItems,
            confirmed,
            previousLists: context.previousLists,
            occurrenceDate: context.occurrenceDate,
            account: context.account,
          })
        })
      }
    },

    onSettled: (data, error, _items, context) => {
      if (context && !context.account.stillCurrent()) return
      finalizeHabitMutation(queryClient, data, error, { includeProfile: true })
    },
  })
}
