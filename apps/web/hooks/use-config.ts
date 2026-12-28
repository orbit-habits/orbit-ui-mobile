'use client'

import { useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { configKeys, pickQueryFields } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import { DEFAULT_CONFIG } from '@orbit/shared/types/config'
import { configCache } from '@/lib/config-cache'
import { getQueryGcTime } from '@/lib/query-gc-time'
import { fetchWithThrottle } from '@/lib/throttle-fetch'
import { createApiClientError } from '@orbit/shared/utils'

async function fetchConfig(signal: AbortSignal): Promise<unknown> {
  const response = await fetchWithThrottle(API.config.get, { signal })
  if (!response.ok) throw createApiClientError(response.status, null, `Config request failed: ${response.status}`)
  return response.json()
}

/** The config of the API for the held account. With `fetches: false` it only reads the config that the device holds, and asks the API for none. */
export function useConfig({ fetches = true }: Readonly<{ fetches?: boolean }> = {}) {
  'use no memo' // WHY: React Compiler would drop the bare `query.data` read below, so a refetch would render every consumer. https://react.dev/reference/react-compiler/directives/use-no-memo
  const scope = useSyncExternalStore(configCache.subscribe, configCache.getSnapshot, configCache.getServerSnapshot)
  const query = useQuery({
    queryKey: configKeys.detail(scope.accountId, scope.generation),
    queryFn: ({ signal }) => configCache.fetch(scope, () => fetchConfig(signal), signal),
    networkMode: 'offlineFirst',
    enabled: fetches && scope.accountId !== null,
    staleTime: 30 * 60 * 1000,
    refetchInterval: 30 * 60 * 1000,
    gcTime: getQueryGcTime(24 * 60 * 60 * 1000),
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
  })

  // WHY: TanStack Query notifies on each result change while a consumer tracks no field, and `config` comes from the config cache: https://tanstack.com/query/v5/docs/framework/react/guides/render-optimizations
  void query.data

  return pickQueryFields(query, ['isFetchedAfterMount', 'isFetching', 'refetch'], {
    config: scope.config ?? DEFAULT_CONFIG,
    resolvedConfig: scope.config,
    lastKnownFlags: scope.flags,
  })
}
