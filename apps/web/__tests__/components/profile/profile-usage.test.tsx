import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { ProfileUsage } from '@/components/profile/profile-usage'

afterEach(cleanup)

const plans = {
  free: { hasProAccess: false, isTrialActive: false, isLifetimePro: false },
  paid: { hasProAccess: true, isTrialActive: false, isLifetimePro: false },
} as const

describe.each([['en', en], ['pt-BR', ptBR]] as const)('the usage line in %s', (locale, messages) => {
  const show = (overrides: Parameters<typeof createMockProfile>[0]) => render(
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC"><ProfileUsage profile={createMockProfile({ aiMessagesUsed: 3, aiMessagesLimit: 10, ...overrides })} /></NextIntlClientProvider>,
  )

  it.each(Object.keys(plans) as (keyof typeof plans)[])('opens the plan page from a %s account', (plan) => {
    show(plans[plan])
    expect(screen.getByRole('link')).toHaveAttribute('href', '/upgrade?from=%2Fprofile')
    expect(screen.getByTestId('profile-usage')).toHaveTextContent(/3\D+10\D+7/)
  })

  it('shows the usage of a lifetime account with no link to Pro', () => {
    show({ hasProAccess: true, isTrialActive: false, isLifetimePro: true })
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByTestId('profile-usage')).toHaveTextContent(/3\D+10\D+7/)
  })
})
