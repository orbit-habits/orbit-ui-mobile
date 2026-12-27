'use client'

import { createContext, useState, type ReactNode } from 'react'
import type { QueryClient, QueryKey } from '@tanstack/react-query'
import type { Profile } from '@orbit/shared/types/profile'
import { useAccountGeneration } from '@/hooks/use-session-reset'
import { useHeldAccountId } from '@/stores/auth-store'

export interface PreloadedProfile {
  profile: Profile
  updatedAt: number
}

export interface PreloadedQuery {
  queryKey: QueryKey
  data: unknown
  updatedAt: number
}

export interface PreloadedAccount {
  accountId: string | null
  profile: PreloadedProfile | null
  queries: PreloadedQuery[]
}

function isNewer(queryClient: QueryClient, { queryKey, updatedAt }: PreloadedQuery): boolean {
  return (queryClient.getQueryState(queryKey)?.dataUpdatedAt ?? 0) < updatedAt
}

/**
 * Writes the server reads of the page to the cache before the first reader. A query with no cache entry is written during render,
 * and newer data for a query that already exists after render, as HydrationBoundary does, without its hydrate code in the bundle:
 * https://tanstack.com/query/v5/docs/framework/react/reference/hydration#hydrationboundary
 */
export function seedNewPreloadedQueries(queryClient: QueryClient, queries: readonly PreloadedQuery[]): void {
  for (const query of queries) {
    if (queryClient.getQueryState(query.queryKey) === undefined) {
      queryClient.setQueryData(query.queryKey, query.data, { updatedAt: query.updatedAt })
    }
  }
}

export function seedNewerPreloadedQueries(queryClient: QueryClient, queries: readonly PreloadedQuery[]): void {
  for (const query of queries) {
    if (isNewer(queryClient, query)) queryClient.setQueryData(query.queryKey, query.data, { updatedAt: query.updatedAt })
  }
}

export const PreloadedProfileContext = createContext<Profile | undefined>(undefined)
export const PreloadedAccountContext = createContext<PreloadedAccount | undefined>(undefined)

export function AccountPreload({
  initialAccount,
  children,
}: Readonly<{
  initialAccount: PreloadedAccount | null
  children?: ReactNode
}>) {
  const heldAccountId = useHeldAccountId()
  const accountGeneration = useAccountGeneration()
  const [preloadAccountGeneration] = useState(accountGeneration)
  const matchesHeldAccount =
    initialAccount !== null
    && accountGeneration === preloadAccountGeneration
    && (initialAccount.accountId === null || heldAccountId === null || initialAccount.accountId === heldAccountId)
  const activeAccount = matchesHeldAccount ? initialAccount : undefined

  return (
    <PreloadedAccountContext.Provider value={activeAccount}>
      <PreloadedProfileContext.Provider value={activeAccount?.profile?.profile}>
        {children}
      </PreloadedProfileContext.Provider>
    </PreloadedAccountContext.Provider>
  )
}
