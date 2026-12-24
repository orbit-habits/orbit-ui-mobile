import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import type { SubscriptionStatus } from '@orbit/shared/types/profile'
import type { BillingDetails } from '@orbit/shared/types/subscription'

const mocks = vi.hoisted(() => ({
  locale: 'en' as 'en' | 'pt-BR',
  search: '',
  replace: vi.fn(),
  goBack: vi.fn(),
  checkout: vi.fn(),
  beforeRedirect: undefined as (() => Promise<void>) | undefined,
  refetchPlans: vi.fn(),
  status: null as SubscriptionStatus | null,
  timeZone: 'America/Sao_Paulo' as string | null,
  plans: null as Record<string, unknown> | null,
  billing: null as BillingDetails | null,
  plansLoading: false,
  plansError: false,
  online: true,
  checkoutLoading: null as 'monthly' | 'yearly' | null,
  checkoutError: '',
  purchaseConfirmed: false,
  isSettling: false,
  statusError: false,
  refetchStatus: vi.fn(),
  toastOnSuccess: undefined as boolean | undefined,
  reducedMotion: false,
  wide: false,
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: mocks.replace, back: vi.fn() }),
  usePathname: () => '/upgrade',
  useSearchParams: () => new URLSearchParams(mocks.search),
}))
vi.mock('next-intl', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next-intl')>()
  return {
    ...actual,
    useTranslations: () => actual.createTranslator({ locale: mocks.locale, messages: mocks.locale === 'en' ? en : ptBR }),
    useLocale: () => mocks.locale,
  }
})
vi.mock('@/components/shell/shell-header', () => ({ ShellHeader: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@/hooks/use-document-title', () => ({ useDocumentTitle: () => {} }))
vi.mock('@/hooks/use-back-label', () => ({ useBackLabel: () => 'Back' }))
vi.mock('@/hooks/use-go-back-or-fallback', () => ({ useGoBackOrFallback: () => mocks.goBack }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showSuccess: vi.fn(), showPersistentError: vi.fn() }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: mocks.online }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: mocks.timeZone } }) }))
vi.mock('@/hooks/use-subscription-status', () => ({
  useSubscriptionStatus: () => ({ status: mocks.status, isLoading: false, isError: mocks.statusError, refetch: mocks.refetchStatus }),
}))
vi.mock('@/hooks/use-subscription-plans', () => ({
  useSubscriptionPlans: () => ({ plans: mocks.plans, isLoading: mocks.plansLoading, isError: mocks.plansError, refetch: mocks.refetchPlans, discountedAmount: (amount: number) => amount }),
  formatPrice: (amount: number, currency: string) => `${currency} ${(amount / 100).toFixed(2)}`,
  monthlyEquivalent: (amount: number) => Math.round(amount / 12),
}))
vi.mock('@/hooks/use-billing', () => ({ useBilling: () => ({ billing: mocks.billing, isLoading: false, isError: false, refetch: vi.fn() }) }))
vi.mock('@/hooks/use-stripe-checkout', () => ({
  useStripeCheckout: (beforeRedirect?: () => Promise<void>) => {
    mocks.beforeRedirect = beforeRedirect
    return { checkout: mocks.checkout, checkoutLoading: mocks.checkoutLoading, checkoutError: mocks.checkoutError }
  },
}))
vi.mock('@/hooks/use-stripe-checkout-return', () => ({
  useStripeCheckoutReturn: (options?: { toastOnSuccess?: boolean }) => {
    mocks.toastOnSuccess = options?.toastOnSuccess
    return { hasReturnError: false, isSettling: mocks.isSettling, purchaseConfirmed: mocks.purchaseConfirmed, retryReturn: vi.fn() }
  },
}))
vi.mock('@/lib/actions/subscription', () => ({ openCustomerPortal: vi.fn() }))
vi.mock('@/stores/auth-store', () => ({ useHeldAccountId: () => 'account-1', getHeldAccountId: () => 'account-1' }))
vi.mock('@/hooks/use-viewport-match', () => ({
  useViewportMatch: (query: string) => query.includes('prefers-reduced-motion') ? mocks.reducedMotion : mocks.wide,
}))

import UpgradePage from '@/app/(app)/upgrade/page'

const freeStatus: SubscriptionStatus = {
  plan: 'free', hasProAccess: false, isTrialActive: false, trialEndsAt: null, planExpiresAt: null,
  aiMessagesUsed: 3, aiMessagesLimit: 5, aiMessagesPeriod: 'day', isLifetimePro: false,
  subscriptionInterval: null, source: null, lapseReason: null, subscriptionEndedAtUtc: null,
}
const proStatus: SubscriptionStatus = {
  ...freeStatus, plan: 'pro', hasProAccess: true, planExpiresAt: '2026-10-01T01:30:00Z', aiMessagesLimit: 250,
  aiMessagesPeriod: 'week', subscriptionInterval: 'yearly', source: 'stripe',
}
const plans = {
  monthly: { unitAmount: 1990 }, yearly: { unitAmount: 11880 }, currency: 'brl', savingsPercent: 50, couponPercentOff: null,
}

const ways = () => within(document.querySelector<HTMLElement>('[data-scene="ways"]')!)
const deal = (interval: 'monthly' | 'yearly') => document.querySelector<HTMLElement>(`[data-tier="${interval}"]`)!

beforeEach(() => {
  vi.clearAllMocks()
  globalThis.sessionStorage.clear()
  Object.assign(mocks, {
    locale: 'en', search: '', status: freeStatus, timeZone: 'America/Sao_Paulo', plans, billing: null, plansLoading: false, plansError: false,
    online: true, checkoutLoading: null, checkoutError: '', purchaseConfirmed: false, isSettling: false, statusError: false, reducedMotion: false, wide: false,
  })
})

describe('the plans of the upgrade route', () => {
  it.each([['en', en], ['pt-BR', ptBR]] as const)('shows the free heading as the one h1, the allowance note and the two plans in %s', (locale, messages) => {
    mocks.locale = locale
    render(<UpgradePage />)
    const headings = screen.getAllByRole('heading', { level: 1 })
    expect(headings).toHaveLength(1)
    expect(headings[0]).toHaveTextContent(messages.upgrade.convert.freeHeading.replace(/\.$/, ''))
    expect(screen.getByText(messages.upgrade.convert.allowanceNote)).toBeInTheDocument()
    const options = within(screen.getByRole('radiogroup', { name: messages.upgrade.question }))
    expect(options.getAllByRole('radio')).toHaveLength(2)
    expect(options.getAllByRole('radio', { checked: true })).toHaveLength(1)
  })

  it('puts the ways under the plans in the compact shell, and beside them in the wide shell', () => {
    const { unmount } = render(<UpgradePage />)
    expect(document.querySelector('.k-moment-side')).toBeNull()
    expect(ways().getByRole('button', { name: 'Subscribe Annual, recommended' })).toBeInTheDocument()
    unmount()
    mocks.wide = true
    render(<UpgradePage />)
    const side = document.querySelector<HTMLElement>('.k-moment-side')!
    expect(within(side).getByRole('button', { name: 'Subscribe Annual, recommended' })).toBeInTheDocument()
    expect(within(side).getAllByRole('radio', { checked: true })).toHaveLength(1)
  })

  it('selects the pressed plan and starts the handoff for that plan only', () => {
    render(<UpgradePage />)
    expect(deal('yearly')).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(deal('monthly'))
    expect(deal('monthly')).toHaveAttribute('aria-checked', 'true')
    expect(deal('yearly')).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe Monthly' }))
    expect(mocks.checkout).toHaveBeenCalledTimes(1)
    expect(mocks.checkout).toHaveBeenCalledWith('monthly')
  })

  it('shows the price of each plan from the plans read and the saving of the annual plan', () => {
    render(<UpgradePage />)
    expect(deal('yearly')).toHaveTextContent('brl 9.90')
    expect(deal('yearly')).toHaveTextContent('brl 118.80')
    expect(deal('monthly')).toHaveTextContent('brl 19.90')
    expect(screen.getByText('That is brl 9.90 a month, 50% less than monthly.')).toBeInTheDocument()
    fireEvent.click(deal('monthly'))
    expect(screen.queryByText('That is brl 9.90 a month, 50% less than monthly.')).not.toBeInTheDocument()
  })

  it('shows the coupon line when the plans read carries a coupon', () => {
    mocks.plans = { ...plans, couponPercentOff: 20 }
    render(<UpgradePage />)
    expect(screen.getByText('With your coupon, 20% off the first charge.')).toBeInTheDocument()
  })

  it('keeps the Pro list, the notes and the stay free action', () => {
    render(<UpgradePage />)
    expect(screen.getByRole('list', { name: en.upgrade.outcomes.label }).querySelectorAll('li')).toHaveLength(4)
    expect(screen.getByText(`${en.upgrade.convert.trustLine} ${en.upgrade.convert.cancelAnytime}`)).toBeInTheDocument()
    expect(screen.getByText('The subscription renews itself at the end of the period, and you can turn that off in the portal.')).toBeInTheDocument()
    expect(screen.getByText('Payment happens with our provider. Orbit never holds your card details.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: en.upgrade.convert.stayFree }))
    expect(mocks.goBack).toHaveBeenCalledWith('/profile')
  })

  it('shows the trial heading with the days left, and the last day variant on the last day', () => {
    mocks.status = { ...freeStatus, plan: 'pro', hasProAccess: true, isTrialActive: true, trialEndsAt: '2026-09-15T12:00:00Z' }
    vi.setSystemTime(new Date('2026-09-12T09:00:00Z'))
    const { unmount } = render(<UpgradePage />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/trial days left/)
    unmount()
    vi.setSystemTime(new Date('2026-09-15T09:00:00Z'))
    render(<UpgradePage />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(en.upgrade.convert.trialHeading.replace('|', ' '))
    vi.useRealTimers()
  })

  it('names the loading state with no plan to start', () => {
    mocks.plans = null
    mocks.plansLoading = true
    render(<UpgradePage />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(en.upgrade.plans.loading)
    expect(screen.queryByRole('button', { name: /Subscribe/ })).toBeNull()
  })

  it('names the plans error and reads the plans again on retry', () => {
    mocks.plans = null
    mocks.plansError = true
    render(<UpgradePage />)
    expect(screen.getByText(en.upgrade.plans.error)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: en.upgrade.plans.retry }))
    expect(mocks.refetchPlans).toHaveBeenCalledTimes(1)
  })

  it('refuses the handoff offline with a visible reason', () => {
    mocks.online = false
    render(<UpgradePage />)
    expect(screen.getByText(en.upgrade.billing.offline)).toBeInTheDocument()
    const subscribe = screen.getByRole('button', { name: /Subscribe/ })
    expect(subscribe).toBeDisabled()
    fireEvent.click(subscribe)
    expect(mocks.checkout).not.toHaveBeenCalled()
  })

  it('keeps one handoff while a checkout waits', () => {
    mocks.checkoutLoading = 'yearly'
    render(<UpgradePage />)
    const subscribe = screen.getByRole('button', { name: /Subscribe/ })
    expect(subscribe).toHaveAttribute('aria-busy', 'true')
    fireEvent.click(subscribe)
    expect(mocks.checkout).not.toHaveBeenCalled()
    expect(deal('monthly')).toBeDisabled()
  })
})

describe('the billing error of the upgrade route', () => {
  it.each([
    ['en', 'I could not load your plan.'],
    ['pt-BR', 'Não consegui carregar seu plano.'],
  ] as const)('names the billing error and reads the subscription again on retry in %s', (locale, line) => {
    mocks.locale = locale
    mocks.statusError = true
    mocks.status = null
    render(<UpgradePage />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent((locale === 'en' ? en : ptBR).upgrade.billing.error.replace(/\.$/, ''))
    expect(screen.queryByRole('button', { name: /Subscribe|Assinar/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: locale === 'en' ? en.upgrade.billing.retry : ptBR.upgrade.billing.retry }))
    expect(mocks.refetchStatus).toHaveBeenCalledTimes(1)
    expect(mocks.refetchPlans).toHaveBeenCalledTimes(1)
  })
})

describe('the result of a purchase', () => {
  it('opens no dialog for a return that the subscription read does not confirm', () => {
    mocks.purchaseConfirmed = true
    render(<UpgradePage />)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(en.upgrade.convert.freeHeading.replace(/\.$/, ''))
  })

  it('keeps the primary on its waiting face while a Stripe return settles, so no second checkout starts', () => {
    mocks.isSettling = true
    render(<UpgradePage />)
    const primary = screen.getByRole('button', { name: 'Subscribe Annual, recommended' })
    expect(primary).toHaveAttribute('aria-busy', 'true')
    expect(primary).toHaveTextContent('Subscribe')
    fireEvent.click(primary)
    expect(mocks.checkout).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps the plan question and the error of a checkout that fails, with no dialog', () => {
    mocks.checkoutError = 'The checkout did not start.'
    render(<UpgradePage />)
    expect(screen.getByRole('alert')).toHaveTextContent('The checkout did not start.')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(en.upgrade.convert.freeHeading.replace(/\.$/, ''))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it.each([false, true])('keeps the checkout error and the offline reason beside the primary action (wide %s)', (wide) => {
    mocks.wide = wide
    mocks.checkoutError = 'The checkout did not start.'
    mocks.online = false
    render(<UpgradePage />)
    expect(screen.getByRole('button', { name: /Subscribe/ })).toBeDisabled()
    expect(screen.getByRole('alert')).toHaveTextContent('The checkout did not start.')
    expect(screen.getByText(en.upgrade.billing.offline)).toBeInTheDocument()
    expect(screen.getAllByRole('alert')).toHaveLength(1)
  })

  it('opens no dialog when the read reports Pro and no purchase was confirmed', () => {
    mocks.status = proStatus
    render(<UpgradePage />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('states the renewal date of the record in the account time zone and opens Hoje', () => {
    mocks.status = proStatus
    mocks.purchaseConfirmed = true
    render(<UpgradePage />)
    const dialog = screen.getByRole('dialog', { name: en.pro.on.title.replace('|', ' ') })
    expect(within(dialog).getByText('Pro is active and renews on September 30, 2026.')).toBeInTheDocument()
    expect(mocks.toastOnSuccess).toBe(false)
    expect(within(dialog).getAllByRole('button').map((button) => button.getAttribute('aria-label') ?? button.textContent)).toEqual([en.result.account.openToday, en.common.close])
    fireEvent.click(within(dialog).getByRole('button', { name: en.result.account.openToday }))
    expect(mocks.replace).toHaveBeenCalledWith('/')
  })

  it('states the end date for a subscription that does not renew, in pt-BR', () => {
    mocks.locale = 'pt-BR'
    mocks.status = { ...proStatus, lapseReason: 'canceled' }
    mocks.purchaseConfirmed = true
    render(<UpgradePage />)
    expect(within(screen.getByRole('dialog', { name: ptBR.pro.on.title.replace('|', ' ') })).getByText('O Pro está ativo até 30 de setembro de 2026.')).toBeInTheDocument()
  })

  it('returns the person to the place that the from of the visit names', () => {
    mocks.search = 'from=/profile/ai'
    mocks.status = proStatus
    mocks.purchaseConfirmed = true
    render(<UpgradePage />)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: en.common.back }))
    expect(mocks.replace).toHaveBeenCalledWith('/profile/ai')
  })

  it.each([
    ['/calendar', en.common.back, '/calendar'],
    ['//elsewhere.example', en.result.account.openToday, '/'],
  ] as const)('returns the person to %s only when it is a place of the app', (from, label, destination) => {
    mocks.search = `from=${encodeURIComponent(from)}`
    mocks.status = proStatus
    mocks.purchaseConfirmed = true
    render(<UpgradePage />)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: label }))
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(destination)
  })

  it('keeps the from of the visit across the Stripe redirect', async () => {
    mocks.search = 'from=/profile/ai'
    const { unmount } = render(<UpgradePage />)
    await mocks.beforeRedirect?.()
    unmount()
    mocks.search = 'subscription=success'
    mocks.status = proStatus
    mocks.purchaseConfirmed = true
    render(<UpgradePage />)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: en.common.back }))
    expect(mocks.replace).toHaveBeenCalledWith('/profile/ai')
  })

  it('closes on dismissal and stays on the subscription route', () => {
    mocks.status = proStatus
    mocks.purchaseConfirmed = true
    render(<UpgradePage />)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: en.common.close }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(mocks.replace).not.toHaveBeenCalled()
  })
})

describe('the dashboards and the notices', () => {
  const billing: BillingDetails = {
    interval: 'yearly', cancelAtPeriodEnd: false, status: 'active', currentPeriodEnd: '2026-10-01T01:30:00Z', amountPerPeriod: 11880, currency: 'brl',
    paymentMethod: { brand: 'visa', last4: '4242', expMonth: 12, expYear: 2028 },
    recentInvoices: [{ id: 'invoice-1', date: '2026-09-01T12:00:00Z', amountPaid: 11880, currency: 'brl', status: 'paid', hostedInvoiceUrl: null, invoicePdf: 'https://invoices.example/invoice-1.pdf', billingReason: 'subscription_cycle' }],
  }

  it('keeps every read and every provider link of the Stripe dashboard, with the usage of the person and no plan question', () => {
    mocks.status = { ...proStatus, aiMessagesUsed: 40 }
    mocks.billing = billing
    render(<UpgradePage />)
    expect(screen.getByText('Visa')).toBeInTheDocument()
    expect(screen.getByText('•••• 4242')).toBeInTheDocument()
    expect(screen.getByText(en.upgrade.billing.payment.expires.replace('{month}', '12').replace('{year}', '2028'))).toBeInTheDocument()
    const open = vi.spyOn(globalThis, 'open').mockReturnValue(null)
    fireEvent.click(screen.getByRole('button', { name: /Download the invoice from/ }))
    expect(open).toHaveBeenCalledWith('https://invoices.example/invoice-1.pdf', '_blank', 'noopener,noreferrer')
    expect(screen.getByText('40 of 250')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Open the Stripe portal|Change/ }).length).toBeGreaterThanOrEqual(2)
    expect(screen.queryByRole('radiogroup', { name: en.upgrade.question })).toBeNull()
  })

  it('keeps the Google Play note and its provider action', () => {
    mocks.status = { ...proStatus, source: 'play', billingProvider: 'play' }
    render(<UpgradePage />)
    expect(screen.getByText(/You subscribed through Google Play/)).toBeInTheDocument()
    expect(screen.getByText('Open Google Play')).toBeInTheDocument()
    expect(screen.queryByText('Open the Stripe portal')).toBeNull()
  })

  it('keeps the App Store note with no provider action', () => {
    mocks.status = { ...proStatus, source: null, billingProvider: 'app_store' }
    render(<UpgradePage />)
    expect(screen.getByText('To change or cancel this App Store subscription, manage it on your iPhone.')).toBeInTheDocument()
    expect(screen.queryByText('Open the Stripe portal')).toBeNull()
    expect(screen.queryByRole('button', { name: /Subscribe/ })).toBeNull()
  })

  it('opens the plan question from the action of the lapsed notice', () => {
    mocks.status = { ...freeStatus, lapseReason: 'payment_failed', subscriptionEndedAtUtc: '2026-09-01T12:00:00Z' }
    render(<UpgradePage />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(en.upgrade.billing.lapsed.title.replace('|', ' '))
    expect(screen.getByText(en.upgrade.billing.lapsed.paymentFix)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: en.upgrade.billing.lapsed.action }))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(en.upgrade.convert.freeHeading.replace(/\.$/, ''))
    expect(screen.queryByText(en.upgrade.billing.lapsed.paymentFix)).toBeNull()
  })
})
