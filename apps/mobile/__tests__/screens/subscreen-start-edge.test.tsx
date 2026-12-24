import React from 'react'
import TestRenderer from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { subscriptionStatusSchema } from '@orbit/shared/types/profile'
import AboutScreen from '@/app/about'
import SupportScreen from '@/app/support'
import UpgradeScreen from '@/app/upgrade'
import { __resetTestHostConfig, __setWindowDimensions } from '@/test-mocks/react-native'
import { controlBoxes, controlProblems } from '@/__tests__/support/control-geometry'

const mocks = vi.hoisted(() => ({
  status: null as ReturnType<typeof subscriptionStatusSchema.parse> | null,
  loading: false,
  failed: false,
  online: true,
  apiClient: vi.fn(),
}))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))
vi.mock('@/lib/api-client', () => ({ apiClient: mocks.apiClient }))
vi.mock('expo-router', () => ({
  useRootNavigationState: () => undefined,
  useRouter: () => ({ push: vi.fn() }), useLocalSearchParams: () => ({}) }))
vi.mock('@/hooks/use-go-back-or-fallback', () => ({ useGoBackOrFallback: () => vi.fn() }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: createMockProfile() }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: mocks.online }) }))
vi.mock('@/hooks/use-flag', () => ({ useFlag: () => false }))
vi.mock('@/hooks/use-subscription-status', () => ({ useSubscriptionStatus: () => ({
  status: mocks.status, isLoading: mocks.loading, isError: mocks.failed, refetch: vi.fn(),
}) }))
vi.mock('@/hooks/use-subscription-plans', () => ({ useSubscriptionPlans: () => ({ plans: null, isLoading: true, refetch: vi.fn() }) }))
vi.mock('@/hooks/use-billing', () => ({ useBilling: () => ({ billing: null, refetch: vi.fn() }) }))
vi.mock('@/hooks/store-billing-provider', () => ({ useStoreBilling: () => ({ clearError: vi.fn(), purchase: vi.fn(), restorePurchases: vi.fn() }) }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showSuccess: vi.fn() }) }))
vi.mock('@/components/onboarding/feature-guide-drawer', () => ({ FeatureGuideDrawer: () => null }))

beforeEach(() => {
  mocks.status = subscriptionStatusSchema.parse({ ...createMockProfile(), source: null, hasProAccess: false, isTrialActive: false })
  mocks.loading = false
  mocks.failed = false
  mocks.online = true
  mocks.apiClient.mockReset().mockResolvedValue(undefined)
})
afterEach(__resetTestHostConfig)

async function renderScreen(screen: React.ReactElement, width: number) {
  __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
  let tree!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(() => { tree = TestRenderer.create(screen) })
  return tree
}

type Tree = ReturnType<typeof TestRenderer.create>
const WIDTHS = [360, 412, 840, 1200]
const RULES = [
  ['stays in the width of the screen', /outside the width/],
  ['is 44 points or more in each direction', /: target /],
  ['covers no other control', / covers /],
] as const

function problems(tree: Tree, width: number, rule: RegExp) {
  const controls = controlBoxes(tree.toJSON() as never, width).map((control) => ({ ...control, clips: [] }))
  expect(controls.length).toBeGreaterThan(0)
  return controlProblems(controls, { width, top: -1e6, bottom: 1e6 }).filter((line) => rule.test(line))
}

function upgradeState(state: string) {
  mocks.loading = state === 'loading'
  mocks.failed = state === 'load-failed'
  mocks.online = state !== 'offline'
  if (state === 'lapsed') mocks.status = subscriptionStatusSchema.parse({ ...mocks.status, lapseReason: 'expired' })
  if (state === 'stripe' || state === 'play') mocks.status = subscriptionStatusSchema.parse({ ...mocks.status, plan: 'pro', hasProAccess: true, isTrialActive: false, source: state })
}

describe.each(RULES)('every control of About, Support and Upgrade %s', (_rule, pattern) => {
  it.each(WIDTHS)('at %ipx', async (width) => {
    const found: string[] = []
    const cases: [string, () => React.ReactElement, (() => void) | null][] = [
      ['About', () => <AboutScreen />, null],
      ['Support online', () => <SupportScreen />, null],
      ['Support offline', () => <SupportScreen />, () => { mocks.online = false }],
      ...(['free', 'offline', 'lapsed', 'stripe', 'play', 'loading', 'load-failed'] as const).map((state): [string, () => React.ReactElement, () => void] => [`Upgrade ${state}`, () => <UpgradeScreen />, () => upgradeState(state)]),
    ]
    for (const [name, screen, arrange] of cases) {
      arrange?.()
      const tree = await renderScreen(screen(), width)
      try {
        if (name !== 'Upgrade loading') for (const line of problems(tree, width, pattern)) found.push(`${name}: ${line}`)
      } finally { await TestRenderer.act(() => tree.update(<></>)) }
    }
    expect(found, found.join('\n')).toEqual([])
  })
})
