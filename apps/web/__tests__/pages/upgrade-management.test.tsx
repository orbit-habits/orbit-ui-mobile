import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render as renderComponent, screen, fireEvent, waitFor } from '@testing-library/react'
import { useTranslations } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import { UsageStats } from '@/components/upgrade/usage-stats'
import { ProviderHandoff } from '@/components/upgrade/provider-handoff'
import { RouteContext } from '@/components/navigation/route-context'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/upgrade', useSearchParams: () => new URLSearchParams(globalThis.location.search) }))

const mockOpenCustomerPortal = vi.hoisted(() => vi.fn())
const mockGoBackOrFallback = vi.hoisted(() => vi.fn())
const mockRefetchStatus = vi.hoisted(() => vi.fn())
const mockRefetchBilling = vi.hoisted(() => vi.fn())
const mockShowSuccess = vi.hoisted(() => vi.fn())
const mockShowPersistentError = vi.hoisted(() => vi.fn())
const mockAccount = vi.hoisted(() => ({ held: 'u1' }))

vi.mock('@/stores/auth-store', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/stores/auth-store')>(),
  getHeldAccountId: () => mockAccount.held,
}))

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) => {
    if (params) return `${key}:${JSON.stringify(params)}`
    return key
  },
  useLocale: () => 'en',
}))

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode
    href: string
    [k: string]: unknown
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}))

vi.mock('@/lib/plural', () => ({
  plural: (text: string) => text,
}))

vi.mock('@/hooks/use-go-back-or-fallback', () => ({
  useGoBackOrFallback: () => mockGoBackOrFallback,
}))

vi.mock('@/lib/actions/subscription', () => ({
  openCustomerPortal: (...args: unknown[]) => mockOpenCustomerPortal(...args),
}))

let mockProfile: Record<string, unknown> | null = null
let mockHasProAccess = false
let mockTrialExpired = false
let mockTrialDaysLeft: number | null = null
let mockTrialUrgent = false
let mockIsOnline = true
let mockIsStatusLoading = false
let mockIsStatusError = false

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({
    profile: mockProfile,
  }),
  useHasProAccess: () => mockHasProAccess,
  useTrialExpired: () => mockTrialExpired,
  useTrialUrgent: () => mockTrialUrgent,
}))

vi.mock('@/hooks/use-subscription-status', () => ({
  useSubscriptionStatus: () => ({
    status: mockProfile
      ? {
          plan: mockHasProAccess ? 'pro' : 'free',
          hasProAccess: mockHasProAccess,
          isTrialActive: Boolean(mockProfile.isTrialActive),
          trialEndsAt: mockProfile.trialEndsAt ?? null,
          planExpiresAt: mockProfile.planExpiresAt ?? null,
          aiMessagesUsed: mockProfile.aiMessagesUsed ?? 0,
          aiMessagesLimit: mockProfile.aiMessagesLimit ?? 0,
          isLifetimePro: Boolean(mockProfile.isLifetimePro),
          subscriptionInterval: mockProfile.subscriptionInterval ?? null,
          source: mockProfile.subscriptionSource ?? null,
          billingProvider: mockProfile.billingProvider,
          lapseReason: mockProfile.lapseReason ?? null,
          subscriptionEndedAtUtc: mockProfile.subscriptionEndedAt ?? null,
        }
      : null,
    isLoading: mockIsStatusLoading,
    isError: mockIsStatusError,
    refetch: mockRefetchStatus,
  }),
}))

vi.mock('@/hooks/use-offline', () => ({
  useOffline: () => ({ isOnline: mockIsOnline }),
}))
vi.mock('@/hooks/use-app-toast', () => ({
  useAppToast: () => ({ showSuccess: mockShowSuccess, showPersistentError: mockShowPersistentError }),
}))

let mockPlans: Record<string, unknown> | null = null
let mockIsLoadingPlans = false
let mockIsPlansError = false

vi.mock('@/hooks/use-subscription-plans', () => ({
  useSubscriptionPlans: () => ({
    plans: mockPlans,
    isLoading: mockIsLoadingPlans,
    isError: mockIsPlansError,
    refetch: vi.fn(),
    discountedAmount: (amount: number) => amount,
  }),
  formatPrice: (amount: number, currency: string) => `${currency} ${(amount / 100).toFixed(2)}`,
  monthlyEquivalent: (amount: number) => Math.round(amount / 12),
}))

let mockBilling: Record<string, unknown> | null = null
let mockIsBillingLoading = false
let mockIsBillingError = false

const mockUseBilling = vi.fn((_enabled?: boolean) => ({
  billing: mockBilling,
  isLoading: mockIsBillingLoading,
  isError: mockIsBillingError,
  refetch: mockRefetchBilling,
}))

vi.mock('@/hooks/use-billing', () => ({
  useBilling: (enabled?: boolean) => mockUseBilling(enabled),
}))

vi.mock('@orbit/shared/api', () => ({
  API: {
    subscription: {
      checkout: '/api/subscriptions/checkout',
      portal: '/api/subscriptions/portal',
      plans: '/api/subscriptions/plans',
    },
  },
}))

vi.mock('@orbit/shared/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@orbit/shared/utils')>()
  return {
    ...actual,
    getErrorMessage: (err: unknown, fallback: string) => fallback,
    formatLocaleDate: (isoDate: string) => isoDate,
  }
})

import UpgradePage from '@/app/(app)/upgrade/page'
import { holdAccount } from '@/__tests__/support/account-change'

function UsageStatsWithoutProfile() {
  const t = useTranslations()
  return <UsageStats usagePercent={0} profile={null} t={t} />
}

function portalFailureCopy(state: string, source: string) {
  if (state !== 'portal-failed') return null
  return source === 'stripe' ? 'upgrade.billing.portalFailed' : 'upgrade.billing.storeFailed'
}

describe('UpgradePage subscription management', () => {
  it('keeps outcomes inside the plan cards', async () => {
    mockPlans = { monthly: { unitAmount: 999 }, yearly: { unitAmount: 6999 }, currency: 'usd', savingsPercent: 42, couponPercentOff: null }
    render(<UpgradePage />)
    await waitFor(() => {
      expect(document.querySelectorAll('[data-tier-reservation]')).toHaveLength(0)
      expect(document.querySelectorAll('[data-tier]')).toHaveLength(2)
    })
    for (const list of screen.getAllByRole('list', { name: 'upgrade.outcomes.label' })) {
      expect(list.closest('[data-tier]')).not.toBeNull()
      expect(list.children).toHaveLength(4)
    }
  })

  it('updates one mounted portal alert through failure and retry', () => {
    function Handoff({ state }: { state: 'stripe' | 'portal-failed' }) {
      const t = useTranslations()
      return <ProviderHandoff provider="stripe" state={state} onManage={() => {}} t={t} />
    }
    const { rerender } = render(<Handoff state="stripe" />)
    const alert = screen.getByRole('alert')
    expect(alert).toBeEmptyDOMElement()
    rerender(<Handoff state="portal-failed" />)
    expect(screen.getByRole('alert')).toBe(alert)
    expect(alert).toHaveTextContent('upgrade.billing.portalFailed')
    rerender(<Handoff state="stripe" />)
    expect(screen.getByRole('alert')).toBe(alert)
    expect(alert).toBeEmptyDOMElement()
  })

  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
    })
    vi.stubEnv('NEXT_PUBLIC_PLAY_PACKAGE_NAME', 'org.useorbit.app')
    mockProfile = {
      id: 'u1',
      hasProAccess: false,
      isTrialActive: false,
      aiMessagesUsed: 5,
      aiMessagesLimit: 20,
    }
    mockHasProAccess = false
    mockTrialExpired = false
    mockTrialDaysLeft = null
    mockTrialUrgent = false
    mockIsOnline = true
    mockIsStatusLoading = false
    mockIsStatusError = false
    mockPlans = null
    mockIsLoadingPlans = false
    mockIsPlansError = false
    mockBilling = null
    mockIsBillingLoading = false
    mockIsBillingError = false
    mockUseBilling.mockClear()
    mockOpenCustomerPortal.mockReset()
    mockGoBackOrFallback.mockReset()
    mockRefetchStatus.mockReset().mockResolvedValue(undefined)
    mockRefetchBilling.mockReset().mockResolvedValue(undefined)
    mockShowSuccess.mockReset()
    mockShowPersistentError.mockReset()
    mockAccount.held = 'u1'
    globalThis.sessionStorage.clear()
    holdAccount('u1')
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('shows App Store management on iPhone without a web checkout or provider link', async () => {
    mockHasProAccess = true
    mockProfile = { ...mockProfile, hasProAccess: true, billingProvider: 'app_store', subscriptionSource: null }
    render(<UpgradePage />)
    expect(await screen.findByText('upgrade.appStore.manageOnIphone')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'upgrade.appStore.manage' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'upgrade.billing.actions.manage' })).not.toBeInTheDocument()
    expect(screen.queryByText('upgrade.plans.cta')).not.toBeInTheDocument()
    expect(mockUseBilling).toHaveBeenCalledWith(false)
    expect(mockOpenCustomerPortal).not.toHaveBeenCalled()
  })

  it.each(['offline', 'portal-opening'] as const)('exposes %s on the upgrade content measured by the layout guard', async (state) => {
    mockHasProAccess = true
    mockProfile = { ...mockProfile, hasProAccess: true, subscriptionSource: 'stripe' }
    mockIsOnline = state !== 'offline'
    mockOpenCustomerPortal.mockReturnValue(new Promise(() => {}))
    render(<main data-shell-scroller><UpgradePage /></main>)
    if (state === 'portal-opening') {
      fireEvent.click(screen.getByRole('button', { name: 'upgrade.billing.actions.manage' }))
    }
    await waitFor(() => expect(document.querySelector('[data-upgrade-screen]')).toHaveAttribute('data-state', state))
    expect(document.querySelectorAll('[data-upgrade-screen]')).toHaveLength(1)
    expect(document.querySelector('[data-upgrade-screen]')?.closest('main')).toHaveAttribute('data-shell-scroller')
  })

  it.each([
    ['stripe', 'stripe'], ['play', 'play'], ['lifetime', 'stripe'],
    ['canceled', 'stripe'], ['past-due', 'stripe'], ['lapsed', 'stripe'],
    ['loading', 'stripe'], ['load-failed', 'stripe'],
    ['offline', 'stripe'], ['offline', 'play'],
    ['portal-opening', 'stripe'], ['portal-opening', 'play'],
    ['portal-failed', 'stripe'], ['portal-failed', 'play'],
  ])('keeps one page heading in %s with provider %s', async (state, source) => {
    mockHasProAccess = state !== 'lapsed'
    mockProfile = {
      ...mockProfile, isTrialActive: false, subscriptionSource: source,
      subscriptionInterval: 'monthly', isLifetimePro: state === 'lifetime',
    }
    if (state === 'lapsed') {
      mockProfile = {
        ...mockProfile, subscriptionSource: null, subscriptionInterval: null,
        lapseReason: 'expired', subscriptionEndedAt: '2026-08-01T00:00:00Z',
      }
    }
    mockBilling = {
      interval: 'monthly', cancelAtPeriodEnd: state === 'canceled',
      status: state === 'past-due' ? 'past_due' : 'active',
      currentPeriodEnd: '2026-10-01T00:00:00Z', amountPerPeriod: 999,
      currency: 'usd', paymentMethod: null, recentInvoices: [],
    }
    mockIsBillingLoading = state === 'loading'
    mockIsBillingError = state === 'load-failed'
    mockIsOnline = state !== 'offline'
    vi.stubGlobal('location', { href: '' })
    if (state === 'portal-failed') {
      mockOpenCustomerPortal.mockRejectedValue(new Error('portal unavailable'))
      if (source === 'play') vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('storage unavailable') })
    } else {
      mockOpenCustomerPortal.mockReturnValue(new Promise(() => {}))
    }
    render(<UpgradePage />)
    if (state.startsWith('portal-')) {
      fireEvent.click(screen.getByRole('button', {
        name: source === 'play' ? 'upgrade.billing.actions.managePlay' : 'upgrade.billing.actions.manage',
      }))
    }
    await waitFor(() => expect(document.querySelector('[data-upgrade-screen]')).toHaveAttribute('data-state', state))
    const failureCopy = document.querySelector('[data-provider] [role="alert"] .t-body')?.textContent ?? null
    expect(failureCopy).toBe(portalFailureCopy(state, source))
    const hasProviderGuidance = !['lifetime', 'lapsed', 'loading', 'load-failed'].includes(state)
    expect(screen.queryAllByText('upgrade.billing.actions.providerNote')).toHaveLength(Number(hasProviderGuidance))
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('upgrade.title')
    expect(document.title).toBe('upgrade.title · Orbit')
    if (!['loading', 'load-failed'].includes(state)) {
      expect(screen.getByRole('heading', {
        level: 2,
        name: state === 'lapsed' ? 'upgrade.billing.lapsed.title'
          : state === 'lifetime' ? 'upgrade.billing.plan.lifetime' : 'upgrade.billing.plan.monthly',
      })).toBeInTheDocument()
    }
  })

  it('keeps the title line empty until paid status resolves', () => {
    mockProfile = null
    mockIsStatusLoading = true
    const view = render(<UpgradePage />)
    expect(screen.getByRole('heading', { level: 1 })).toBeEmptyDOMElement()
    expect(document.title).toBe('upgrade.pitchTitle · Orbit')
    expect(screen.queryByText('upgrade.pitchTitle')).not.toBeInTheDocument()

    mockProfile = { id: 'u1', hasProAccess: true, isTrialActive: false, subscriptionSource: 'stripe', aiMessagesUsed: 0, aiMessagesLimit: 20 }
    mockHasProAccess = true
    mockIsStatusLoading = false
    view.rerender(<UpgradePage />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('upgrade.title')
    expect(document.title).toBe('upgrade.title · Orbit')
    expect(screen.queryByText('upgrade.pitchTitle')).not.toBeInTheDocument()
  })

  it('shows the subscription title when status resolves without a value', () => {
    mockProfile = null
    render(<UpgradePage />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('upgrade.title')
    expect(screen.getByText('upgrade.billing.error')).toBeInTheDocument()
  })

  it('shows billing loading state for Pro users', () => {
    mockHasProAccess = true
    mockProfile = { ...mockProfile, hasProAccess: true, isTrialActive: false }
    mockIsBillingLoading = true
    const { container } = render(<UpgradePage />)
    const shimmerElements = container.querySelectorAll('.skeleton-pulse')
    expect(shimmerElements.length).toBeGreaterThan(0)
  })

  it('shows billing error state for Pro users', () => {
    mockHasProAccess = true
    mockProfile = { ...mockProfile, hasProAccess: true, isTrialActive: false }
    mockIsBillingError = true
    mockBilling = null
    render(<UpgradePage />)
    expect(screen.getByText('upgrade.billing.error')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'upgrade.billing.retry' })).toBeInTheDocument()
  })

  it('shows billing plan details when loaded', () => {
    mockHasProAccess = true
    mockProfile = {
      ...mockProfile,
      hasProAccess: true,
      isTrialActive: false,
      subscriptionInterval: 'monthly',
      aiMessagesUsed: 10,
      aiMessagesLimit: 500,
    }
    mockBilling = {
      interval: 'monthly',
      cancelAtPeriodEnd: false,
      status: 'active',
      currentPeriodEnd: '2025-07-15T00:00:00Z',
      amountPerPeriod: 999,
      currency: 'usd',
      paymentMethod: {
        brand: 'visa',
        last4: '4242',
        expMonth: 12,
        expYear: 2028,
      },
      recentInvoices: [],
    }
    render(<UpgradePage />)
    expect(screen.getByText('upgrade.billing.plan.monthly')).toBeInTheDocument()
  })

  it('labels the Stripe amount as the monthly plan price when catalog pricing differs', () => {
    mockHasProAccess = true
    mockProfile = {
      ...mockProfile,
      hasProAccess: true,
      isTrialActive: false,
      subscriptionInterval: 'yearly',
      subscriptionSource: 'stripe',
    }
    mockPlans = {
      monthly: { unitAmount: 1999, currency: 'usd' },
      yearly: { unitAmount: 19999, currency: 'usd' },
      currency: 'usd',
      savingsPercent: 17,
      couponPercentOff: null,
    }
    mockBilling = {
      interval: 'monthly',
      cancelAtPeriodEnd: false,
      status: 'active',
      currentPeriodEnd: '2025-07-15T00:00:00Z',
      amountPerPeriod: 777,
      currency: 'usd',
      paymentMethod: null,
      recentInvoices: [],
    }
    render(<UpgradePage />)
    expect(screen.getByText('upgrade.billing.plan.monthly')).toBeInTheDocument()
    expect(
      screen.getByText('upgrade.billing.plan.monthlyPrice:{"price":"usd 7.77"}'),
    ).toBeInTheDocument()
    expect(en.upgrade.billing.plan.monthlyPrice).toBe('Monthly plan price: {price}')
    expect(document.body.textContent).not.toContain('usd 199.99')
  })

  it('shows yearly plan label for yearly billing', () => {
    mockHasProAccess = true
    mockProfile = { ...mockProfile, hasProAccess: true, isTrialActive: false }
    mockBilling = {
      interval: 'yearly',
      cancelAtPeriodEnd: false,
      status: 'active',
      currentPeriodEnd: '2026-01-15T00:00:00Z',
      amountPerPeriod: 7999,
      currency: 'usd',
      paymentMethod: null,
      recentInvoices: [],
    }
    render(<UpgradePage />)
    expect(screen.getByText('upgrade.billing.plan.yearly')).toBeInTheDocument()
  })

  it('shows canceled badge when subscription is canceling', () => {
    mockHasProAccess = true
    mockProfile = { ...mockProfile, hasProAccess: true, isTrialActive: false }
    mockBilling = {
      interval: 'monthly',
      cancelAtPeriodEnd: true,
      status: 'active',
      currentPeriodEnd: '2025-07-15T00:00:00Z',
      amountPerPeriod: 999,
      currency: 'usd',
      paymentMethod: null,
      recentInvoices: [],
    }
    render(<UpgradePage />)
    expect(screen.getByText('upgrade.billing.plan.canceledBadge')).toBeInTheDocument()
    expect(document.body.textContent).toContain('upgrade.billing.plan.canceledHint')
  })

  it('uses a neutral Pro label when Stripe omits interval, price, and renewal', () => {
    mockHasProAccess = true
    mockProfile = {
      ...mockProfile,
      hasProAccess: true,
      isTrialActive: false,
      planExpiresAt: null,
    }
    mockBilling = {
      interval: null,
      cancelAtPeriodEnd: false,
      status: 'active',
      currentPeriodEnd: null,
      amountPerPeriod: 0,
      currency: null,
      paymentMethod: null,
      recentInvoices: [],
    }
    render(<UpgradePage />)
    expect(screen.getByText('upgrade.billing.plan.pro')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('upgrade.billing.plan.monthlyPrice')
    expect(document.body.textContent).not.toContain('upgrade.billing.plan.renewsOn')
  })

  it('shows payment method details', () => {
    mockHasProAccess = true
    mockProfile = { ...mockProfile, hasProAccess: true, isTrialActive: false }
    mockBilling = {
      interval: 'monthly',
      cancelAtPeriodEnd: false,
      status: 'active',
      currentPeriodEnd: '2025-07-15T00:00:00Z',
      amountPerPeriod: 999,
      currency: 'usd',
      paymentMethod: {
        brand: 'visa',
        last4: '4242',
        expMonth: 12,
        expYear: 2028,
      },
      recentInvoices: [],
    }
    render(<UpgradePage />)
    expect(document.body.textContent).toContain('upgrade.billing.payment.card')
    expect(document.body.textContent).toContain('upgrade.billing.payment.expires')
  })

  it('renders paid and open invoice outcomes with only the available download action', () => {
    mockHasProAccess = true
    mockProfile = { ...mockProfile, hasProAccess: true, isTrialActive: false }
    mockBilling = {
      interval: 'monthly',
      cancelAtPeriodEnd: false,
      status: 'active',
      currentPeriodEnd: '2025-07-15T00:00:00Z',
      amountPerPeriod: 999,
      currency: 'usd',
      paymentMethod: null,
      recentInvoices: [
        {
          id: 'invoice-paid',
          date: '2026-08-01T00:00:00Z',
          amountPaid: 999,
          currency: 'usd',
          status: 'paid',
          hostedInvoiceUrl: null,
          invoicePdf: 'https://billing.test/invoice.pdf',
          billingReason: 'subscription_cycle',
        },
        {
          id: 'invoice-open',
          date: '2026-08-02T00:00:00Z',
          amountPaid: 999,
          currency: 'usd',
          status: 'open',
          hostedInvoiceUrl: null,
          invoicePdf: null,
          billingReason: 'manual',
        },
      ],
    }
    const online = render(<UpgradePage />)
    expect(document.body.textContent.match(/upgrade\.billing\.invoices\.statusPaid/g)).toHaveLength(1)
    expect(document.body.textContent.match(/upgrade\.billing\.invoices\.statusOpen/g)).toHaveLength(1)
    expect(screen.getAllByText(/ · usd 9\.99$/)).toHaveLength(2)
    expect(document.body.textContent).toContain('upgrade.billing.invoices.reasonCycle')
    expect(document.body.textContent).toContain('upgrade.billing.invoices.reasonManual')
    expect(screen.getAllByRole('button', { name: /^upgrade\.billing\.invoices\.downloadDated:/ })).toHaveLength(1)

    online.unmount()
    mockIsOnline = false
    render(<UpgradePage />)
    expect(document.body.textContent).toContain('upgrade.billing.invoices.statusPaid')
    expect(document.body.textContent).toContain('upgrade.billing.invoices.reasonCycle')
    expect(screen.queryByRole('button', { name: /^upgrade\.billing\.invoices\.downloadDated:/ })).not.toBeInTheDocument()
  })

  it('shows usage stats for Pro users with billing', () => {
    mockHasProAccess = true
    mockProfile = {
      ...mockProfile,
      hasProAccess: true,
      isTrialActive: false,
      aiMessagesUsed: 10,
      aiMessagesLimit: 500,
    }
    mockBilling = {
      interval: 'monthly',
      cancelAtPeriodEnd: false,
      status: 'active',
      currentPeriodEnd: '2025-07-15T00:00:00Z',
      amountPerPeriod: 999,
      currency: 'usd',
      paymentMethod: null,
      recentInvoices: [],
    }
    render(<UpgradePage />)
    expect(document.body.textContent).toContain('upgrade.billing.usage.title')
    expect(document.body.textContent).toContain('upgrade.billing.usage.aiMessages')
    expect(document.body.textContent).not.toContain('upgrade.billing.usage.nearLimit')
  })

  it('renders zero cached usage when profile content is unavailable', () => {
    render(<UsageStatsWithoutProfile />)
    expect(
      screen.getByText('upgrade.billing.usage.aiMessagesOf:{"used":0,"limit":0}'),
    ).toBeInTheDocument()
  })

  it('shows a persistent notice only within two messages of the daily allowance', () => {
    mockHasProAccess = true
    mockProfile = {
      ...mockProfile,
      hasProAccess: true,
      isTrialActive: false,
      aiMessagesUsed: 40,
      aiMessagesLimit: 50,
    }
    mockBilling = {
      interval: 'monthly',
      cancelAtPeriodEnd: false,
      status: 'active',
      currentPeriodEnd: '2025-07-15T00:00:00Z',
      amountPerPeriod: 999,
      currency: 'usd',
      paymentMethod: null,
      recentInvoices: [],
    }
    const { rerender } = render(<UpgradePage />)
    expect(screen.queryByText('upgrade.billing.usage.nearLimit')).not.toBeInTheDocument()
    mockProfile = { ...mockProfile, aiMessagesUsed: 48 }
    rerender(<UpgradePage />)
    expect(screen.getByText('upgrade.billing.usage.nearLimit')).toBeInTheDocument()
    expect(screen.getByText('shell.composer.limit.renewal')).toBeInTheDocument()
    mockProfile = { ...mockProfile, aiMessagesUsed: 50 }
    rerender(<UpgradePage />)
    expect(screen.getByText('shell.composer.limit.exhausted')).toBeInTheDocument()
    expect(screen.getByText('shell.composer.limit.renewal')).toBeInTheDocument()
  })

  it('keeps card details visible with a change action and one filled provider action', () => {
    mockHasProAccess = true
    mockProfile = { ...mockProfile, hasProAccess: true, isTrialActive: false }
    mockBilling = {
      interval: 'monthly',
      cancelAtPeriodEnd: false,
      status: 'active',
      currentPeriodEnd: '2025-07-15T00:00:00Z',
      amountPerPeriod: 999,
      currency: 'usd',
      paymentMethod: {
        brand: 'mastercard',
        last4: '1234',
        expMonth: 6,
        expYear: 2027,
      },
      recentInvoices: [],
    }
    render(<UpgradePage />)
    expect(screen.getByRole('button', { name: 'upgrade.billing.payment.change' })).toBeEnabled()
    expect(screen.getByText('upgrade.billing.actions.manage')).toBeInTheDocument()
  })

  it('shows past_due badge when billing status is past_due', () => {
    mockHasProAccess = true
    mockProfile = { ...mockProfile, hasProAccess: true, isTrialActive: false }
    mockBilling = {
      interval: 'monthly',
      cancelAtPeriodEnd: false,
      status: 'past_due',
      currentPeriodEnd: '2025-07-15T00:00:00Z',
      amountPerPeriod: 999,
      currency: 'usd',
      paymentMethod: null,
      recentInvoices: [],
    }
    render(<UpgradePage />)
    expect(screen.getByText('upgrade.billing.plan.pastDue')).toBeInTheDocument()
  })

  it('renders the portal failure and leaves payment details read only', async () => {
    mockHasProAccess = true
    mockProfile = { ...mockProfile, hasProAccess: true, isTrialActive: false }
    mockBilling = {
      interval: 'monthly',
      cancelAtPeriodEnd: false,
      status: 'active',
      currentPeriodEnd: '2025-07-15T00:00:00Z',
      amountPerPeriod: 999,
      currency: 'usd',
      paymentMethod: {
        brand: 'visa',
        last4: '4242',
        expMonth: 12,
        expYear: 2028,
      },
      recentInvoices: [],
    }
    mockOpenCustomerPortal.mockRejectedValue(new Error('portal unavailable'))
    render(<UpgradePage />)

    fireEvent.click(screen.getByRole('button', { name: 'upgrade.billing.actions.manage' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('upgrade.billing.portalFailed')
    expect(screen.getByRole('button', { name: 'upgrade.billing.retry' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'upgrade.billing.payment.change' })).toBeDisabled()
  })

  it('keeps the old account out of the portal after an account switch', async () => {
    mockHasProAccess = true
    mockProfile = { ...mockProfile, isTrialActive: false }
    let finish: ((value: { url: string }) => void) | undefined
    mockOpenCustomerPortal.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const location = { href: '' }
    vi.stubGlobal('location', location)
    render(<UpgradePage />)
    fireEvent.click(screen.getByRole('button', { name: 'upgrade.billing.actions.manage' }))
    await waitFor(() => expect(mockOpenCustomerPortal).toHaveBeenCalledWith('u1'))
    mockAccount.held = 'account-b'
    finish?.({ url: 'https://billing.example/portal' })
    await waitFor(() => expect(mockShowPersistentError).toHaveBeenCalledWith(
      'errors.api.accountChanged', 'errorScreen.reload',
    ))
    expect(location.href).toBe('')
    expect(globalThis.sessionStorage.getItem('orbit.subscription.portal-return')).toBeNull()
    expect(screen.getByRole('button', { name: 'upgrade.billing.actions.manage' })).toBeEnabled()
  })

  it('reports an account refusal instead of a portal failure', async () => {
    mockHasProAccess = true
    mockProfile = { ...mockProfile, isTrialActive: false }
    mockOpenCustomerPortal.mockRejectedValueOnce({ status: 409, code: 'ACCOUNT_CHANGED' })
    render(<UpgradePage />)
    fireEvent.click(screen.getByRole('button', { name: 'upgrade.billing.actions.manage' }))
    await waitFor(() => expect(mockShowPersistentError).toHaveBeenCalledWith(
      'errors.api.accountChanged', 'errorScreen.reload',
    ))
    expect(screen.queryByText('upgrade.billing.portalFailed')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'upgrade.billing.actions.manage' })).toBeEnabled()
  })

  it('shows the Google Play management panel for Play-sourced Pro users', () => {
    mockHasProAccess = true
    mockProfile = {
      ...mockProfile,
      hasProAccess: true,
      isTrialActive: false,
      subscriptionSource: 'play',
      subscriptionInterval: 'yearly',
      planExpiresAt: '2026-07-15T00:00:00Z',
    }
    render(<UpgradePage />)
    expect(screen.getByText('upgrade.billing.actions.managePlay')).toBeInTheDocument()
    expect(screen.queryByText('upgrade.billing.actions.manage')).not.toBeInTheDocument()
  })

  it.each(['org.useorbit.app.staging', 'org.useorbit.app'])('hands a web Play subscriber to %s without opening a Stripe portal', async (packageName) => {
    vi.stubEnv('NEXT_PUBLIC_PLAY_PACKAGE_NAME', packageName)
    mockHasProAccess = true
    mockProfile = { ...mockProfile, isTrialActive: false, subscriptionSource: 'play' }
    const location = { href: '' }
    vi.stubGlobal('location', location)
    render(<UpgradePage />)
    fireEvent.click(screen.getByRole('button', { name: 'upgrade.billing.actions.managePlay' }))
    await waitFor(() => expect(location.href).toBe(`https://play.google.com/store/account/subscriptions?sku=orbit_pro&package=${packageName}`))
    expect(mockOpenCustomerPortal).not.toHaveBeenCalled()
    expect(globalThis.sessionStorage.getItem('orbit.subscription.portal-return')).toBe('u1')
  })

  it('shows a retry without navigating when the Play package is missing', async () => {
    vi.stubEnv('NEXT_PUBLIC_PLAY_PACKAGE_NAME', undefined)
    mockHasProAccess = true
    mockProfile = { ...mockProfile, isTrialActive: false, subscriptionSource: 'play' }
    const location = { href: '' }
    vi.stubGlobal('location', location)
    render(<UpgradePage />)
    fireEvent.click(screen.getByRole('button', { name: 'upgrade.billing.actions.managePlay' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'upgrade.billing.retry' })).toBeEnabled())
    expect(location.href).toBe('')
    expect(globalThis.sessionStorage.getItem('orbit.subscription.portal-return')).toBeNull()
    expect(mockOpenCustomerPortal).not.toHaveBeenCalled()
  })

  it.each(['stripe', 'play'])('recovers the %s handoff after Back restores the page from bfcache', async (source) => {
    mockHasProAccess = true
    mockProfile = { ...mockProfile, isTrialActive: false, subscriptionSource: source }
    mockOpenCustomerPortal.mockResolvedValue({ url: 'https://billing.test/portal' })
    vi.stubGlobal('location', { href: '' })
    render(<UpgradePage />)
    const action = screen.getByRole('button', {
      name: source === 'play' ? 'upgrade.billing.actions.managePlay' : 'upgrade.billing.actions.manage',
    })
    fireEvent.click(action)
    await waitFor(() => expect(globalThis.sessionStorage.getItem('orbit.subscription.portal-return')).toBe('u1'))
    expect(action).toBeDisabled()

    fireEvent(window, new PageTransitionEvent('pageshow', { persisted: false }))
    expect(action).toBeDisabled()
    expect(mockRefetchStatus).not.toHaveBeenCalled()
    expect(globalThis.sessionStorage.getItem('orbit.subscription.portal-return')).toBe('u1')

    fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }))
    await waitFor(() => expect(action).toBeEnabled())
    expect(action).not.toHaveAttribute('aria-busy', 'true')
    expect(globalThis.sessionStorage.getItem('orbit.subscription.portal-return')).toBeNull()
    expect(mockRefetchStatus).toHaveBeenCalledTimes(1)
    expect(mockRefetchBilling).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(mockShowSuccess).toHaveBeenCalledWith('upgrade.billing.portalReturned'))

    fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }))
    expect(mockRefetchStatus).toHaveBeenCalledTimes(1)
    expect(mockRefetchBilling).toHaveBeenCalledTimes(1)
  })

  it('refreshes once when a new page mounts after a portal return', async () => {
    globalThis.sessionStorage.setItem('orbit.subscription.portal-return', 'u1')
    render(<UpgradePage />)
    await waitFor(() => expect(mockShowSuccess).toHaveBeenCalledWith('upgrade.billing.portalReturned'))
    expect(globalThis.sessionStorage.getItem('orbit.subscription.portal-return')).toBeNull()
    expect(mockRefetchStatus).toHaveBeenCalledTimes(1)
    expect(mockRefetchBilling).toHaveBeenCalledTimes(1)
  })

  it.each(['stripe', 'play'])('recovers the %s visibility return once even when pageshow also fires', async (source) => {
    mockHasProAccess = true
    mockProfile = { ...mockProfile, isTrialActive: false, subscriptionSource: source }
    mockOpenCustomerPortal.mockResolvedValue({ url: 'https://billing.test/portal' })
    vi.stubGlobal('location', { href: '' })
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    render(<UpgradePage />)
    const action = screen.getByRole('button', {
      name: source === 'play' ? 'upgrade.billing.actions.managePlay' : 'upgrade.billing.actions.manage',
    })
    fireEvent(document, new Event('visibilitychange'))
    expect(mockRefetchStatus).not.toHaveBeenCalled()
    fireEvent.click(action)
    await waitFor(() => expect(globalThis.sessionStorage.getItem('orbit.subscription.portal-return')).toBe('u1'))
    visibility.mockReturnValue('hidden')
    fireEvent(document, new Event('visibilitychange'))
    expect(action).toBeDisabled()
    expect(mockRefetchStatus).not.toHaveBeenCalled()
    expect(globalThis.sessionStorage.getItem('orbit.subscription.portal-return')).toBe('u1')

    visibility.mockReturnValue('visible')
    fireEvent(document, new Event('visibilitychange'))
    fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }))
    fireEvent(document, new Event('visibilitychange'))
    expect(action).toBeEnabled()
    expect(action).not.toHaveAttribute('aria-busy', 'true')
    expect(globalThis.sessionStorage.getItem('orbit.subscription.portal-return')).toBeNull()
    expect(mockRefetchStatus).toHaveBeenCalledTimes(1)
    expect(mockRefetchBilling).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(mockShowSuccess).toHaveBeenCalledTimes(1))
  })

  it('stops listening for portal returns when the screen unmounts', () => {
    const page = render(<UpgradePage />)
    page.unmount()
    globalThis.sessionStorage.setItem('orbit.subscription.portal-return', 'u1')
    fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }))
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    fireEvent(document, new Event('visibilitychange'))
    expect(mockRefetchStatus).not.toHaveBeenCalled()
    expect(mockRefetchBilling).not.toHaveBeenCalled()
    expect(globalThis.sessionStorage.getItem('orbit.subscription.portal-return')).toBe('u1')
  })

  it('labels entitled Play cancellation as access ending and keeps the provider action', () => {
    mockHasProAccess = true
    mockProfile = {
      ...mockProfile, isTrialActive: false, subscriptionSource: 'play', subscriptionInterval: 'yearly',
      lapseReason: 'canceled', planExpiresAt: '2026-10-04T12:00:00Z',
    }
    render(<UpgradePage />)
    expect(mockUseBilling).toHaveBeenCalledWith(false)
    expect(screen.getByText('upgrade.billing.plan.canceledBadge')).toBeInTheDocument()
    expect(screen.getByText('upgrade.billing.plan.canceledBody:{"limit":20}')).toBeInTheDocument()
    expect(screen.getByText(/^upgrade\.billing\.plan\.canceledHint:/)).toHaveTextContent('2026-10-04')
    expect(document.body.textContent).not.toContain('upgrade.billing.plan.renewsOn')
    expect(screen.getByRole('button', { name: 'upgrade.billing.actions.managePlay' })).toBeEnabled()
    expect(screen.getByText('upgrade.billing.usage.title')).toBeInTheDocument()
  })

  it('keeps the action name and usage while the Stripe portal is opening', () => {
    mockHasProAccess = true
    mockProfile = { ...mockProfile, isTrialActive: false, subscriptionSource: 'stripe' }
    mockOpenCustomerPortal.mockReturnValue(new Promise(() => {}))
    render(<UpgradePage />)
    const action = screen.getByRole('button', { name: 'upgrade.billing.actions.manage' })
    fireEvent.click(action)
    expect(action).toBeDisabled()
    expect(action).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByText('upgrade.billing.usage.title')).toBeInTheDocument()
    expect(document.querySelector('[data-upgrade-screen]')).toHaveAttribute('data-state', 'portal-opening')
  })

  it('does not substitute Stripe catalog pricing on the Play management panel', () => {
    mockHasProAccess = true
    mockProfile = {
      ...mockProfile,
      hasProAccess: true,
      isTrialActive: false,
      subscriptionSource: 'play',
      subscriptionInterval: 'yearly',
      planExpiresAt: '2026-07-15T00:00:00Z',
    }
    mockPlans = {
      monthly: { unitAmount: 1999, currency: 'usd' },
      yearly: { unitAmount: 19999, currency: 'usd' },
      currency: 'usd',
      savingsPercent: 17,
      couponPercentOff: null,
    }
    render(<UpgradePage />)
    expect(document.body.textContent).not.toContain('upgrade.billing.plan.yearlyPrice')
    expect(document.body.textContent).not.toContain('usd 199.99')
  })

  it.each([
    ['monthly', 'upgrade.billing.plan.monthly'],
    [null, 'upgrade.billing.plan.pro'],
  ] as const)('shows the %s Play interval without inventing a renewal', (interval, label) => {
    mockHasProAccess = true
    mockProfile = {
      ...mockProfile,
      hasProAccess: true,
      isTrialActive: false,
      subscriptionSource: 'play',
      subscriptionInterval: interval,
      planExpiresAt: null,
    }
    render(<UpgradePage />)
    expect(screen.getByText(label)).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('upgrade.billing.plan.renewsOn')
  })

  it.each(['canceled', 'payment_failed', 'expired'] as const)('shows the %s lapse outcome after entitlement is cleared', (lapseReason) => {
    mockProfile = {
      ...mockProfile,
      hasProAccess: false,
      isTrialActive: false,
      subscriptionInterval: null,
      subscriptionSource: null,
      planExpiresAt: null,
      lapseReason,
      subscriptionEndedAt: '2026-08-01T00:00:00Z',
    }
    render(<UpgradePage />)
    expect(screen.getByText('upgrade.billing.lapsed.title')).toBeInTheDocument()
    const endedKey = lapseReason === 'payment_failed' ? 'payment_failed' : 'ended'
    expect(document.body.textContent).toContain(`upgrade.billing.lapsed.${endedKey}`)
    expect(document.body.textContent).toContain('2026-08-01')
    expect(document.body.textContent).not.toContain('upgrade.billing.usage.title')
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
    expect(document.body.textContent).not.toContain('upgrade.billing.usage.nearLimit')
    expect(document.body.textContent).toContain('upgrade.billing.lapsed.lostMessages')
    expect(screen.getByText('upgrade.billing.lapsed.lostCalendar')).toBeInTheDocument()
    expect(screen.getByText('upgrade.billing.lapsed.lostRetrospective')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('upgrade.convert.freeHeading')
    fireEvent.click(screen.getByRole('button', { name: 'upgrade.billing.lapsed.action' }))
    expect(document.body.textContent).toContain('upgrade.convert.freeHeading')
    expect(screen.getByRole('heading', { name: 'upgrade.convert.freeHeading' })).toHaveFocus()
    expect(screen.queryByText('upgrade.billing.lapsed.title')).not.toBeInTheDocument()
  })

  it('names an entitled Stripe payment failure without billing details', () => {
    mockHasProAccess = true
    mockProfile = { ...mockProfile, isTrialActive: false, subscriptionSource: 'stripe', lapseReason: 'payment_failed' }
    mockBilling = null
    render(<UpgradePage />)
    expect(screen.getByText('upgrade.billing.plan.pastDue')).toBeInTheDocument()
    expect(document.body.textContent).toContain('upgrade.billing.plan.pastDueBody')
    expect(screen.getByRole('button', { name: 'upgrade.billing.actions.manage' })).toBeEnabled()
    expect(screen.queryByText('upgrade.billing.lapsed.title')).not.toBeInTheDocument()
  })

  it('keeps Pro access truthful after a failed payment', () => {
    mockHasProAccess = true
    mockProfile = {
      ...mockProfile,
      hasProAccess: true,
      isTrialActive: false,
      subscriptionSource: 'stripe',
      lapseReason: 'payment_failed',
      subscriptionEndedAt: '2026-08-01T00:00:00Z',
    }
    mockBilling = { status: 'past_due', cancelAtPeriodEnd: false }

    render(<UpgradePage />)

    expect(screen.getByText('upgrade.billing.plan.pastDue')).toBeInTheDocument()
    expect(document.body.textContent).toContain('upgrade.billing.plan.pastDueBody')
    expect(screen.queryByText('upgrade.billing.lapsed.title')).not.toBeInTheDocument()
    expect(document.body.textContent).not.toContain('upgrade.convert.freeHeading')
  })

  it('keeps the Play dashboard and disables its handoff while offline', () => {
    mockIsOnline = false
    mockHasProAccess = true
    mockProfile = {
      ...mockProfile,
      hasProAccess: true,
      isTrialActive: false,
      subscriptionSource: 'play',
      subscriptionInterval: 'yearly',
    }
    render(<UpgradePage />)
    expect(screen.getByText('upgrade.billing.offline')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'upgrade.billing.actions.managePlay' })).toBeDisabled()
    expect(screen.queryByText('upgrade.billing.actions.manage')).not.toBeInTheDocument()
  })

  it('skips Stripe billing and shows the lifetime panel for lifetime Pro users', () => {
    mockHasProAccess = true
    mockProfile = {
      ...mockProfile,
      hasProAccess: true,
      isTrialActive: false,
      isLifetimePro: true,
    }
    mockBilling = null
    render(<UpgradePage />)
    expect(mockUseBilling).toHaveBeenCalledWith(false)
    expect(screen.getByText('upgrade.billing.plan.lifetime')).toBeInTheDocument()
    expect(screen.queryByText('upgrade.billing.error')).not.toBeInTheDocument()
  })

})

function render(element: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return renderComponent(element, { wrapper: ({ children }) => <QueryClientProvider client={client}><RouteContext>{children}</RouteContext></QueryClientProvider> })
}
