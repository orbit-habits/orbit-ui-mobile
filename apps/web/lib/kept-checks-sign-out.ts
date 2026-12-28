'use client'

import { getSendingSince, readKeptChecks, subscribeKeptChecks } from '@/lib/kept-checks'
import { flushKeptChecks } from '@/lib/kept-check-sender'

export const SIGN_OUT_SEND_WAIT_MS = 5_000

/**
 * Sends the checks that wait in this browser before a sign-out deletes them, and gives the number that is still only here.
 * With no connection it gives the number at once. With one it waits until none is left, no attempt of this page waits for its answer, or `waitMs` ends.
 * The same rule as the phone (apps/mobile/lib/offline-sign-out.ts, #3164).
 */
export async function sendBeforeSignOut(accountId: string | null, waitMs = SIGN_OUT_SEND_WAIT_MS): Promise<number> {
  if (!accountId) return 0
  const count = () => readKeptChecks(accountId).length
  if (count() === 0 || navigator.onLine === false) return count()
  return await new Promise<number>((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      stopWatching()
      resolve(count())
    }
    let flushed = false
    const check = () => { if (count() === 0 || (flushed && getSendingSince() === null)) finish() }
    const timer = setTimeout(finish, waitMs)
    const stopWatching = subscribeKeptChecks(check)
    void flushKeptChecks(accountId).finally(() => {
      flushed = true
      check()
    })
  })
}
