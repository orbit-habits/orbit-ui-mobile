'use client'

import { fetchWithThrottle } from '@/lib/throttle-fetch'
import { useQuery } from '@tanstack/react-query'
import { pickQueryFields, subscriptionKeys } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import type { BillingDetails } from '@orbit/shared/types/subscription'
import { ApiClientError, isMissingBillingStatus } from '@orbit/shared/utils'

async function fetchBillingDetails(): Promise<BillingDetails | null> {
  const res = await fetchWithThrottle(API.subscription.billing)
  if (isMissingBillingStatus(res.status)) {
    return null
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string; message?: string } | null
    throw new ApiClientError(res.status, body?.error ?? body?.message ?? `Failed with status ${res.status}`)
  }
  return res.json() as Promise<BillingDetails>
}

export function useBilling(enabled = false) {
  const query = useQuery({
    queryKey: subscriptionKeys.billing(),
    queryFn: fetchBillingDetails,
    enabled,
    staleTime: 5 * 60 * 1000,
  })

  return pickQueryFields(query, ['isError', 'isLoading', 'refetch'], {
    billing: query.data ?? null,
  })
}
