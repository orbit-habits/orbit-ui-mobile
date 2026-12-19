import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import type { Profile } from '@orbit/shared/types/profile'

import { useLiveOnboardingActions, type OnboardingActions } from '@/components/onboarding/onboarding-actions-context'
import { advanceAccountGeneration } from '@/lib/session-epoch'

const TestRenderer = require('react-test-renderer')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('expo-router', () => ({ useRouter: () => ({ replace: () => undefined }) }))
vi.mock('expo-crypto', () => ({ randomUUID: () => '11111111-1111-4111-8111-111111111111' }))

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()

function weekStartPuts(): number {
  return fetchMock.mock.calls.filter(
    ([url, init]) => init?.method === 'PUT' && new URL(url).pathname === '/api/profile/week-start-day',
  ).length
}

async function renderActions(queryClient: QueryClient) {
  const actions: { current: OnboardingActions | null } = { current: null }
  function Harness() {
    actions.current = useLiveOnboardingActions()
    return null
  }
  let tree!: { unmount: () => void }
  await TestRenderer.act(async () => {
    tree = TestRenderer.create(<QueryClientProvider client={queryClient}><Harness /></QueryClientProvider>)
    await Promise.resolve()
  })
  return { actions: actions.current!, unmount: () => tree.unmount() }
}

describe('mobile onboarding week start account scope', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('keeps the week start of the next account when the answer of the old account arrives late', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    queryClient.setQueryData(profileKeys.detail(), createMockProfile({ weekStartDay: 0 }))
    let release!: (response: Response) => void
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => { release = resolve }))
    const { actions, unmount } = await renderActions(queryClient)

    const saving = actions.setWeekStartDay(1)
    await vi.waitFor(() => expect(weekStartPuts()).toBe(1))
    advanceAccountGeneration()
    queryClient.setQueryData(profileKeys.detail(), createMockProfile({ weekStartDay: 0 }))
    await TestRenderer.act(async () => {
      release(new Response(null, { status: 204 }))
      await saving
    })

    expect(queryClient.getQueryData<Profile>(profileKeys.detail())?.weekStartDay).toBe(0)
    unmount()
  })

  it('still writes the week start when the account does not change', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    queryClient.setQueryData(profileKeys.detail(), createMockProfile({ weekStartDay: 0 }))
    fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })))
    const { actions, unmount } = await renderActions(queryClient)

    await TestRenderer.act(async () => {
      await actions.setWeekStartDay(1)
    })

    expect(queryClient.getQueryData<Profile>(profileKeys.detail())?.weekStartDay).toBe(1)
    unmount()
  })
})
