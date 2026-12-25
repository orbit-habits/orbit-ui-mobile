import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { ReferralDrawer } from '@/components/referral/referral-drawer'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const dashboard = { code: 'ABC123', link: 'https://app.useorbit.org/r/ABC123', stats: { referralCode: 'ABC123', referralLink: 'https://app.useorbit.org/r/ABC123', successfulReferrals: 3, pendingReferrals: 1, maxReferrals: 10, rewardType: 'discount', discountPercent: 20 } }

it.each([
  { locale: 'pt-BR', messages: ptBR, failure: () => Promise.reject(new TypeError('Failed to fetch')) },
  { locale: 'pt-BR', messages: ptBR, failure: () => Promise.resolve(Response.json({ error: 'An unexpected error occurred.' }, { status: 500 })) },
  { locale: 'en', messages: en, failure: () => Promise.resolve(new Response('<html>Bad gateway</html>', { status: 502 })) },
])('says in $locale that the invitation did not load, and loads it with the retry', async ({ locale, messages, failure }) => {
  let answers = false
  vi.stubGlobal('fetch', (input: string) => {
    if (!input.endsWith(API.referral.dashboard)) return Promise.resolve(Response.json(null))
    return answers ? Promise.resolve(Response.json(dashboard)) : failure()
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC"><ReferralDrawer open onOpenChange={() => {}} /></NextIntlClientProvider></QueryClientProvider>)

  expect(await screen.findByRole('alert')).toHaveTextContent(messages.referral.drawer.loadError)
  answers = true
  fireEvent.click(screen.getByRole('button', { name: messages.common.retry }))
  await waitFor(() => expect(screen.getByText(/ABC123/)).toBeInTheDocument())
  expect(screen.queryByRole('alert')).toBeNull()
})
