'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { useQueryClient } from '@tanstack/react-query'
import { habitKeys } from '@orbit/shared/query'
import { WifiOff } from '@/components/ui/icons'
import { StaticNote } from '@/components/ui/static-note'
import { useOffline } from '@/hooks/use-offline'
import { showKeptChecks } from '@/hooks/use-habit-logging'
import type { useSignOut } from '@/hooks/use-sign-out'
import { onFirstInput } from '@/lib/first-input'
import { keptChecksSync, readKeptChecks, subscribeKeptChecks } from '@/lib/kept-checks'
import { flushKeptChecks } from '@/lib/kept-check-sender'
import { useHeldAccountId } from '@/stores/auth-store'

/** The part of the kept checks that sends them again and draws their progress, once it is loaded. */
export const useKeptChecksSync = () => keptChecksSync.useModule(false).module

// WHY: the part loads at the first input, or at once when a check already waits, so it is there before a check waits for the network, https://github.com/orbit-habits/orbit-tickets/issues/3160
function useLoadedSync(accountId: string | null) {
  const [touched, setTouched] = useState(false)
  useEffect(() => onFirstInput(() => setTouched(true)), [])
  const waits = useSyncExternalStore(subscribeKeptChecks, () => readKeptChecks(accountId).length > 0, () => false)
  return keptChecksSync.useModule(accountId !== null && (touched || waits)).module
}

/** Sends the checks that wait in this browser when the page opens and when the network returns, and draws them done meanwhile, on each page of the app. It renders nothing. */
export function KeptChecksSync() {
  const accountId = useHeldAccountId()
  const queryClient = useQueryClient()
  const sync = useLoadedSync(accountId)
  useEffect(() => {
    if (!accountId) return
    const flush = () => { void flushKeptChecks(accountId) }
    const stopDrawing = queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'success' || event.action.manual) return
      if ((event.query.queryKey as readonly unknown[])[0] === habitKeys.all[0]) showKeptChecks(queryClient, readKeptChecks(accountId))
    })
    showKeptChecks(queryClient, readKeptChecks(accountId))
    flush()
    globalThis.addEventListener('online', flush)
    return () => {
      stopDrawing()
      globalThis.removeEventListener('online', flush)
    }
  }, [accountId, queryClient])
  return sync && accountId ? <sync.SyncKeptChecks accountId={accountId} /> : null
}

/** The word of a check kept with no connection, with no load at all, because the connection is gone (#3160). */
export function QueuedNote({ count }: Readonly<{ count: number }>) {
  const t = useTranslations()
  return <StaticNote kind="kept-checks-queued" mark={<span className="shrink-0 text-[var(--fg-2)]" aria-hidden="true"><WifiOff size={20} /></span>} message={t('common.queued', { count })} />
}

/** The notice of the checks that wait. Before the sending part is there, only the word with no connection can be due. */
export function KeptChecksNotice() {
  const accountId = useHeldAccountId()
  const sync = useKeptChecksSync()
  const pending = useSyncExternalStore(subscribeKeptChecks, () => readKeptChecks(accountId).length, () => 0)
  const { isOnline } = useOffline()
  if (sync) return <sync.KeptChecksProgress accountId={accountId} />
  return pending > 0 && !isOnline ? <QueuedNote count={pending} /> : null
}

/** Asks before a sign-out deletes the checks that are only in this browser (#3160). The question comes with the part that sends them. */
export function SignOutQuestion({ signOut }: Readonly<{ signOut: ReturnType<typeof useSignOut> }>) {
  const sync = useKeptChecksSync()
  return sync ? <sync.SignOutQuestion signOut={signOut} /> : null
}
