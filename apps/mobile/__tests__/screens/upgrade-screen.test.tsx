import { Platform, View, type AppStateStatus } from 'react-native'
import { __setWindowDimensions } from '@/test-mocks/react-native'
import { measureProfileRow } from '@/__tests__/support/profile-row-geometry'
import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRequire } from 'node:module'
import appJson from '../../app.json'
import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { testI18n } from '@/__tests__/support/i18n'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { stackFixture as StackRouter, tabFixture as TabRouter } from '@/test-support/navigation-fixture'
import { CommonActions, StackActions } from 'expo-router/build/react-navigation/routers/index'
import type { SubscriptionPlans } from '@orbit/shared/types/subscription'
import { plainTitle, plural } from '@orbit/shared/utils'
import { splitTitle } from '@orbit/shared/utils/split-title'

import UpgradeScreen from '@/app/upgrade'
import { StoreBillingProvider } from '@/hooks/store-billing-provider'
import { useAuthStore } from '@/stores/auth-store'
import { setAccountId } from '@/lib/account-scope'

const requireConfig = createRequire(import.meta.url)
const createConfig = requireConfig('../../app.config.js') as () => typeof appJson.expo

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
vi.setSystemTime(PINNED_TEST_TIME)
beforeEach(() => vi.setSystemTime(PINNED_TEST_TIME))
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

const TestRenderer = require('react-test-renderer')

type TestNode = {
  type: unknown
  props: Record<string, unknown>
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[]
}

const mocks = vi.hoisted(() => ({
  expoConfig: null as typeof appJson.expo | null,
  apiClient: vi.fn(),
  openURL: vi.fn(),
  manageApple: vi.fn().mockResolvedValue([]),
  appStateListeners: new Set<(state: AppStateStatus) => void>(),
  showSuccess: vi.fn(),
  isOnline: true,
  realPlayBilling: false,
  connectionOutcome: 'false',
  connected: false,
  getPendingTransactionsIOS: vi.fn(),
  getAvailablePurchases: vi.fn(),
  syncIOS: vi.fn(),
  reconnect: vi.fn(),
  fetchProducts: vi.fn(),
  locale: 'en',
  mode: 'dark',
  from: undefined as string | undefined,
  hasProAccess: false,
  trialDaysLeft: 5,
  profile: null as ReturnType<typeof createMockProfile> | null,
  plans: {
    monthly: { unitAmount: 999, currency: 'usd' },
    yearly: { unitAmount: 6999, currency: 'usd' },
    savingsPercent: 42, couponPercentOff: null as number | null, currency: 'usd',
  } satisfies SubscriptionPlans,
  billing: undefined as Record<string, unknown> | undefined,
  statusLoading: false,
  statusError: false,
  billingLoading: false,
  billingError: false,
  lapseReason: null as 'canceled' | 'payment_failed' | 'expired' | null,
  subscriptionEndedAtUtc: null as string | null,
  realNavigation: false,
  navigationState: null as ReturnType<ReturnType<typeof StackRouter>['getInitialState']> | null,
  router: { canDismiss: vi.fn(() => false), dismiss: vi.fn(), dismissTo: vi.fn(), push: vi.fn() },
  goBack: vi.fn(),
  refetchPlans: vi.fn(() => Promise.resolve()),
  refetchBilling: vi.fn(() => Promise.resolve()),
  refetchStatus: vi.fn(() => Promise.resolve()),
  playBilling: {
    isLoadingProducts: false,
    isProductsError: false,
    retryProducts: vi.fn(),
    isProcessing: false,
    errorKey: '',
    clearError: vi.fn(),
    purchase: vi.fn(() => Promise.resolve()),
    restorePurchases: vi.fn(() => Promise.resolve()),
    yearlyOffer: { displayPrice: 'R$99' },
    monthlyOffer: { displayPrice: 'R$12' },
    isReferralPricing: false,
    isRestoring: false,
  },
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: testI18n.t,
    i18n: { language: mocks.locale },
  }),
}))

vi.mock('expo-constants', () => ({ default: { get expoConfig() { return mocks.expoConfig } } }))

vi.mock('expo-router', async (original) => ({ ...await original<typeof import('expo-router')>(),
  useLocalSearchParams: () => ({ from: mocks.from }),
  useRouter: () => mocks.router,
  useRootNavigationState: () => mocks.navigationState,
}))

vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-native')>()
  return {
    ...actual,
    AppState: {
      addEventListener: (_event: 'change', listener: (state: AppStateStatus) => void) => {
        mocks.appStateListeners.add(listener)
        return { remove: () => { mocks.appStateListeners.delete(listener) } }
      },
    },
    Linking: { openURL: (...args: unknown[]) => mocks.openURL(...args) },
  }
})

vi.mock('react-native-safe-area-context', async (importOriginal) => ({
  ...await importOriginal<typeof import('react-native-safe-area-context')>(),
  SafeAreaView: (props: React.ComponentProps<typeof View>) => <View {...props} />,
}))

vi.mock('@/lib/api-client', () => ({
  apiClient: (...args: unknown[]) => mocks.apiClient(...args),
}))
vi.mock('@/hooks/use-offline', () => ({
  useOffline: () => ({ isOnline: mocks.isOnline }),
}))
vi.mock('@/hooks/use-go-back-or-fallback', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/use-go-back-or-fallback')>()
  return { useGoBackOrFallback: () => mocks.realNavigation ? actual.useGoBackOrFallback() : mocks.goBack }
})
vi.mock('@/hooks/use-billing', () => ({
  useBilling: () => ({
    billing: mocks.billing,
    isLoading: mocks.billingLoading,
    isError: mocks.billingError,
    refetch: mocks.refetchBilling,
  }),
}))
vi.mock('@/hooks/store-billing-provider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/store-billing-provider')>()
  return { ...actual, useStoreBilling: (options: Parameters<typeof actual.useStoreBilling>[0]) =>
    mocks.realPlayBilling ? actual.useStoreBilling(options) : mocks.playBilling }
})
vi.mock('@/lib/store-products', () => ({ APP_STORE_PRODUCT_IDS: { monthly: 'orbit.monthly', yearly: 'orbit.yearly' } }))
vi.mock('expo-iap', async (importOriginal) => ({
  ...await importOriginal<typeof import('expo-iap')>(),
  showManageSubscriptionsIOS: mocks.manageApple,
  getPendingTransactionsIOS: mocks.getPendingTransactionsIOS,
  getAvailablePurchases: mocks.getAvailablePurchases,
  syncIOS: mocks.syncIOS,
  useIAP: (options: { onError?: (error: Error) => void }) => {
    const initialOptions = React.useRef(options)
    React.useEffect(() => {
      if (mocks.connectionOutcome === 'rejected') initialOptions.current.onError?.(new Error('Play initialization failed'))
    }, [])
    return { connected: mocks.connected, subscriptions: mocks.connected ? [{ id: 'orbit.monthly', displayPrice: '$4.99', price: 4.99, currency: 'USD' }, { id: 'orbit.yearly', displayPrice: '$39.99', price: 39.99, currency: 'USD' }] : [], fetchProducts: mocks.fetchProducts, requestPurchase: mocks.playBilling.purchase, reconnect: mocks.reconnect }
  },
}))
vi.mock('@/hooks/use-subscription-plans', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/hooks/use-subscription-plans')>(),
  useSubscriptionPlans: () => ({
    plans: mocks.plans,
    isLoading: false,
    isError: false,
    refetch: mocks.refetchPlans,
  }),
}))
vi.mock('@/hooks/use-subscription-status', () => ({
  useSubscriptionStatus: () => ({
    status: mocks.profile
      ? {
          plan: mocks.hasProAccess ? 'pro' : 'free',
          hasProAccess: mocks.hasProAccess,
          isTrialActive: mocks.profile.isTrialActive,
          trialEndsAt: mocks.profile.trialEndsAt,
          planExpiresAt: mocks.profile.planExpiresAt,
          aiMessagesUsed: mocks.profile.aiMessagesUsed,
          aiMessagesLimit: mocks.profile.aiMessagesLimit,
          isLifetimePro: mocks.profile.isLifetimePro,
          subscriptionInterval: mocks.profile.subscriptionInterval ?? null,
          source: mocks.profile.subscriptionSource ?? null,
          billingProvider: mocks.profile.billingProvider,
          lapseReason: mocks.lapseReason,
          subscriptionEndedAtUtc: mocks.subscriptionEndedAtUtc,
        }
      : null,
    isLoading: mocks.statusLoading,
    isError: mocks.statusError,
    refetch: mocks.refetchStatus,
  }),
}))
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: mocks.profile }),
  useHasProAccess: () => mocks.hasProAccess,
}))
vi.mock('@/hooks/use-app-toast', () => ({
  useAppToast: () => ({ showSuccess: mocks.showSuccess }),
}))

vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'orange', currentTheme: mocks.mode }),
}))

async function renderScreen() {
  let tree: { root: TestNode; unmount: () => void; toJSON: () => Parameters<typeof measureProfileRow>[0] } | undefined
  await TestRenderer.act(async () => {
    tree = TestRenderer.create(mocks.realPlayBilling
      ? <QueryClientProvider client={new QueryClient()}><StoreBillingProvider><UpgradeScreen /></StoreBillingProvider></QueryClientProvider>
      : <UpgradeScreen />)
    await Promise.resolve()
  })
  return tree!
}

function findByType(root: TestNode, type: string) {
  return root.findAll((node) => node.type === type)[0]!
}

function flat(children: unknown): string {
  if (Array.isArray(children)) return children.map(flat).join('')
  return typeof children === 'string' || typeof children === 'number' ? String(children) : ''
}

type Tree = Awaited<ReturnType<typeof renderScreen>>

const headings = (tree: Tree) => tree.root.findAll((node) => node.type === 'View' && node.props.accessibilityRole === 'header').map((node) => node.props.accessibilityLabel as string)
const textCount = (tree: Tree, text: string) => tree.root.findAll((node) => node.type === 'Text' && flat(node.props.children) === text).length
const control = (tree: Tree, name: string) => tree.root.findAll((node) => node.type === 'Pressable'
  && (node.props.accessibilityLabel === name || node.findAll((child) => child.type === 'Text' && flat(child.props.children) === name).length > 0)).at(-1)
const isOff = (node: TestNode | undefined) => Boolean(node && (node.props.disabled || (node.props.accessibilityState as { disabled?: boolean } | undefined)?.disabled))
const isBusy = (node: TestNode | undefined) => Boolean((node?.props.accessibilityState as { busy?: boolean } | undefined)?.busy)
const isSelected = (node: TestNode | undefined) => node?.props.accessibilityRole === 'radio' && Boolean((node.props.accessibilityState as { checked?: boolean } | undefined)?.checked)
const press = (node: TestNode | undefined) => TestRenderer.act(async () => { (node!.props.onPress as () => void)(); await Promise.resolve(); await Promise.resolve() })
const unmount = (tree: Tree) => TestRenderer.act(() => tree.unmount())
const plan = (key: 'monthly' | 'yearly') => testI18n.t(`upgrade.plans.${key}.name`)
const checkoutLabel = () => testI18n.t('upgrade.plans.checkoutLabelRecommended', { interval: plan('yearly') })
const checkoutName = (key: 'monthly' | 'yearly' = 'yearly') => testI18n.t('upgrade.plans.checkoutLabel', { interval: plan(key).toLowerCase() })
const dealOf = (tree: Tree, key: 'monthly' | 'yearly') => tree.root.findAll((node) => node.type === 'Pressable' && ((node.props.accessibilityLabel as string | undefined) ?? '').startsWith(`${plan(key)}, `))[0]
const daysHeading = (days: number) => plural(testI18n.t('upgrade.convert.trialDaysLeft', { days }), days)
const title = (text: string) => plainTitle(splitTitle(text))
const asPro = (extra: Parameters<typeof createMockProfile>[0] = {}) => {
  mocks.hasProAccess = true
  mocks.profile = createMockProfile({ isTrialActive: false, ...extra })
}

type SubscriptionRenderCase = { width: number; locale: 'en' | 'pt-BR'; mode: 'light' | 'dark'; state: string }

async function configureSubscription({ width, locale, mode, state }: SubscriptionRenderCase) {
  __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
  mocks.locale = locale
  mocks.mode = mode
  await testI18n.changeLanguage(locale)
  const expired = state === 'expired'
  const play = state.startsWith('play')
  mocks.hasProAccess = state !== 'free' && !expired
  mocks.profile = createMockProfile({ isTrialActive: state === 'trial', isLifetimePro: state === 'lifetime',
    subscriptionSource: play ? 'play' : 'stripe', subscriptionInterval: state.endsWith('yearly') ? 'yearly' : 'monthly',
    planExpiresAt: '2027-01-20T00:00:00Z', trialEndsAt: state === 'trial' ? '2027-01-20T00:00:00Z' : null,
    aiMessagesLimit: mocks.hasProAccess ? 50 : 5,
  })
  mocks.lapseReason = expired ? 'expired' : null
  mocks.subscriptionEndedAtUtc = expired ? '2026-09-01T00:00:00Z' : null
  mocks.billing = { status: state === 'past-due' ? 'past_due' : 'active', cancelAtPeriodEnd: state === 'canceled',
    interval: mocks.profile.subscriptionInterval, currentPeriodEnd: '2027-01-20T00:00:00Z',
    amountPerPeriod: 999, currency: 'usd', paymentMethod: null, recentInvoices: [] }
}

function assertSubscriptionAction(tree: Tree, { locale, state }: SubscriptionRenderCase) {
  const messages = locale === 'en' ? en : ptBR
  const text = JSON.stringify(tree.toJSON())
  if (state === 'free' || state === 'trial') {
    expect(control(tree, checkoutName())).toBeDefined()
    expect(control(tree, testI18n.t('upgrade.convert.stayFree'))).toBeDefined()
  } else if (state === 'expired') expect(control(tree, messages.upgrade.billing.lapsed.action)).toBeDefined()
  else if (state === 'lifetime') {
    expect(text).toContain(messages.upgrade.billing.plan.lifetimeHint)
    expect(control(tree, messages.upgrade.billing.actions.manage)).toBeUndefined()
    expect(control(tree, messages.common.done)).toBeDefined()
  } else expect(control(tree, state.startsWith('play') ? messages.upgrade.billing.actions.managePlay : messages.upgrade.billing.actions.manage)).toBeDefined()
}

function assertSubscriptionContent(tree: Tree, example: SubscriptionRenderCase) {
  const { locale, state } = example
  const messages = locale === 'en' ? en : ptBR
  const pitch = state === 'free' || state === 'trial'
  const noList = state === 'lifetime'
  const lists = tree.root.findAll((node) => node.type === 'View' && node.props.accessibilityLabel === (pitch ? messages.upgrade.outcomes.label : messages.upgrade.included))
  expect(lists).toHaveLength(noList ? 0 : 1)
  const text = JSON.stringify(tree.toJSON())
  if (state === 'expired') expect(text).toContain(messages.upgrade.billing.lapsed.lostCalendar)
  else if (!noList) for (const outcome of Object.values(messages.upgrade.outcomes).slice(1)) expect(text).toContain(outcome)
  assertSubscriptionAction(tree, example)
  assertSubscriptionDates(text, locale, state)
}

function assertSubscriptionDates(text: string | null, locale: 'en' | 'pt-BR', state: string) {
  const messages = locale === 'en' ? en : ptBR
  const date = (iso: string) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso))
  if (state === 'trial') expect(text).toContain(messages.upgrade.billing.plan.trialHint.replace('{date}', date('2027-01-20T00:00:00Z')))
  if (state === 'expired') expect(text).toContain(messages.upgrade.billing.lapsed.ended.replace('{date}', date('2026-09-01T00:00:00Z')))
  if (['monthly', 'yearly', 'play-monthly', 'play-yearly', 'canceled'].includes(state)) expect(text).toContain(
    (state === 'canceled' ? messages.upgrade.billing.plan.canceledHint : messages.upgrade.billing.plan.renewsOn).replace('{date}', date('2027-01-20T00:00:00Z')))
}

function expectedBackLabel(messages: typeof en, source: string | null, from: string | undefined, destination: string | null): string {
  if (source === 'profile' || (!source && !from)) return messages.common.backToProfile
  if (source === 'index') return messages.common.backToToday
  return destination === null ? messages.common.backToOrbit : messages.common.backToDestination.replace('{destination}', destination)
}

describe('UpgradeScreen', () => {
  afterEach(() => { Platform.OS = 'android' })

  it.each(['stripe', 'play', 'app_store'] as const)('keeps iOS %s management inside the App Store rules', async (billingProvider) => {
    Platform.OS = 'ios'
    asPro({ hasProAccess: true, billingProvider, subscriptionSource: null })
    const tree = await renderScreen()
    const text = JSON.stringify(tree.toJSON())
    expect(text).not.toContain('stripe.com')
    expect(text).not.toContain('play.google.com')
    expect(text).not.toContain(en.upgrade.billing.actions.managePlay)
    expect(text).not.toContain(en.upgrade.billing.actions.manageHint)
    expect(control(tree, en.upgrade.billing.actions.manage)).toBeUndefined()
    if (billingProvider === 'app_store') expect(control(tree, en.upgrade.appStore.manage)).toBeDefined()
    else {
      expect(control(tree, en.upgrade.appStore.manage)).toBeUndefined()
      expect(text).not.toContain('R$99')
      expect(text).not.toContain('R$12')
    }
    expect(mocks.apiClient).not.toHaveBeenCalled()
    await unmount(tree)
  })

  it('opens native Apple subscription management on iOS', async () => {
    Platform.OS = 'ios'
    asPro({ hasProAccess: true, billingProvider: 'app_store', subscriptionSource: null })
    const tree = await renderScreen()
    await press(control(tree, en.upgrade.appStore.manage))
    expect(mocks.manageApple).toHaveBeenCalledOnce()
    expect(mocks.openURL).not.toHaveBeenCalled()
    await unmount(tree)
  })

  it('shows an App Store instruction without a provider link on Android', async () => {
    Platform.OS = 'android'
    asPro({ hasProAccess: true, billingProvider: 'app_store', subscriptionSource: null })
    const tree = await renderScreen()
    expect(textCount(tree, en.upgrade.appStore.manageOnIphone)).toBe(1)
    expect(JSON.stringify(tree.toJSON())).not.toContain(en.upgrade.billing.actions.managePlay)
    expect(control(tree, en.upgrade.appStore.manage)).toBeUndefined()
    expect(control(tree, en.upgrade.billing.actions.manage)).toBeUndefined()
    await unmount(tree)
  })

  it('uses native iOS prices with renewal terms and legal links but no referral discount', async () => {
    Platform.OS = 'ios'
    mocks.plans.couponPercentOff = 20
    const tree = await renderScreen()
    const text = JSON.stringify(tree.toJSON())
    expect(text).toContain(en.upgrade.appStore.autoRenewal)
    expect(control(tree, en.privacy.title)).toBeDefined()
    expect(control(tree, en.terms.title)).toBeDefined()
    expect(text).not.toContain(en.upgrade.plans.coupon.line.replace('{percent}', '20'))
    expect(dealOf(tree, 'yearly')!.props.accessibilityLabel).toContain('R$99')
    expect(dealOf(tree, 'monthly')!.props.accessibilityLabel).toContain('R$12')
    await unmount(tree)
  })

  it.each([320, 412, 840, 1352].flatMap((width) => ['free', 'stripe', 'play'].map((kind) => ({ width, kind }))))(
    'keeps the ways of the $kind screen in order at $width', async ({ width, kind }) => {
      __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
      mocks.hasProAccess = kind !== 'free'
      mocks.profile = createMockProfile({ hasProAccess: mocks.hasProAccess, isTrialActive: false, subscriptionSource: kind === 'play' ? 'play' : 'stripe' })
      const tree = await renderScreen()
      try {
        const order = tree.root.findAll((node) => node.type === 'Pressable').map((node) => (node.props.accessibilityLabel as string | undefined) ?? flat(node.findAll((child) => child.type === 'Text').map((child) => child.props.children)))
        if (kind === 'free') {
          const deals = [plan('yearly'), plan('monthly')].map((name) => order.findIndex((label) => label.startsWith(`${name}, `)))
          expect(deals.every((index) => index >= 0)).toBe(true)
          expect(deals[0]).toBeLessThan(deals[1]!)
          expect(order.indexOf(checkoutLabel())).toBeGreaterThan(deals[1]!)
          expect(order.indexOf(en.upgrade.convert.stayFree)).toBeGreaterThan(order.indexOf(checkoutLabel()))
        } else expect(order).toContain(kind === 'play' ? en.upgrade.billing.actions.managePlay : en.upgrade.billing.actions.manage)
      } finally { await unmount(tree) }
    },
  )

  const subscriptionCases = [320, 412, 1200].flatMap((width) => (['en', 'pt-BR'] as const)
    .flatMap((locale) => (['light', 'dark'] as const).flatMap((mode) =>
      ['free', 'trial', 'monthly', 'yearly', 'play-monthly', 'play-yearly', 'expired', 'lifetime', 'canceled', 'past-due']
        .map((state) => ({ width, locale, mode, state })))))

  it.each(subscriptionCases)('renders the $state subscription at $width in $locale and $mode', async (example) => {
    await configureSubscription(example)
    const tree = await renderScreen()
    try {
      assertSubscriptionContent(tree, example)
      const measured = measureProfileRow(tree.toJSON(), example.width, 1)
      for (const line of tree.root.findAll((node) => node.type === 'View' && node.props.accessibilityRole === 'header').flatMap((node) => node.findAll((child) => child.type === 'Text'))) {
        const geometry = measured.texts.find((entry) => entry.label === line.props.children)
        expect(geometry, String(line.props.children)).toMatchObject({ clipped: false })
      }
    } finally { await unmount(tree) }
  })

  it.each([
    { locale: 'pt-BR' as const, state: 'yearly', amountPerPeriod: 159900, billedAmountPerPeriod: 139920, currency: 'brl',
      label: 'R$\u00a01.399,20/ano · Plano: R$\u00a01.599,00' },
    { locale: 'en' as const, state: 'monthly', amountPerPeriod: 499, billedAmountPerPeriod: 399, currency: 'usd',
      label: '$3.99/month · Plan: $4.99' },
  ].flatMap((example) => (['light', 'dark'] as const).flatMap((mode) => [1, 2].map((fontScale) => ({ ...example, mode, fontScale })))))(
    'keeps the Android $locale $state charge whole at 320 in $mode, scale $fontScale',
    async ({ locale, state, amountPerPeriod, billedAmountPerPeriod, currency, label, mode, fontScale }) => {
      await configureSubscription({ width: 320, locale, mode, state })
      __setWindowDimensions({ width: 320, height: 915, scale: 1, fontScale })
      mocks.billing = { ...mocks.billing, amountPerPeriod, billedAmountPerPeriod, currency }
      const tree = await renderScreen()
      try {
        const measured = measureProfileRow(tree.toJSON(), 320, fontScale)
        const charge = measured.texts.find((text) => text.label === label)
        expect(charge, label).toBeDefined()
        expect(charge!.clipped, label).toBe(false)
        expect(charge!.left, label).toBeGreaterThanOrEqual(16)
        expect(charge!.right, label).toBeLessThanOrEqual(304)
        expect(charge!.height, label).toBeGreaterThanOrEqual(charge!.lines * 17 * fontScale)
        if (fontScale === 1) expect(charge!.lines, label).toBe(1)
      } finally { await unmount(tree) }
    },
  )

  beforeEach(async () => {
    await testI18n.changeLanguage('en')
    vi.clearAllMocks()
    mocks.appStateListeners.clear()
    mocks.openURL.mockReset().mockResolvedValue(undefined)
    mocks.refetchStatus.mockReset().mockResolvedValue(undefined)
    mocks.refetchBilling.mockReset().mockResolvedValue(undefined)
    mocks.isOnline = true
    mocks.plans.couponPercentOff = null
    mocks.realPlayBilling = false
    mocks.connectionOutcome = 'false'
    mocks.connected = false
    mocks.getPendingTransactionsIOS.mockReset().mockResolvedValue([])
    mocks.getAvailablePurchases.mockReset().mockResolvedValue([])
    mocks.syncIOS.mockReset().mockResolvedValue(true)
    mocks.reconnect.mockReset().mockResolvedValue(false)
    mocks.fetchProducts.mockReset().mockResolvedValue(undefined)
    mocks.locale = 'en'
    mocks.mode = 'dark'
    vi.stubEnv('ORBIT_APP_VARIANT', 'production')
    mocks.expoConfig = createConfig()
    mocks.realNavigation = false
    mocks.navigationState = null
    mocks.router.canDismiss.mockReturnValue(false)
    mocks.from = undefined
    mocks.hasProAccess = false
    mocks.trialDaysLeft = 5
    mocks.profile = createMockProfile({
      isTrialActive: false,
      subscriptionSource: 'stripe',
    })
    mocks.plans = {
      monthly: { unitAmount: 999, currency: 'usd' },
      yearly: { unitAmount: 6999, currency: 'usd' },
      savingsPercent: 42, couponPercentOff: null as number | null, currency: 'usd',
    }
    mocks.billing = { plan: 'yearly', recentInvoices: [] }
    mocks.statusLoading = false
    mocks.statusError = false
    mocks.billingLoading = false
    mocks.billingError = false
    mocks.lapseReason = null
    mocks.subscriptionEndedAtUtc = null
    mocks.playBilling.isProcessing = false
    mocks.playBilling.errorKey = ''
    mocks.playBilling.isLoadingProducts = false
    mocks.playBilling.isProductsError = false
    mocks.playBilling.retryProducts.mockReset()
  })

  describe.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }])('back destination in $locale', ({ locale, messages }) => {
    it.each([
      { source: 'profile', from: undefined, destination: messages.nav.profile },
      { source: 'profile/ai', from: '/profile/ai', destination: null },
      { source: 'calendar', from: undefined, destination: messages.nav.calendar },
      { source: 'habits/new', from: undefined, destination: messages.habits.form.newHabit },
      { source: 'index', from: '/', destination: messages.nav.today },
      { source: 'calendar', from: '/profile/ai', destination: messages.nav.calendar },
      { source: 'chat', from: undefined, destination: null },
      { source: null, from: undefined, destination: messages.nav.profile },
      { source: null, from: '/profile/ai', destination: null },
    ])('names and returns to $source with from=$from', async ({ source, from, destination }) => {
      mocks.realNavigation = true
      mocks.from = from
      await testI18n.changeLanguage(locale)
      const router = StackRouter({ initialRouteName: source ? '(tabs)' : 'upgrade' })
      const options = { routeNames: ['(tabs)', 'profile/ai', 'habits/new', 'chat', 'upgrade'], routeGetIdList: {} }
      let state = router.getInitialState(options)
      if (source) {
        if (source === 'profile' || source === 'calendar' || source === 'index') {
          const tabs = TabRouter({ initialRouteName: source })
          state = { ...state, routes: [{ ...state.routes[0]!, state: tabs.getInitialState({ routeNames: ['index', 'calendar', 'progress', 'profile'], routeGetIdList: {} }) }] }
        } else {
          state = router.getRehydratedState(router.getStateForAction(state, CommonActions.navigate(source), options)!, options)
        }
        state = router.getRehydratedState(router.getStateForAction(state, StackActions.push('upgrade'), options)!, options)
      }
      mocks.router.dismiss.mockImplementation(() => {
        state = router.getRehydratedState(router.getStateForAction(state, StackActions.pop(), options)!, options)
      })
      mocks.navigationState = state
      mocks.router.canDismiss.mockReturnValue(Boolean(source))
      const tree = await renderScreen()
      const label = expectedBackLabel(messages, source, from, destination)
      const back = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === label)[0]!
      expect(back, label).toBeDefined()
      await TestRenderer.act(() => { (back.props.onPress as () => void)() })
      if (source) {
        expect(mocks.router.dismiss).toHaveBeenCalledExactlyOnceWith()
        expect(mocks.router.dismissTo).not.toHaveBeenCalled()
        const restored = state.routes[state.index]!
        expect(restored.state ? restored.state.routes[restored.state.index ?? 0]!.name : restored.name).toBe(source)
      } else {
        expect(mocks.router.dismissTo).toHaveBeenCalledExactlyOnceWith(from || '/profile')
        expect(mocks.router.dismiss).not.toHaveBeenCalled()
      }
    })
  })

  describe.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }] as const)('paywall composition in $locale', ({ locale, messages }) => {
    beforeEach(async () => {
      mocks.locale = locale
      mocks.billing = undefined
      await testI18n.changeLanguage(locale)
    })

    it.each([4, 1, 0, null])('titles the trial with %s days left', async (daysLeft) => {
      asPro({ isTrialActive: true, trialEndsAt: daysLeft === null ? null : new Date(Date.now() + (daysLeft === 0 ? 3600000 : daysLeft * 86400000)).toISOString(), aiMessagesLimit: 50 })
      const tree = await renderScreen()
      expect(headings(tree)).toEqual([title(daysLeft !== null && daysLeft > 1 ? daysHeading(daysLeft) : messages.upgrade.convert.trialHeading)])
      expect(textCount(tree, daysLeft !== null && daysLeft <= 1 ? messages.upgrade.convert.trialLastDay : messages.upgrade.convert.trialEyebrow)).toBe(1)
      if (daysLeft !== null) {
        const date = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(mocks.profile!.trialEndsAt!))
        expect(textCount(tree, messages.upgrade.billing.plan.trialHint.replace('{date}', date))).toBe(1)
      }
      await unmount(tree)
    })

    it('keeps the free heading outside a trial', async () => {
      mocks.profile = createMockProfile({ isTrialActive: false, trialEndsAt: null })
      const tree = await renderScreen()
      expect(headings(tree)).toEqual([title(messages.upgrade.convert.freeHeading.replace(/\.$/, ''))])
      expect(textCount(tree, messages.upgrade.convert.allowanceNote)).toBe(1)
      await unmount(tree)
    })

    it.each([false, true])('ends the paywall at the decline way without usage, trial=%s', async (isTrialActive) => {
      mocks.hasProAccess = isTrialActive
      mocks.profile = createMockProfile({ isTrialActive, aiMessagesUsed: 45, aiMessagesLimit: 50 })
      const tree = await renderScreen()
      const decline = control(tree, messages.upgrade.convert.stayFree)!
      expect(decline.props.testID).toBe('button-ghost-sm')
      expect(control(tree, checkoutName())!.props.testID).toBe('button-primary-sm')
      expect(tree.root.findAll((node) => node.props.accessibilityRole === 'progressbar')).toHaveLength(0)
      expect(textCount(tree, messages.upgrade.billing.usage.aiMessagesOf.replace('{used}', '45').replace('{limit}', '50'))).toBe(0)
      expect(textCount(tree, messages.upgrade.billing.usage.nearLimit)).toBe(0)
      await unmount(tree)
    })

    it.each(['stripe', 'play'] as const)('keeps usage on the %s subscription', async (source) => {
      asPro({ subscriptionSource: source, aiMessagesUsed: 12, aiMessagesLimit: 50 })
      const tree = await renderScreen()
      const of = messages.upgrade.billing.usage.aiMessagesOf.replace('{used}', '12').replace('{limit}', '50')
      const meters = tree.root.findAll((node) => node.type === 'View' && node.props.accessibilityRole === 'progressbar')
      expect(meters).toHaveLength(1)
      expect(meters[0]!.props.accessibilityLabel).toContain(of)
      expect(meters[0]!.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 24 })
      expect(textCount(tree, of)).toBe(1)
      await unmount(tree)
    })

    it('closes a lifetime plan on its moment, with no usage lane and no way to manage', async () => {
      asPro({ isLifetimePro: true, subscriptionSource: null, aiMessagesUsed: 12, aiMessagesLimit: 50 })
      const tree = await renderScreen()
      expect(headings(tree)).toEqual([plainTitle(messages.pro.life.title)])
      expect(tree.root.findAll((node) => node.props.accessibilityRole === 'progressbar')).toHaveLength(0)
      expect(control(tree, messages.upgrade.billing.actions.manage)).toBeUndefined()
      await press(control(tree, messages.common.done))
      expect(mocks.goBack).toHaveBeenCalledOnce()
      await unmount(tree)
    })
  })

  it('shows the plans for a free user', async () => {
    const tree = await renderScreen()
    expect(headings(tree)).toEqual([title(en.upgrade.convert.freeHeading.replace(/\.$/, ''))])
    expect(dealOf(tree, 'yearly')).toBeDefined()
    expect(dealOf(tree, 'monthly')).toBeDefined()
    expect(control(tree, checkoutName())).toBeDefined()
    await unmount(tree)
  })

  it('does not put subscription status in the trial plans', async () => {
    asPro({ isTrialActive: true, trialEndsAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString() })
    const tree = await renderScreen()
    expect(textCount(tree, en.upgrade.billing.lapsed.title)).toBe(0)
    expect(headings(tree)).toHaveLength(1)
    expect(control(tree, checkoutName())).toBeDefined()
    await unmount(tree)
  })

  it.each(['stripe', 'play'] as const)('titles the paid %s subscription with its plan', async (source) => {
    asPro({ subscriptionSource: source, subscriptionInterval: 'yearly' })
    const tree = await renderScreen()
    expect(headings(tree)).toEqual([title(`Orbit ${en.upgrade.billing.plan.yearly}`)])
    await unmount(tree)
  })

  it('names the lapsed notice by what ended', async () => {
    mocks.lapseReason = 'expired'
    const tree = await renderScreen()
    expect(headings(tree)).toEqual([plainTitle(splitTitle(en.upgrade.billing.lapsed.title.replace(/^(\S+ \S+) /, '$1|')))])
    await unmount(tree)
  })

  it.each([
    ['loading', true, false],
    ['load-failed', false, true],
    ['load-failed-without-status', false, false],
  ] as const)('renders the %s status outcome', async (_state, statusLoading, statusError) => {
    mocks.profile = null
    mocks.statusLoading = statusLoading
    mocks.statusError = statusError
    const tree = await renderScreen()
    if (statusLoading) {
      expect(headings(tree)).toEqual([title(en.upgrade.plans.loading)])
    } else {
      expect(headings(tree)).toEqual([title(en.upgrade.orbitLine.billingError)])
      await press(control(tree, en.upgrade.billing.retry))
      expect(mocks.refetchStatus).toHaveBeenCalledOnce()
      expect(mocks.refetchBilling).toHaveBeenCalledOnce()
      expect(mocks.refetchPlans).toHaveBeenCalledOnce()
    }
    await unmount(tree)
  })

  it.each([
    ['loading', true, false],
    ['load-failed', false, true],
  ] as const)('renders the Stripe billing %s outcome', async (state, billingLoading, billingError) => {
    asPro()
    mocks.billingLoading = billingLoading
    mocks.billingError = billingError
    const tree = await renderScreen()
    if (state === 'loading') expect(JSON.stringify(tree.toJSON())).toContain(en.common.loading)
    else expect(headings(tree)).toEqual([title(en.upgrade.orbitLine.billingError)])
    expect(control(tree, en.upgrade.billing.actions.manage)).toBeUndefined()
    await unmount(tree)
  })

  it.each([
    ['canceled', { status: 'active', cancelAtPeriodEnd: true, currentPeriodEnd: '2027-01-20T00:00:00Z', recentInvoices: [] }, 'Access until'],
    ['past-due', { status: 'past_due', cancelAtPeriodEnd: false }, null],
  ] as const)('shows the %s outcome on the Stripe subscription', async (state, billing, hint) => {
    asPro()
    mocks.billing = billing
    const tree = await renderScreen()
    if (state === 'past-due') expect(headings(tree)).toEqual([plainTitle(splitTitle(en.pro.late.title))])
    else expect(JSON.stringify(tree.toJSON())).toContain(hint)
    expect(control(tree, en.upgrade.billing.actions.manage)).toBeDefined()
    await unmount(tree)
  })

  it('shows the lifetime outcome without requesting Stripe billing content', async () => {
    asPro({ isLifetimePro: true, subscriptionSource: null })
    mocks.billing = undefined
    const tree = await renderScreen()
    expect(headings(tree)).toEqual([plainTitle(splitTitle(en.pro.life.title))])
    expect(mocks.apiClient).not.toHaveBeenCalled()
    await unmount(tree)
  })

  it.each(['canceled', 'payment_failed', 'expired'] as const)(
    'renders the %s lapse status in the routed plans',
    async (lapseReason) => {
      mocks.profile = createMockProfile({ isTrialActive: false, subscriptionInterval: null, subscriptionSource: null, planExpiresAt: null })
      mocks.lapseReason = lapseReason
      mocks.subscriptionEndedAtUtc = '2026-08-01T00:00:00Z'
      const tree = await renderScreen()
      expect(headings(tree)).toEqual([plainTitle(splitTitle(en.upgrade.billing.lapsed.title.replace(/^(\S+ \S+) /, '$1|')))])
      const date = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date('2026-08-01T00:00:00Z'))
      const ended = lapseReason === 'payment_failed' ? en.upgrade.billing.lapsed.payment_failed : en.upgrade.billing.lapsed.ended
      expect(textCount(tree, ended.replace('{date}', date))).toBe(1)
      expect(textCount(tree, en.upgrade.billing.lapsed.lostCalendar)).toBe(1)
      expect(textCount(tree, en.upgrade.billing.lapsed.lostRetrospective)).toBe(1)
      expect(control(tree, checkoutName())).toBeUndefined()
      await press(control(tree, en.upgrade.billing.lapsed.action))
      expect(control(tree, checkoutName())).toBeDefined()
      expect(control(tree, en.upgrade.convert.stayFree)).toBeDefined()
      await unmount(tree)
    },
  )

  it('leaves the lapsed notice for the free plan', async () => {
    mocks.lapseReason = 'expired'
    mocks.subscriptionEndedAtUtc = '2026-08-01T00:00:00Z'
    mocks.from = '/profile'
    const tree = await renderScreen()
    await press(control(tree, en.trial.expired.continueFree))
    expect(mocks.goBack).toHaveBeenCalledWith('/profile')
    await unmount(tree)
  })

  it('renders a truthful payment warning in the routed Pro subscription', async () => {
    asPro()
    mocks.lapseReason = 'payment_failed'
    mocks.subscriptionEndedAtUtc = '2026-08-01T00:00:00Z'
    mocks.billing = { status: 'past_due', cancelAtPeriodEnd: false, recentInvoices: [{ id: 'invoice-1', date: '2026-12-20T00:00:00Z', amountPaid: 999, currency: 'usd', status: 'open', hostedInvoiceUrl: null, invoicePdf: null, billingReason: 'subscription_cycle' }] }
    const tree = await renderScreen()
    expect(headings(tree)).toEqual([plainTitle(splitTitle(en.pro.late.title))])
    expect(textCount(tree, testI18n.t('upgrade.billing.plan.pastDueBody'))).toBe(1)
    expect(textCount(tree, en.upgrade.included), 'the late payment page keeps the rest of the plan').toBe(1)
    expect(textCount(tree, en.upgrade.billing.invoices.title)).toBe(1)
    expect(control(tree, en.upgrade.billing.actions.manage)).toBeDefined()
    await unmount(tree)
  })

  it('starts a purchase through the checkout way', async () => {
    const tree = await renderScreen()
    await press(control(tree, checkoutName()))
    expect(mocks.playBilling.clearError).toHaveBeenCalledTimes(1)
    expect(mocks.playBilling.purchase).toHaveBeenCalledWith('yearly')
    await unmount(tree)
  })

  it.each(['recovery', 'restore'] as const)('blocks checkout during delayed Apple %s and becomes usable afterward', async (operation) => {
    Platform.OS = 'ios'
    setAccountId('account-1')
    useAuthStore.setState({ isAuthenticated: true, user: { userId: 'account-1', name: 'Person', email: 'person@example.test' } })
    await configureSubscription({ width: 412, locale: 'en', mode: 'dark', state: 'free' })
    mocks.realPlayBilling = true
    mocks.connected = true
    let release!: (purchases: []) => void
    const pending = new Promise<[]>((resolve) => { release = resolve })
    if (operation === 'recovery') mocks.getPendingTransactionsIOS.mockReturnValueOnce(pending)
    else mocks.getAvailablePurchases.mockReturnValueOnce(pending)
    const tree = await renderScreen()
    const checkout = () => control(tree, checkoutName())
    const restore = () => control(tree, en.upgrade.restorePurchase)
    try {
      if (operation === 'restore') await press(restore())
      expect(isBusy(restore())).toBe(true)
      expect(isOff(checkout())).toBe(true)
      await press(checkout())
      expect(mocks.playBilling.purchase).not.toHaveBeenCalled()
      await TestRenderer.act(async () => { release([]); await new Promise((resolve) => setTimeout(resolve, 0)) })
      expect(isBusy(restore())).toBe(false)
      expect(isBusy(checkout())).toBe(false)
      expect(isOff(checkout())).toBe(false)
      await press(checkout())
      expect(mocks.playBilling.purchase).toHaveBeenCalledExactlyOnceWith({ type: 'subs', request: { apple: { sku: 'orbit.yearly', appAccountToken: 'account-1' } } })
    } finally {
      await unmount(tree)
      useAuthStore.setState({ isAuthenticated: false, user: null })
      setAccountId(null)
    }
  })

  it.each((['en', 'pt-BR'] as const).flatMap((locale) => ['false', 'rejected'].map((outcome) => ({ locale, outcome }))))('offers a retry for a $outcome Play connection on the Pro screen in $locale', async ({ locale, outcome }) => {
    await configureSubscription({ width: 412, locale, mode: 'dark', state: 'free' })
    vi.useFakeTimers()
    mocks.realPlayBilling = true
    mocks.connectionOutcome = outcome
    const tree = await renderScreen()
    try {
      await TestRenderer.act(async () => vi.advanceTimersByTimeAsync(10_000))
      expect(JSON.stringify(tree.toJSON())).toContain(testI18n.t('upgrade.plans.error'))
      expect(dealOf(tree, 'yearly')).toBeUndefined()
      const retry = control(tree, testI18n.t('upgrade.plans.retry'))
      expect(retry, 'the retry way').toBeDefined()
      await press(retry)
      expect(mocks.reconnect).toHaveBeenCalledOnce()
      expect(mocks.refetchPlans).toHaveBeenCalledOnce()
      expect(mocks.fetchProducts).not.toHaveBeenCalled()
      expect(mocks.playBilling.purchase).not.toHaveBeenCalled()
    } finally { await unmount(tree) }
  })

  it('withholds the prices while Play products load', async () => {
    await configureSubscription({ width: 412, locale: 'en', mode: 'dark', state: 'free' })
    mocks.playBilling.isLoadingProducts = true
    const tree = await renderScreen()
    expect(headings(tree)).toEqual([title(en.upgrade.plans.loading)])
    expect(dealOf(tree, 'yearly')).toBeUndefined()
    expect(JSON.stringify(tree.toJSON())).not.toContain(testI18n.t('upgrade.plans.error'))
    await unmount(tree)
  })

  it('switches the selected interval', async () => {
    const tree = await renderScreen()
    expect(isSelected(dealOf(tree, 'yearly'))).toBe(true)
    expect(isSelected(dealOf(tree, 'monthly'))).toBe(false)
    await press(dealOf(tree, 'monthly'))
    expect(isSelected(dealOf(tree, 'yearly'))).toBe(false)
    expect(isSelected(dealOf(tree, 'monthly'))).toBe(true)
    expect(control(tree, checkoutName('monthly'))).toBeDefined()
    await press(control(tree, checkoutName('monthly')))
    expect(mocks.playBilling.purchase).toHaveBeenCalledWith('monthly')
    await unmount(tree)
  })

  it('routes back to the fallback when the user stays free', async () => {
    mocks.from = '/profile'
    const tree = await renderScreen()
    await press(control(tree, en.upgrade.convert.stayFree))
    expect(mocks.goBack).toHaveBeenCalledWith('/profile')
    await unmount(tree)
  })

  it('restores purchases through the restore way', async () => {
    const tree = await renderScreen()
    await press(control(tree, en.upgrade.restorePurchase))
    expect(mocks.playBilling.restorePurchases).toHaveBeenCalledTimes(1)
    await unmount(tree)
  })

  it('opens the Stripe portal for a paying stripe user', async () => {
    asPro()
    mocks.apiClient.mockResolvedValue({ url: 'https://portal.stripe.test' })
    const tree = await renderScreen()
    await press(control(tree, en.upgrade.billing.actions.manage))
    expect(mocks.apiClient).toHaveBeenCalledTimes(1)
    expect(mocks.openURL).toHaveBeenCalledWith('https://portal.stripe.test')
    await unmount(tree)
  })

  it('reports the offline message when opening the portal while disconnected', async () => {
    asPro()
    mocks.isOnline = false
    const tree = await renderScreen()
    expect(isOff(control(tree, en.upgrade.billing.actions.manage))).toBe(true)
    await press(control(tree, en.upgrade.billing.actions.manage))
    expect(mocks.apiClient).not.toHaveBeenCalled()
    expect(textCount(tree, en.upgrade.billing.offline)).toBe(1)
    await unmount(tree)
  })

  it.each([false, true])('keeps cached plans offline, trial=%s', async (trialActive) => {
    mocks.isOnline = false
    mocks.hasProAccess = trialActive
    mocks.profile = createMockProfile({
      isTrialActive: trialActive,
      trialEndsAt: trialActive ? new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString() : null,
      subscriptionInterval: null,
      subscriptionSource: null,
    })
    const tree = await renderScreen()
    expect(headings(tree)).toEqual([title(trialActive ? daysHeading(5) : en.upgrade.convert.freeHeading.replace(/\.$/, ''))])
    expect(dealOf(tree, 'yearly')).toBeDefined()
    expect(textCount(tree, en.upgrade.billing.offline)).toBe(1)
    expect(isOff(control(tree, checkoutName()))).toBe(true)
    expect(isOff(control(tree, en.upgrade.restorePurchase))).toBe(true)
    await press(control(tree, en.upgrade.restorePurchase))
    await press(control(tree, checkoutName()))
    expect(mocks.playBilling.restorePurchases).not.toHaveBeenCalled()
    expect(mocks.playBilling.purchase).not.toHaveBeenCalled()
    expect(mocks.refetchPlans).not.toHaveBeenCalled()
    await unmount(tree)
  })

  it('keeps the Play subscription and blocks its handoff while offline', async () => {
    mocks.isOnline = false
    asPro({ subscriptionSource: 'play', subscriptionInterval: 'yearly' })
    const tree = await renderScreen()
    expect(isOff(control(tree, en.upgrade.billing.actions.managePlay))).toBe(true)
    expect(control(tree, en.upgrade.billing.actions.manage)).toBeUndefined()
    await press(control(tree, en.upgrade.billing.actions.managePlay))
    expect(mocks.openURL).not.toHaveBeenCalled()
    await unmount(tree)
  })

  it.each([
    ['staging', 'org.useorbit.app.staging'],
    ['production', 'org.useorbit.app'],
  ])('opens the Play management URL for the %s installed app', async (variant, packageName) => {
    vi.stubEnv('ORBIT_APP_VARIANT', variant)
    mocks.expoConfig = createConfig()
    asPro({ subscriptionSource: 'play' })
    mocks.openURL.mockResolvedValue(undefined)
    const tree = await renderScreen()
    await press(control(tree, en.upgrade.billing.actions.managePlay))
    expect(mocks.openURL).toHaveBeenCalledExactlyOnceWith(
      `https://play.google.com/store/account/subscriptions?sku=orbit_pro&package=${packageName}`,
    )
    await unmount(tree)
  })

  it('shows a retry without navigating when the installed app config is missing', async () => {
    mocks.expoConfig = null
    asPro({ subscriptionSource: 'play' })
    const tree = await renderScreen()
    await press(control(tree, en.upgrade.billing.actions.managePlay))
    expect(mocks.openURL).not.toHaveBeenCalled()
    expect(textCount(tree, en.upgrade.billing.storeFailed)).toBe(1)
    expect(control(tree, en.upgrade.billing.retry)).toBeDefined()
    await unmount(tree)
  })

  it.each(['stripe', 'play'] as const)('recovers the %s foreground return before the link promise settles and refreshes once', async (source) => {
    asPro({ subscriptionSource: source })
    mocks.apiClient.mockResolvedValue({ url: 'https://billing.test/portal' })
    let resolveLink: () => void = () => {}
    let resolveRefresh: () => void = () => {}
    mocks.openURL.mockReturnValue(new Promise<void>((resolve) => { resolveLink = resolve }))
    mocks.refetchStatus.mockReturnValue(new Promise<void>((resolve) => { resolveRefresh = resolve }))
    const tree = await renderScreen()
    const manageName = source === 'play' ? en.upgrade.billing.actions.managePlay : en.upgrade.billing.actions.manage
    const emit = (nextState: AppStateStatus) => {
      TestRenderer.act(() => { mocks.appStateListeners.forEach((listener) => listener(nextState)) })
    }
    emit('active')
    expect(mocks.refetchStatus).not.toHaveBeenCalled()
    await press(control(tree, manageName))
    expect(mocks.openURL).toHaveBeenCalledTimes(1)
    expect(isOff(control(tree, manageName))).toBe(true)
    emit('background')
    expect(mocks.refetchStatus).not.toHaveBeenCalled()
    emit('active')
    expect(isOff(control(tree, manageName))).toBe(false)
    emit('active')
    expect(mocks.refetchStatus).toHaveBeenCalledTimes(1)
    expect(mocks.refetchBilling).toHaveBeenCalledTimes(1)
    await TestRenderer.act(async () => { resolveLink(); resolveRefresh(); await Promise.resolve() })
    emit('background')
    emit('active')
    expect(mocks.refetchStatus).toHaveBeenCalledTimes(1)
    expect(mocks.showSuccess).toHaveBeenCalledTimes(1)
    await unmount(tree)
    expect(mocks.appStateListeners.size).toBe(0)
  })

  it.each(['stripe', 'play'] as const)('keeps the %s handoff failure on foreground return and allows retry', async (source) => {
    asPro({ subscriptionSource: source })
    mocks.apiClient.mockResolvedValue({ url: 'https://billing.test/portal' })
    mocks.openURL.mockRejectedValueOnce(new Error('unavailable'))
    const tree = await renderScreen()
    const manageName = source === 'play' ? en.upgrade.billing.actions.managePlay : en.upgrade.billing.actions.manage
    const failure = source === 'play' ? en.upgrade.billing.storeFailed : en.upgrade.billing.portalFailed
    await press(control(tree, manageName))
    await TestRenderer.act(() => { mocks.appStateListeners.forEach((listener) => listener('active')) })
    expect(textCount(tree, failure)).toBe(1)
    expect(mocks.refetchStatus).not.toHaveBeenCalled()
    expect(mocks.refetchBilling).not.toHaveBeenCalled()
    await press(control(tree, en.upgrade.billing.retry))
    await TestRenderer.act(() => { mocks.appStateListeners.forEach((listener) => listener('active')) })
    expect(textCount(tree, failure)).toBe(0)
    expect(control(tree, manageName)).toBeDefined()
    expect(mocks.refetchStatus).toHaveBeenCalledTimes(1)
    await unmount(tree)
  })

  it('clears the pending checkout once play billing stops processing', async () => {
    let tree: { root: TestNode; update: (element: React.ReactElement) => void } | undefined
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<UpgradeScreen />)
      await Promise.resolve()
    })
    const checkout = () => control(tree as unknown as Tree, checkoutName())
    await press(checkout())
    expect(isBusy(checkout())).toBe(true)

    mocks.playBilling.isProcessing = true
    await TestRenderer.act(() => {
      tree!.update(<UpgradeScreen />)
    })
    expect(isBusy(checkout())).toBe(true)

    mocks.playBilling.isProcessing = false
    await TestRenderer.act(() => {
      tree!.update(<UpgradeScreen />)
    })
    expect(isBusy(checkout())).toBe(false)
  })
})
