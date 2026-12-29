import { getQueryClient } from '@/lib/query-client'

/**
 * Try again on a crashed page. The crash unmounted the parts that read the cache, so their queries are no longer active,
 * and a retry that draws them again from the same cached answer throws again. Every cached query reads again first, then the
 * boundary fetches and draws its children again. https://github.com/orbit-habits/orbit-tickets/issues/3236
 */
export async function retryAfterCrash(retry: () => void): Promise<void> {
  await getQueryClient().refetchQueries()
  retry()
}
