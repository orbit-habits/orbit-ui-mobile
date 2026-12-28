'use client'

import { useCallback, useRef, useState } from 'react'
import { forgetKeptChecks } from '@/lib/kept-checks'
import { sendBeforeSignOut } from '@/lib/kept-checks-sign-out'
import { getHeldAccountId, useAuthStore } from '@/stores/auth-store'

/**
 * The sign-out that the person asks for. It first sends the checks that wait in this browser, and is `busy` meanwhile.
 * `unsent` counts the checks that a sign-out would still lose, and the question is open while it is above 0. With nothing
 * waiting, one press signs out. The kept checks are deleted only after the person answers (#3160, as #3164 on the phone).
 * An ended session asks nothing and keeps them for the next sign-in to the same account.
 */
export function useSignOut() {
  const logout = useAuthStore((state) => state.logout)
  const [busy, setBusy] = useState(false)
  const [unsent, setUnsent] = useState(0)
  const running = useRef(false)

  const request = useCallback(async () => {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      const left = await sendBeforeSignOut(getHeldAccountId())
      if (left > 0) setUnsent(left)
      else await logout()
    } finally {
      running.current = false
      setBusy(false)
    }
  }, [logout])

  const confirm = useCallback(() => {
    setUnsent(0)
    forgetKeptChecks(getHeldAccountId())
    void logout()
  }, [logout])

  const stay = useCallback(() => setUnsent(0), [])

  return { busy, unsent, request, confirm, stay }
}
