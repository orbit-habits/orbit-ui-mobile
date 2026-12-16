'use client'

import { useEffect, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { QueryClientProvider } from '@tanstack/react-query'
import { useConfig } from '@/hooks/use-config'
import { usePreAccountCount } from '@/hooks/use-pre-account-count'
import { getQueryClient } from '@/lib/query-client'
import { applyPostHogGate, capturePwaInstalled } from '@/lib/posthog'

function PostHogGate() {
  const { config, isFetchedAfterMount, isFetching, refetch } = useConfig()
  const enabled = isFetchedAfterMount && !isFetching && config.features.analytics?.enabled === true

  useEffect(() => {
    window.addEventListener('appinstalled', capturePwaInstalled)
    return () => window.removeEventListener('appinstalled', capturePwaInstalled)
  }, [])

  useEffect(() => {
    void refetch()
  }, [refetch])

  useEffect(() => {
    void applyPostHogGate(enabled)
  }, [enabled])

  return null
}

const PRE_ACCOUNT_PATHS = ['/onboarding', '/login']

function PreAccountGate() {
  const pathname = usePathname()
  usePreAccountCount(PRE_ACCOUNT_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`)), true)
  return null
}

export function PostHogProvider({ children }: Readonly<{ children: ReactNode }>) {
  if (!process.env.NEXT_PUBLIC_POSTHOG_KEY) return children

  return (
    <QueryClientProvider client={getQueryClient()}>
      <PostHogGate />
      <PreAccountGate />
      {children}
    </QueryClientProvider>
  )
}
