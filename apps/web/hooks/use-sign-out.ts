'use client'

import { useCallback, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { forgetKeptChecks, keptChecksSync, readKeptChecks } from '@/lib/kept-checks'
import { getHeldAccountId, useAuthStore } from '@/stores/auth-store'

/**
 * The sign-out that the person asks for. It first sends the checks that wait in this browser, and is `busy` meanwhile.
 * `unsent` counts the checks that a sign-out would still lose, and the question is open while it is above 0. With nothing
 * waiting, one press signs out. The kept checks are deleted only after the person answers (#3160, as #3164 on the phone).
 * An ended session asks nothing and keeps them for the next sign-in to the same account.
 */
export function useSignOut() {
  const t = useTranslations()
  const logout = useAuthStore((state) => state.logout)
  const [busy, setBusy] = useState(false)
  const [unsent, setUnsent] = useState(0)
  const running = useRef(false)

  const confirm = useCallback(() => {
    setUnsent(0)
    forgetKeptChecks(getHeldAccountId())
    void logout()
  }, [logout])

  // WHY: the question could not load because the connection was gone, and it must still be asked before the checks are deleted, so the browser asks it, https://github.com/orbit-habits/orbit-tickets/issues/3160
  const askInBrowser = useCallback((count: number) => {
    if (globalThis.confirm(`${t('profile.signOutUnsent.title')}\n\n${t('profile.signOutUnsent.message', { count })}`)) confirm()
    else setUnsent(0)
  }, [confirm, t])

  const request = useCallback(async () => {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      const accountId = getHeldAccountId()
      const sync = accountId && readKeptChecks(accountId).length > 0 ? await keptChecksSync.load().catch(() => null) : null
      const left = sync && accountId ? await sync.sendBeforeSignOut(accountId) : readKeptChecks(accountId).length
      if (left === 0) await logout()
      else if (sync) setUnsent(left)
      else askInBrowser(left)
    } finally {
      running.current = false
      setBusy(false)
    }
  }, [askInBrowser, logout])

  const stay = useCallback(() => setUnsent(0), [])

  return { busy, unsent, request, confirm, stay, askInBrowser }
}
