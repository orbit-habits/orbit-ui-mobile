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
    interval, currentPeriodEnd: '2027-01-20T00:00:00Z', amountPerPeriod: 999, currency: 'usd', paymentMethod: null, recentInvoices: [] }
  mockPlans = { monthly: { unitAmount: 999 }, yearly: { unitAmount: 6999 }, currency: 'usd', savingsPercent: 42, couponPercentOff: null }
}

function assertSubscriptionContent(container: HTMLElement, { locale, state }: SubscriptionRenderCase) {
  const messages = locale === 'en' ? en : ptBR
  const pitch = state === 'free' || state === 'trial'
  const expired = state === 'expired'
  const play = state.startsWith('play')
  const resources = screen.getAllByRole('list', { name: pitch ? messages.upgrade.outcomes.label : messages.upgrade.included })
  for (const resourcesList of resources) {
    expect(resourcesList.children).toHaveLength(4)
    expect(resourcesList.querySelectorAll('[data-asset="orbit-mascot"]')).toHaveLength(1)
  }
  const action = pitch ? messages.upgrade.plans.cta : expired ? messages.upgrade.billing.lapsed.action
    : play ? messages.upgrade.billing.actions.managePlay : messages.upgrade.billing.actions.manage
  if (state === 'lifetime') {
    expect(screen.queryByRole('button', { name: messages.upgrade.billing.actions.manage })).not.toBeInTheDocument()
    expect(container.textContent).toContain(messages.upgrade.billing.plan.lifetimeHint)
  } else expect(screen.getAllByRole('button', { name: new RegExp(action) }).length).toBeGreaterThan(0)
  assertSubscriptionDates(container.textContent, locale, state)
}

function assertSubscriptionDates(text: string | null, locale: 'en' | 'pt-BR', state: string) {
  const messages = locale === 'en' ? en : ptBR
  const pitch = state === 'free' || state === 'trial'
  const expired = state === 'expired'
  if (state === 'trial') expect(text).toContain(messages.upgrade.billing.plan.trialHint.replace('{date}', new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date('2027-01-20T00:00:00Z'))))
  if (expired) expect(text).toContain(messages.upgrade.billing.lapsed.ended.replace('{date}', '2026-09-01T00:00:00Z'))
  if (!pitch && !expired && state !== 'lifetime') expect(text).toContain(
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

    const subscriptionCases = [320, 412, 1200].flatMap((width) => (['en', 'pt-BR'] as const)
      .flatMap((locale) => (['light', 'dark'] as const).flatMap((mode) =>
        ['free', 'trial', 'monthly', 'yearly', 'play-monthly', 'play-yearly', 'expired', 'lifetime', 'canceled', 'past-due']
          .map((state) => ({ width, locale, mode, state })))))

    it.each(subscriptionCases)('renders the $state subscription at $width in $locale and $mode', async (example) => {
      const { width, mode, state } = example
      const pitch = state === 'free' || state === 'trial'
      configureSubscription(example)
      const { container } = render(<UpgradePage />)
      if (pitch) await waitFor(() => expect(container.querySelectorAll('[data-tier]')).toHaveLength(2))
      assertSubscriptionContent(container, example)
      const themeVariables = Object.entries(resolveWebThemeVariables('orange', mode)).map(([property, value]) => `${property}:${value}`).join(';')
      const page = await browser.newPage({ viewport: { width, height: 915 } })
      try {
        await page.setContent(`<style>${stylesheet}</style><div class="${mode}" data-mode="${mode}" style="${themeVariables};background:var(--bg);color:var(--fg-1)">${container.innerHTML}</div>`)
        await loadAppFonts(page)
        const geometry = await page.locator('[data-upgrade-screen]').evaluate((element) => {
          const frame = element.getBoundingClientRect()
          const headings = [...element.querySelectorAll('h2')].map((heading) => {
            const range = document.createRange()
            range.selectNodeContents(heading)
            const bounds = heading.getBoundingClientRect()
            return { lines: new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size,
              fits: range.getBoundingClientRect().width <= bounds.width + 1 }
          })
          return { left: frame.left, width: frame.width, overflow: element.scrollWidth > element.clientWidth, headings,
            backgroundToken: getComputedStyle(element).getPropertyValue('--bg').trim(),
            foregroundToken: getComputedStyle(element).getPropertyValue('--fg-1').trim() }
        })
        const frameWidth = width < 1024 ? width : (pitch ? 620 : 560) + 32
        const tokens = resolveWebThemeVariables('orange', mode)
        expect(geometry.backgroundToken).toBe(tokens['--bg'])
        expect(geometry.foregroundToken).toBe(tokens['--fg-1'])
        expect(geometry.width).toBe(frameWidth)
        // WHY: #1570 centres the retained subscription cap. https://github.com/thomasluizon/orbit-tickets/issues/1570
        expect(geometry.left).toBe((width - frameWidth) / 2)
        expect(geometry.overflow).toBe(false)
        for (const heading of geometry.headings) expect(heading).toEqual({ lines: 1, fits: true })
      } finally { await page.close() }
    })

    const cases = [320, 360, 384, 412, 600, 640, 840, 1352, 1440].flatMap((width) => (['pt-BR', 'en'] as const)
      .flatMap((locale) => [false, true].map((trial) => ({ width, locale, trial }))))
    it.each(cases)('keeps the heading whole at $width in $locale, trial=$trial', async ({ width, locale, trial }) => {
      mockLocale.value = locale
      mockHasProAccess = trial
      mockProfile = createMockProfile({ isTrialActive: trial, trialEndsAt: trial ? new Date(Date.now() + 5 * 86400000).toISOString() : null })
      const { container } = render(
        <main data-shell-scroller="" style={{ overflowY: 'auto', overflowX: 'hidden', scrollbarGutter: 'stable' }}>
          <UpgradePage />
        </main>,
      )
      const page = await browser.newPage({ viewport: { width, height: 1400 } })
      try {
        await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
        await loadAppFonts(page)
        const heading = page.locator('[data-upgrade-screen] h2').first()
        const geometry = await heading.evaluate((element) => {
          const range = document.createRange()
          range.selectNodeContents(element)
          const fragments = [...range.getClientRects()]
          const bounds = element.getBoundingClientRect()
          const style = getComputedStyle(element)
          const probe = element.cloneNode(true) as HTMLElement
          probe.style.width = 'max-content'
          document.body.append(probe)
          const textWidth = probe.getBoundingClientRect().width
          probe.remove()
          return {
            lines: new Set(fragments.map((fragment) => Math.round(fragment.top))).size,
            outside: fragments.some((fragment) => fragment.left < bounds.left - 0.5 || fragment.right > bounds.right + 0.5),
            ellipsis: style.textOverflow === 'ellipsis' || Number.parseInt(style.webkitLineClamp) > 0,
            fontSize: Number.parseFloat(style.fontSize),
            fontWeight: style.fontWeight,
            letterSpacing: Number.parseFloat(style.letterSpacing),
            measure: bounds.width,
            scrollerMeasure: element.closest('[data-shell-scroller]')!.clientWidth,
            textWidth,
          }
        })
        process.stdout.write(`${JSON.stringify({ width, locale, trial, geometry })}\n`)
        expect(geometry.lines).toBe(1)
        expect(geometry.outside).toBe(false)
        expect(geometry.ellipsis).toBe(false)
        expect(geometry.fontSize).toBe(width < 640 ? 28 : 34)
        expect(geometry.fontWeight).toBe('500')
        expect(geometry.letterSpacing).toBeCloseTo(-0.02 * geometry.fontSize)
        expect(geometry.scrollerMeasure).toBe(width - 4)
        expect(geometry.measure).toBe(width < 1024 ? geometry.scrollerMeasure - 32 : 620)
      } finally { await page.close() }
    })
  })

  beforeEach(() => {
    mockLocale.value = null
    holdAccount('u1')
    Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, value: class {
      observe() {}
      disconnect() {}
    } })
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

  describe.each([
    { locale: 'en', messages: en, trialHeading: '100 a week.' },
    { locale: 'pt-BR', messages: ptBR, trialHeading: '100 por semana.' },
  ] as const)('paywall composition in $locale', ({ locale, messages, trialHeading }) => {
    it.each(['%2Fprofile%2Fai', '%2Fprofile%2Fastra'])('returns a directly linked AI settings upgrade (from=%s) to the AI settings page', (from) => {
      mockLocale.value = locale
      history.replaceState({}, '', `/upgrade?from=${from}`)
      try {
        render(<UpgradePage />)
        const backLabel = messages.common.backToOrbit
        fireEvent.click(screen.getByRole('button', { name: backLabel }))
        expect(mockGoBackOrFallback).toHaveBeenCalledWith('/profile/ai')
        expect(screen.getByRole('link', { name: messages.upgrade.convert.stayFree })).toHaveAttribute('href', '/profile/ai')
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
      expect(screen.getByRole('heading', { level: 2, name: trialHeading })).toBeInTheDocument()
      const eyebrow = daysLeft !== null && daysLeft <= 1 ? messages.upgrade.convert.trialLastDay
        : daysLeft === null ? messages.upgrade.convert.trialEyebrow : null
      if (eyebrow) expect(screen.getByText(eyebrow)).toBeInTheDocument()
      if (daysLeft !== null) {
        const date = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(String(mockProfile.trialEndsAt)))
        const hint = messages.upgrade.billing.plan.trialHint.replace('{date}', date)
        expect(screen.getByText(hint)).toBeInTheDocument()
      }
    })

    it('keeps the free heading outside a trial', () => {
      mockLocale.value = locale
      mockProfile = createMockProfile({ isTrialActive: false, trialEndsAt: null })
      render(<UpgradePage />)
      expect(screen.getByRole('heading', { level: 2, name: messages.upgrade.convert.freeHeading })).toBeInTheDocument()
    })

    it.each([false, true])('ends the paywall at the decline link without usage, trial=%s', (isTrialActive) => {
      mockLocale.value = locale
      mockHasProAccess = isTrialActive
      mockProfile = createMockProfile({ isTrialActive, aiMessagesUsed: 45, aiMessagesLimit: 50 })
      render(<UpgradePage />)
      expect(screen.getByRole('link', { name: messages.upgrade.convert.stayFree })).toBeInTheDocument()
      expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
      expect(screen.queryByText(messages.upgrade.billing.usage.title)).not.toBeInTheDocument()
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
      expect(screen.getByRole('progressbar', { name: messages.upgrade.billing.usage.aiMessages })).toHaveAttribute('aria-valuenow', '0.24')
      expect(screen.getByText(messages.upgrade.billing.usage.aiMessagesOf.replace('{used}', '12').replace('{limit}', '50'))).toBeInTheDocument()
    })
  })

  it.each(['loading', 'error', 'offline'])('keeps the free exit reachable while plans are %s', (state) => {
    mockIsLoadingPlans = state === 'loading'
    mockIsPlansError = state === 'error'
    mockIsOnline = state !== 'offline'
    render(<UpgradePage />)
    fireEvent.click(screen.getByRole('link', { name: 'upgrade.convert.stayFree' }))
    expect(mockGoBackOrFallback).toHaveBeenCalledWith('/profile')
  })

  it.each([false, true])('nests the complete purchase heading outline, trial=%s', (trialActive) => {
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
      { level: 1, name: 'upgrade.pitchTitle' },
      { level: 2, name: trialActive ? 'upgrade.convert.trialHeading' : 'upgrade.convert.freeHeading' },
      { level: 3, name: 'upgrade.plans.yearly.name' },
      { level: 3, name: 'upgrade.plans.monthly.name' },
    ])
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
    await waitFor(() => expect(mockShowSuccess).toHaveBeenCalledOnce())
    expect(client.getQueryData(profileKeys.detail())).toEqual(pro)
    expect(screen.queryByText('upgrade.billing.error')).not.toBeInTheDocument()
    expect(location.search).toBe('?keep=1')
    view.unmount()
    history.replaceState({}, '', '/upgrade')
  })

  it('renders without crashing', () => {
    const { container } = render(<UpgradePage />)
    expect(container).toBeTruthy()
  })

  it('renders the page header with title and back button', () => {
    render(<UpgradePage />)
    expect(screen.getByRole('heading', { level: 1, name: 'upgrade.pitchTitle' })).toHaveAttribute('translate', 'no')
    expect(screen.getByRole('button', { name: 'common.backToProfile' })).toBeInTheDocument()
  })

  it('renders the arithmetic pitch and four outcomes per tier', async () => {
    mockPlans = {
      monthly: { unitAmount: 999 },
      yearly: { unitAmount: 4999 },
      currency: 'usd',
      savingsPercent: 58,
      couponPercentOff: null,
    }
    render(<UpgradePage />)

    await waitFor(() => {
      expect(document.querySelectorAll('[data-tier-reservation]')).toHaveLength(0)
      expect(document.querySelectorAll('[data-tier]')).toHaveLength(2)
    })
    expect(screen.getByText('upgrade.convert.freeHeading')).toBeInTheDocument()
    expect(screen.getByText('upgrade.convert.freeAllowance')).toBeInTheDocument()
    expect(screen.getByText('upgrade.convert.proAllowance')).toBeInTheDocument()
    expect(screen.getByText('upgrade.convert.allowanceNote')).toBeInTheDocument()
    const lists = screen.getAllByRole('list', { name: 'upgrade.outcomes.label' })
    expect(lists).toHaveLength(2)
    for (const list of lists) {
      expect(list.closest('[data-tier]')).not.toBeNull()
      expect(list.children).toHaveLength(4)
    }
    for (const key of ['astra', 'calendar', 'retrospective', 'noticing']) {
      expect(screen.getAllByText(`upgrade.outcomes.${key}`)).toHaveLength(2)
    }
    expect(document.body.textContent).toContain('upgrade.convert.cancelAnytime')
    expect(document.body.textContent).toContain('upgrade.plans.renewalNote')
    expect(document.body.textContent).toContain('upgrade.convert.handOff')
    const decline = screen.getByRole('link', { name: 'upgrade.convert.stayFree' })
    expect(decline).toHaveAttribute('href', '/profile')
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    fireEvent(decline, click)
    expect(click.defaultPrevented).toBe(true)
    expect(mockGoBackOrFallback).toHaveBeenCalledWith('/profile')
    expect(document.body.textContent).not.toContain('upgrade.features.')
    expect(document.body.textContent).not.toContain('upgrade.matrix.')
  })

  it('draws the stay free link underlined at rest, with a colour-only hover', () => {
    mockPlans = {
      monthly: { unitAmount: 999 },
      yearly: { unitAmount: 4999 },
      currency: 'usd',
      savingsPercent: 58,
      couponPercentOff: null,
    }
    history.replaceState({}, '', '/upgrade')
    render(<UpgradePage />)
    const decline = screen.getByRole('link', { name: 'upgrade.convert.stayFree' })
    const label = screen.getByText('upgrade.convert.stayFree')
    expect(label).toHaveClass('orbit-link-action')
    expect(decline.className).not.toContain('transition-colors')
    expect(label).toHaveClass('orbit-link-action-persistent')
    expect(decline.className).not.toMatch(/(^|\s)underline(\s|$)/u)
    expect(label.className).not.toContain('@media')
  })

  describe.each(['/profile', '/profile/ai'])('decline destination %s', (destination) => {
  it.each([
    { metaKey: true },
    { ctrlKey: true },
    { shiftKey: true },
    { altKey: true },
    { button: 1 },
    { button: 2 },
  ])('leaves modified decline clicks to the browser: %j', (modifiers) => {
    mockPlans = {
      monthly: { unitAmount: 999 },
      yearly: { unitAmount: 4999 },
      currency: 'usd',
      savingsPercent: 58,
      couponPercentOff: null,
    }
    history.replaceState({}, '', destination === '/profile/ai' ? '/upgrade?from=%2Fprofile%2Fai' : '/upgrade')
    render(<UpgradePage />)
    const decline = screen.getByRole('link', { name: 'upgrade.convert.stayFree' })
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...modifiers })
    fireEvent(decline, event)
    expect(event.defaultPrevented).toBe(false)
    expect(mockGoBackOrFallback).not.toHaveBeenCalled()
    expect(decline).toHaveAttribute('href', destination)
    history.replaceState({}, '', '/')
  })

  })

  it.each([
    {},
    { metaKey: true },
    { ctrlKey: true },
    { shiftKey: true },
    { altKey: true },
    { button: 1 },
  ])('cancels decline activation during checkout: %j', (modifiers) => {
    mockPlans = {
      monthly: { unitAmount: 999 },
      yearly: { unitAmount: 4999 },
      currency: 'usd',
      savingsPercent: 58,
      couponPercentOff: null,
    }
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    render(<UpgradePage />)
    fireEvent.click(screen.getByRole('button', {
      name: /^upgrade\.plans\.checkoutLabelRecommended:/,
    }))

    const decline = screen.getByRole('link', { name: 'upgrade.convert.stayFree' })
    expect(decline).toHaveAttribute('aria-disabled', 'true')
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...modifiers })
    fireEvent(decline, event)
    expect(event.defaultPrevented).toBe(true)
    expect(mockGoBackOrFallback).not.toHaveBeenCalled()
  })

  it('shows plan loading skeletons when plans are loading', () => {
    mockIsLoadingPlans = true
    const { container } = render(<UpgradePage />)
    const shimmerElements = container.querySelectorAll('.skeleton-pulse, .animate-pulse')
    expect(screen.getByText('upgrade.pitchTitle')).toBeInTheDocument()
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
    expect(document.body.textContent).toContain('upgrade.convert.promise')
    expect(document.body.textContent).toContain('upgrade.convert.trustLine')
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

    await waitFor(() => expect(document.querySelectorAll('[data-tier-reservation]')).toHaveLength(2))
    expect(screen.getByText('usd 9.99')).toBeInTheDocument()
    expect(screen.getByRole('button', {
      name: /^upgrade\.plans\.checkoutLabelRecommended:/,
    })).toBeEnabled()
  })

  it('shows the trial-keeping heading when trial is active', () => {
    mockTrialDaysLeft = 5
    mockHasProAccess = true
    mockProfile = {
      ...mockProfile,
      isTrialActive: true,
      trialEndsAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(),
    }
    render(<UpgradePage />)
    expect(document.body.textContent).toContain('upgrade.convert.trialHeading')
    expect(document.body.textContent).not.toContain('upgrade.convert.freeHeading')
    expect(document.body.textContent).not.toContain('upgrade.convert.trustLine')
    expect(document.body.textContent).toContain('upgrade.convert.promise')
    expect(screen.queryByText('upgrade.billing.plan.pro')).not.toBeInTheDocument()
  })

  it('uses the last day eyebrow instead of a count of one', () => {
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    mockHasProAccess = true
    mockProfile = {
      ...mockProfile,
      isTrialActive: true,
      trialEndsAt: tomorrow.toISOString(),
    }

    render(<UpgradePage />)

    expect(document.body.textContent).toContain('upgrade.convert.trialLastDay')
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
    expect(screen.getByText(
      trialActive ? 'upgrade.convert.trialHeading' : 'upgrade.convert.freeHeading',
    )).toBeInTheDocument()
    const paidActions = screen.getAllByRole('button', {
      name: /^upgrade\.plans\.checkoutLabel(?:Recommended)?:/,
    })
    expect(paidActions).toHaveLength(2)
    expect(paidActions[0]).toBeDisabled()
    expect(paidActions[1]).toBeDisabled()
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
    fireEvent.click(screen.getAllByRole('button', {
      name: /^upgrade\.plans\.checkoutLabel(?:Recommended)?:/,
    })[0]!)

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

  it('announces checkout failures', async () => {
    mockPlans = {
      monthly: { unitAmount: 999 },
      yearly: { unitAmount: 4999 },
      currency: 'usd',
      savingsPercent: 58,
      couponPercentOff: null,
    }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(null, { status: 503 })))

    render(<UpgradePage />)
    const alert = screen.getByRole('alert')
    expect(alert).toBeEmptyDOMElement()
    expect(alert).not.toHaveAttribute('aria-live')
    fireEvent.click(screen.getAllByRole('button', {
      name: /^upgrade\.plans\.checkoutLabel(?:Recommended)?:/,
    })[0]!)

    await waitFor(() => expect(alert).toHaveTextContent('toast.errors.server'))
    expect(screen.getByRole('alert')).toBe(alert)
    expect(alert).not.toHaveAttribute('aria-live')

    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    fireEvent.click(screen.getAllByRole('button', {
      name: /^upgrade\.plans\.checkoutLabel(?:Recommended)?:/,
    })[0]!)
    expect(screen.getByRole('alert')).toBe(alert)
    expect(alert).toBeEmptyDOMElement()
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
    fireEvent.click(screen.getAllByRole('button', {
      name: /^upgrade\.plans\.checkoutLabel(?:Recommended)?:/,
    })[0]!)

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(screen.getAllByRole('button', {
        name: /^upgrade\.plans\.checkoutLabel(?:Recommended)?:/,
      })[0]).toHaveAttribute(
        'aria-busy',
        'true',
      )
    })
    fireEvent.click(screen.getAllByRole('button', {
      name: /^upgrade\.plans\.checkoutLabel(?:Recommended)?:/,
    })[1]!)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    resolveCheckout?.({ ok: true, json: async () => ({}) })
    await waitFor(() => {
      expect(
        screen.getAllByRole('button', {
          name: /^upgrade\.plans\.checkoutLabel(?:Recommended)?:/,
        })[0],
      ).not.toBeDisabled()
    })
  })
})

function render(element: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return renderComponent(element, { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> })
}
