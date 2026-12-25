import { describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll } from 'vitest'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { act, render as renderComponent, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import type { Profile } from '@orbit/shared/types/profile'
import { setAccountId } from '@/lib/account-scope'
import * as apiFetch from '@/lib/api-fetch'
import { readAppNavigationHistory, updateAppNavigationHistory } from '@/lib/app-navigation-history'
import { RouteContext } from '@/components/navigation/route-context'

const navigation = vi.hoisted(() => ({ real: false, back: vi.fn(), replace: vi.fn(), push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => navigation, usePathname: () => '/upgrade', useSearchParams: () => new URLSearchParams(globalThis.location.search) }))

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
vi.setSystemTime(PINNED_TEST_TIME)
beforeEach(() => vi.setSystemTime(PINNED_TEST_TIME))
afterEach(() => vi.useRealTimers())

const mockOpenCustomerPortal = vi.hoisted(() => vi.fn())
const mockGoBackOrFallback = vi.hoisted(() => vi.fn())
const mockRefetchStatus = vi.hoisted(() => vi.fn())
const mockRefetchBilling = vi.hoisted(() => vi.fn())
const mockShowSuccess = vi.hoisted(() => vi.fn())

const mockTranslate = vi.hoisted(() => (key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key)
const mockLocale = vi.hoisted(() => ({ value: null as 'en' | 'pt-BR' | null }))
vi.mock('next-intl', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next-intl')>()
  return {
    ...actual,
    useTranslations: () => mockLocale.value
      ? actual.createTranslator({ locale: mockLocale.value, messages: mockLocale.value === 'en' ? en : ptBR })
      : mockTranslate,
    useLocale: () => mockLocale.value ?? 'en',
  }
})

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

vi.mock('@/hooks/use-go-back-or-fallback', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/use-go-back-or-fallback')>()
  return { useGoBackOrFallback: () => navigation.real ? actual.useGoBackOrFallback() : mockGoBackOrFallback }
})

vi.mock('@/lib/actions/subscription', () => ({
  openCustomerPortal: (...args: unknown[]) => mockOpenCustomerPortal(...args),
}))

let mockProfile: Record<string, unknown> | null = null
let mockHasProAccess = false
let mockTrialExpired = false
let mockTrialDaysLeft: number | null = null
let mockTrialUrgent = false
let mockIsOnline = true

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
          lapseReason: mockProfile.lapseReason ?? null,
          subscriptionEndedAtUtc: mockProfile.subscriptionEndedAt ?? null,
        }
      : null,
    isLoading: false,
    isError: false,
    refetch: mockRefetchStatus,
  }),
}))

vi.mock('@/hooks/use-offline', () => ({
  useOffline: () => ({ isOnline: mockIsOnline }),
}))
vi.mock('@/hooks/use-app-toast', () => ({
  useAppToast: () => ({ showSuccess: mockShowSuccess, showPersistentError: vi.fn() }),
}))

let mockPlans: Record<string, unknown> | null = null
let mockIsLoadingPlans = false
let mockIsPlansError = false
let useRealPlansHook = false

vi.mock('@/hooks/use-subscription-plans', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/use-subscription-plans')>()
  return {
    useSubscriptionPlans: () => useRealPlansHook ? actual.useSubscriptionPlans() : ({
      plans: mockPlans,
      isLoading: mockIsLoadingPlans,
      isError: mockIsPlansError,
      refetch: vi.fn(),
      discountedAmount: (amount: number) => amount,
    }),
    formatPrice: (amount: number, currency: string) => `${currency} ${(amount / 100).toFixed(2)}`,
    monthlyEquivalent: (amount: number) => Math.round(amount / 12),
  }
})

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

vi.mock('@orbit/shared/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@orbit/shared/api')>()
  return {
    ...actual,
    API: {
      ...actual.API,
      subscription: {
        checkout: '/api/subscriptions/checkout',
        portal: '/api/subscriptions/portal',
        plans: '/api/subscriptions/plans',
      },
    },
  }
})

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

type SubscriptionRenderCase = { width: number; locale: 'en' | 'pt-BR'; mode: 'light' | 'dark'; state: string }

function configureSubscription({ locale, state }: SubscriptionRenderCase) {
  mockLocale.value = locale
  const expired = state === 'expired'
  const play = state.startsWith('play')
  const interval = state.endsWith('yearly') ? 'yearly' : 'monthly'
  mockHasProAccess = state !== 'free' && !expired
  mockProfile = createMockProfile({ isTrialActive: state === 'trial', isLifetimePro: state === 'lifetime',
    subscriptionInterval: interval, subscriptionSource: play ? 'play' : 'stripe',
    planExpiresAt: '2027-01-20T00:00:00Z', trialEndsAt: state === 'trial' ? '2027-01-20T00:00:00Z' : null,
    aiMessagesLimit: mockHasProAccess ? 50 : 5,
  })
  if (expired) mockProfile = { ...mockProfile, lapseReason: 'expired', subscriptionEndedAt: '2026-09-01T00:00:00Z' }
  mockBilling = { status: state === 'past-due' ? 'past_due' : 'active', cancelAtPeriodEnd: state === 'canceled',
    interval, currentPeriodEnd: '2027-01-20T00:00:00Z', amountPerPeriod: 999, currency: 'usd', paymentMethod: null,
    recentInvoices: state === 'past-due' ? [{ id: 'invoice-1', date: '2026-12-20T00:00:00Z', amountPaid: 999, currency: 'usd', status: 'open', hostedInvoiceUrl: null, invoicePdf: null, billingReason: 'subscription_cycle' }] : [] }
  mockPlans = { monthly: { unitAmount: 999 }, yearly: { unitAmount: 6999 }, currency: 'usd', savingsPercent: 42, couponPercentOff: null }
}

function assertBenefitList(name: string, absent: boolean, count: number) {
  if (absent) { expect(screen.queryByRole('list', { name })).not.toBeInTheDocument(); return }
  const lists = screen.getAllByRole('list', { name })
  expect(lists).toHaveLength(1)
  expect(lists[0]!.children).toHaveLength(count)
  for (const item of lists[0]!.children) expect(item.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
}

function assertSubscriptionContent(container: HTMLElement, { locale, state }: SubscriptionRenderCase) {
  const messages = locale === 'en' ? en : ptBR
  const pitch = state === 'free' || state === 'trial'
  const expired = state === 'expired'
  const play = state.startsWith('play')
  const moment = state === 'lifetime'
  const listName = pitch ? messages.upgrade.outcomes.label : messages.upgrade.included
  assertBenefitList(listName, moment, expired ? 3 : 4)
  const action = pitch ? messages.upgrade.plans.cta : expired ? messages.upgrade.billing.lapsed.action
    : play ? messages.upgrade.billing.actions.managePlay : messages.upgrade.billing.actions.manage
  if (state === 'lifetime') {
    expect(screen.queryByRole('button', { name: messages.upgrade.billing.actions.manage })).not.toBeInTheDocument()
    expect(container.textContent).toContain(messages.upgrade.billing.plan.lifetimeHint)
  } else expect(screen.getAllByRole('button', { name: new RegExp(action) }).length).toBeGreaterThan(0)
  if (state === 'past-due') {
    expect(screen.getAllByRole('button', { name: new RegExp(action) }), 'one way to the payment page').toHaveLength(1)
    expect(container.textContent, 'the late payment page keeps the invoices').toContain(messages.upgrade.billing.invoices.title)
  }
  assertSubscriptionDates(container.textContent, locale, state)
}

function assertSubscriptionDates(text: string | null, locale: 'en' | 'pt-BR', state: string) {
  const messages = locale === 'en' ? en : ptBR
  const pitch = state === 'free' || state === 'trial'
  const expired = state === 'expired'
  if (state === 'trial') expect(text).toContain(messages.upgrade.billing.plan.trialHint.replace('{date}', new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date('2027-01-20T00:00:00Z'))))
  if (expired) expect(text).toContain(messages.upgrade.billing.lapsed.ended.replace('{date}', '2026-09-01T00:00:00Z'))
  if (!pitch && !expired && state !== 'lifetime' && state !== 'past-due') expect(text).toContain(
    (state === 'canceled' ? messages.upgrade.billing.plan.canceledHint : messages.upgrade.billing.plan.renewsOn).replace('{date}', '2027-01-20T00:00:00Z'))
}


describe('UpgradePage', () => {
  describe.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }] as const)('back destination in $locale', ({ locale, messages }) => {
    it.each([
      { source: '/profile', from: '', destination: messages.nav.profile },
      { source: '/profile/ai', from: '/profile/ai', destination: null },
      { source: '/calendar?view=month', from: '', destination: messages.nav.calendar },
      { source: '/habits/new?draft=retained', from: '', destination: messages.habits.form.newHabit },
      { source: '/', from: '', destination: messages.nav.today },
      { source: '/calendar', from: '/profile/ai', destination: messages.nav.calendar },
      { source: '/chat', from: '', destination: null },
      { source: null, from: '', destination: messages.nav.profile },
      { source: null, from: '/profile/ai', destination: null },
    ])('names and returns to $source with from=$from', ({ source, from, destination }) => {
      navigation.real = true
      mockLocale.value = locale
      const route = from ? `/upgrade?from=${encodeURIComponent(from)}` : '/upgrade'
      history.replaceState({}, '', route)
      navigation.back.mockImplementation(() => {
        const { entries, index } = readAppNavigationHistory()
        updateAppNavigationHistory(entries[index - 1]!, 'pop')
      })
      if (source) updateAppNavigationHistory(source, 'init')
      updateAppNavigationHistory(route, source ? 'push' : 'init')
      render(<UpgradePage />)
      const label = source === '/profile' || (!source && !from)
        ? messages.common.backToProfile
        : source === '/' ? messages.common.backToToday : destination === null ? messages.common.backToOrbit : messages.common.backToDestination.replace('{destination}', destination)
      fireEvent.click(screen.getByRole('button', { name: label }))
      if (source) {
        expect(navigation.back).toHaveBeenCalledExactlyOnceWith()
        expect(navigation.replace).not.toHaveBeenCalled()
        const restored = readAppNavigationHistory()
        expect(restored.entries[restored.index]).toBe(source)
      } else {
        expect(navigation.replace).toHaveBeenCalledExactlyOnceWith(from || '/profile')
        expect(navigation.back).not.toHaveBeenCalled()
      }
    })
  })

  describe('pitch heading geometry', () => {
    let browserLaunch: BrowserLaunch | undefined
    let browser: Browser
    let stylesheet: string
    registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
    beforeAll(async () => {
      const source = resolve(process.cwd(), 'app/globals.css')
      stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
    })
    afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

    it.each([360, 1280])('keeps the paywall inside the window at %i, with every target at least 44 high', async (width) => {
      configureSubscription({ width, locale: 'pt-BR', mode: 'light', state: 'free' })
      mockLocale.value = 'pt-BR'
      const { container } = render(<UpgradePage />)
      await waitFor(() => expect(container.querySelectorAll('[data-tier]')).toHaveLength(2))
      const themeVariables = Object.entries(resolveWebThemeVariables('orange', 'light')).map(([property, value]) => `${property}:${value}`).join(';')
      const page = await browser.newPage({ viewport: { width, height: 640 } })
      try {
        await page.setContent(`<style>${stylesheet}</style><div class="light" data-mode="light" style="${themeVariables};background:var(--bg);color:var(--fg-1)">${container.innerHTML}</div>`)
        await loadAppFonts(page)
        const geometry = await page.locator('[data-upgrade-screen]').evaluate((element) => {
          const frame = element.getBoundingClientRect()
          const outside = (node: Element) => { const box = node.getBoundingClientRect(); return box.left < -0.5 || box.right > innerWidth + 0.5 }
          const targets = [...element.querySelectorAll('button:not([disabled])')].map((node) => node.getBoundingClientRect().height)
          const words = [...element.querySelectorAll('h1 [data-scene="title-line"]')]
          return { overflow: element.scrollWidth > innerWidth, frameWidth: frame.width,
            outside: [...element.querySelectorAll('h1, button, [role="radio"], p')].filter(outside).map((node) => node.textContent),
            shortest: Math.min(...targets), titleLines: words.length }
        })
        expect(geometry.overflow).toBe(false)
        expect(geometry.outside).toEqual([])
        expect(geometry.shortest).toBeGreaterThanOrEqual(44)
        expect(geometry.titleLines).toBeGreaterThan(0)
      } finally { await page.close() }
    })
  })

  beforeEach(() => {
    mockLocale.value = null
    holdAccount('u1')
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
    mockPlans = null
    mockIsLoadingPlans = false
    mockIsPlansError = false
    useRealPlansHook = false
    mockBilling = null
    mockIsBillingLoading = false
    mockIsBillingError = false
    mockUseBilling.mockClear()
    mockOpenCustomerPortal.mockReset()
    navigation.real = false
    navigation.back.mockClear()
    navigation.replace.mockClear()
    sessionStorage.clear()
    mockGoBackOrFallback.mockReset()
    mockRefetchStatus.mockReset().mockResolvedValue(undefined)
    mockRefetchBilling.mockReset().mockResolvedValue(undefined)
    mockShowSuccess.mockReset()
    globalThis.sessionStorage.clear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    history.replaceState({}, '', '/')
    setAccountId(null)
  })

  it.each(['free', 'trial', 'monthly', 'yearly', 'play-monthly', 'play-yearly', 'expired', 'lifetime', 'canceled', 'past-due'])('shows what the %s subscription holds, and its one action', async (state) => {
    const example = { width: 360, locale: 'pt-BR', mode: 'light', state } as const
    configureSubscription(example)
    const { container } = render(<UpgradePage />)
    if (state === 'free' || state === 'trial') await waitFor(() => expect(container.querySelectorAll('[data-tier]')).toHaveLength(2))
    assertSubscriptionContent(container, example)
  })

  describe.each([
    { locale: 'en', messages: en, trialHeading: '100 a week.', daysHeading: '4 trial days left' },
    { locale: 'pt-BR', messages: ptBR, trialHeading: '100 por semana.', daysHeading: 'Faltam 4 dias de teste' },
  ] as const)('paywall composition in $locale', ({ locale, messages, trialHeading, daysHeading }) => {
    it.each(['%2Fprofile%2Fai', '%2Fprofile%2Fastra'])('returns a directly linked AI settings upgrade (from=%s) to the AI settings page', (from) => {
      mockLocale.value = locale
      history.replaceState({}, '', `/upgrade?from=${from}`)
      try {
        render(<UpgradePage />)
        const backLabel = messages.common.backToOrbit
        fireEvent.click(screen.getByRole('button', { name: backLabel }))
        expect(mockGoBackOrFallback).toHaveBeenCalledWith('/profile/ai')
        const stayFree = screen.getByRole('link', { name: messages.upgrade.convert.stayFree })
        expect(stayFree).toHaveAttribute('href', '/profile/ai')
        fireEvent.click(stayFree)
        expect(mockGoBackOrFallback).toHaveBeenLastCalledWith('/profile/ai')
      } finally {
        history.replaceState({}, '', '/')
      }
    })

    it('names the pitch and subscription management before Orbit', () => {
      mockLocale.value = locale
      const view = render(<RouteContext><UpgradePage /></RouteContext>)
      expect(document.title).toBe(`${messages.upgrade.pitchTitle} · Orbit`)
      mockHasProAccess = true
      mockProfile = { ...mockProfile, hasProAccess: true, isTrialActive: false, subscriptionSource: 'play' }
      view.rerender(<RouteContext><UpgradePage /></RouteContext>)
      expect(document.title).toBe(`${messages.upgrade.title} · Orbit`)
      mockLocale.value = locale === 'en' ? 'pt-BR' : 'en'
      view.rerender(<RouteContext><UpgradePage /></RouteContext>)
      expect(document.title).toBe(`${(mockLocale.value === 'en' ? en : ptBR).upgrade.title} · Orbit`)
    })

    it.each([4, 1, 0, null])('uses the trial heading with %s days left', (daysLeft) => {
      mockLocale.value = locale
      mockHasProAccess = true
      mockProfile = createMockProfile({
        isTrialActive: true,
        trialEndsAt: daysLeft === null ? null : new Date(Date.now() + (daysLeft === 0 ? 3600000 : daysLeft * 86400000)).toISOString(),
        aiMessagesLimit: 50,
      })
      render(<UpgradePage />)
      expect(screen.getByRole('heading', { level: 1, name: daysLeft === 4 ? daysHeading : trialHeading })).toBeInTheDocument()
      expect(screen.getByText(daysLeft !== null && daysLeft <= 1 ? messages.upgrade.convert.trialLastDay : messages.upgrade.convert.trialEyebrow)).toBeInTheDocument()
    })

    it('keeps the free heading outside a trial', () => {
      mockLocale.value = locale
      mockProfile = createMockProfile({ isTrialActive: false, trialEndsAt: null })
      render(<UpgradePage />)
      expect(screen.getByRole('heading', { level: 1, name: messages.upgrade.convert.freeHeading.replace(/\.$/, '') })).toBeInTheDocument()
    })

    it.each([false, true])('ends the paywall at the decline link without usage, trial=%s', (isTrialActive) => {
      mockLocale.value = locale
      mockHasProAccess = isTrialActive
      mockProfile = createMockProfile({ isTrialActive, aiMessagesUsed: 45, aiMessagesLimit: 50 })
      render(<UpgradePage />)
      expect(screen.getByRole('link', { name: messages.upgrade.convert.stayFree })).toBeInTheDocument()
      expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
      expect(screen.queryByText(messages.upgrade.billing.usage.nearLimit)).not.toBeInTheDocument()
    })

    it.each(['stripe', 'play', 'lifetime'] as const)('keeps usage on the %s billing dashboard', (source) => {
      mockLocale.value = locale
      mockHasProAccess = true
      mockProfile = createMockProfile({
        isTrialActive: false, isLifetimePro: source === 'lifetime',
        subscriptionSource: source === 'lifetime' ? null : source,
        aiMessagesUsed: 12, aiMessagesLimit: 50,
      })
      render(<UpgradePage />)
      const used = messages.upgrade.billing.usage.aiMessagesOf.replace('{used}', '12').replace('{limit}', '50')
      if (source === 'lifetime') {
        expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
        expect(screen.getByText(`${messages.upgrade.billing.usage.aiMessages}: ${used}`)).toBeInTheDocument()
      } else {
        expect(screen.getByRole('progressbar', { name: messages.upgrade.billing.usage.aiMessages })).toHaveAttribute('aria-valuenow', '24')
        expect(screen.getByText(used)).toBeInTheDocument()
      }
    })
  })

  it.each(['error', 'offline'])('keeps the free exit reachable while plans are %s', (state) => {
    mockIsPlansError = state === 'error'
    mockIsOnline = state !== 'offline'
    render(<UpgradePage />)
    fireEvent.click(screen.getByRole('link', { name: 'upgrade.convert.stayFree' }))
    expect(mockGoBackOrFallback).toHaveBeenCalledWith('/profile')
  })

  it('keeps the way back reachable while plans are loading', () => {
    mockIsLoadingPlans = true
    render(<UpgradePage />)
    fireEvent.click(screen.getByRole('button', { name: 'common.backToProfile' }))
    expect(mockGoBackOrFallback).toHaveBeenCalledWith('/profile')
  })

  it.each([false, true])('has one heading, the title of the paywall, over the two plans, trial=%s', (trialActive) => {
    mockHasProAccess = trialActive
    mockProfile = { ...mockProfile, isTrialActive: trialActive }
    mockPlans = {
      monthly: { unitAmount: 999 },
      yearly: { unitAmount: 4999 },
      currency: 'usd',
      savingsPercent: 58,
      couponPercentOff: null,
    }
    render(<UpgradePage />)
    expect(screen.getAllByRole('heading').map((heading) => ({
      level: Number(heading.tagName.slice(1)),
      name: heading.textContent,
    }))).toEqual([
      { level: 1, name: trialActive ? 'upgrade.convert.trialHeading' : 'upgrade.convert.freeHeading' },
    ])
    expect(screen.getByRole('radiogroup', { name: 'upgrade.question' })).toBeInTheDocument()
  })

  it('keeps profile-only checkout refresh failures inline and retries settlement successfully', async () => {
    history.replaceState({}, '', '/upgrade?subscription=success&keep=1')
    const free = createMockProfile({ plan: 'free', hasProAccess: false, isTrialActive: false })
    const pro = createMockProfile({ plan: 'pro', hasProAccess: true, isTrialActive: false })
    const fetchProfile = vi.spyOn(apiFetch, 'fetchJson').mockRejectedValue(new Error('Profile refresh failed'))
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    function ActiveProfile() {
      useQuery({ queryKey: profileKeys.detail(), queryFn: () => apiFetch.fetchJson<Profile>(API.profile.get), initialData: free, staleTime: Infinity })
      return <UpgradePage />
    }
    const view = renderComponent(<QueryClientProvider client={client}><ActiveProfile /></QueryClientProvider>)
    await waitFor(() => expect(client.getQueryState(profileKeys.detail())?.status).toBe('error'))
    await waitFor(() => expect(screen.getByText('upgrade.billing.error')).toBeInTheDocument())
    expect(mockShowSuccess).not.toHaveBeenCalled()
    expect(location.search).toBe('?subscription=success&keep=1')
    fetchProfile.mockResolvedValue(pro)
    fireEvent.click(screen.getByRole('button', { name: 'upgrade.billing.retry' }))
    await waitFor(() => expect(location.search).toBe('?keep=1'))
    expect(client.getQueryData(profileKeys.detail())).toEqual(pro)
    expect(screen.queryByText('upgrade.billing.error')).not.toBeInTheDocument()
    view.unmount()
    history.replaceState({}, '', '/upgrade')
  })

  it('renders without crashing', () => {
    const { container } = render(<UpgradePage />)
    expect(container).toBeTruthy()
  })

  it('renders the page header with title and back button', () => {
    render(<UpgradePage />)
    expect(screen.getByRole('heading', { level: 1, name: 'upgrade.convert.freeHeading' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'common.backToProfile' })).toBeInTheDocument()
  })

  it('renders the arithmetic pitch: two plans as text, the allowance beside, and the four outcomes once', async () => {
    mockPlans = {
      monthly: { unitAmount: 999 },
      yearly: { unitAmount: 4999 },
      currency: 'usd',
      savingsPercent: 58,
      couponPercentOff: null,
    }
    render(<UpgradePage />)

    await waitFor(() => expect(document.querySelectorAll('[data-tier]')).toHaveLength(2))
    expect(screen.getByRole('radiogroup', { name: 'upgrade.question' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /^upgrade\.plans\.yearly\.name/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /^upgrade\.plans\.monthly\.name/ })).not.toBeChecked()
    expect(screen.getByText('upgrade.convert.freeHeading')).toBeInTheDocument()
    expect(screen.getByText('upgrade.convert.freeAllowance')).toBeInTheDocument()
    expect(screen.getByText('upgrade.convert.proAllowance')).toBeInTheDocument()
    expect(screen.getByText('upgrade.convert.allowanceNote')).toBeInTheDocument()
    const list = screen.getByRole('list', { name: 'upgrade.outcomes.label' })
    expect(list.children).toHaveLength(4)
    for (const key of ['astra', 'calendar', 'retrospective', 'noticing']) {
      expect(screen.getAllByText(`upgrade.outcomes.${key}`)).toHaveLength(1)
    }
    expect(document.body.textContent).toContain('upgrade.convert.cancelAnytime')
    expect(document.body.textContent).toContain('upgrade.plans.renewalNote')
    expect(document.body.textContent).toContain('upgrade.convert.handOff')
    fireEvent.click(screen.getByRole('link', { name: 'upgrade.convert.stayFree' }))
    expect(mockGoBackOrFallback).toHaveBeenCalledWith('/profile')
    expect(document.body.textContent).not.toContain('upgrade.features.')
    expect(document.body.textContent).not.toContain('upgrade.matrix.')
  })

  it('moves the chosen plan with the arrow keys and checks out the plan that is chosen', async () => {
    mockPlans = { monthly: { unitAmount: 999 }, yearly: { unitAmount: 4999 }, currency: 'usd', savingsPercent: 58, couponPercentOff: null }
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ url: 'https://checkout.stripe.test/session' }) })
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('location', { href: '' })
    render(<UpgradePage />)
    const yearly = screen.getByRole('radio', { name: /^upgrade\.plans\.yearly\.name/ })
    fireEvent.keyDown(yearly, { key: 'ArrowRight' })
    expect(screen.getByRole('radio', { name: /^upgrade\.plans\.monthly\.name/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /^upgrade\.plans\.monthly\.name/ })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: /^upgrade\.plans\.checkoutLabel:/ }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string)).toEqual({ interval: 'monthly' })
  })

  it.each(['/profile', '/profile/ai'])('returns to %s from the stay free action, as a link that names its place', (destination) => {
    mockPlans = { monthly: { unitAmount: 999 }, yearly: { unitAmount: 4999 }, currency: 'usd', savingsPercent: 58, couponPercentOff: null }
    history.replaceState({}, '', destination === '/profile/ai' ? '/upgrade?from=%2Fprofile%2Fai' : '/upgrade')
    render(<UpgradePage />)
    const decline = screen.getByRole('link', { name: 'upgrade.convert.stayFree' })
    expect(decline).toHaveAttribute('href', destination)
    fireEvent.click(decline)
    expect(mockGoBackOrFallback).toHaveBeenCalledExactlyOnceWith(destination)
    history.replaceState({}, '', '/')
  })

  it('holds the stay free action while a checkout is pending', () => {
    mockPlans = { monthly: { unitAmount: 999 }, yearly: { unitAmount: 4999 }, currency: 'usd', savingsPercent: 58, couponPercentOff: null }
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    render(<UpgradePage />)
    fireEvent.click(screen.getByRole('button', { name: /^upgrade\.plans\.checkoutLabelRecommended:/ }))
    const decline = screen.getByRole('link', { name: 'upgrade.convert.stayFree' })
    expect(decline).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(decline)
    expect(mockGoBackOrFallback).not.toHaveBeenCalled()
  })

  it('waits on the orange page that names the amounts while plans are loading', () => {
    mockIsLoadingPlans = true
    const { container } = render(<UpgradePage />)
    expect(screen.getByRole('heading', { level: 1, name: 'upgrade.plans.loading' })).toBeInTheDocument()
    expect(container.querySelector('[data-tier]')).toBeNull()
  })

  it('shows plans error state', () => {
    mockIsPlansError = true
    mockPlans = null
    render(<UpgradePage />)
    expect(document.body.textContent).toContain('upgrade.plans.error')
  })

  it('shows the convert heading for an expired or free user', () => {
    mockTrialExpired = true
    mockProfile = { ...mockProfile, isTrialActive: false }
    render(<UpgradePage />)
    expect(document.body.textContent).toContain('upgrade.convert.freeHeading')
  })

  it('shows checkout after plans respond while the account session initializes', async () => {
    useRealPlansHook = true
    mockTrialExpired = true
    setAccountId(null)
    let answerPlans: ((response: Response) => void) | undefined
    const plansRequest = new Promise<Response>((resolve) => { answerPlans = resolve })
    vi.stubGlobal('fetch', vi.fn(() => plansRequest))
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    render(
      <QueryClientProvider client={queryClient}>
        <UpgradePage />
      </QueryClientProvider>,
    )
    await act(async () => { await Promise.resolve() })
    act(() => {
      queryClient.clear()
      setAccountId('smoke-account')
    })
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    await act(async () => {
      answerPlans!(new Response(JSON.stringify({
        monthly: { unitAmount: 999, currency: 'usd' },
        yearly: { unitAmount: 6999, currency: 'usd' },
        savingsPercent: 42,
        couponPercentOff: null,
        currency: 'usd',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    })

    await waitFor(() => expect(document.querySelectorAll('[data-tier]')).toHaveLength(2))
    expect(screen.getByText('usd 9.99')).toBeInTheDocument()
    expect(screen.getByRole('button', {
      name: /^upgrade\.plans\.checkoutLabelRecommended:/,
    })).toBeEnabled()
  })

  it('counts the days of the trial in the title when trial is active', () => {
    mockTrialDaysLeft = 5
    mockHasProAccess = true
    mockProfile = {
      ...mockProfile,
      isTrialActive: true,
      trialEndsAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(),
    }
    render(<UpgradePage />)
    expect(document.body.textContent).toContain('upgrade.convert.trialDaysLeft:{"days":5}')
    expect(document.body.textContent).toContain('upgrade.convert.trialEyebrow')
    expect(document.body.textContent).not.toContain('upgrade.convert.freeHeading')
    expect(document.body.textContent).not.toContain('upgrade.convert.trustLine')
    expect(screen.queryByText('upgrade.billing.plan.pro')).not.toBeInTheDocument()
  })

  it('names the plain trial heading instead of a count of one', () => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    mockHasProAccess = true
    mockProfile = {
      ...mockProfile,
      isTrialActive: true,
      trialEndsAt: tomorrow.toISOString(),
    }

    render(<UpgradePage />)

    expect(screen.getByRole('heading', { level: 1, name: 'upgrade.convert.trialHeading' })).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('upgrade.convert.trialDaysLeft')
  })

  it('renders the trial countdown from trialEndsAt', () => {
    mockHasProAccess = true
    mockProfile = {
      ...mockProfile,
      isTrialActive: true,
      trialEndsAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(),
    }
    render(<UpgradePage />)
    expect(document.body.textContent).toContain(
      'upgrade.convert.trialDaysLeft:{"days":5}',
    )
  })

  it('does not put subscription status in the trial pitch', () => {
    mockHasProAccess = true
    mockProfile = {
      ...mockProfile,
      isTrialActive: true,
      trialEndsAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(),
      subscriptionInterval: null,
    }
    render(<UpgradePage />)
    expect(screen.queryByText('upgrade.billing.plan.pro')).not.toBeInTheDocument()
    expect(screen.queryByText('upgrade.billing.plan.monthly')).not.toBeInTheDocument()
  })

  it.each([false, true])('keeps cached pitch content with paid actions disabled offline, trial=%s', (trialActive) => {
    mockIsOnline = false
    mockHasProAccess = trialActive
    mockProfile = {
      ...mockProfile,
      isTrialActive: trialActive,
      trialEndsAt: trialActive
        ? new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString()
        : null,
      subscriptionInterval: null,
    }
    mockPlans = {
      monthly: { unitAmount: 1999, currency: 'usd' },
      yearly: { unitAmount: 19999, currency: 'usd' },
      currency: 'usd',
      savingsPercent: 17,
      couponPercentOff: null,
    }
    render(<UpgradePage />)
    expect(screen.getByText('upgrade.billing.offline')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: trialActive ? 'upgrade.convert.trialDaysLeft:{"days":5}' : 'upgrade.convert.freeHeading' })).toBeInTheDocument()
    const paidAction = screen.getByRole('button', { name: /^upgrade\.plans\.checkoutLabel(?:Recommended)?:/ })
    expect(paidAction).toBeDisabled()
  })

  it('routes checkout through the geo-forwarding BFF route, not a direct Stripe action', async () => {
    mockPlans = {
      monthly: { unitAmount: 999 },
      yearly: { unitAmount: 4999 },
      currency: 'usd',
      savingsPercent: 58,
      couponPercentOff: null,
    }
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ url: 'https://checkout.stripe.test/session' }),
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('location', { href: '' })

    render(<UpgradePage />)
    fireEvent.click(screen.getByRole('button', { name: /^upgrade\.plans\.checkoutLabel(?:Recommended)?:/ }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const call = fetchMock.mock.calls[0]
    const requestUrl = String(call?.[0])
    const requestInit = call?.[1] as RequestInit | undefined
    expect(requestUrl.startsWith('/api/subscriptions/checkout')).toBe(true)
    expect(requestInit?.method).toBe('POST')
    expect(new Headers(requestInit?.headers).get('X-Orbit-Held-Account-Id')).toBe('u1')
    expect(JSON.parse(requestInit?.body as string)).toEqual({
      interval: 'yearly',
    })
  })

  it('announces a checkout failure, and clears it when the next checkout starts', async () => {
    mockPlans = { monthly: { unitAmount: 999 }, yearly: { unitAmount: 4999 }, currency: 'usd', savingsPercent: 58, couponPercentOff: null }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(null, { status: 503 })))
    render(<UpgradePage />)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^upgrade\.plans\.checkoutLabel(?:Recommended)?:/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('toast.errors.server')
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    fireEvent.click(screen.getByRole('button', { name: /^upgrade\.plans\.checkoutLabel(?:Recommended)?:/ }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  })

  it('prevents a second paid checkout while the first request is pending', async () => {
    mockPlans = {
      monthly: { unitAmount: 999 },
      yearly: { unitAmount: 4999 },
      currency: 'usd',
      savingsPercent: 58,
      couponPercentOff: null,
    }
    let resolveCheckout:
      ((response: { ok: boolean; json: () => Promise<{ url?: string }> }) => void) | undefined
    const fetchMock = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCheckout = resolve
        }),
    )
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('location', { href: '' })

    render(<UpgradePage />)
    fireEvent.click(screen.getByRole('button', { name: /^upgrade\.plans\.checkoutLabel(?:Recommended)?:/ }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(screen.getByRole('button', { name: /^upgrade\.plans\.checkoutLabel(?:Recommended)?:/ })).toHaveAttribute(
        'aria-busy',
        'true',
      )
    })
    expect(screen.getByRole('radio', { name: /^upgrade\.plans\.monthly\.name/ })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /^upgrade\.plans\.checkoutLabel(?:Recommended)?:/ }))
    expect(fetchMock).toHaveBeenCalledTimes(1)

    resolveCheckout?.({ ok: true, json: async () => ({}) })
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /^upgrade\.plans\.checkoutLabel(?:Recommended)?:/ }),
      ).not.toBeDisabled()
    })
  })
})

function render(element: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return renderComponent(element, { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> })
}
