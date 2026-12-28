import { Platform } from 'react-native'
import { useRouter } from 'expo-router'
import { WebBrowserResultType } from 'expo-web-browser'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { calendarKeys } from '@orbit/shared/query'
import {
  buildCalendarAutoSyncImportRequest,
  buildCalendarSyncImportRequest,
  createHabitsInChunks,
  getFriendlyErrorMessage,
} from '@orbit/shared/utils'
import { plural } from '@orbit/shared/utils/plural'
import { startMobileGoogleAuth } from '@/lib/google-auth'
import { getAccountGeneration } from '@/lib/session-epoch'
import { allowGoogleErrorLogin } from '@/lib/google-auth-callback'
import { resolveDisplayedErrorMessage } from '@/lib/calendar-sync-state'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useBulkCreateHabits } from '@/hooks/use-bulk-create-habits'
import { useDismissCalendarSuggestion, useRunCalendarSyncNow } from '@/hooks/use-calendar-auto-sync'
import type { CalendarImportData } from './use-calendar-import-data'
import { markCalendarImportLeftForGoogle } from '@/lib/calendar-import-return'

export interface ImportResult {
  imported: number
  habits: { id: string; title: string }[]
}

type BulkResults = Awaited<ReturnType<typeof createHabitsInChunks>>['results']

function importedHabits(results: BulkResults) {
  return results.flatMap((item) => (item.status === 'Success' && item.habitId && item.title ? [{ id: item.habitId, title: item.title }] : []))
}

/** The actions of the import flow: import, connect, dismiss, retry and sync now. */
export function useCalendarImportActions(data: CalendarImportData, reviewMode: boolean, onClose: (afterClose?: () => void) => void) {
  const router = useRouter()
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const bulkCreateHabits = useBulkCreateHabits()
  const dismissSuggestion = useDismissCalendarSuggestion()
  const runCalendarSyncNow = useRunCalendarSyncNow()
  const { isOnline, hasProAccess, weekStartDay, selectedIds, selectedEvents, suggestions, setWizardStage } = data
  const [actionError, setActionError] = useAccountScopedState<string | null>(null)
  const [errorMessage, setErrorMessage] = useAccountScopedState('')
  const [importResult, setImportResult] = useAccountScopedState<ImportResult | null>(null)
  const [isConnecting, setIsConnecting] = useAccountScopedState(false)

  const displayedErrorMessage = resolveDisplayedErrorMessage({
    wizardStage: data.wizardStage, errorMessage, isQueryError: data.activeQuery.isError, queryError: data.activeQuery.error, translate: t,
  })

  async function handleConnect() {
    if (!isOnline || isConnecting) return
    setActionError(null)
    setIsConnecting(true)
    setErrorMessage('')
    try {
      const result = await startMobileGoogleAuth({ returnUrl: reviewMode ? '/calendar?mode=review' : '/calendar?import=1', forceConsent: true })
      if (result.type === WebBrowserResultType.CANCEL || result.type === WebBrowserResultType.DISMISS || result.type === 'denied') return
      if (result.type !== 'success') {
        allowGoogleErrorLogin()
        router.replace('/login?googleError=1')
        return
      }
      markCalendarImportLeftForGoogle()
      if (Platform.OS === 'ios') onClose(() => router.replace('/auth-callback'))
    } catch {
      allowGoogleErrorLogin()
      router.replace('/login?googleError=1')
    } finally {
      setIsConnecting(false)
    }
  }

  function finishImport(results: BulkResults) {
    const successCount = results.filter((item) => item.status === 'Success').length
    const failed = results.filter((item) => item.status !== 'Success')
    if (failed.length > 0 && successCount === 0) {
      setErrorMessage(failed.map((item) => `${item.title ?? t('common.unknown')}: ${item.error ?? t('common.failed')}`).join(', '))
      setWizardStage('error')
      return
    }
    void queryClient.invalidateQueries({ queryKey: [...calendarKeys.all, 'manual-fetch'] })
    if (reviewMode) void queryClient.invalidateQueries({ queryKey: calendarKeys.syncSuggestions() })
    if (failed.length > 0) setActionError(plural(t('calendar.importPartialFailure', { count: failed.length }), failed.length))
    setImportResult({ imported: successCount, habits: importedHabits(results) })
    setWizardStage('done')
  }

  async function importSelected() {
    if (!hasProAccess || !isOnline || selectedIds.size === 0) return
    const importAccount = getAccountGeneration()
    const isCurrent = () => getAccountGeneration() === importAccount
    setActionError(null)
    setWizardStage('importing')
    setErrorMessage('')
    try {
      const request = reviewMode
        ? buildCalendarAutoSyncImportRequest(suggestions.filter((suggestion) => selectedIds.has(suggestion.event.id)), weekStartDay)
        : buildCalendarSyncImportRequest(selectedEvents, weekStartDay)
      const result = await createHabitsInChunks(request.habits, (chunk) => bulkCreateHabits.mutateAsync({ ...request, habits: chunk }), isCurrent)
      if (isCurrent()) finishImport(result.results)
    } catch (error: unknown) {
      if (!isCurrent()) return
      setErrorMessage(getFriendlyErrorMessage(error, t, 'calendar.importError', 'generic'))
      setWizardStage('error')
    }
  }

  function handleRetry() {
    if (!isOnline) return
    setWizardStage('browse')
    setErrorMessage('')
    if (data.autoSyncStateQuery.isError) void data.autoSyncStateQuery.refetch()
    else if (reviewMode) void queryClient.invalidateQueries({ queryKey: calendarKeys.syncSuggestions() })
    else void data.eventsQuery.refetch()
  }

  async function handleDismissSuggestion(suggestionId: string) {
    const requestAccount = getAccountGeneration()
    setActionError(null)
    try {
      await dismissSuggestion.mutateAsync({ id: suggestionId })
    } catch (error: unknown) {
      if (getAccountGeneration() === requestAccount) setActionError(getFriendlyErrorMessage(error, t, 'calendar.autoSync.syncFailed', 'textless'))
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

  return {
    syncPending: runCalendarSyncNow.isPending, actionError, importResult, isConnecting, displayedErrorMessage, dismissPending: dismissSuggestion.isPending,
    handleConnect, importSelected, handleRetry, handleDismissSuggestion, handleSyncNow,
  }
}

export type CalendarImportActions = ReturnType<typeof useCalendarImportActions>
