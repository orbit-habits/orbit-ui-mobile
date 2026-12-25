'use client'

import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { pickQueryFields, referralKeys, QUERY_STALE_TIMES } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import { referralDashboardPresentationSchema } from '@orbit/shared/types/referral'
import { buildReferralUrl } from '@orbit/shared/utils'
import { fetchJson } from '@/lib/api-fetch'
import { getPublicOrigin } from '@/lib/public-origin'

export function useReferral() {
  const query = useQuery({
    queryKey: referralKeys.all,
    queryFn: () => fetchJson(API.referral.dashboard, referralDashboardPresentationSchema),
    staleTime: QUERY_STALE_TIMES.subscriptionPlans,
  })

  const code = query.data?.code ?? null
  const stats = query.data?.stats ?? null

  // react-doctor-disable-next-line exhaustive-deps -- code aliases query.data.code and is already in deps; react-doctor does not resolve the alias; https://github.com/thomasluizon/orbit-ui-mobile/issues/243
  const referralUrl = useMemo(() => buildReferralUrl(code, getPublicOrigin()), [code])

  return pickQueryFields(query, ['isError', 'isFetching', 'isLoading', 'refetch'], {
    code,
    stats,
    referralUrl,
  })
}
