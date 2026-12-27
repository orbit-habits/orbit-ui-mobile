import { createTranslator } from 'next-intl'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import React from 'react'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { getTrialDaysLeft } from '@orbit/shared/utils'
import en from '@orbit/shared/i18n/en.json'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import { subscriptionPlansFixture } from '@/test-support/hermetic/mock-api/fixtures/subscription-plans'
import { holdAccount } from '@/__tests__/support/account-change'
import { plural } from '@orbit/shared/utils/plural'
import { OnboardingProStep, type OnboardingProExit } from '@/components/onboarding/onboarding-pro-step'

const mocks = vi.hoisted(() => ({
  profile: undefined as ReturnType<typeof createMockProfile> | undefined,
  refetch: vi.fn(), online: true, locale: 'en', plansState: 'loaded',
  checkout: vi.fn(), checkoutLoading: null as 'monthly' | 'yearly' | null,
  beforeRedirect: undefined as (() => Promise<void>) | undefined,
}))
vi.mock('next-intl', async (importOriginal) => ({ ...await importOriginal<typeof import('next-intl')>(), useLocale: () => mocks.locale, useTranslations: (namespace?: string) => (key: string, parameters?: Record<string, unknown>) => translate(namespace ? `${namespace}.${key}` : key, parameters) }))
function translate(key: string, parameters?: Record<string, unknown>): string {
  const t = createTranslator({ locale: mocks.locale, messages: mocks.locale === 'pt-BR' ? ptBr : en })
  return t(key as Parameters<typeof t>[0], parameters as Record<string, string | number>)
}
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: mocks.profile, refetch: mocks.refetch }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: mocks.online }) }))
vi.mock('@/hooks/use-subscription-plans', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/use-subscription-plans')>()),
  useSubscriptionPlans: () => ({ plans: mocks.plansState === 'loaded' ? subscriptionPlansFixture : null, isLoading: mocks.plansState === 'loading', isError: mocks.plansState === 'error', discountedAmount: (amount: number) => amount, refetch: vi.fn() }),
}))
vi.mock('@/hooks/use-stripe-checkout', () => ({ useStripeCheckout: (beforeRedirect: () => Promise<void>) => { mocks.beforeRedirect = beforeRedirect; return { checkout: mocks.checkout, checkoutLoading: mocks.checkoutLoading, checkoutError: '' } } }))

vi.mock('@/components/onboarding/onboarding-actions-context', () => ({
  useOnboardingActions: () => ({ finishOnboarding: vi.fn(async () => {}) }),
  useOnboardingIsLive: () => true,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }))
vi.mock('@/hooks/use-habit-suggestion', () => ({ useHabitSuggestion: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-push-notification-preferences', () => ({ usePushNotificationPreferences: () => ({ supported: false }) }))

beforeEach(() => {
  vi.clearAllMocks()
  holdAccount('account-1')
  localStorage.clear()
  mocks.profile = createMockProfile({ hasProAccess: false, isTrialActive: false, isLifetimePro: false, plan: 'free', trialEndsAt: null })
  mocks.refetch.mockResolvedValue({ data: mocks.profile, isError: false })
  mocks.online = true; mocks.locale = 'en'; mocks.plansState = 'loaded'; mocks.checkoutLoading = null
})

async function mount(profile = mocks.profile) {
  mocks.profile = profile
  const finish = vi.fn(async () => {})
  const exit = React.createRef<OnboardingProExit>()
  const view = render(<OnboardingProStep onFinish={finish} ref={exit} />)
  await waitFor(() => expect(view.container.querySelector('section[aria-busy="true"]')).toBeNull())
  return { ...view, finish, exit }
}

const tiers = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLElement>('button[data-tier]'))
const trialProfile = () => createMockProfile({ hasProAccess: true, isTrialActive: true, trialEndsAt: new Date(Date.now() + 7 * 86400000).toISOString(), plan: 'pro' })

describe('Onboarding final Pro step', () => {
  it.each(['en', 'pt-BR'])('offers the yearly and the monthly plan as two options and one subscribe action in %s', async (locale) => {
    mocks.locale = locale
    const view = await mount()
    await waitFor(() => {
      expect(tiers(view.container)).toHaveLength(2)
    })
    const [yearly, monthly] = tiers(view.container) as [HTMLElement, HTMLElement]
    expect([yearly.dataset.tier, monthly.dataset.tier]).toEqual(['yearly', 'monthly'])
    expect(yearly).toBeChecked()
    expect(monthly).not.toBeChecked()
    fireEvent.click(monthly)
    expect(monthly).toBeChecked()
    expect(yearly).not.toBeChecked()
    expect(screen.getAllByRole('button', { name: /Subscribe|Assinar/ })).toHaveLength(1)
    expect(screen.getByRole('button', { name: /Subscribe|Assinar/ })).toBeEnabled()
    const outcomes = screen.getByRole('list', { name: translate('upgrade.outcomes.label') })
    expect(within(outcomes).getAllByRole('listitem')).toHaveLength(4)
    for (const key of ['ai', 'calendar', 'retrospective', 'noticing']) {
      expect(within(outcomes).getByText(translate(`upgrade.outcomes.${key}`))).toBeInTheDocument()
    }
  })

  it.each(['en', 'pt-BR'])('shows the trial moment with its dates and one action in %s', async (locale) => {
    mocks.locale = locale
    const end = new Date(Date.now() + 7 * 86400000).toISOString()
    const profile = createMockProfile({ hasProAccess: true, isTrialActive: true, trialEndsAt: end, plan: 'pro' })
    mocks.refetch.mockResolvedValue({ data: profile, isError: false })
    const view = await mount(profile)
    expect(view.container.textContent).not.toContain(', plural,')
    expect(view.container.querySelector('[data-onboarding-step="trial"]')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(translate('onboarding.flow.trial.title').replace('|', ' '))
    const date = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(end))
    expect(view.container).toHaveTextContent(translate('upgrade.billing.plan.trialHint', { date }))
    expect(view.container).toHaveTextContent(translate('onboarding.flow.trial.body'))
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(tiers(view.container)).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: translate('onboarding.flow.done.seeDay') }))
    await waitFor(() => expect(view.finish).toHaveBeenCalledOnce())
  })

  it('says on the trial moment that the save failed, and leaves on the next press', async () => {
    const profile = trialProfile()
    mocks.refetch.mockResolvedValue({ data: profile, isError: false })
    const view = await mount(profile)
    view.finish.mockRejectedValueOnce(new Error('unavailable'))
    fireEvent.click(screen.getByRole('button', { name: en.onboarding.flow.done.seeDay }))
    await waitFor(() => expect(view.container).toHaveTextContent(en.onboarding.flow.completionFailed))
    fireEvent.click(screen.getByRole('button', { name: en.onboarding.flow.done.seeDay }))
    await waitFor(() => expect(view.finish).toHaveBeenCalledTimes(2))
    expect(view.container).not.toHaveTextContent(en.onboarding.flow.completionFailed)
  })

  it('says on the paywall that the save failed', async () => {
    const view = await mount()
    view.finish.mockRejectedValueOnce(new Error('unavailable'))
    fireEvent.click(screen.getByRole('link', { name: en.upgrade.convert.stayFree }))
    await waitFor(() => expect(view.container).toHaveTextContent(en.onboarding.flow.completionFailed))
  })

  it.each(['error', 'offline', 'loaded'])('keeps the paywall decline in %s', async (state) => {
    mocks.plansState = state === 'offline' ? 'loaded' : state; mocks.online = state !== 'offline'
    const view = await mount()
    expect(view.container.querySelector('[data-onboarding-step="paywall"]')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
    if (state === 'offline') for (const button of screen.getAllByRole('button', { name: /Subscribe/ })) expect(button).toBeDisabled()
    if (state === 'loaded') {
      await waitFor(() => {
        expect(tiers(view.container)).toHaveLength(2)
      })
      expect(screen.getAllByRole('button', { name: /Subscribe/ })).toHaveLength(1)
      expect(screen.getByRole('list', { name: translate('upgrade.outcomes.label') }).children).toHaveLength(4)
    }
    fireEvent.click(screen.getByRole('link', { name: en.upgrade.convert.stayFree }))
    await waitFor(() => expect(view.finish).toHaveBeenCalledOnce())
    expect(localStorage.getItem('orbit_trial_expired_seen:account-1')).toBe('1')
  })

  it.each([false, true])('finishes paid Pro without pitching, lifetime=%s', async (lifetime) => {
    mocks.refetch.mockResolvedValue({ data: createMockProfile({ hasProAccess: !lifetime, isTrialActive: false, isLifetimePro: lifetime }), isError: false })
    const finish = vi.fn(async () => {})
    const { container } = render(<OnboardingProStep onFinish={finish} />)
    await waitFor(() => expect(finish).toHaveBeenCalledOnce())
    expect(container.querySelector('[data-onboarding-step]')).toBeNull()
  })

  it('says that the save failed for a paid account, and gives another try and a way to the day', async () => {
    mocks.refetch.mockResolvedValue({ data: createMockProfile({ hasProAccess: true, isTrialActive: false }), isError: false })
    const finish = vi.fn(async () => {}).mockRejectedValueOnce(new Error('unavailable'))
    const leave = vi.fn()
    render(<OnboardingProStep onFinish={finish} onLeave={leave} />)
    await waitFor(() => expect(screen.getByText(en.onboarding.flow.completionFailed)).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: en.onboarding.flow.done.seeDay }))
    expect(leave).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: en.upgrade.billing.retry }))
    await waitFor(() => expect(finish).toHaveBeenCalledTimes(2))
  })

  it('uses the refreshed free plan after a trial expires', async () => {
    mocks.profile = createMockProfile({ hasProAccess: true, isTrialActive: true, trialEndsAt: new Date(Date.now() + 86400000).toISOString() })
    const view = await mount()
    expect(view.container.querySelector('[data-onboarding-step="paywall"]')).toBeInTheDocument()
  })

  it('does not trust an expired trial in a failed refresh cache', async () => {
    mocks.profile = createMockProfile({ hasProAccess: true, isTrialActive: true, trialEndsAt: new Date(Date.now() - 86400000).toISOString() })
    mocks.refetch.mockResolvedValue({ data: mocks.profile, isError: true })
    const view = await mount()
    expect(view.container.querySelector('[data-onboarding-step="paywall"]')).toBeInTheDocument()
  })

  it('keeps an unknown plan on the error surface with retry, and the exit handle still finishes', async () => {
    mocks.profile = undefined
    mocks.refetch.mockResolvedValue({ data: undefined, isError: true })
    const view = await mount(undefined)
    expect(view.container.querySelector('[data-onboarding-step="paywall"]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: en.upgrade.billing.retry }))
    await waitFor(() => expect(mocks.refetch).toHaveBeenCalledTimes(2))
    act(() => view.exit.current?.exit())
    await waitFor(() => expect(view.finish).toHaveBeenCalledOnce())
  })

  it('keeps a button to stay free on the error surface of an unknown plan', async () => {
    mocks.profile = undefined
    mocks.refetch.mockResolvedValue({ data: undefined, isError: true })
    const view = await mount(undefined)
    fireEvent.click(screen.getByRole('button', { name: en.upgrade.convert.stayFree }))
    await waitFor(() => expect(view.finish).toHaveBeenCalledOnce())
  })

  it('locks decline, tiers, subscribe and the exit handle during checkout', async () => {
    mocks.checkoutLoading = 'yearly'
    const view = await mount()
    expect(screen.getByRole('link', { name: en.upgrade.convert.stayFree })).toHaveAttribute('aria-disabled', 'true')
    for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled()
    act(() => view.exit.current?.exit('/calendar'))
    expect(view.finish).not.toHaveBeenCalled()
  })

  it('marks completion before the shared checkout hook redirects', async () => {
    const view = await mount()
    await act(async () => { await mocks.beforeRedirect?.() })
    expect(view.finish).toHaveBeenCalledOnce()
    expect(localStorage.getItem('orbit_trial_expired_seen:account-1')).toBe('1')
  })
})

describe('owning onboarding pitch geometry', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  const heading = '[data-onboarding-step] h1'
  const measure = (selector: string) => (page: Awaited<ReturnType<Browser['newPage']>>) => page.locator(selector).first().evaluate((element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const fragments = [...range.getClientRects()]
    const bounds = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    return {
      outside: fragments.some((fragment) => fragment.left < bounds.left - 0.5 || fragment.right > bounds.right + 0.5),
      ellipsis: style.textOverflow === 'ellipsis' || Number.parseInt(style.webkitLineClamp) > 0,
      clipped: [style.overflowX, style.overflowY].some((overflow) => overflow === 'hidden' || overflow === 'clip'),
      whiteSpace: style.whiteSpace, left: bounds.left, right: bounds.right, height: bounds.height,
      page: document.documentElement.scrollWidth - innerWidth,
    }
  })

  const cases = [360, 1440].flatMap((width) => ['pt-BR', 'en']
    .flatMap((locale) => [false, true].map((trial) => ({ width, locale, trial }))))
  it.each(cases)('keeps the final-step heading whole and inside the screen at $width in $locale, trial=$trial', async ({ width, locale, trial }) => {
    mocks.locale = locale
    mocks.profile = createMockProfile({ hasProAccess: trial, isTrialActive: trial, plan: trial ? 'pro' : 'free', trialEndsAt: trial ? new Date(Date.now() + 7 * 86400000).toISOString() : null })
    mocks.refetch.mockResolvedValue({ data: mocks.profile, isError: false })
    render(<OnboardingFlow finalStepOnly />)
    await screen.findByRole('heading', { level: 1 })
    const page = await browser.newPage({ viewport: { width, height: 1400 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${document.body.innerHTML}`)
      await loadAppFonts(page)
      const geometry = await measure(heading)(page)
      process.stdout.write(`${JSON.stringify({ width, locale, trial, geometry })}\n`)
      expect(geometry.outside).toBe(false)
      expect(geometry.ellipsis).toBe(false)
      expect(geometry.clipped).toBe(false)
      expect(geometry.whiteSpace).toBe('normal')
      expect(geometry.left).toBeGreaterThanOrEqual(0)
      expect(geometry.right).toBeLessThanOrEqual(width)
      expect(geometry.page).toBeLessThanOrEqual(0)
      await page.locator(heading).first().evaluate((element) => {
        (element as HTMLElement).style.fontSize = `${Number.parseFloat(getComputedStyle(element).fontSize) * 2}px`
      })
      const grown = await measure(heading)(page)
      expect(grown.outside).toBe(false)
      expect(grown.clipped).toBe(false)
      expect(grown.height).toBeGreaterThan(geometry.height)
    } finally { await page.close() }
  })
})
