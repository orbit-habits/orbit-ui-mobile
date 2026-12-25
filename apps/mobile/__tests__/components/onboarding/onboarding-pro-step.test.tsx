import { testI18n } from '@/__tests__/support/i18n'
import { ScrollView } from 'react-native'
import { __setWindowDimensions, __resetTestHostConfig } from '../../../test-mocks/react-native'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import TestRenderer, { act, type ReactTestInstance } from 'react-test-renderer'
import { OverlayHost } from '@/components/ui/overlay-host'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import type { SubscriptionPlans } from '@orbit/shared/types/subscription'
import en from '@orbit/shared/i18n/en.json'
import { setAccountId } from '@/lib/account-scope'
import { OnboardingProStep, type OnboardingProExit } from '@/components/onboarding/onboarding-pro-step'

const plans: SubscriptionPlans = { monthly: { unitAmount: 999, currency: 'usd' }, yearly: { unitAmount: 6999, currency: 'usd' }, savingsPercent: 42, currency: 'usd', couponPercentOff: null }
const mocks = vi.hoisted(() => ({
  profile: undefined as ReturnType<typeof createMockProfile> | undefined,
  refetch: vi.fn(), online: true, locale: 'en', plansState: 'loaded', processing: false, restoring: false,
  errorKey: null as string | null, onPurchased: undefined as (() => Promise<void>) | undefined,
  purchase: vi.fn(), showSuccess: vi.fn(),
  productQueryState: 'ready', retryProducts: vi.fn(),
  realPlayBilling: false, connectionOutcome: 'false', reconnect: vi.fn(), fetchProducts: vi.fn(),
}))
function translate(key: string, parameters?: Record<string, unknown>): string {
  return testI18n.getFixedT(mocks.locale)(key, parameters)
}
vi.mock('@/lib/i18n', () => ({ i18n: { language: 'en' } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: translate, i18n: { language: mocks.locale } }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: mocks.profile, refetch: mocks.refetch }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: mocks.online }) }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showSuccess: mocks.showSuccess }) }))
vi.mock('@/hooks/use-subscription-plans', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/use-subscription-plans')>()),
  useSubscriptionPlans: () => ({ plans: mocks.plansState === 'loaded' ? plans : null, isLoading: mocks.plansState === 'loading', isError: mocks.plansState === 'error', refetch: vi.fn() }),
}))
vi.mock('@/hooks/store-billing-provider', async (importOriginal) => {
  const connection = await import('@/hooks/use-play-billing')
  const actual = await importOriginal<typeof import('@/hooks/store-billing-provider')>()
  return { ...actual, useStoreBilling: (options: { onPurchased: () => Promise<void> }) => {
    if (mocks.realPlayBilling) return connection.useStoreBillingConnection(options)
    mocks.onPurchased = options.onPurchased
    return { purchase: mocks.purchase, isProcessing: mocks.processing, errorKey: mocks.errorKey, clearError: vi.fn(), monthlyOffer: null, yearlyOffer: null, isRestoring: mocks.restoring, restorePurchases: vi.fn(), isLoadingProducts: mocks.productQueryState === 'loading', isProductsError: mocks.productQueryState === 'failed', retryProducts: mocks.retryProducts }
  } }
})
vi.mock('expo-iap', async (importOriginal) => ({
  ...await importOriginal<typeof import('expo-iap')>(),
  useIAP: (options: { onError?: (error: Error) => void }) => {
    const initialOptions = React.useRef(options)
    React.useEffect(() => {
      if (mocks.connectionOutcome === 'rejected') initialOptions.current.onError?.(new Error('Play initialization failed'))
    }, [])
    return { connected: false, subscriptions: [], fetchProducts: mocks.fetchProducts, requestPurchase: mocks.purchase, reconnect: mocks.reconnect }
  },
}))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'purple', currentTheme: 'dark' }) }))
vi.mock('@/components/ui/pill-button', () => ({ PillButton: (props: Record<string, unknown>) => React.createElement('PillButton', props) }))

vi.mock('@/components/onboarding/onboarding-actions-context', () => ({
  useOnboardingActions: () => ({ finishOnboarding: vi.fn(async () => {}) }),
  useOnboardingIsLive: () => true,
}))
vi.mock('@/lib/queued-api-mutation', () => ({ performQueuedApiMutation: vi.fn() }))
vi.mock('@/components/onboarding/onboarding-welcome', () => ({ OnboardingWelcome: () => null }))
vi.mock('@/components/onboarding/onboarding-remind', () => ({ OnboardingRemind: () => null }))
vi.mock('@/hooks/use-habit-suggestion', () => ({ useHabitSuggestion: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-push-notifications', () => ({ usePushNotifications: () => ({ isSupported: false }) }))

afterEach(() => { __resetTestHostConfig(); vi.useRealTimers() })

beforeEach(async () => {
  vi.clearAllMocks()
  vi.spyOn(AsyncStorage, 'setItem')
  await AsyncStorage.clear()
  setAccountId('account-1')
  mocks.profile = createMockProfile({ isTrialActive: false, hasProAccess: false, plan: 'free', trialEndsAt: null })
  mocks.refetch.mockResolvedValue({ data: mocks.profile, isError: false })
  mocks.online = true; mocks.locale = 'en'; mocks.plansState = 'loaded'; mocks.processing = false; mocks.restoring = false; mocks.errorKey = null
  mocks.productQueryState = 'ready'
  mocks.retryProducts.mockReset()
  mocks.realPlayBilling = false
  mocks.connectionOutcome = 'false'
  mocks.reconnect.mockReset().mockResolvedValue(false)
  mocks.fetchProducts.mockReset().mockResolvedValue(undefined)
})
function all(root: ReactTestInstance, type: string) { return root.findAll((node) => node.type === type) }
function text(root: ReactTestInstance): unknown[] { return all(root, 'Text').map((node) => node.props.children) }
function checkout(root: ReactTestInstance): ReactTestInstance { return all(root, 'PillButton').find((node) => String(node.props.accessibleName).startsWith(translate('upgrade.plans.checkoutLabel', { interval: '' }).trim()))! }
function callback(node: ReactTestInstance, name: string): () => void | Promise<void> { return Reflect.get(node.props, name) as () => void | Promise<void> }
function action(root: ReactTestInstance, label: string): ReactTestInstance {
  const element = root.findAll((node) => ((node.props.label ?? node.props.accessibilityLabel ?? node.props.children) === label || text(node).includes(label)) && (String(node.type) === 'PillButton' || node.props.accessibilityRole === 'link'))[0]
  expect(element).toBeDefined()
  return element!
}
async function mount() {
  const finish = vi.fn(() => Promise.resolve())
  const exit = React.createRef<OnboardingProExit>()
  let tree!: ReturnType<typeof TestRenderer.create>
  await act(async () => {
    const step = <OnboardingProStep onFinish={finish} ref={exit} />
    tree = TestRenderer.create(mocks.realPlayBilling ? <QueryClientProvider client={new QueryClient()}>{step}</QueryClientProvider> : step)
    await Promise.resolve()
  })
  return { tree, finish, exit }
}

describe('Android final Pro step', () => {
  it.each(['en', 'pt-BR'].flatMap((locale) => ['false', 'rejected'].map((outcome) => ({ locale, outcome }))))('retries a $outcome Play connection during onboarding in $locale', async ({ locale, outcome }) => {
    mocks.locale = locale
    vi.useFakeTimers()
    mocks.realPlayBilling = true
    mocks.connectionOutcome = outcome
    const { tree, finish } = await mount()
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(text(tree.root)).toContain(translate('upgrade.plans.error'))
    expect(tree.root.findAll((node) => String(node.type) === 'View' && node.props.testID === 'upgrade-tier-yearly')).toHaveLength(0)
    await act(() => callback(action(tree.root, translate('upgrade.plans.retry')), 'onClick')())
    expect(mocks.reconnect).toHaveBeenCalledOnce()
    expect(mocks.fetchProducts).not.toHaveBeenCalled()
    expect(mocks.purchase).not.toHaveBeenCalled()
    expect(finish).not.toHaveBeenCalled()
    await act(() => tree.update(<></>))
  })
  it.each(['en', 'pt-BR'])('keeps both loaded plans, the Pro outcomes and the three ways in %s', async (locale) => {
    mocks.locale = locale
    const { tree } = await mount()
    const step = tree.root.findAll((node) => String(node.type) === 'View' && node.props.testID === 'onboarding-step-paywall')[0]!
    const deals = step.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityRole === 'radio')
    expect(deals).toHaveLength(2)
    expect(deals.filter((deal) => (deal.props.accessibilityState as { checked: boolean }).checked)).toHaveLength(1)
    const outcomes = step.findAll((node) => String(node.type) === 'View' && node.props.accessibilityLabel === translate('upgrade.outcomes.label'))
    expect(outcomes).toHaveLength(1)
    for (const key of ['astra', 'calendar', 'retrospective', 'noticing']) {
      expect(text(outcomes[0]!).filter((value) => value === translate(`upgrade.outcomes.${key}`))).toHaveLength(1)
    }
    expect(all(step, 'PillButton'), 'subscribe, stay free and restore').toHaveLength(3)
    expect(checkout(step).props.disabled).toBe(false)
  })

  it('says that the save failed for a paid account, and gives another try and a way to the day', async () => {
    mocks.profile = createMockProfile({ isTrialActive: false, hasProAccess: true, plan: 'pro', trialEndsAt: null })
    mocks.refetch.mockResolvedValue({ data: mocks.profile, isError: false })
    const finish = vi.fn(() => Promise.resolve()).mockRejectedValueOnce(new Error('unavailable'))
    const leave = vi.fn()
    let tree!: ReturnType<typeof TestRenderer.create>
    await act(async () => { tree = TestRenderer.create(<OnboardingProStep onFinish={finish} onLeave={leave} />); await Promise.resolve() })
    await act(async () => { await Promise.resolve() })
    expect(text(tree.root)).toContain(translate('onboarding.flow.completionFailed'))
    await act(() => callback(action(tree.root, translate('onboarding.flow.done.seeDay')), 'onClick')())
    expect(leave).toHaveBeenCalledOnce()
    await act(async () => { await callback(action(tree.root, translate('upgrade.billing.retry')), 'onClick')() })
    expect(finish).toHaveBeenCalledTimes(2)
  })

  it('takes its window away while a page stands over it, and brings it back at the same step', async () => {
    let tree!: ReturnType<typeof TestRenderer.create>
    const flow = (covered: boolean) => <OverlayHost><OnboardingFlow finalStepOnly covered={covered} /></OverlayHost>
    const shown = () => tree.root.findAll((node) => typeof node.type !== 'string' && typeof node.props.onRequestClose === 'function')[0]!.props.visible as boolean
    await act(async () => { tree = TestRenderer.create(flow(false)); await Promise.resolve() })
    expect(shown()).toBe(true)
    await act(async () => { tree.update(flow(true)); await Promise.resolve() })
    expect(shown()).toBe(false)
    await act(async () => { tree.update(flow(false)); await Promise.resolve() })
    expect(shown()).toBe(true)
  })

  it.each(['en', 'pt-BR'])('shows the running trial and one action in %s', async (locale) => {
    mocks.locale = locale
    mocks.profile = createMockProfile({ isTrialActive: true, hasProAccess: true, plan: 'pro', trialEndsAt: new Date(Date.now() + 7 * 86400000).toISOString() })
    mocks.refetch.mockResolvedValue({ data: mocks.profile, isError: false })
    const { tree, finish } = await mount()
    expect(text(tree.root).join(' ')).not.toContain(', plural,')
    expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'onboarding-step-trial')).toHaveLength(1)
    expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'header').map((node) => node.props.accessibilityLabel)).toContain(translate('onboarding.flow.trial.title').replaceAll('|', ' '))
    const date = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(mocks.profile.trialEndsAt!))
    expect(text(tree.root).some((line) => typeof line === 'string' && line.endsWith(translate('upgrade.billing.plan.trialHint', { date })))).toBe(true)
    expect(all(tree.root, 'PillButton')).toHaveLength(1)
    await act(() => callback(action(tree.root, translate('onboarding.flow.done.seeDay')), 'onClick')())
    expect(finish).toHaveBeenCalledOnce()
  })

  it.each(['loading', 'error', 'offline', 'loaded'])('leaves the free plan step while plans are %s', async (state) => {
    mocks.plansState = state === 'offline' ? 'loaded' : state; mocks.online = state !== 'offline'
    const { tree, finish, exit } = await mount()
    expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'onboarding-step-paywall')).toHaveLength(1)
    if (state === 'loading' || state === 'error') {
      await act(() => exit.current?.exit())
      expect(finish).toHaveBeenCalledOnce()
      expect(AsyncStorage.setItem).toHaveBeenCalledWith('orbit_trial_expired_seen:account-1', '1')
      return
    }
    if (state === 'loaded') {
      const outcomes = tree.root.findAll((node) => String(node.type) === 'View' && node.props.accessibilityLabel === translate('upgrade.outcomes.label'))
      expect(outcomes).toHaveLength(1)
      for (const key of ['astra', 'calendar', 'retrospective', 'noticing']) expect(text(outcomes[0]!)).toContain(translate(`upgrade.outcomes.${key}`))
    }
    const decline = action(tree.root, en.upgrade.convert.stayFree)
    expect(decline.props.disabled).toBe(false)
    if (state === 'offline') expect(checkout(tree.root).props.disabled).toBe(true)
    await act(() => callback(decline, 'onClick')())
    expect(finish).toHaveBeenCalledOnce()
    expect(AsyncStorage.setItem).toHaveBeenCalledWith('orbit_trial_expired_seen:account-1', '1')
  })

  it.each([false, true])('finishes paid Pro without a pitch, lifetime=%s', async (lifetime) => {
    mocks.refetch.mockResolvedValue({ data: createMockProfile({ hasProAccess: !lifetime, isLifetimePro: lifetime, isTrialActive: false }), isError: false })
    const { tree, finish } = await mount()
    expect(finish).toHaveBeenCalledOnce()
    expect(tree.root.findAll((node) => String(node.props.testID).startsWith('onboarding-step-'))).toHaveLength(0)
    expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === translate('common.loading')).length, 'the plan screen waits behind a loading shape').toBeGreaterThan(0)
  })

  it('keeps a missing profile on the error surface with exit', async () => {
    mocks.profile = undefined; mocks.refetch.mockResolvedValue({ data: undefined, isError: true })
    const { tree, finish, exit } = await mount()
    expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'onboarding-step-paywall')).toHaveLength(0)
    expect(text(tree.root)).toContain(en.upgrade.orbitLine.billingError)
    expect(action(tree.root, en.upgrade.billing.retry), 'the retry stays').toBeDefined()
    await act(() => exit.current?.exit())
    expect(finish).toHaveBeenCalledOnce()
  })

  it('uses the free plan returned when the trial ended', async () => {
    mocks.profile = createMockProfile({ isTrialActive: true, hasProAccess: true, trialEndsAt: new Date(Date.now() - 86400000).toISOString() })
    const { tree } = await mount()
    expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'onboarding-step-paywall')).toHaveLength(1)
  })

  it('leaves a cancelled purchase open without an error', async () => {
    const { tree, finish } = await mount()
    await act(async () => callback(checkout(tree.root), 'onClick')())
    expect(mocks.purchase).toHaveBeenCalledOnce()
    expect(finish).not.toHaveBeenCalled()
    expect(mocks.showSuccess).not.toHaveBeenCalled()
  })

  it('finishes and shows the done toast after the billing refresh callback', async () => {
    const { finish } = await mount()
    await act(async () => mocks.onPurchased?.())
    expect(finish).toHaveBeenCalledOnce()
    expect(mocks.showSuccess).toHaveBeenCalledWith(en.upgrade.purchaseSuccess)
  })

  it('blocks the back exit and decline during a purchase', async () => {
    mocks.processing = true
    const { tree, exit, finish } = await mount()
    expect(action(tree.root, en.upgrade.convert.stayFree).props.disabled).toBe(true)
    await act(() => exit.current?.exit())
    expect(finish).not.toHaveBeenCalled()
  })

  it.each(['free', 'trial'] as const)('leaves the %s step while the store looks for earlier purchases', async (plan) => {
    mocks.restoring = true
    if (plan === 'trial') mocks.profile = createMockProfile({ isTrialActive: true, hasProAccess: true, plan: 'pro', trialEndsAt: new Date(Date.now() + 7 * 86400000).toISOString() })
    mocks.refetch.mockResolvedValue({ data: mocks.profile, isError: false })
    const { tree, exit, finish } = await mount()
    if (plan === 'free') expect(action(tree.root, en.upgrade.convert.stayFree).props.disabled).toBe(false)
    await act(() => exit.current?.exit('/progress'))
    expect(finish).toHaveBeenCalledExactlyOnceWith('/progress')
  })

  it('says beside the exit that the save failed, and leaves on the next press', async () => {
    mocks.profile = createMockProfile({ isTrialActive: true, hasProAccess: true, plan: 'pro', trialEndsAt: new Date(Date.now() + 7 * 86400000).toISOString() })
    mocks.refetch.mockResolvedValue({ data: mocks.profile, isError: false })
    const { tree, finish } = await mount()
    finish.mockRejectedValueOnce(new Error('unavailable'))
    const footer = tree.root
    await act(async () => { await callback(action(footer, en.onboarding.flow.done.seeDay), 'onClick')() })
    expect(text(footer)).toContain(en.onboarding.flow.completionFailed)
    await act(async () => { await callback(action(footer, en.onboarding.flow.done.seeDay), 'onClick')() })
    expect(finish).toHaveBeenCalledTimes(2)
    expect(text(footer)).not.toContain(en.onboarding.flow.completionFailed)
  })
})

it.each(['en', 'pt-BR'])('keeps the exit of the trial step under its scroller at 375 x 667 in %s', async (locale) => {
  __setWindowDimensions({ width: 375, height: 667, scale: 2, fontScale: 1 })
  mocks.locale = locale
  mocks.profile = createMockProfile({ isTrialActive: true, hasProAccess: true, plan: 'pro', trialEndsAt: new Date(Date.now() + 7 * 86400000).toISOString() })
  mocks.refetch.mockResolvedValue({ data: mocks.profile, isError: false })
  let tree!: ReturnType<typeof TestRenderer.create>
  await act(async () => { tree = TestRenderer.create(<OverlayHost><OnboardingFlow finalStepOnly /></OverlayHost>); await Promise.resolve() })
  try {
    const scrollers = tree.root.findAll((node) => node.type === ScrollView)
    expect(scrollers.length, 'the words scroll').toBeGreaterThan(0)
    expect(scrollers.flatMap((scroller) => all(scroller, 'PillButton'))).toHaveLength(0)
    const ways = all(tree.root, 'PillButton')
    expect(ways.map((button) => button.props.children)).toEqual([translate('onboarding.flow.done.seeDay')])
  } finally {
    await act(() => tree.unmount())
  }
})
