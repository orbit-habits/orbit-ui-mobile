'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import { habitKeys, QUERY_STALE_TIMES } from '@orbit/shared/query'
import { retrospectiveResponseSchema } from '@orbit/shared/types/gamification'
import { type RetrospectivePeriod, buildRetrospectiveRequestUrl } from '@orbit/shared/utils/retrospective'
import { holdNoHabitsWhileRefetching, nextHeldNoHabitsError } from '@orbit/shared/utils'
import { fetchJson } from '@/lib/api-fetch'

export function useProgressRetrospective(period: RetrospectivePeriod = 'month', enabled = true) {
  const locale = useLocale()
  const [held, setHeld] = useState<unknown>(null)
  const query = useQuery({
    queryKey: habitKeys.retrospective(period),
    queryFn: () =>
      fetchJson(
        buildRetrospectiveRequestUrl(period, locale),
        retrospectiveResponseSchema,
        { handlesPayGate: true, handlesError: true },
      ),
    enabled,
    staleTime: QUERY_STALE_TIMES.gamification,
  })
  const nextHeld = nextHeldNoHabitsError(query, held)
  if (nextHeld !== held) setHeld(nextHeld)
  const { data, error, isError, isLoading } = holdNoHabitsWhileRefetching(query, nextHeld)
  return { data, error, isError, isLoading, refetch: query.refetch }
}
