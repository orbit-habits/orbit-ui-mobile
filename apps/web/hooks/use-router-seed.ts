'use client'

import { useEffect, useState } from 'react'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useHeldAccountId } from '@/stores/auth-store'
import { useIsClient } from './use-is-client'
import { useAccountGeneration } from './use-session-reset'

/** Returns a server seed only while the tab holds the account that rendered it. The router cache can replay a payload after an account change that the app shell did not see, because it was unmounted. An account change after the mount also drops the seed. */
export function useHeldAccountSeed<T>(seed: T, seedAccountId: string | null): T | null {
  const heldAccountId = useHeldAccountId()
  const accountGeneration = useAccountGeneration()
  const [seedAccountGeneration] = useState(accountGeneration)
  const seedOfHeldAccount = seedAccountId === null || heldAccountId === null || seedAccountId === heldAccountId
  return seedOfHeldAccount && accountGeneration === seedAccountGeneration ? seed : null
}

/** A client navigation can serve a router-cache seed older than a write made after the payload. Invalidate that seed once, when it fills an empty query, at the mount or later (a filter can return to the seeded list). Hydration of the document's own render stays fresh. Call it before the `useQuery` that takes the seed. */
export function useRevalidateRouterSeed(queryKey: QueryKey, seeded: boolean) {
  const queryClient = useQueryClient()
  const isClient = useIsClient()
  const [clientMount] = useState(isClient)
  const [stale, setStale] = useState<QueryKey | null>(null)
  if (stale === null && clientMount && seeded && queryClient.getQueryState(queryKey)?.data === undefined) setStale(queryKey)
  useEffect(() => { if (stale) void queryClient.invalidateQueries({ queryKey: stale, exact: true }) }, [queryClient, stale])
}
