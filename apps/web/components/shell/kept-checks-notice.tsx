'use client'

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { getToastDuration, optimisticHabitLogId, setOptimisticCalendarHabitLog } from '@orbit/shared/hooks'
import { habitKeys, invalidateDerivedHabitLogQueries, invalidateHabitDependents, profileKeys, showsAfterHabitLog, updateHabitListsForDate } from '@orbit/shared/query'
import { getAccountDay, getFriendlyErrorMessage, optimisticSetDatedCompletion, optimisticSetHabitLogs } from '@orbit/shared/utils'
import type { HabitLog } from '@orbit/shared/types/calendar'
import type { Profile } from '@orbit/shared/types/profile'
import { WifiOff } from '@/components/ui/icons'
import { DoneMark, WorkingMark } from '@/components/ui/toast-marks'
import { useOffline } from '@/hooks/use-offline'
import { useAppToast } from '@/hooks/use-app-toast'
import { afterPaint } from '@/lib/after-paint'
import { loadToast } from '@/lib/load-toast'
import { getSendingSince, readKeptChecks, subscribeKeptChecks, type KeptCheck } from '@/lib/kept-checks'
import { flushKeptChecks, listenToKeptChecks } from '@/lib/kept-check-sender'
import { useHeldAccountId } from '@/stores/auth-store'
import { SPACING } from '@orbit/shared/theme'

/** A check with a connection and a normal answer says nothing. One with no answer says that it is being sent after this long, so the word is there within 5 seconds of the press (#3160). */
export const KEPT_CHECK_QUIET_MS = 4_000

const NO_CHECKS: KeptCheck[] = []

// WHY: the lists, the calendar and the logs that the API sends before a kept check is saved still show it, so a page opened again shows it done, https://github.com/orbit-habits/orbit-tickets/issues/3160
function showKeptChecks(queryClient: QueryClient, checks: readonly KeptCheck[]) {
  if (checks.length === 0) return
  const today = getAccountDay(new Date(), queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone)
  for (const check of checks) {
    const completed = check.intent === 'log'
    const logId = optimisticHabitLogId(check.habitId, check.date)
    updateHabitListsForDate(queryClient, check.date, (items, range) => optimisticSetDatedCompletion(items, check.habitId, check.date, completed, logId, range), { includeUnfiltered: check.date === today })
    setOptimisticCalendarHabitLog(queryClient, check.habitId, check.date, completed, check.madeAtUtc)
    const logsKey = habitKeys.logs(check.habitId)
    if (queryClient.getQueryData<HabitLog[]>(logsKey) !== undefined) {
      queryClient.setQueryData<HabitLog[]>(logsKey, (old) => optimisticSetHabitLogs(old ?? [], check.date, completed, logId, check.madeAtUtc))
    }
  }
}

function useKeptChecks(accountId: string | null) {
  return useSyncExternalStore(subscribeKeptChecks, () => readKeptChecks(accountId), () => NO_CHECKS)
}

/**
 * Sends the checks that wait in this browser when the page opens, when the network returns, and after an attempt with no answer,
 * and keeps them on the screen until the API has them. It renders nothing, so it runs on each page of the app.
 */
export function KeptChecksSync() {
  const accountId = useHeldAccountId()
  const queryClient = useQueryClient()
  const t = useTranslations()
  const { showError } = useAppToast()

  // WHY: the toast of the app loads at the first press, and with no connection that load fails, so the refusal of a change would never show: the module loads once the page is on the screen, https://github.com/orbit-habits/orbit-tickets/issues/3160
  useEffect(() => afterPaint(() => { void loadToast().catch(() => null) }), [])

  useEffect(() => {
    if (!accountId) return
    const flush = () => { void flushKeptChecks(accountId) }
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
        showError(getFriendlyErrorMessage(error, (key, values) => t(key, values), 'habits.detail.logError'), t('common.dismiss'))
      },
    })
    const stopOverlay = queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'success' || event.action.manual) return
      const [root] = event.query.queryKey as readonly unknown[]
      if (root !== habitKeys.all[0]) return
      showKeptChecks(queryClient, readKeptChecks(accountId))
    })
    showKeptChecks(queryClient, readKeptChecks(accountId))
    flush()
    globalThis.addEventListener('online', flush)
    return () => {
      stopListening()
      stopOverlay()
      globalThis.removeEventListener('online', flush)
    }
  }, [accountId, queryClient, showError, t])

  return null
}

/**
 * The notice of the checks that wait: with no connection, while they are sent or after 5 seconds with no answer, and once when all are sent.
 * The states and their order are those of the phone (`useOfflineNoticeContent` in apps/mobile/components/offline-notice.tsx).
 */
export function KeptChecksNotice() {
  const t = useTranslations()
  const accountId = useHeldAccountId()
  const checks = useKeptChecks(accountId)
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

  if (pending > 0 && !isOnline) return <KeptNote kind="queued" message={t('common.queued', { count: pending })} />
  if (showsPending) return <KeptNote kind="syncing" message={t('common.syncing', { count: pending })} />
  if (pending === 0 && sawPending) return <SyncedNote message={t('common.synced')} onDone={clearSynced} />
  return null
}

function SyncedNote({ message, onDone }: Readonly<{ message: string; onDone: () => void }>) {
  useEffect(() => {
    const timer = setTimeout(onDone, getToastDuration())
    return () => clearTimeout(timer)
  }, [onDone])
  return <KeptNote kind="synced" message={message} />
}

// WHY: the note has the look of a toast but no lazy chunk, because it must show when the connection is already gone; it changes by itself, so it has no control, https://github.com/orbit-habits/orbit-tickets/issues/3160
function KeptNote({ kind, message }: Readonly<{ kind: 'queued' | 'syncing' | 'synced'; message: string }>) {
  return (
    <p role="status" data-kept-checks={kind} data-paper="flip" className="k-note" style={{ paddingInlineEnd: SPACING.s16 }}>
      {kind === 'queued' ? <span className="shrink-0 text-[var(--fg-2)]" aria-hidden="true"><WifiOff size={20} /></span> : null}
      {kind === 'syncing' ? <WorkingMark /> : null}
      {kind === 'synced' ? <DoneMark /> : null}
      <span className="text-[0.9375rem] leading-[22px]">{message}</span>
    </p>
  )
}
