'use client'

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { getToastDuration } from '@orbit/shared/hooks'
import { habitKeys, invalidateDerivedHabitLogQueries, invalidateHabitDependents, profileKeys, showsAfterHabitLog, updateHabitListsForDate } from '@orbit/shared/query'
import { getAccountDay, getFriendlyErrorMessage, optimisticSetDatedCompletion, optimisticSetHabitLogs } from '@orbit/shared/utils'
import type { HabitLog } from '@orbit/shared/types/calendar'
import type { Profile } from '@orbit/shared/types/profile'
import { WifiOff } from '@/components/ui/icons'
import { StaticNote } from '@/components/ui/static-note'
import { DoneMark, WorkingMark } from '@/components/ui/toast-marks'
import { useAppToast } from '@/hooks/use-app-toast'
import { optimisticHabitLogId, setOptimisticCalendarHabitLog } from '@/hooks/use-habit-logging'
import { useOffline } from '@/hooks/use-offline'
import { onDemand } from '@/lib/on-demand'
import { forgetKeptChecks, notifyKeptChecks, readKeptChecks, subscribeKeptChecks, type KeptCheck } from '@/lib/kept-checks'
import { flushKeptChecks, getSendingSince, listenToKeptChecks } from '@/lib/kept-check-sender'
import { sendBeforeSignOut } from '@/lib/kept-checks-sign-out'
import { getHeldAccountId, useAuthStore } from '@/stores/auth-store'

const signOutSheet = onDemand(() => import('@/components/ui/confirm-sheet'))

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
  const flush = () => { void flushKeptChecks(accountId) }
  const stopDrawing = queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success' || event.action.manual) return
    if ((event.query.queryKey as readonly unknown[])[0] === habitKeys.all[0]) showKeptChecks(queryClient, readKeptChecks(accountId))
  })
  showKeptChecks(queryClient, readKeptChecks(accountId))
  flush()
  globalThis.addEventListener('online', flush)
  return () => {
    stopListening()
    stopDrawing()
    globalThis.removeEventListener('online', flush)
  }
}

/**
 * Sends the checks of the account that wait in this browser now, when the network returns, and after an attempt with no answer, keeps them on the screen
 * until the API has them, refreshes the screen when one is saved, and puts the habit back and tells the person when the API refused it. It draws only the question of a sign-out.
 */
export function SyncKeptChecks({ accountId }: Readonly<{ accountId: string }>) {
  const queryClient = useQueryClient()
  const t = useTranslations()
  const { showError } = useAppToast()
  useEffect(() => startKeptChecksSync(accountId, queryClient, (error) => {
    showError(getFriendlyErrorMessage(error, (key, values) => t(key, values), 'habits.detail.logError'), t('common.dismiss'))
  }), [accountId, queryClient, showError, t])
  return <SignOutQuestion />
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

  if (pending > 0 && !isOnline) return <StaticNote kind="kept-checks-queued" mark={<span className="shrink-0 text-[var(--fg-2)]" aria-hidden="true"><WifiOff size={20} /></span>} message={t('common.queued', { count: pending })} />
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

const signOut = { busy: false, unsent: 0 }

function setSignOut(next: Partial<typeof signOut>) {
  Object.assign(signOut, next)
  notifyKeptChecks()
}

export const isSigningOut = () => signOut.busy

/**
 * The sign-out that the person asks for. It first sends the checks that wait in this browser, for at most 5 seconds, then signs out, or opens
 * the question when some are still only here. The kept checks are deleted only after the answer (#3160, as #3164 on the phone).
 * An ended session asks nothing and keeps them for the next sign-in to the same account.
 */
export async function requestSignOut() {
  if (signOut.busy) return
  setSignOut({ busy: true })
  try {
    const left = await sendBeforeSignOut(getHeldAccountId())
    if (left === 0) await useAuthStore.getState().logout()
    else setSignOut({ unsent: left })
  } finally {
    setSignOut({ busy: false })
  }
}

function signOutWithoutSending() {
  setSignOut({ unsent: 0 })
  forgetKeptChecks(getHeldAccountId())
  void useAuthStore.getState().logout()
}

const stayHere = () => setSignOut({ unsent: 0 })

// WHY: a sign-out must ask before it deletes the checks that are only in this browser; when the sheet cannot load with no connection, the browser asks, https://github.com/orbit-habits/orbit-tickets/issues/3164
function SignOutQuestion() {
  const t = useTranslations()
  const unsent = useSyncExternalStore(subscribeKeptChecks, () => signOut.unsent, () => 0)
  const { module: sheet, failed } = signOutSheet.useModule(unsent > 0)
  useEffect(() => {
    if (!failed || unsent === 0) return
    if (globalThis.confirm(`${t('profile.signOutUnsent.title')}\n\n${t('profile.signOutUnsent.message', { count: unsent })}`)) signOutWithoutSending()
    else stayHere()
  }, [failed, t, unsent])
  if (!sheet) return null
  return (
    <sheet.ConfirmSheet
      open={unsent > 0}
      destructive
      title={t('profile.signOutUnsent.title')}
      message={t('profile.signOutUnsent.message', { count: unsent })}
      cancelLabel={t('profile.signOutUnsent.stay')}
      confirmLabel={t('profile.signOutUnsent.confirm')}
      onCancel={stayHere}
      onConfirm={signOutWithoutSending}
    />
  )
}
