import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import type { Profile } from '@orbit/shared/types/profile'

import { ThemeProvider } from '../../lib/theme-provider'
import { useAppTheme } from '../../lib/use-app-theme'
import { setRuntimeTheme } from '@/lib/theme'
import { advanceAccountGeneration } from '@/lib/session-epoch'

const TestRenderer = require('react-test-renderer')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('@/lib/use-app-theme', async () => await import('../../lib/use-app-theme'))
vi.mock('@/lib/theme-provider', async () => await import('../../lib/theme-provider'))

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()

function themePuts(): number {
  return fetchMock.mock.calls.filter(
    ([url, init]) => init?.method === 'PUT' && new URL(url).pathname === '/api/profile/theme-preference',
  ).length
}

describe('mobile theme preference account scope', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('requestAnimationFrame', () => 1)
    vi.stubGlobal('cancelAnimationFrame', () => undefined)
    setRuntimeTheme({ scheme: 'orange', themeMode: 'dark' })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('does not roll the next account back to the theme of the old account after a late error', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    queryClient.setQueryData(profileKeys.detail(), createMockProfile({ themePreference: 'dark' }))
    let release!: (response: Response) => void
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => { release = resolve }))
    const theme: { current: ReturnType<typeof useAppTheme> | null } = { current: null }
    function Chooser() {
      theme.current = useAppTheme()
      return null
    }
    let tree!: { unmount: () => void }
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(
        <QueryClientProvider client={queryClient}>
          <ThemeProvider captureTheme={null}><Chooser /></ThemeProvider>
        </QueryClientProvider>,
      )
      await Promise.resolve()
    })

    await TestRenderer.act(async () => {
      theme.current?.applyTheme('light')
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(themePuts()).toBe(1))
    advanceAccountGeneration()
    await TestRenderer.act(async () => {
      queryClient.setQueryData(profileKeys.detail(), createMockProfile({ themePreference: 'light' }))
      release(Response.json({ error: 'Bad request' }, { status: 400 }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    expect(queryClient.getQueryData<Profile>(profileKeys.detail())?.themePreference).toBe('light')
    expect(theme.current?.currentTheme).toBe('light')
    tree.unmount()
  })
})
