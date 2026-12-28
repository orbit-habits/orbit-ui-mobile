'use client'

import { useCallback, useLayoutEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import type { BulkRetryChunk, HabitResolutionMode } from '@orbit/shared/utils'
import { executeBulkMoveParent, getBulkActionFailures, getKeptSelectionBulkHabitIds, isBulkCompletionAllowed, type BulkActionsOptions, type BulkResultItem } from '@orbit/shared/hooks'
import { useBulkDeleteHabits } from '@/hooks/use-bulk-delete-habits'
import { useBulkLogHabits } from '@/hooks/use-bulk-log-habits'
import { useBulkSkipHabits } from '@/hooks/use-bulk-skip-habits'
import { useBulkMoveHabitParent } from '@/hooks/use-bulk-move-habit-parent'
import { useAppToast } from '@/hooks/use-app-toast'
import { reportsAccountChanged } from '@/app/actions/action-result'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useUIStore } from '@/stores/ui-store'

interface BulkActionOutcome {
  results: readonly BulkResultItem[]
  retryChunks?: BulkRetryChunk<{ habitId: string; date?: string; toDate?: string; skipId?: string }>[]
  ambiguousIds?: readonly string[]
  undoShown?: boolean
}

export function useBulkActions({
  selectedHabitIds,
  habitsById,
  selectedDateStr,
  completionReadOnly,
  accountTimeZone,
  habitListRef,
  onSuccess,
  onPartialFailure,
}: BulkActionsOptions) {
  const t = useTranslations()
  const { showToast, showQueued, showError } = useAppToast()
  const bulkDelete = useBulkDeleteHabits()
  const bulkLog = useBulkLogHabits()
  const bulkSkip = useBulkSkipHabits()
  const bulkMove = useBulkMoveHabitParent()
  const skippableHabitIds = Array.from(selectedHabitIds).filter(id => habitsById.get(id)?.isGeneral === false)
  const currentPermission = useRef({ selectedDateStr, completionReadOnly })
  useLayoutEffect(() => {
    currentPermission.current = { selectedDateStr, completionReadOnly }
  }, [selectedDateStr, completionReadOnly])

  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useAccountScopedState(false)

  const applyBulkMutationSuccesses = useCallback((
    results: readonly { status: string; habitId: string }[],
    mode: HabitResolutionMode,
    date: string,
  ) => {
    const resolutions = results.flatMap((item) =>
      item.status === 'Success' ? [{ habitId: item.habitId, mode }] : [],
    )
    if (resolutions.length === 0) return
    habitListRef.current?.settleBulkHabitResolutions(resolutions, date)
  }, [habitListRef])

  const finish = useCallback((outcome: BulkActionOutcome, retry: (ids: string[]) => void, completion = false) => {
    const { retryIds: failedIds, reasonKeys } = getBulkActionFailures(outcome.results)
    const keptIds = getKeptSelectionBulkHabitIds(outcome.results)
    const retryIds = [...new Set([...failedIds, ...(completion ? outcome.ambiguousIds ?? [] : [])])]
    const selectedIds = [...new Set([...retryIds, ...keptIds])]

    if (selectedIds.length === 0) onSuccess()
    else onPartialFailure(selectedIds)
    if (outcome.undoShown) return
    const messages = reasonKeys.map((key) => t(key))
    if (outcome.ambiguousIds?.length) {
      if (completion) messages.push(t('habits.bulkBar.connectionRetry'))
      else showToast(t('habits.bulkBar.connectionRefreshed'))
    }
    if (failedIds.length > 0) messages.push(t('habits.bulkBar.partialFailure', { count: failedIds.length }))
    if (messages.length === 0) return
    const message = messages.join('\n')
    if (retryIds.length === 0) showToast(message)
    else showQueued(message, t('habits.bulkBar.retryFailed'), () => retry(retryIds))
  }, [onPartialFailure, onSuccess, showQueued, showToast, t])

  async function executeDelete(ids: string[]) {
    if (ids.length === 0) return
    const accountGeneration = getAccountGeneration()
    useUIStore.getState().beginBulkMotion()
    try {
      const result = await bulkDelete.mutateAsync(ids)
      if (getAccountGeneration() !== accountGeneration) return
      finish(result, (failedIds) => {
        if (getAccountGeneration() === accountGeneration) void executeDelete(failedIds)
      })
    } catch (error) {
      if (getAccountGeneration() !== accountGeneration) return
      if (!reportsAccountChanged(error)) throw error
    } finally {
      useUIStore.getState().endBulkMotion()
      setShowBulkDeleteConfirm(false)
    }
  }

  async function executeCompletion(
    ids: string[],
    mode: HabitResolutionMode,
    retryChunks: BulkActionOutcome['retryChunks'] = [],
    toDate?: string,
  ) {
    if (!isBulkCompletionAllowed(currentPermission.current, selectedDateStr, accountTimeZone)) return
    if (ids.length === 0) return
    // WHY: a bulk change shows its result before the answer, so with no connection it is refused at once and not shown done, https://github.com/orbit-habits/orbit-tickets/issues/3160
    if (navigator.onLine === false) {
      showError(t('errors.offlineChange'))
      return
    }
    const date = selectedDateStr
    const accountGeneration = getAccountGeneration()
    useUIStore.getState().beginBulkMotion()
    try {
      const items = ids.map((habitId) => ({ habitId, date, ...(toDate ? { toDate } : {}) }))
      const result = await (mode === 'log' ? bulkLog : bulkSkip).mutateAsync(
        retryChunks.length ? { items, retryChunks } : items,
      )
      if (getAccountGeneration() !== accountGeneration) return
      applyBulkMutationSuccesses(result.results, mode, date)
      if (currentPermission.current.selectedDateStr !== date) return
      finish(result, (failedIds) => {
        if (getAccountGeneration() === accountGeneration) void executeCompletion(failedIds, mode, result.retryChunks, toDate)
      }, true)
    } catch (error) {
      if (getAccountGeneration() !== accountGeneration) return
      if (!reportsAccountChanged(error)) throw error
    } finally {
      useUIStore.getState().endBulkMotion()
    }
  }

  return {
    showBulkDeleteConfirm,
    skippableCount: skippableHabitIds.length,
    setShowBulkDeleteConfirm,
    confirmBulkDelete: () => executeDelete(Array.from(selectedHabitIds)),
    confirmBulkLog: () => executeCompletion(Array.from(selectedHabitIds), 'log'),
    confirmBulkSkip: (toDate?: string) => executeCompletion(skippableHabitIds, 'skip', [], toDate),
    confirmBulkMove: async (habitIds: string[], parentId: string | null) => {
      useUIStore.getState().beginBulkMotion()
      try {
        return await executeBulkMoveParent(habitIds, parentId, { mutate: bulkMove.mutateAsync, getAccountGeneration, onSuccess, onPartialFailure })
      } finally {
        useUIStore.getState().endBulkMotion()
      }
    },
  }
}
