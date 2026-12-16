import { render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import TermsPage from '@/app/(public)/terms/page'

vi.mock('next/navigation', () => ({ usePathname: () => '/terms', useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn() }) }))

describe('the public terms page', () => {
  it.each([
    { locale: 'en', messages: en },
    { locale: 'pt-BR', messages: ptBR },
  ])('names the payment provider of every platform in $locale', ({ locale, messages }) => {
    render(<NextIntlClientProvider locale={locale} messages={messages}><TermsPage /></NextIntlClientProvider>)
    for (const provider of ['Stripe', 'Google Play', 'App Store']) {
      expect(document.body.textContent).toContain(provider)
    }
  })
})
