import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockProfile } from '@orbit/shared/__tests__/factories'

import UpgradeScreen from '@/app/upgrade'
import SupportScreen from '@/app/support'
import { StoreBillingProvider } from '@/hooks/store-billing-provider'

vi.mock('@/components/referral/referral-drawer', () => ({
  ReferralDrawer: () => null,
}))

const TestRenderer = require('react-test-renderer')

vi.hoisted(() => {
  ;(globalThis as { __DEV__?: boolean }).__DEV__ = false
})

const colorProxy = new Proxy(
  {},
  {
    get: (_target, prop: string) => (prop === 'white' ? '#ffffff' : '#111111'),
  },
)

const mocks = vi.hoisted(() => {
  const storage = new Map<string, string>()
  const router = {
    push: vi.fn(),
    replace: vi.fn(),
  }
  const queryClient = {
    clear: vi.fn(),
    invalidateQueries: vi.fn(async () => {}),
  }

  return {
    storage,
    router,
    queryClient,
    apiClient: vi.fn(),
    logout: vi.fn(),
    useOffline: vi.fn(() => ({
      isOnline: false,
      pendingCount: 0,
      enqueue: vi.fn(),
      flush: vi.fn(),
      isFlushing: false,
    })),
    useProfile: vi.fn(() => ({
      profile: createMockProfile({
        hasProAccess: true,
        isTrialActive: false,
        isLifetimePro: false,
      }),
      isLoading: false,
      error: null,
    })),
    useGamificationProfile: vi.fn(() => ({ profile: null })),
    useHasProAccess: vi.fn(() => true),
    useTrialExpired: vi.fn(() => false),
    useTrialUrgent: vi.fn(() => false),
    useSubscriptionPlans: vi.fn(() => ({
      plans: null,
      isLoading: false,
      isError: true,
      refetch: vi.fn(),
      discountedAmount: (value: number) => value,
    })),
    useBilling: vi.fn(() => ({
      billing: null,
      isLoading: false,
      isError: true,
      refetch: vi.fn(),
    })),
    useQueryClient: vi.fn(() => queryClient),
    useRouter: vi.fn(() => router),
    useLocalSearchParams: vi.fn(() => ({})),
    useTranslation: vi.fn(() => ({
      t: (key: string, params?: Record<string, unknown>) =>
        params ? `${key}(${JSON.stringify(params)})` : key,
      i18n: { language: 'en' },
    })),
    useAppTheme: vi.fn(() => ({
      colors: colorProxy,
      currentScheme: 'purple',
      currentTheme: 'dark',
    })),
    asyncStorageGetItem: vi.fn((key: string) => Promise.resolve(storage.get(key) ?? null)),
    asyncStorageSetItem: vi.fn((key: string, value: string) => {
      storage.set(key, value)
      return Promise.resolve()
    }),
    asyncStorageRemoveItem: vi.fn((key: string) => {
      storage.delete(key)
      return Promise.resolve()
    }),
    buildQueuedMutation: vi.fn((mutation: Record<string, unknown>) => mutation),
    createQueuedAck: vi.fn((queuedMutationId: string) => ({ queued: true, queuedMutationId })),
    isQueuedResult: vi.fn(() => false),
    queueOrExecute: vi.fn(() => Promise.resolve({ queued: false, queuedMutationId: 'mutation-1' })),
    clearChecklistTemplates: vi.fn(async () => {}),
    clearPersistedQueryCache: vi.fn(async () => {}),
    plural: vi.fn((value: string) => value),
    themeToggle: vi.fn(() => React.createElement('ThemeToggle')),
  }
})

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: mocks.asyncStorageGetItem,
    setItem: mocks.asyncStorageSetItem,
    removeItem: mocks.asyncStorageRemoveItem,
  },
}))

vi.mock('react-native', async () => {
  const actual = await import('../../test-mocks/react-native')
  const keyboardListener = {
    remove: vi.fn(),
  }
  return {
    ...actual,
    KeyboardAvoidingView: actual.View,
    Keyboard: {
      ...actual.Keyboard,
      addListener: vi.fn(() => keyboardListener),
      dismiss: vi.fn(),
    },
  }
})

vi.mock('expo', () => ({
  __esModule: true,
  requireNativeModule: vi.fn(() => ({})),
}))

vi.mock('@/stores/offline-sync-store', () => ({
  useOfflineSyncStore: { getState: () => ({ clearDrops: vi.fn(() => Promise.resolve()) }) },
}))

vi.mock('expo-router', () => ({
  useRootNavigationState: () => undefined,
  useRouter: mocks.useRouter,
  useLocalSearchParams: mocks.useLocalSearchParams,
}))

vi.mock('react-i18next', () => ({
  useTranslation: mocks.useTranslation,
}))

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: mocks.useQueryClient,
  useQuery: () => ({ data: undefined, isLoading: false, error: null }),
  useMutation: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
}))

vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: mocks.useAppTheme,
}))

vi.mock('@/lib/theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/theme')>()
  return {
    ...actual,
    createColors: () => colorProxy,
    createTokensV2: () => colorProxy,
  }
})

vi.mock('@/components/navigation/notification-bell', () => ({
  NotificationBell: () => null,
}))

vi.mock('@/components/ui/theme-toggle', () => ({
  ThemeToggle: () => null,
}))

vi.mock('@/components/ui/list-row', () => ({
  SettingsRow: () => null,
}))

vi.mock('@/app/(tabs)/profile/_components/profile-nav-card', () => ({
  ProfileNavCard: () => null,
}))




vi.mock('@/hooks/use-offline', () => ({
  useOffline: mocks.useOffline,
}))

vi.mock('@/hooks/use-profile', () => ({
  useProfile: mocks.useProfile,
  useHasProAccess: mocks.useHasProAccess,
  useTrialExpired: mocks.useTrialExpired,
  useTrialUrgent: mocks.useTrialUrgent,
}))

vi.mock('@/hooks/use-gamification', () => ({
  useGamificationProfile: mocks.useGamificationProfile,
  useReportEvent: () => ({ mutate: vi.fn() }),
  useStreakInfo: () => ({ data: { currentStreak: 0, isFrozenToday: false } }),
}))

vi.mock('@/hooks/use-subscription-plans', () => ({
  useSubscriptionPlans: mocks.useSubscriptionPlans,
  formatPrice: (amount: number, currency: string) => `${currency}:${amount}`,
  monthlyEquivalent: (amount: number) => amount,
}))

vi.mock('@/hooks/use-billing', () => ({
  useBilling: mocks.useBilling,
}))

vi.mock('@/stores/auth-store', () => ({
  useAuthStore: (selector: (state: { logout: () => void }) => unknown) =>
    selector({ logout: mocks.logout }),
}))

vi.mock('@/components/ui/theme-toggle', () => ({
  ThemeToggle: mocks.themeToggle,
}))


vi.mock('@/lib/api-client', () => ({
  apiClient: mocks.apiClient,
}))

vi.mock('@/lib/checklist-template-storage', () => ({
  clearChecklistTemplates: mocks.clearChecklistTemplates,
}))

vi.mock('@/lib/query-client', () => ({
  clearPersistedQueryCache: mocks.clearPersistedQueryCache,
}))

vi.mock('@/lib/offline-mutations', () => ({
  buildQueuedMutation: mocks.buildQueuedMutation,
  createQueuedAck: mocks.createQueuedAck,
  isQueuedResult: mocks.isQueuedResult,
  queueOrExecute: mocks.queueOrExecute,
}))

vi.mock('@/lib/offline-queue', () => ({
  clear: vi.fn(),
  count: vi.fn(() => 0),
  enqueue: vi.fn(),
  getAll: vi.fn(() => []),
  getById: vi.fn(() => null),
  remove: vi.fn(),
  replaceEntityReferences: vi.fn(),
  subscribeQueueCount: vi.fn(() => () => {}),
  update: vi.fn(),
}))

vi.mock('@/lib/plural', () => ({
  plural: mocks.plural,
}))

vi.mock('react-native-svg', () => {
  const createSvg = (name: string) => (props: Record<string, unknown>) =>
    React.createElement(name, props)

  return {
    __esModule: true,
    default: createSvg('Svg'),
    Defs: createSvg('Defs'),
    Path: createSvg('Path'),
    ClipPath: createSvg('ClipPath'),
    G: createSvg('G'),
    Circle: createSvg('Circle'),
    Rect: createSvg('Rect'),
    Stop: createSvg('Stop'),
  }
})

function flattenText(node: any): string {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(flattenText).join('')
  if (typeof node === 'object' && 'props' in node) return flattenText(node.props.children)
  return ''
}

async function renderScreen(element: React.ReactElement) {
  let tree: any

  await TestRenderer.act(async () => {
    tree = TestRenderer.create(element)
    await Promise.resolve()
    await Promise.resolve()
  })

  return tree
}

describe('intentional offline UX screens', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.storage.clear()
    mocks.useOffline.mockReturnValue({
      isOnline: false,
      pendingCount: 0,
      enqueue: vi.fn(),
      flush: vi.fn(),
      isFlushing: false,
    })
    mocks.useProfile.mockReturnValue({
      profile: createMockProfile({
        hasProAccess: true,
        isTrialActive: false,
        isLifetimePro: false,
      }),
      isLoading: false,
      error: null,
    })
    mocks.useGamificationProfile.mockReturnValue({ profile: null })
    mocks.useHasProAccess.mockReturnValue(true)
    mocks.useTrialExpired.mockReturnValue(false)
    mocks.useTrialUrgent.mockReturnValue(false)
    mocks.useSubscriptionPlans.mockReturnValue({
      plans: null,
      isLoading: false,
      isError: true,
      refetch: vi.fn(),
      discountedAmount: (value: number) => value,
    })
    mocks.useBilling.mockReturnValue({
      billing: null,
      isLoading: false,
      isError: true,
      refetch: vi.fn(),
    })
    mocks.router.push.mockClear()
    mocks.router.replace.mockClear()
    mocks.apiClient.mockClear()
    mocks.logout.mockClear()
  })

  it('suppresses live-only billing and plan error cards while offline', async () => {
    vi.useFakeTimers()
    try {
      const tree = await renderScreen(<StoreBillingProvider><UpgradeScreen /></StoreBillingProvider>)
      const waiting = tree.root.findAllByType('Text').map((node: any) => flattenText(node.props.children))
      expect(waiting, 'the store products still load: the screen says so, not an error').toContain('upgrade.plans.loading')
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(10_001) })
      const texts = tree.root.findAllByType('Text').map((node: any) => flattenText(node.props.children))
      expect(texts).toContain('upgrade.billing.offline')
      expect(texts).not.toContain('upgrade.plans.error')
      expect(texts).not.toContain('upgrade.billing.error')
    } finally { vi.useRealTimers() }
  })

  it('renders an explicit offline state for support instead of sending live requests', async () => {
    const tree = await renderScreen(<SupportScreen />)

    const texts = tree.root.findAllByType('Text').map((node: any) => flattenText(node.props.children))
    expect(texts).toContain('profile.support.offlineReason')
  })
})
