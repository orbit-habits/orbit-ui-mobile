import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import type { SubscriptionPlans } from '@orbit/shared/types/subscription'
import { renderedText } from '@/__tests__/support/react-test-renderer'
import { OnboardingProStep } from '@/components/onboarding/onboarding-pro-step'
import { press, renderNavigation } from '../ui/navigation-render'

const plans: SubscriptionPlans = { monthly: { unitAmount: 999, currency: 'usd' }, yearly: { unitAmount: 6999, currency: 'usd' }, savingsPercent: 42, currency: 'usd', couponPercentOff: null }

interface ProStepMocks {
  plan: 'Free' | 'Trial' | 'loading' | null
  retry: ReturnType<typeof vi.fn>
  profile: ReturnType<typeof createMockProfile> | undefined
  online: boolean
  purchase: ReturnType<typeof vi.fn>
}

const mocks = vi.hoisted((): ProStepMocks => ({ plan: 'Free', retry: vi.fn(), profile: undefined, online: true, purchase: vi.fn(() => Promise.resolve(true)) }))

vi.mock('react-i18next', async () => {
  const { testI18n } = await import('@/__tests__/support/i18n')
  return { useTranslation: () => ({ t: testI18n.getFixedT('en'), i18n: { language: 'en' } }) }
})
vi.mock('expo-router', async (original) => ({ ...await original<typeof import('expo-router')>(), useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-onboarding-plan', () => ({ useOnboardingPlan: () => ({ plan: mocks.plan, profile: mocks.profile, retry: mocks.retry }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: mocks.online }) }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showSuccess: vi.fn() }) }))
vi.mock('@/hooks/use-subscription-plans', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/use-subscription-plans')>()),
  useSubscriptionPlans: () => ({ plans, isLoading: false, isError: false, refetch: vi.fn() }),
}))
vi.mock('@/hooks/store-billing-provider', () => ({
  useStoreBilling: () => ({
    purchase: mocks.purchase, isProcessing: false, errorKey: null, clearError: vi.fn(), monthlyOffer: null, yearlyOffer: null,
    isRestoring: false, restorePurchases: vi.fn(), isLoadingProducts: false, isProductsError: false, retryProducts: vi.fn(),
  }),
}))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))

type Tree = ReturnType<typeof renderNavigation>
const byTestId = (tree: Tree, testID: string) => tree.hosts().find((node) => node.props.testID === testID)
const byLabel = (tree: Tree, label: string) => tree.hosts().find((node) => node.props.accessibilityLabel === label && node.props.onPress !== undefined)
const orbitStates = (tree: Tree) => tree.hosts().map((node) => node.props as Record<string, unknown>).filter((props) => props['data-orbit-face'] === 'rig').map((props) => props['data-orbit-state'])
const screenText = (tree: Tree) => tree.hosts().filter((node) => node.type === 'Text').map((node) => renderedText(node)).join('\n')
const headers = (tree: Tree) => tree.hosts().filter((node) => node.props.accessibilityRole === 'header').map((node) => renderedText(node))

async function settle() {
  await require('react-test-renderer').act(async () => { await Promise.resolve() })
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.plan = 'Free'
  mocks.online = true
  mocks.retry = vi.fn()
  mocks.profile = createMockProfile({ plan: 'free', hasProAccess: false, isTrialActive: false, aiMessagesUsed: 2, aiMessagesLimit: 5 })
})

describe('the Android onboarding Pro step', () => {
  it('shows the two plans on the page of the plans, with Orbit on the chosen one', () => {
    const tree = renderNavigation(<OnboardingProStep onFinish={vi.fn(async () => {})} />)
    expect(headers(tree)).toContain('Almost 3x more AI messages')
    const deals = tree.hosts().filter((node) => node.props.accessibilityRole === 'radio')
    expect(deals).toHaveLength(2)
    expect(deals.map((node) => (node.props.accessibilityState as { checked: boolean }).checked)).toEqual([true, false])
    tree.unmount()
  })

  it('starts the purchase of the selected plan and completes onboarding on the stay free exit', async () => {
    const onFinish = vi.fn(async () => {})
    const tree = renderNavigation(<OnboardingProStep onFinish={onFinish} />)
    press(tree.hosts().filter((node) => node.props.accessibilityRole === 'radio')[1]!)
    press(byLabel(tree, 'Subscribe Monthly')!)
    await settle()
    expect(mocks.purchase).toHaveBeenCalledWith('monthly')
    press(tree.hosts().find((node) => node.props.onPress !== undefined && renderedText(node) === 'Stay free')!)
    await settle()
    expect(onFinish).toHaveBeenCalledTimes(1)
    tree.unmount()
  })

  it('keeps the exit of a trial person', async () => {
    mocks.plan = 'Trial'
    mocks.profile = createMockProfile({ plan: 'pro', hasProAccess: true, isTrialActive: true, trialEndsAt: '2099-01-01T00:00:00Z' })
    const onFinish = vi.fn(async () => {})
    const tree = renderNavigation(<OnboardingProStep onFinish={onFinish} />)
    expect(byTestId(tree, 'onboarding-step-trial')).toBeDefined()
    expect(tree.hosts().filter((node) => node.props.accessibilityRole === 'header').map((node) => node.props.accessibilityLabel)).toEqual(['Orbit Pro is active'])
    expect(screenText(tree)).toMatch(/Your trial ends \w{3} \d{1,2}, \d{4}/)
    press(tree.hosts().find((node) => typeof node.props.onPress === 'function' && renderedText(node) === en.onboarding.flow.done.seeDay)!)
    await settle()
    expect(onFinish).toHaveBeenCalledTimes(1)
    tree.unmount()
  })

  it('refuses the purchase offline and says so', async () => {
    mocks.online = false
    const tree = renderNavigation(<OnboardingProStep onFinish={vi.fn(async () => {})} />)
    expect(screenText(tree)).toContain('You are offline. Reconnect to manage billing.')
    press(byLabel(tree, 'Subscribe Annual, recommended')!)
    await settle()
    expect(mocks.purchase).not.toHaveBeenCalled()
    tree.unmount()
  })

  it('shows the plans skeleton while the plan loads, with no pitch heading', () => {
    mocks.plan = 'loading'
    const tree = renderNavigation(<OnboardingProStep onFinish={vi.fn(async () => {})} />)
    const busy = tree.hosts().find((node) => (node.props.accessibilityState as { busy?: boolean } | undefined)?.busy === true)!
    expect(busy.props.accessibilityLabel).toBe('Loading...')
    expect(orbitStates(tree)).toEqual([])
    expect(headers(tree)).toEqual([])
    tree.unmount()
  })

  it('names the plan read error and reads the plan again on retry', () => {
    mocks.plan = null
    const tree = renderNavigation(<OnboardingProStep onFinish={vi.fn(async () => {})} />)
    expect(screenText(tree)).toContain('I could not load your plan.')
    expect(headers(tree)).not.toContain('Orbit Pro')
    press(tree.hosts().find((node) => node.props.onPress !== undefined && renderedText(node) === 'Try again')!)
    expect(mocks.retry).toHaveBeenCalledTimes(1)
    tree.unmount()
  })
})
