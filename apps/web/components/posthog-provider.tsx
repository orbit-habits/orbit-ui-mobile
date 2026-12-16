'use client'

import { useEffect, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { QueryClientProvider } from '@tanstack/react-query'
import { useConfig } from '@/hooks/use-config'
import { getQueryClient } from '@/lib/query-client'
import { applyPostHogGate, capturePwaInstalled, expectPreAccount } from '@/lib/posthog'
import { useHeldAccountId } from '@/stores/auth-store'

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

const PRE_ACCOUNT_PATHS = ['/onboarding', '/login', '/auth-callback']

function PreAccountGate() {
  const pathname = usePathname()
  const heldAccountId = useHeldAccountId()
  const onPreAccountPath = PRE_ACCOUNT_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))
  const announce = !pathname.startsWith('/auth-callback')

  useEffect(() => {
    if (!onPreAccountPath || heldAccountId !== null) return
    expectPreAccount()
    let cancelled = false
    void import('@/lib/pre-account-analytics').then((module) => {
      if (!cancelled) module.openPreAccount({ announce })
    })
    return () => { cancelled = true }
  }, [onPreAccountPath, heldAccountId, announce])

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
