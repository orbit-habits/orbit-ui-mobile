import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { gamificationKeys, profileKeys } from '@orbit/shared/query'
import type { Profile } from '@orbit/shared/types/profile'

import { useTimezoneAutoSync } from '@/hooks/use-timezone-auto-sync'
import { advanceAccountGeneration } from '@/lib/session-epoch'

const TestRenderer = require('react-test-renderer')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()

function timezonePuts(): number {
  return fetchMock.mock.calls.filter(
    ([url, init]) => init?.method === 'PUT' && new URL(url).pathname === '/api/profile/timezone',
  ).length
}

describe('mobile useTimezoneAutoSync account scope', () => {
  let detected: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    const original = Intl.DateTimeFormat.prototype.resolvedOptions
    detected = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(
      function (this: Intl.DateTimeFormat) {
        return { ...original.call(this), timeZone: 'America/Sao_Paulo' }
      },
    )
  })

  afterEach(() => {
    detected.mockRestore()
    vi.unstubAllGlobals()
  })

  async function startSyncWithOpenRequest(accountTwo: Profile) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: null }))
    queryClient.setQueryData(gamificationKeys.profile(), { level: 1 })
    let release!: (response: Response) => void
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { release = resolve }))

    function Harness() {
      useTimezoneAutoSync(queryClient.getQueryData<Profile>(profileKeys.detail()))
      return null
    }
    let tree!: { unmount: () => void }
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(
        <QueryClientProvider client={queryClient}><Harness /></QueryClientProvider>,
      )
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(timezonePuts()).toBe(1))

    advanceAccountGeneration()
    queryClient.setQueryData(profileKeys.detail(), accountTwo)

    await TestRenderer.act(async () => {
      release(new Response(null, { status: 204 }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    return { queryClient, unmount: () => tree.unmount() }
  }

  it('keeps the profile of the next account when the timezone answer of the old account arrives late', async () => {
    const { queryClient, unmount } = await startSyncWithOpenRequest(
      createMockProfile({ timeZone: null }),
    )

    expect(queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone).toBeNull()
    expect(queryClient.getQueryState(gamificationKeys.profile())?.isInvalidated).toBe(false)
    unmount()
  })

  it('still writes the timezone when the account does not change', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: null }))
    fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })))

    function Harness() {
      useTimezoneAutoSync(queryClient.getQueryData<Profile>(profileKeys.detail()))
      return null
    }
    let tree!: { unmount: () => void }
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(
        <QueryClientProvider client={queryClient}><Harness /></QueryClientProvider>,
      )
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    await vi.waitFor(() =>
      expect(queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone).toBe('America/Sao_Paulo'),
    )
    tree.unmount()
  })
})
