import { captureException } from '@sentry/nextjs'
import { extractBackendStatus, isNetworkUnavailableError } from '@orbit/shared/utils'
import { focusManager, QueryCache, QueryClient } from '@tanstack/react-query'
import { configKeys, configureAccountQueryDefaults, shouldRetryQuery, queryRetryDelay } from '@orbit/shared/query'
import { getQueryGcTime } from './query-gc-time'

focusManager.setEventListener((handleFocus) => {
  if (typeof window === 'undefined') return
  const refreshFocus = () => handleFocus()
  window.addEventListener('focus', refreshFocus)
  window.addEventListener('visibilitychange', refreshFocus)
  return () => {
    window.removeEventListener('focus', refreshFocus)
    window.removeEventListener('visibilitychange', refreshFocus)
  }
})

export function createQueryClient(): QueryClient {
  const queryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (query.queryKey[0] === configKeys.all[0] && extractBackendStatus(error) !== 401 && !isNetworkUnavailableError(error)) captureException(error)
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 5 * 60 * 1000,
        gcTime: getQueryGcTime(24 * 60 * 60 * 1000),
        // WHY: The default mode pauses a query while the browser is offline, so a page with no saved data shows neither data nor an error. https://tanstack.com/query/v5/docs/framework/react/guides/network-mode
        networkMode: 'always',
        retry: (failureCount, error) => {
          if (typeof navigator !== 'undefined' && !navigator.onLine) return false
          return shouldRetryQuery(failureCount, error)
        },
        retryDelay: queryRetryDelay,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
      },
      mutations: {
        // WHY: The default mode holds a mutation while the browser is offline, so its button loads until the network is back. https://tanstack.com/query/v5/docs/framework/react/guides/network-mode
        networkMode: 'always',
        retry: false,
      },
    },
  })
  configureAccountQueryDefaults(queryClient)
  return queryClient
}

let browserQueryClient: QueryClient | undefined

export function getQueryClient(): QueryClient {
  if (!('document' in globalThis)) {
    return createQueryClient()
  }
  browserQueryClient ??= createQueryClient()
  return browserQueryClient
}
