import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import SupportPage from '@/app/(app)/support/page'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }), usePathname: () => '/support', useSearchParams: () => new URLSearchParams() }))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it.each([
  { locale: 'pt-BR', messages: ptBR, control: ptBR.common.retry },
  { locale: 'en', messages: en, control: en.profile.support.send },
])('says in $locale that the email did not come, and $control reads the account again', async ({ locale, messages, control }) => {
  let answers = false
  vi.stubGlobal('fetch', (input: string) => Promise.resolve(answers && input.endsWith(API.profile.get)
    ? Response.json(createMockProfile({ email: 'alex@example.com' }))
    : Response.json({ error: 'An unexpected error occurred.' }, { status: 500 })))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC"><SupportPage /></NextIntlClientProvider></QueryClientProvider>)

  expect(await screen.findByRole('alert')).toHaveTextContent(messages.profile.support.accountError)
  answers = true
  fireEvent.click(screen.getByRole('button', { name: control }))
  await waitFor(() => expect(screen.getByText('alex@example.com')).toBeInTheDocument())
  expect(screen.queryByText(messages.profile.support.accountError)).toBeNull()
})
