'use client'

import { fetchWithThrottle } from '@/lib/throttle-fetch'
import { useQuery } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { ApiClientError } from '@orbit/shared/utils'
import { pickQueryFields, subscriptionKeys } from '@orbit/shared/query'
import type { SubscriptionStatus } from '@orbit/shared/types/profile'

async function fetchSubscriptionStatus(): Promise<SubscriptionStatus> {
  const response = await fetchWithThrottle(API.subscription.status)
  if (!response.ok) throw new ApiClientError(response.status, `Failed with status ${response.status}`)
  return response.json() as Promise<SubscriptionStatus>
}

export function useSubscriptionStatus() {
  const query = useQuery({
    queryKey: subscriptionKeys.status(),
    queryFn: fetchSubscriptionStatus,
    staleTime: 5 * 60 * 1000,
  })

  return pickQueryFields(query, ['isError', 'isLoading', 'refetch'], { status: query.data ?? null })
}
