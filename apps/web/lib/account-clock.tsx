'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useAccountGeneration } from '@/hooks/use-session-reset'
import { TIME_ZONE_COOKIE, writeClientCookie } from '@/lib/client-cookie'

interface AccountClockSeed {
  now: number
  timeZone: string | null
}

const AccountClockContext = createContext<AccountClockSeed | null>(null)

export function AccountClock({ now, timeZone, children }: Readonly<AccountClockSeed & { children: ReactNode }>) {
  const accountGeneration = useAccountGeneration()
  const [seedAccountGeneration] = useState(accountGeneration)
  useEffect(() => { if (timeZone) writeClientCookie(TIME_ZONE_COOKIE, timeZone) }, [timeZone])
  return <AccountClockContext.Provider value={accountGeneration === seedAccountGeneration ? { now, timeZone } : null}>
    {children}
  </AccountClockContext.Provider>
}

export function useAccountClockSeed() {
  return useContext(AccountClockContext)
}
