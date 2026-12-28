'use client'

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { getToastDuration } from '@orbit/shared/hooks'
import { habitKeys, invalidateDerivedHabitLogQueries, invalidateHabitDependents, showsAfterHabitLog } from '@orbit/shared/query'
import { getFriendlyErrorMessage } from '@orbit/shared/utils'
import { StaticNote } from '@/components/ui/static-note'
import { DoneMark, WorkingMark } from '@/components/ui/toast-marks'
import { QueuedNote } from '@/components/shell/kept-checks-notice'
import type { useSignOut } from '@/hooks/use-sign-out'
import { useAppToast } from '@/hooks/use-app-toast'
import { useOffline } from '@/hooks/use-offline'
import { getSendingSince, readKeptChecks, signOutSheet, subscribeKeptChecks, type KeptCheck } from '@/lib/kept-checks'
import { listenToKeptChecks } from '@/lib/kept-check-sender'

export { sendBeforeSignOut } from '@/lib/kept-checks-sign-out'

/** A check with a connection and a normal answer says nothing. One with no answer says that it is being sent after this long, so the word is there within 5 seconds of the press (#3160). */
export const KEPT_CHECK_QUIET_MS = 4_000

const NO_CHECKS: KeptCheck[] = []

function startKeptChecksSync(accountId: string, queryClient: QueryClient, refused: (error: unknown) => void): () => void {
  const stopListening = listenToKeptChecks({
    saved: (check) => {
      const isShown = showsAfterHabitLog()
      invalidateDerivedHabitLogQueries(queryClient, isShown)
      invalidateHabitDependents(queryClient, check.habitId, true, isShown)
    },
    refused: (check, error) => {
      invalidateHabitDependents(queryClient, check.habitId)
      void queryClient.invalidateQueries({ queryKey: habitKeys.calendarPrefix() })
      void queryClient.invalidateQueries({ queryKey: habitKeys.logs(check.habitId) })
      refused(error)
    },
  })
  return stopListening
}

/** Refreshes the screen when a kept check is saved, and puts the habit back and tells the person when the API refused it. It renders nothing. */
export function SyncKeptChecks({ accountId }: Readonly<{ accountId: string }>) {
  const queryClient = useQueryClient()
  const t = useTranslations()
  const { showError } = useAppToast()
  useEffect(() => startKeptChecksSync(accountId, queryClient, (error) => {
    showError(getFriendlyErrorMessage(error, (key, values) => t(key, values), 'habits.detail.logError'), t('common.dismiss'))
  }), [accountId, queryClient, showError, t])
  return null
}

/**
 * The notice of the checks that wait: with no connection, while they are sent or after 5 seconds with no answer, and once when all are sent.
 * The states and their order are those of the phone (`useOfflineNoticeContent` in apps/mobile/components/offline-notice.tsx).
 */
export function KeptChecksProgress({ accountId }: Readonly<{ accountId: string | null }>) {
  const t = useTranslations()
  const checks = useSyncExternalStore(subscribeKeptChecks, () => readKeptChecks(accountId), () => NO_CHECKS)
  const sendingSince = useSyncExternalStore(subscribeKeptChecks, getSendingSince, () => null)
  const { isOnline } = useOffline()
  const [slow, setSlow] = useState<number | null>(null)
  const [sawPending, setSawPending] = useState(false)
  const clearSynced = useCallback(() => setSawPending(false), [])

  useEffect(() => {
    if (sendingSince === null) return
    const timer = setTimeout(() => setSlow(sendingSince), Math.max(0, sendingSince + KEPT_CHECK_QUIET_MS - Date.now()))
    return () => clearTimeout(timer)
  }, [sendingSince])

  const pending = checks.length
  const waited = checks.some((check) => check.waited) || (sendingSince !== null && slow === sendingSince)
  const showsPending = pending > 0 && (!isOnline || waited)
  if (showsPending && !sawPending) setSawPending(true)

  if (pending > 0 && !isOnline) return <QueuedNote count={pending} />
  if (showsPending) return <StaticNote kind="kept-checks-syncing" mark={<WorkingMark />} message={t('common.syncing', { count: pending })} />
  if (pending === 0 && sawPending) return <SyncedNote message={t('common.synced')} onDone={clearSynced} />
  return null
}

function SyncedNote({ message, onDone }: Readonly<{ message: string; onDone: () => void }>) {
  useEffect(() => {
    const timer = setTimeout(onDone, getToastDuration())
    return () => clearTimeout(timer)
  }, [onDone])
  return <StaticNote kind="kept-checks-synced" mark={<DoneMark />} message={message} />
}

/** Asks before a sign-out deletes the checks that are only in this browser (#3160). The sheet loads at the sign-out; when it cannot, the browser asks. */
export function SignOutQuestion({ signOut }: Readonly<{ signOut: ReturnType<typeof useSignOut> }>) {
  const t = useTranslations()
  const { unsent, askInBrowser } = signOut
  const { module: sheet, failed } = signOutSheet.useModule(unsent > 0)
  useEffect(() => { if (failed && unsent > 0) askInBrowser(unsent) }, [askInBrowser, failed, unsent])
  if (!sheet) return null
  return (
    <sheet.ConfirmSheet
      open={signOut.unsent > 0}
      destructive
      title={t('profile.signOutUnsent.title')}
      message={t('profile.signOutUnsent.message', { count: signOut.unsent })}
      cancelLabel={t('profile.signOutUnsent.stay')}
      confirmLabel={t('profile.signOutUnsent.confirm')}
      onCancel={signOut.stay}
      onConfirm={signOut.confirm}
    />
  )
}
