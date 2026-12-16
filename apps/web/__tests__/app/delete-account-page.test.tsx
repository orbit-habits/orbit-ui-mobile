import { render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import DeleteAccountPage from '@/app/(public)/delete-account/page'

vi.mock('next/navigation', () => ({ usePathname: () => '/delete-account' }))
vi.mock('@/hooks/use-go-back-or-fallback', () => ({
  useGoBackOrFallback: () => vi.fn(),
}))
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: (select: (state: { isAuthenticated: boolean }) => boolean) =>
    select({ isAuthenticated: false }),
}))

const locales = [
  { locale: 'en', messages: en, confirm: '7 days after you confirm', paidPeriod: '7 days after your paid period ends', ceiling: 'at most 30 days after you confirm' },
  { locale: 'pt-BR', messages: ptBR, confirm: '7 dias depois que você confirma', paidPeriod: '7 dias depois do fim do seu período pago', ceiling: 'no máximo 30 dias depois que você confirma' },
] as const

describe.each(locales)('account deletion rule in $locale', ({ locale, messages, confirm, paidPeriod, ceiling }) => {
  const rule = messages.deleteAccount.grace.rule

  it('states the paid-period rule and the 30 day ceiling on the delete page', () => {
    render(
      <NextIntlClientProvider locale={locale} messages={messages}>
        <DeleteAccountPage />
      </NextIntlClientProvider>,
    )

    const pageText = document.body.textContent
    for (const term of [confirm, paidPeriod, ceiling]) {
      expect(rule).toContain(term)
      expect(pageText).toContain(term)
    }
    expect(pageText).toContain(rule)
    expect(pageText).not.toMatch(/7-day|grace period|carência/i)
  })

  it('gives the privacy page the same rule as the delete page', () => {
    expect(messages.privacy.retention.afterDeletion).toContain(rule)
    expect(messages.privacy.deletion.step4).toContain(rule)
  })

  it('gives the in-app delete account modal the same terms', () => {
    const { warningFree, warningPro } = messages.profile.deleteAccount
    expect(warningFree).toContain(confirm)
    expect(warningPro).toContain(paidPeriod)
    expect(warningPro).toContain(ceiling)
  })
})
