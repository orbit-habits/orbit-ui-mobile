import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import en from '@orbit/shared/i18n/en.json'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { OnboardingProStep } from '@/components/onboarding/onboarding-pro-step'

const mocks = vi.hoisted(() => ({
  plan: 'Free' as 'Free' | 'Trial' | 'loading' | null,
  retry: vi.fn(),
  profile: undefined as Record<string, unknown> | undefined,
  online: true,
  checkout: vi.fn(),
}))

vi.mock('next-intl', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next-intl')>()
  return { ...actual, useTranslations: () => actual.createTranslator({ locale: 'en', messages: en }), useLocale: () => 'en' }
})
vi.mock('@/hooks/use-onboarding-plan', () => ({ useOnboardingPlan: () => ({ plan: mocks.plan, profile: mocks.profile, retry: mocks.retry }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: mocks.online }) }))
vi.mock('@/hooks/use-subscription-plans', () => ({
  useSubscriptionPlans: () => ({
    plans: { monthly: { unitAmount: 1990 }, yearly: { unitAmount: 11880 }, currency: 'brl', savingsPercent: 50, couponPercentOff: null },
    isLoading: false, isError: false, refetch: vi.fn(), discountedAmount: (amount: number) => amount,
  }),
  formatPrice: (amount: number, currency: string) => `${currency} ${(amount / 100).toFixed(2)}`,
  monthlyEquivalent: (amount: number) => Math.round(amount / 12),
}))
vi.mock('@/hooks/use-stripe-checkout', () => ({ useStripeCheckout: () => ({ checkout: mocks.checkout, checkoutLoading: null, checkoutError: '' }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ back: vi.fn() }) }))
vi.mock('@/stores/auth-store', () => ({ getHeldAccountId: () => 'account-1' }))

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  mocks.plan = 'Free'
  mocks.online = true
  mocks.profile = createMockProfile({ plan: 'free', hasProAccess: false, isTrialActive: false, aiMessagesUsed: 2, aiMessagesLimit: 5 })
})

describe('the onboarding Pro step', () => {
  it('asks the plan question with the allowance line and the plan options', () => {
    render(<OnboardingProStep onFinish={vi.fn(async () => {})} />)
    const headings = screen.getAllByRole('heading', { level: 1 })
    expect(headings).toHaveLength(1)
    expect(headings[0]).toHaveTextContent(en.upgrade.convert.freeHeading.replace('|', ' ').replace(/\.$/, ''))
    expect(document.querySelector('[data-onboarding-step="paywall"]')).toHaveTextContent(en.upgrade.convert.allowanceNote)
    expect(screen.getAllByRole('radio')).toHaveLength(2)
    expect(document.querySelectorAll('[data-tier]')).toHaveLength(2)
    expect(document.querySelector('[data-orbit-state="feliz"]')).toBeNull()
  })

  it('starts the checkout of the selected plan and completes onboarding on the stay free exit', async () => {
    const onFinish = vi.fn(async () => {})
    render(<OnboardingProStep onFinish={onFinish} />)
    fireEvent.click(document.querySelector('[data-tier="monthly"]')!)
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe Monthly' }))
    expect(mocks.checkout).toHaveBeenCalledWith('monthly')
    fireEvent.click(screen.getByRole('button', { name: en.upgrade.convert.stayFree }))
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1))
  })

  it('refuses the checkout offline with the reason', () => {
    mocks.online = false
    render(<OnboardingProStep onFinish={vi.fn(async () => {})} />)
    expect(screen.getByRole('status')).toHaveTextContent(en.upgrade.billing.offline)
    expect(screen.getByRole('button', { name: /Subscribe/ })).toBeDisabled()
  })

  it('keeps the see my day exit of a trial person', async () => {
    mocks.plan = 'Trial'
    mocks.profile = createMockProfile({ plan: 'pro', hasProAccess: true, isTrialActive: true, trialEndsAt: '2099-01-01T00:00:00Z' })
    const onFinish = vi.fn(async () => {})
    render(<OnboardingProStep onFinish={onFinish} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(en.onboarding.flow.trial.title.replace('|', ' '))
    expect(document.querySelector('[data-onboarding-step="trial"]')).toHaveTextContent(/Your trial ends \w{3} \d{1,2}, \d{4}/)
    fireEvent.click(screen.getByRole('button', { name: en.onboarding.flow.done.seeDay }))
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1))
  })

  it('names the skeleton while the plan loads, with no pitch heading', () => {
    mocks.plan = 'loading'
    render(<OnboardingProStep onFinish={vi.fn(async () => {})} />)
    expect(screen.getByLabelText(en.common.loading)).toBeInTheDocument()
    expect(screen.queryByRole('heading')).toBeNull()
  })

  it('states the plan read error and reads the plan again on retry', () => {
    mocks.plan = null
    render(<OnboardingProStep onFinish={vi.fn(async () => {})} />)
    expect(screen.getByRole('alert')).toHaveTextContent(en.upgrade.orbitLine.billingError)
    expect(screen.queryByRole('heading')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: en.upgrade.billing.retry }))
    expect(mocks.retry).toHaveBeenCalledTimes(1)
  })
})
