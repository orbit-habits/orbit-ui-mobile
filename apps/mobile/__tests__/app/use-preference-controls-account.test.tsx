import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import type { Profile } from '@orbit/shared/types/profile'

import { usePreferenceControls } from '@/app/use-preference-controls'
import { advanceAccountGeneration } from '@/lib/session-epoch'

const TestRenderer = require('react-test-renderer')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const i18n = vi.hoisted(() => ({
  language: 'en',
  changeLanguage(next: string) {
    i18n.language = next
    return Promise.resolve()
  },
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n }),
}))

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()

function languagePuts(): number {
  return fetchMock.mock.calls.filter(
    ([url, init]) => init?.method === 'PUT' && new URL(url).pathname === '/api/profile/language',
  ).length
}

async function changeLanguageAcrossAccounts(answer: Response, accountTwo: Profile) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClient.setQueryData(profileKeys.detail(), createMockProfile({ language: 'en' }))
  let release!: (response: Response) => void
  fetchMock.mockImplementation(() => new Promise<Response>((resolve) => { release = resolve }))
  const hook: { current: ReturnType<typeof usePreferenceControls> | null } = { current: null }
  function Harness() {
    hook.current = usePreferenceControls()
    return null
  }
  let tree!: { unmount: () => void }
  await TestRenderer.act(async () => {
    tree = TestRenderer.create(<QueryClientProvider client={queryClient}><Harness /></QueryClientProvider>)
    await Promise.resolve()
  })

  let change!: Promise<void>
  await TestRenderer.act(async () => {
    change = hook.current!.handleLanguageChange('pt-BR')
    await Promise.resolve()
  })
  await vi.waitFor(() => expect(languagePuts()).toBe(1))

  advanceAccountGeneration()
  queryClient.setQueryData(profileKeys.detail(), accountTwo)
  await TestRenderer.act(async () => {
    release(answer)
    await change
  })
  tree.unmount()
  return queryClient
}

describe('mobile language preference account scope', () => {
  beforeEach(() => {
    i18n.language = 'en'
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('keeps the language of the next account when the answer of the old account arrives late', async () => {
    const queryClient = await changeLanguageAcrossAccounts(
      new Response(null, { status: 204 }),
      createMockProfile({ language: 'en' }),
    )

    expect(queryClient.getQueryData<Profile>(profileKeys.detail())?.language).toBe('en')
  })

  it('does not roll the next account back to the language of the old account after a late error', async () => {
    const queryClient = await changeLanguageAcrossAccounts(
      Response.json({ error: 'Bad request' }, { status: 400 }),
      createMockProfile({ language: 'pt-BR' }),
    )

    expect(i18n.language).toBe('pt-BR')
    expect(queryClient.getQueryData<Profile>(profileKeys.detail())?.language).toBe('pt-BR')
  })
})
