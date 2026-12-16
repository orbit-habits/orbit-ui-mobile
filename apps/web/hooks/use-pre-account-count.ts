'use client'

import { useEffect } from 'react'
import { expectPreAccount } from '@/lib/posthog'
import { useHeldAccountId } from '@/stores/auth-store'

/** Opens the count before the account while `active` is true and the tab holds no account. The return from a provider opens its own count, because only that page knows if the return is a sign-in. */
export function usePreAccountCount(active: boolean, announce: boolean): void {
  const open = useHeldAccountId() === null && active && Boolean(process.env.NEXT_PUBLIC_POSTHOG_KEY)

  useEffect(() => {
    if (!open) return
    expectPreAccount()
    let cancelled = false
    void import('@/lib/pre-account-analytics').then((module) => {
      if (!cancelled) module.openPreAccount({ announce })
    })
    return () => { cancelled = true }
  }, [open, announce])
}
