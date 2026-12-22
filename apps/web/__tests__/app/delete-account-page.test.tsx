import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import DeleteAccountPage from '@/app/(public)/delete-account/page'
import PrivacyPage from '@/app/(public)/privacy/page'
import { useAuthStore } from '@/stores/auth-store'

const router = vi.hoisted(() => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn() }))

vi.mock('next/navigation', () => ({
  usePathname: () => '/delete-account',
  useRouter: () => router,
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

  it('names Profile, then Account, then Delete account in the in-app steps', () => {
    render(
      <NextIntlClientProvider locale={locale} messages={messages}>
        <DeleteAccountPage />
      </NextIntlClientProvider>,
    )

    const pageText = document.body.textContent
    expect(pageText).toContain(messages.deleteAccount.inApp.step1)
    expect(pageText).toContain(messages.deleteAccount.inApp.step2)
    expect(messages.deleteAccount.inApp.step1).toContain(messages.nav.profile)
    expect(messages.deleteAccount.inApp.step2).toContain(messages.profile.submenus.account)
    expect(messages.deleteAccount.inApp.step2).toContain(`"${messages.profile.settingsRows.deleteAccount}"`)
    expect(pageText).not.toMatch(/Profile tab|aba Perfil/i)
  })

  it('gives the privacy page the same rule and in-app navigation path as the delete page', () => {
    render(
      <NextIntlClientProvider locale={locale} messages={messages}>
        <PrivacyPage />
      </NextIntlClientProvider>,
    )

    const pageText = document.body.textContent
    expect(pageText).toContain(messages.privacy.deletion.step1)
    expect(messages.privacy.deletion.step1).toContain(messages.nav.profile)
    expect(messages.privacy.deletion.step1).toContain(messages.profile.submenus.account)
    expect(messages.privacy.deletion.step1).toContain(`"${messages.profile.settingsRows.deleteAccount}"`)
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

it.each([[true, '/'], [false, '/login']])('sends the back button of a person signed in %s to %s', (isAuthenticated, path) => {
  useAuthStore.setState({ isAuthenticated })
  router.push.mockClear()
  router.replace.mockClear()
  render(<NextIntlClientProvider locale="en" messages={en}><DeleteAccountPage /></NextIntlClientProvider>)

  fireEvent.click(screen.getAllByRole('button')[0]!)

  expect([...router.push.mock.calls, ...router.replace.mock.calls].map(([target]) => target)).toEqual([path])
  useAuthStore.setState({ isAuthenticated: false })
})
