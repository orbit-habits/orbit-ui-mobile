import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import { MARKETING_CONSENT_MILESTONE_KEY } from '@orbit/shared/stores'
import { SETTLE_DELAY_MS } from '@orbit/shared/utils'
import { MarketingConsentPrompt } from '@/components/marketing-consent/marketing-consent-prompt'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { useAuthStore } from '@/stores/auth-store'
import { useReferralPromptStore } from '@/stores/referral-prompt-store'
import { holdAccount } from '@/__tests__/support/account-change'

vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))

vi.mock('next/headers', () => {
  const claims = { 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier': 'user-1', exp: 4102444800 }
  const token = `header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`
  return {
    cookies: async () => ({ get: (name: string) => (name === 'auth_token' ? { value: token } : undefined) }),
    headers: async () => new Headers(),
  }
})

let client: QueryClient
let writes: unknown[]

const cachedConsent = () => client.getQueryData<{ marketingEmailConsent: boolean | null }>(profileKeys.detail())?.marketingEmailConsent

async function wait(milliseconds: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds)
  })
  await waitForLazyContent()
}

async function openPrompt() {
  render(
    <QueryClientProvider client={client}>
      <MarketingConsentPrompt />
    </QueryClientProvider>,
  )
  await act(async () => useReferralPromptStore.getState().armConsentPrompt(MARKETING_CONSENT_MILESTONE_KEY))
  await wait(SETTLE_DELAY_MS)
  expect(screen.getByRole('dialog', { name: 'marketingConsent.prompt.title' })).toBeInTheDocument()
  expect(cachedConsent()).toBeNull()
}

async function press(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }))
  })
  await wait(1000)
}

beforeEach(() => {
  vi.useFakeTimers()
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  writes = []
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    if (init?.method && init.method !== 'GET') {
      writes.push([init.method, new URL(input).pathname, JSON.parse(init.body as string)])
      return new Response(null, { status: 204 })
    }
    return Response.json(createMockProfile({ marketingEmailConsent: null, themePreference: 'dark' }))
  })
  holdAccount('user-1')
  useReferralPromptStore.setState({ promptedMilestoneKeys: [], lastPromptedAtIso: null, armedPrompt: null })
})

afterEach(() => {
  cleanup()
  client.clear()
  useAuthStore.setState(useAuthStore.getInitialState())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('MarketingConsentPrompt close control', () => {
  it('names the sheet by its title, and takes it away with no answer', async () => {
    await openPrompt()

    await press('common.close')

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(writes).toEqual([])
    expect(cachedConsent()).toBeNull()
  })

  it('sends the answer that Decline gives over the same boundary', async () => {
    await openPrompt()

    await press('marketingConsent.prompt.decline')

    expect(writes).toEqual([['PUT', API.profile.marketingConsent, { enabled: false }]])
  })
})
