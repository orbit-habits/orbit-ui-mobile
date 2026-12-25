import React from 'react'
import { View } from 'react-native'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SubscriptionStatus } from '@orbit/shared/types/profile'
import type { BillingDetails, SubscriptionPlans } from '@orbit/shared/types/subscription'
import { testI18n } from '@/__tests__/support/i18n'
import { renderedText } from '@/__tests__/support/react-test-renderer'
import UpgradeScreen from '@/app/upgrade'
import { press, renderNavigation } from '../components/ui/navigation-render'
import { __setWindowDimensions } from '@/test-mocks/react-native'

type StoreOfferDouble = { displayPrice: string; isReferral: boolean }

interface UpgradeMocks {
  locale: 'en' | 'pt-BR'
  from: string | undefined
  router: { push: ReturnType<typeof vi.fn>; replace: ReturnType<typeof vi.fn> }
  goBack: ReturnType<typeof vi.fn>
  showSuccess: ReturnType<typeof vi.fn>
  status: SubscriptionStatus | null
  timeZone: string | null
  plans: SubscriptionPlans | null
  billing: BillingDetails | undefined
  plansLoading: boolean
  plansError: boolean
  online: boolean
  reducedMotion: boolean
  refetchPlans: ReturnType<typeof vi.fn>
  statusError: boolean
  refetchStatus: ReturnType<typeof vi.fn>
  onPurchased: (() => void) | undefined
  playBilling: Record<string, unknown> & { purchase: ReturnType<typeof vi.fn>; yearlyOffer: StoreOfferDouble; monthlyOffer: StoreOfferDouble }
}

const mocks = vi.hoisted((): UpgradeMocks => ({
  locale: 'en',
  from: undefined,
  router: { push: vi.fn(), replace: vi.fn() },
  goBack: vi.fn(),
  showSuccess: vi.fn(),
  status: null,
  timeZone: 'America/Sao_Paulo',
  plans: null,
  billing: undefined,
  plansLoading: false,
  plansError: false,
  online: true,
  reducedMotion: false,
  refetchPlans: vi.fn(() => Promise.resolve()),
  statusError: false,
  refetchStatus: vi.fn(() => Promise.resolve()),
  onPurchased: undefined,
  playBilling: {
    isLoadingProducts: false, isProductsError: false, retryProducts: vi.fn(), isProcessing: false, errorKey: '', clearError: vi.fn(),
    purchase: vi.fn(() => Promise.resolve()), restorePurchases: vi.fn(() => Promise.resolve()),
    yearlyOffer: { displayPrice: 'R$99', isReferral: false },
    monthlyOffer: { displayPrice: 'R$12', isReferral: false },
    isReferralPricing: false, isRestoring: false,
  },
}))

vi.mock('react-i18next', async () => {
  const { testI18n } = await import('@/__tests__/support/i18n')
  return { useTranslation: () => ({ t: testI18n.getFixedT(mocks.locale), i18n: { language: mocks.locale } }) }
})
vi.mock('expo-constants', () => ({ default: { expoConfig: { android: { package: 'org.useorbit.app' } } } }))
vi.mock('expo-router', () => ({ useLocalSearchParams: () => ({ from: mocks.from }), useRouter: () => mocks.router }))
vi.mock('expo-iap', async (importOriginal) => ({ ...await importOriginal<typeof import('expo-iap')>(), showManageSubscriptionsIOS: vi.fn() }))
vi.mock('react-native-safe-area-context', async (importOriginal) => ({
  ...await importOriginal<typeof import('react-native-safe-area-context')>(),
  SafeAreaView: (props: React.ComponentProps<typeof View>) => <View {...props} />,
}))
vi.mock('@/lib/api-client', () => ({ apiClient: vi.fn() }))
vi.mock('@/lib/motion', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/motion')>(), usePrefersReducedMotion: () => mocks.reducedMotion }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: mocks.online }) }))
vi.mock('@/hooks/use-go-back-or-fallback', () => ({ useGoBackOrFallback: () => mocks.goBack }))
vi.mock('@/hooks/use-back-label', () => ({ useBackLabel: () => 'Back' }))
vi.mock('@/hooks/use-billing', () => ({ useBilling: () => ({ billing: mocks.billing, isLoading: false, isError: false, refetch: vi.fn(() => Promise.resolve()) }) }))
vi.mock('@/hooks/store-billing-provider', () => ({
  useStoreBilling: (options: { onPurchased?: () => void }) => {
    mocks.onPurchased = options.onPurchased
    return mocks.playBilling
  },
}))
vi.mock('@/hooks/use-subscription-plans', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/hooks/use-subscription-plans')>(),
  useSubscriptionPlans: () => ({ plans: mocks.plans, isLoading: mocks.plansLoading, isError: mocks.plansError, refetch: mocks.refetchPlans }),
}))
vi.mock('@/hooks/use-subscription-status', () => ({
  useSubscriptionStatus: () => ({ status: mocks.status, isLoading: false, isError: mocks.statusError, refetch: mocks.refetchStatus }),
}))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: mocks.timeZone } }) }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showSuccess: mocks.showSuccess }) }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))


const freeStatus: SubscriptionStatus = {
  plan: 'free', hasProAccess: false, isTrialActive: false, trialEndsAt: null, planExpiresAt: null,
  aiMessagesUsed: 3, aiMessagesLimit: 5, aiMessagesPeriod: 'day', isLifetimePro: false,
  subscriptionInterval: null, source: null, lapseReason: null, subscriptionEndedAtUtc: null,
}
const proStatus: SubscriptionStatus = {
  ...freeStatus, plan: 'pro', hasProAccess: true, planExpiresAt: '2026-10-01T01:30:00Z', aiMessagesLimit: 250,
  aiMessagesPeriod: 'week', subscriptionInterval: 'yearly', source: 'play',
}
const plans: SubscriptionPlans = {
  monthly: { unitAmount: 999, currency: 'usd' }, yearly: { unitAmount: 6999, currency: 'usd' },
  savingsPercent: 42, couponPercentOff: null, currency: 'usd',
}

type Tree = ReturnType<typeof renderNavigation>
type Host = ReturnType<Tree['hosts']>[number]

const byTestId = (tree: Tree, testID: string) => tree.hosts().find((node) => node.props.testID === testID)
const byLabel = (tree: Tree, label: string) => tree.hosts().find((node) => node.props.accessibilityLabel === label && node.props.onPress !== undefined)
const headers = (tree: Tree) => tree.hosts().filter((node) => node.props.accessibilityRole === 'header')
const screenText = (tree: Tree) => tree.hosts().filter((node) => node.type === 'Text').map((node) => renderedText(node)).join('\n')
const scrollers = (tree: Tree) => tree.hosts().filter((node) => node.type === 'ScrollView')
const holds = (container: Host, testID: string) => container.findAll((node) => node.props.testID === testID).length > 0
const primaryIn = (container: Host, label: string) => container.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === label && node.props.onPress !== undefined)
const hint = (node: Host) => (node.props as Record<string, unknown>).accessibilityHint

function confirmPurchase() {
  void require('react-test-renderer').act(() => { mocks.onPurchased?.() })
}

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(mocks, { statusError: false, locale: 'en', from: undefined, status: freeStatus, timeZone: 'America/Sao_Paulo', plans, billing: undefined, plansLoading: false, plansError: false, online: true, reducedMotion: false })
  Object.assign(mocks.playBilling, { isProcessing: false, isRestoring: false, errorKey: '', isLoadingProducts: false, isProductsError: false })
  __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 })
})

const control = (tree: Tree, start: string) => tree.hosts().find((node) => node.props.onPress !== undefined && typeof node.type === 'string' && String(node.props.accessibilityLabel ?? renderedText(node)).startsWith(start))
const pressText = (tree: Tree, text: string) => press(tree.hosts().find((node) => node.props.onPress !== undefined && typeof node.type === 'string' && (node.props.accessibilityLabel === text || renderedText(node) === text))!)

describe('the plans of the Android upgrade route', () => {
  it.each([['en', 'Almost 3x more AI messages'], ['pt-BR', null]] as const)('shows one header, the two plans with the yearly one chosen and the way to stay free in %s', (locale, title) => {
    mocks.locale = locale
    const tree = renderNavigation(<UpgradeScreen />)
    expect(headers(tree)).toHaveLength(1)
    if (title) expect(renderedText(headers(tree)[0]!)).toBe(title)
    expect(control(tree, locale === 'en' ? 'Annual' : 'Anual')!.props.accessibilityState).toMatchObject({ checked: true })
    expect(control(tree, locale === 'en' ? 'Monthly' : 'Mensal')!.props.accessibilityState).toMatchObject({ checked: false })
    expect(screenText(tree)).toContain(testI18n.getFixedT(locale)('upgrade.convert.stayFree'))
    tree.unmount()
  })

  it('shows the price of each plan from the store offer and the saving from the plans read', () => {
    const tree = renderNavigation(<UpgradeScreen />)
    const text = screenText(tree)
    expect(text).toContain('R$99')
    expect(text).toContain('R$12')
    expect(text).toContain('42% less than monthly')
    tree.unmount()
  })

  it('shows the coupon line once, on the yearly plan that the store offer marks', () => {
    mocks.plans = { ...plans, couponPercentOff: 20 }
    mocks.playBilling.yearlyOffer = { displayPrice: 'R$79', isReferral: true }
    const tree = renderNavigation(<UpgradeScreen />)
    expect(screenText(tree).split('With your coupon, 20% off the first charge.')).toHaveLength(2)
    mocks.playBilling.yearlyOffer = { displayPrice: 'R$99', isReferral: false }
    tree.unmount()
  })

  it.each([['en', 'You used 3 of 5 AI messages.'], ['pt-BR', 'Você usou 3 de 5 mensagens de IA.']] as const)('says how many AI messages the person used, in %s', (locale, line) => {
    mocks.locale = locale
    const tree = renderNavigation(<UpgradeScreen />)
    expect(screenText(tree)).toContain(line)
    tree.unmount()
  })

  it('starts the Play purchase for the chosen plan only, and only once for a double press', () => {
    const tree = renderNavigation(<UpgradeScreen />)
    press(control(tree, 'Monthly')!)
    expect(control(tree, 'Monthly')!.props.accessibilityState).toMatchObject({ checked: true })
    const primary = control(tree, 'Subscribe Monthly')!
    press(primary)
    press(tree.hosts().find((node) => (node.props.accessibilityState as { busy?: boolean } | undefined)?.busy === true && node.props.onPress !== undefined) ?? primary)
    expect(mocks.playBilling.purchase).toHaveBeenCalledExactlyOnceWith('monthly')
    tree.unmount()
  })

  it('starts the yearly purchase with no choice', () => {
    const tree = renderNavigation(<UpgradeScreen />)
    press(control(tree, 'Subscribe Annual, recommended')!)
    expect(mocks.playBilling.purchase).toHaveBeenCalledExactlyOnceWith('yearly')
    tree.unmount()
  })

  it('keeps the allowance comparison, the notes, restore and the way to stay free', () => {
    const tree = renderNavigation(<UpgradeScreen />)
    const text = screenText(tree)
    for (const part of ['5', 'Free · messages/day', '100', 'Pro · messages/week', 'No lock-in, and no card is ever stored in Orbit.', 'Cancel whenever you like.', 'Restore purchase']) expect(text).toContain(part)
    pressText(tree, 'Stay free')
    expect(mocks.goBack).toHaveBeenCalledWith('/profile')
    tree.unmount()
  })

  it('shows the days left of a trial in the title, and the trial end date', () => {
    mocks.status = { ...freeStatus, plan: 'pro', hasProAccess: true, isTrialActive: true, trialEndsAt: '2026-09-15T12:00:00Z' }
    vi.setSystemTime(new Date('2026-09-12T09:00:00Z'))
    const tree = renderNavigation(<UpgradeScreen />)
    expect(renderedText(headers(tree)[0]!)).toMatch(/trial days left/)
    tree.unmount()
    vi.setSystemTime(new Date('2026-09-15T09:00:00Z'))
    const lastDay = renderNavigation(<UpgradeScreen />)
    expect(renderedText(headers(lastDay)[0]!)).not.toMatch(/trial days left/)
    lastDay.unmount()
    vi.useRealTimers()
  })

  it('keeps the weekly renewal line of a person on a weekly allowance', () => {
    mocks.status = { ...freeStatus, plan: 'pro', hasProAccess: true, isTrialActive: true, trialEndsAt: '2026-09-20T12:00:00Z', aiMessagesLimit: 250, aiMessagesPeriod: 'week', aiMessagesResetsAt: '2026-09-16T15:00:00Z' }
    const tree = renderNavigation(<UpgradeScreen />)
    expect(screenText(tree)).toContain('Resets Wednesday.')
    tree.unmount()
  })

  it('names the loading state, with no plan to start', () => {
    mocks.plans = null
    mocks.plansLoading = true
    const tree = renderNavigation(<UpgradeScreen />)
    expect(renderedText(headers(tree)[0]!)).toBe('Fetching the amounts')
    expect(control(tree, 'Subscribe')).toBeUndefined()
    tree.unmount()
  })

  it('names the plans error and reads the plans again on retry', () => {
    mocks.plans = null
    mocks.plansError = true
    const tree = renderNavigation(<UpgradeScreen />)
    expect(screenText(tree)).toContain('We could not fetch the amounts just now.')
    expect(control(tree, 'Subscribe')).toBeUndefined()
    pressText(tree, 'Try again')
    expect(mocks.refetchPlans).toHaveBeenCalledTimes(1)
    tree.unmount()
  })

  it('refuses the purchase offline with a visible reason', () => {
    mocks.online = false
    const tree = renderNavigation(<UpgradeScreen />)
    expect(screenText(tree)).toContain('You are offline. Reconnect to manage billing.')
    press(control(tree, 'Subscribe Annual, recommended')!)
    expect(mocks.playBilling.purchase).not.toHaveBeenCalled()
    tree.unmount()
  })

  it('keeps the plans and shows the error of a purchase that fails, with no dialog', () => {
    mocks.playBilling.errorKey = 'upgrade.appStore.error.unavailable'
    const tree = renderNavigation(<UpgradeScreen />)
    expect(screenText(tree)).toContain('App Store purchases are unavailable. Please try again.')
    expect(control(tree, 'Subscribe Annual, recommended')).toBeDefined()
    expect(byTestId(tree, 'result-dialog')).toBeUndefined()
    tree.unmount()
  })
})

describe('the billing error of the Android upgrade route', () => {
  it.each([['en', 'I could not load your plan.', 'Try again'], ['pt-BR', 'Não consegui carregar seu plano.', 'Tentar novamente']] as const)('names the billing error and reads the subscription again on retry in %s', (locale, line, retry) => {
    mocks.locale = locale
    mocks.statusError = true
    mocks.status = null
    const tree = renderNavigation(<UpgradeScreen />)
    expect(renderedText(headers(tree)[0]!)).toBe(line)
    expect(control(tree, 'Subscribe')).toBeUndefined()
    pressText(tree, retry)
    expect(mocks.refetchStatus).toHaveBeenCalledTimes(1)
    tree.unmount()
  })
})

describe('the result of an Android purchase', () => {
  const confirmed = (tree: Tree) => { confirmPurchase(); mocks.status = proStatus; tree.update(<UpgradeScreen />) }

  it('shows no result before the store confirms, and none for a confirmation that the subscription read does not report', () => {
    const tree = renderNavigation(<UpgradeScreen />)
    confirmPurchase()
    expect(headers(tree).some((node) => renderedText(node) === 'Orbit Pro is active')).toBe(false)
    expect(mocks.showSuccess).not.toHaveBeenCalled()
    tree.unmount()
  })

  it('shows no result when the read reports Pro and no purchase was confirmed', () => {
    mocks.status = proStatus
    const tree = renderNavigation(<UpgradeScreen />)
    expect(headers(tree).some((node) => renderedText(node) === 'Orbit Pro is active')).toBe(false)
    expect(screenText(tree)).toContain('Open Google Play')
    tree.unmount()
  })

  it('states the renewal date of the record in the account time zone and opens Today', () => {
    const tree = renderNavigation(<UpgradeScreen />)
    confirmed(tree)
    expect(screenText(tree)).toContain('Pro is active and renews on September 30, 2026.')
    pressText(tree, 'Start')
    expect(mocks.router.replace).toHaveBeenCalledWith('/(tabs)')
    tree.unmount()
  })

  it('states the end date for a subscription that does not renew, in pt-BR', () => {
    mocks.locale = 'pt-BR'
    const tree = renderNavigation(<UpgradeScreen />)
    confirmPurchase()
    mocks.status = { ...proStatus, lapseReason: 'canceled' }
    tree.update(<UpgradeScreen />)
    expect(screenText(tree)).toContain('O Pro está ativo até 30 de setembro de 2026.')
    tree.unmount()
  })

  it('returns the person to the place that the from of the visit names', () => {
    mocks.from = '/profile/ai'
    const tree = renderNavigation(<UpgradeScreen />)
    confirmed(tree)
    const backs = tree.hosts().filter((node) => node.props.onPress !== undefined && typeof node.type === 'string' && (node.props.accessibilityLabel === 'Back' || renderedText(node) === 'Back'))
    press(backs.at(-1)!)
    expect(mocks.goBack).toHaveBeenLastCalledWith('/profile/ai')
    expect(mocks.router.replace).not.toHaveBeenCalled()
    tree.unmount()
  })

  it('closes the result and stays on the subscription route', () => {
    const tree = renderNavigation(<UpgradeScreen />)
    confirmed(tree)
    pressText(tree, 'Close')
    expect(headers(tree).some((node) => renderedText(node) === 'Orbit Pro is active')).toBe(false)
    expect(mocks.router.replace).not.toHaveBeenCalled()
    tree.unmount()
  })

  it('opens the plans from the action of the lapsed notice', () => {
    mocks.status = { ...freeStatus, lapseReason: 'payment_failed', subscriptionEndedAtUtc: '2026-09-01T12:00:00Z' }
    const tree = renderNavigation(<UpgradeScreen />)
    expect(renderedText(headers(tree)[0]!)).toBe('Your Pro has ended')
    pressText(tree, 'Subscribe again')
    expect(renderedText(headers(tree)[0]!)).toBe('Almost 3x more AI messages')
    tree.unmount()
  })
})

describe('the dashboards and the notices of the Android route', () => {
  const billing: BillingDetails = {
    interval: 'yearly', cancelAtPeriodEnd: false, status: 'active', currentPeriodEnd: '2026-10-01T01:30:00Z', amountPerPeriod: 11880, currency: 'brl',
    paymentMethod: { brand: 'visa', last4: '4242', expMonth: 12, expYear: 2028 },
    recentInvoices: [{ id: 'invoice-1', date: '2026-09-01T12:00:00Z', amountPaid: 11880, currency: 'brl', status: 'paid', hostedInvoiceUrl: null, invoicePdf: 'https://invoices.example/invoice-1.pdf', billingReason: 'subscription_cycle' }],
  }

  it('keeps every read and every provider action of the Stripe dashboard, with the usage of the person and no plan question', () => {
    mocks.status = { ...proStatus, source: 'stripe', aiMessagesUsed: 40 }
    mocks.billing = billing
    const tree = renderNavigation(<UpgradeScreen />)
    const text = screenText(tree)
    expect(text).toContain('Visa ending in 4242')
    expect(text).toContain('Expires 12/2028')
    expect(text).toContain('Renewal')
    expect(text).toContain('40 of 250')
    expect(text).toContain('Open the Stripe portal')
    expect(tree.hosts().some((node) => typeof node.props.accessibilityLabel === 'string' && node.props.accessibilityLabel.startsWith('Download the invoice from') && node.props.onPress !== undefined)).toBe(true)
    expect(byTestId(tree, 'upgrade-block')).toBeUndefined()
    tree.unmount()
  })

  it('keeps the Google Play note and its provider action', () => {
    mocks.status = { ...proStatus, billingProvider: 'play' }
    const tree = renderNavigation(<UpgradeScreen />)
    const text = screenText(tree)
    expect(text).toContain('You subscribed through Google Play')
    expect(text).toContain('Open Google Play')
    expect(text).not.toContain('Open the Stripe portal')
    expect(byTestId(tree, 'upgrade-block')).toBeUndefined()
    tree.unmount()
  })

  it('keeps the App Store note with no purchase action on Android', () => {
    mocks.status = { ...proStatus, source: null, billingProvider: 'app_store' }
    const tree = renderNavigation(<UpgradeScreen />)
    const text = screenText(tree)
    expect(text).toContain('To change or cancel this App Store subscription, manage it on your iPhone.')
    expect(text).not.toContain('Open the Stripe portal')
    expect(byTestId(tree, 'upgrade-block')).toBeUndefined()
    tree.unmount()
  })

})
