'use client'

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { StaticNote } from '@/components/ui/static-note'
import { useOffline } from '@/hooks/use-offline'
import { onFirstInput } from '@/lib/first-input'
import { forgetKeptChecks, getLoadedKeptChecksUi, loadKeptChecksUi, readKeptChecks, subscribeKeptChecks } from '@/lib/kept-checks'
import { getHeldAccountId, useAuthStore, useHeldAccountId } from '@/stores/auth-store'

const useLoadedUi = () => useSyncExternalStore(subscribeKeptChecks, getLoadedKeptChecksUi, () => null)

/**
 * Sends the checks that wait in this browser and draws them done, on each page of the app, once the part that sends them is there.
 * That part loads at the first input, or at once when a check already waits, so it is there before a check waits for the network (#3160).
 */
export function KeptChecksSync() {
  'use no memo' // WHY: this runs on the first page of Today, whose script has a byte budget, and its memo caches would save no work, https://react.dev/reference/react-compiler/directives/use-no-memo
  const accountId = useHeldAccountId()
  const ui = useLoadedUi()
  const { isOnline } = useOffline()
  const [touched, setTouched] = useState(false)
  useEffect(() => onFirstInput(() => setTouched(true)), [])
  const waits = useSyncExternalStore(subscribeKeptChecks, () => readKeptChecks(accountId).length > 0, () => false)
  const wanted = accountId !== null && (touched || waits) && isOnline
  useEffect(() => {
    if (wanted) loadKeptChecksUi().catch(() => {
      // WHY: a load that fails with the connection runs again when this effect runs again, at the return of the connection, https://github.com/orbit-habits/orbit-tickets/issues/3160
    })
  }, [wanted])
  return ui && accountId ? <ui.SyncKeptChecks accountId={accountId} /> : null
}

/** The notice of the checks that wait. Before the sending part is there, only the word with no connection can be due, and it needs no load. */
export function KeptChecksNotice() {
  'use no memo' // WHY: this runs on the first page of Today, whose script has a byte budget, and its memo caches would save no work, https://react.dev/reference/react-compiler/directives/use-no-memo
  const t = useTranslations()
  const accountId = useHeldAccountId()
  const ui = useLoadedUi()
  const pending = useSyncExternalStore(subscribeKeptChecks, () => readKeptChecks(accountId).length, () => 0)
  const { isOnline } = useOffline()
  if (ui) return <ui.KeptChecksProgress accountId={accountId} />
  return pending > 0 && !isOnline ? <StaticNote kind="kept-checks-queued" message={t('common.queued', { count: pending })} /> : null
}

/**
 * The press on Sign out. With nothing waiting it signs out at once. Otherwise the part of the kept checks first sends what waits, then signs out or asks (#3160, as #3164 on the phone).
 * When that part cannot load, as with no connection before any press, the browser asks the same question when a check waits.
 */
export function useSignOutRequest() {
  'use no memo' // WHY: this runs on the first page of Today, whose script has a byte budget, and its memo caches would save no work, https://react.dev/reference/react-compiler/directives/use-no-memo
  const t = useTranslations()
  return useCallback(() => {
    if (readKeptChecks(getHeldAccountId()).length === 0) {
      void useAuthStore.getState().logout()
      return
    }
    void loadKeptChecksUi().then((ui) => ui.requestSignOut(), () => {
      const accountId = getHeldAccountId()
      const count = readKeptChecks(accountId).length
      if (count > 0 && !globalThis.confirm(`${t('profile.signOutUnsent.title')}\n\n${t('profile.signOutUnsent.message', { count })}`)) return
      forgetKeptChecks(accountId)
      void useAuthStore.getState().logout()
    })
  }, [t])
}
