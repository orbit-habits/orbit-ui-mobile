'use client'

import { useQuery } from '@tanstack/react-query'
import { dailySummaryQueryOptions, type DailySummaryOptions } from '@orbit/shared/query'
import { dailySummaryResponseSchema, type DailySummaryResponse } from '@orbit/shared/types/daily-summary'
import { fetchJson } from '@/lib/api-fetch'

export function useSummary(options: DailySummaryOptions) {
  'use no memo' // WHY: React Compiler would cache the query key, so its time of day bucket would not advance. https://react.dev/reference/react-compiler/directives/use-no-memo
  const query = useQuery(dailySummaryQueryOptions(options, (url) =>
    fetchJson<DailySummaryResponse>(url, dailySummaryResponseSchema, { handlesError: true }),
  ))
  return {
    summary: query.data?.summary ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  }
}
