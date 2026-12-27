'use client'

import { QueryClientProvider } from '@tanstack/react-query'
import { useContext, useEffect, useState } from 'react'
import { attachAllDoneReconciliation } from '@orbit/shared/query'
import { useUIStore } from '@/stores/ui-store'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { ServiceWorkerBridge } from '@/components/service-worker-bridge'
import { PreloadedAccountContext, seedNewerPreloadedQueries, seedNewPreloadedQueries } from './account-preload'
import { clearDesignCookie } from './design-cookie'
import { getQueryClient } from './query-client'
import type { ReactNode } from 'react'
import { ShellScrollerProvider } from '@/components/shell/shell-scroller-context'
import { DesktopReleaseBoundary } from '@/components/desktop-release-boundary'

export function Providers({ children }: Readonly<{ children: ReactNode }>) {
  const queryClient = getQueryClient()
  const preloadedQueries = useContext(PreloadedAccountContext)?.queries
  useState(() => { if (preloadedQueries) seedNewPreloadedQueries(queryClient, preloadedQueries) })
  useEffect(() => { if (preloadedQueries) seedNewerPreloadedQueries(queryClient, preloadedQueries) }, [preloadedQueries, queryClient])

  useEffect(() => {
    clearDesignCookie()
    void useOnboardingDraftStore.persist.rehydrate()
  }, [])

  useEffect(() => attachAllDoneReconciliation(queryClient, useUIStore.getState), [queryClient])

  return (
    <QueryClientProvider client={queryClient}>
      <DesktopReleaseBoundary monitor>
        <ShellScrollerProvider>{children}</ShellScrollerProvider>
        <ServiceWorkerBridge />
      </DesktopReleaseBoundary>
    </QueryClientProvider>
  )
}
