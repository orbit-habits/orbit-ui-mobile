'use client'

import { useProfile } from '@/hooks/use-profile'
import { useAccountClockSeed } from '@/lib/account-clock'

/**
 * The account time zone from the first frame: the client profile, and before it arrives the zone the server read.
 * Undefined means unknown, also after a failed server read. A null zone of a loaded profile means UTC.
 */
export function useAccountTimeZone(): string | null | undefined {
  const { profile } = useProfile()
  const seed = useAccountClockSeed()
  return profile ? profile.timeZone : seed?.timeZone ?? undefined
}
