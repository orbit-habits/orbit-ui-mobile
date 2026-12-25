import { act, cleanup, render, screen } from '@testing-library/react'
import { NextIntlClientProvider, useTranslations } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { PlansScreen } from '@/components/upgrade/plans-screen'
import { subscriptionPlansFixtures } from '@/test-support/hermetic/mock-api/fixtures/subscription-plans'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/upgrade', useSearchParams: () => new URLSearchParams() }))

const OFFLINE_LINE = en.upgrade.billing.offline

interface State { isOnline?: boolean; plans?: typeof subscriptionPlansFixtures.brl | null; isLoadingPlans?: boolean; isPlansError?: boolean; checkoutError?: string }

function Plans({ isOnline = true, plans = subscriptionPlansFixtures.brl, isLoadingPlans = false, isPlansError = false, checkoutError = '' }: Readonly<State>) {
  const t = useTranslations()
  return (
    <PlansScreen top={null} profile={{ isTrialActive: false, aiMessagesPeriod: 'day', aiMessagesUsed: 3, aiMessagesLimit: 5 }} plans={plans} isLoadingPlans={isLoadingPlans} isPlansError={isPlansError} isOnline={isOnline} trialDaysLeft={null}
      checkoutLoading={null} checkoutError={checkoutError} discountedAmount={(amount) => amount} onCheckout={vi.fn()} onStayFree={vi.fn()} onRetryPlans={vi.fn()} t={t} />
  )
}
const screenOf = (state: State = {}) => <NextIntlClientProvider locale="en" messages={en}><Plans {...state} /></NextIntlClientProvider>
const wait = () => act(() => { vi.advanceTimersByTime(1000) })

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('a person hears each price state of the plans', () => {
  it('announces the offline line when the connection goes and leaves the line out when it comes back', () => {
    const view = render(screenOf())
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    view.rerender(screenOf({ isOnline: false }))
    wait()
    expect(screen.getByRole('status')).toHaveTextContent(OFFLINE_LINE)
    expect(screen.getByRole('button', { name: /Subscribe/ })).toBeDisabled()
    view.rerender(screenOf())
    wait()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it.each([['en', en, 'You used 3 of 5 AI messages.'], ['pt-BR', ptBR, 'Você usou 3 de 5 mensagens de IA.']] as const)('says how many AI messages the person used, in %s', (locale, messages, line) => {
    render(<NextIntlClientProvider locale={locale} messages={messages}><Plans /></NextIntlClientProvider>)
    expect(screen.getByText(line)).toBeInTheDocument()
  })

  it('keeps the way to stay free while the plans load', () => {
    render(screenOf({ isLoadingPlans: true, plans: null }))
    expect(screen.getByRole('link', { name: en.upgrade.convert.stayFree })).toBeEnabled()
  })

  it('names the loading state, then the prices, and the error with a way to try again', () => {
    const view = render(screenOf({ isLoadingPlans: true, plans: null }))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(en.upgrade.plans.loading.replace('|', ' '))
    view.rerender(screenOf())
    expect(screen.getByRole('radiogroup', { name: en.upgrade.question })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: new RegExp(en.upgrade.plans.interval.annual) })).toBeChecked()
    view.rerender(screenOf({ plans: null, isPlansError: true }))
    expect(screen.getByText(en.upgrade.plans.error)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.upgrade.plans.retry })).toBeEnabled()
  })

  it('keeps the way to try again under the title in a wide window when the prices do not load', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('min-width'), media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    render(screenOf({ plans: null, isPlansError: true }))
    const title = screen.getByRole('heading', { level: 1 })
    expect(title.closest('.k-speech')).toContainElement(screen.getByRole('button', { name: en.upgrade.plans.retry }))
    vi.unstubAllGlobals()
  })

  it('shows a checkout refusal as an alert', () => {
    render(screenOf({ checkoutError: 'The payment did not go through.' }))
    expect(screen.getByRole('alert')).toHaveTextContent('The payment did not go through.')
  })
})
