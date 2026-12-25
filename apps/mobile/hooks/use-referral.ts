import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { pickQueryFields, referralKeys, QUERY_STALE_TIMES } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import { referralDashboardPresentationSchema } from '@orbit/shared/types/referral'
import { buildReferralUrl } from '@orbit/shared/utils'
import { apiClient } from '@/lib/api-client'
import { APP_LINK_ORIGIN } from '@/lib/app-link-origin'

export function useReferral() {
  const query = useQuery({
    queryKey: referralKeys.all,
    queryFn: () => apiClient(API.referral.dashboard, {}, referralDashboardPresentationSchema),
    staleTime: QUERY_STALE_TIMES.subscriptionPlans,
  })

  const code = query.data?.code ?? null
  const stats = query.data?.stats ?? null

  const referralUrl = useMemo(
    () => buildReferralUrl(query.data?.code ?? null, APP_LINK_ORIGIN),
    [query.data?.code],
  )

  return pickQueryFields(query, ['isError', 'isFetching', 'isLoading', 'refetch'], {
    code,
    stats,
    referralUrl,
  })
}
