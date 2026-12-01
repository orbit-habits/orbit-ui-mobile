'use client'

import { useEffect, useState } from 'react'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useIsClient } from './use-is-client'

/** A client navigation can serve a router-cache seed older than a write made after the prefetch. Invalidate that seed once after mount. Hydration of the document's own render stays fresh. Call it before the `useQuery` that takes the seed. */
export function useRevalidateRouterSeed(queryKey: QueryKey, seeded: boolean) {
  const queryClient = useQueryClient()
  const isClient = useIsClient()
  const [stale] = useState(() => (seeded && isClient && queryClient.getQueryState(queryKey)?.data === undefined ? queryKey : null))
  useEffect(() => { if (stale) void queryClient.invalidateQueries({ queryKey: stale, exact: true }) }, [queryClient, stale])
}
