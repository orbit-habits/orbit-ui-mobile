'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { plural } from '@orbit/shared/utils/plural'
import { useBulkCreateHabits } from '@/hooks/use-bulk-create-habits'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useDismissCalendarSuggestion, useRunCalendarSyncNow } from '@/hooks/use-calendar-auto-sync'
import { resolveDisplayedErrorMessage } from '@/lib/calendar-sync-state'
import { connectGoogle } from './connect-google'
import type { CalendarImportData } from './use-calendar-import-data'
import { calendarKeys } from '@orbit/shared/query'
import {
  buildCalendarAutoSyncImportRequest,
  buildCalendarSyncImportRequest,
  createHabitsInChunks,
  getFriendlyErrorMessage,
} from '@orbit/shared/utils'

export interface ImportResult {
  imported: number
  habits: { id: string; title: string }[]
}

type BulkResults = Awaited<ReturnType<typeof createHabitsInChunks>>['results']

function importedHabits(results: BulkResults) {
  return results.flatMap((item) => (item.status === 'Success' && item.habitId && item.title ? [{ id: item.habitId, title: item.title }] : []))
}

/** The actions of the import flow: import, connect, dismiss, retry and sync now. */
export function useCalendarImportActions(data: CalendarImportData, reviewMode: boolean) {
  const t = useTranslations()
  const queryClient = useQueryClient()
  const bulkCreateHabits = useBulkCreateHabits()
  const dismissSuggestion = useDismissCalendarSuggestion()
  const runCalendarSyncNow = useRunCalendarSyncNow()
  const { isOnline, isProUser, weekStartDay, selectedIds, events, suggestions, setWizardStage } = data
  const [actionError, setActionError] = useAccountScopedState<string | null>(null)
  const [errorMessage, setErrorMessage] = useAccountScopedState('')
  const [importResult, setImportResult] = useAccountScopedState<ImportResult | null>(null)
  const [isConnecting, setIsConnecting] = useAccountScopedState(false)

  const displayedErrorMessage = resolveDisplayedErrorMessage({
    wizardStage: data.wizardStage,
    errorMessage,
    isQueryError: data.activeQuery.isError,
    queryError: data.activeQuery.error,
    translate: t,
  })

  async function handleDismissSuggestion(suggestionId: string) {
    if (!isOnline) return
    const requestAccount = getAccountGeneration()
    setActionError(null)
    try {
      await dismissSuggestion.mutateAsync({ id: suggestionId })
    } catch (error: unknown) {
      if (getAccountGeneration() === requestAccount) setActionError(getFriendlyErrorMessage(error, t, 'calendar.autoSync.syncFailed', 'textless'))
    }
  }

  async function handleConnect() {
    if (!isOnline || isConnecting) return
    const requestAccount = getAccountGeneration()
    setActionError(null)
    setIsConnecting(true)
    try {
      await connectGoogle(reviewMode)
    } catch {
      if (getAccountGeneration() === requestAccount) setActionError(t('auth.googleError'))
    } finally {
      if (getAccountGeneration() === requestAccount) setIsConnecting(false)
    }
  }

  async function handleSyncNow() {
    if (!isOnline || runCalendarSyncNow.isPending) return
    const requestAccount = getAccountGeneration()
    setActionError(null)
    try {
      await runCalendarSyncNow.mutateAsync()
      await data.activeQuery.refetch()
    } catch (error: unknown) {
      if (getAccountGeneration() === requestAccount) setActionError(getFriendlyErrorMessage(error, t, 'calendar.autoSync.syncFailed', 'textless'))
    }
  }

  function fail(error: unknown) {
    setErrorMessage(getFriendlyErrorMessage(error, t, 'calendar.importError', 'generic'))
    setWizardStage('error')
  }

  function finishImport(results: BulkResults) {
    const successCount = results.filter((item) => item.status === 'Success').length
    const failed = results.filter((item) => item.status !== 'Success')
    if (failed.length > 0 && successCount === 0) {
      setErrorMessage(failed.map((item) => `${item.title ?? t('common.unknown')}: ${item.error ?? t('common.failed')}`).join(', '))
      setWizardStage('error')
      return
    }
    if (failed.length > 0) setActionError(plural(t('calendar.importPartialFailure', { count: failed.length }), failed.length))
    void queryClient.invalidateQueries({ queryKey: [...calendarKeys.all, 'manual-fetch'] })
    if (reviewMode) void queryClient.invalidateQueries({ queryKey: calendarKeys.syncSuggestions() })
    setImportResult({ imported: successCount, habits: importedHabits(results) })
    setWizardStage('done')
  }

  function importSelected() {
    if (!isProUser || !isOnline || selectedIds.size === 0) return
    const importAccount = getAccountGeneration()
    const isCurrent = () => getAccountGeneration() === importAccount
    setActionError(null)
    setWizardStage('importing')
    const habits = reviewMode
      ? buildCalendarAutoSyncImportRequest(suggestions.filter((suggestion) => selectedIds.has(suggestion.event.id)), weekStartDay).habits
      : buildCalendarSyncImportRequest(events.filter((event) => selectedIds.has(event.id)), weekStartDay).habits
    void createHabitsInChunks(habits, (chunk) => bulkCreateHabits.mutateAsync({ habits: chunk }), isCurrent).then(
      (result) => { if (isCurrent()) finishImport(result.results) },
      (error: unknown) => { if (isCurrent()) fail(error) },
    )
  }

  function handleRetry() {
    setWizardStage('browse')
    if (data.autoSyncStateQuery.isError) void data.autoSyncStateQuery.refetch()
    else void data.activeQuery.refetch()
  }

  return {
    syncPending: runCalendarSyncNow.isPending, actionError, importResult, isConnecting, displayedErrorMessage, dismissPending: dismissSuggestion.isPending || !isOnline,
    handleDismissSuggestion, handleConnect, handleSyncNow, importSelected, handleRetry,
  }
}

export type CalendarImportActions = ReturnType<typeof useCalendarImportActions>
