import React, { type ComponentProps, type ReactElement } from 'react'
import { StyleSheet, Text, View, type ViewStyle } from 'react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockProfile, createMockRecap } from '@orbit/shared/__tests__/factories'
import { createLoginScreenFixture } from '@orbit/shared/__tests__/auth-screen-fixtures'
import { buildWrappedSlides } from '@orbit/shared/utils'
import { referralKeys } from '@orbit/shared/query'
import { referralDashboardSchema } from '@orbit/shared/types/referral'
import { FlowShell } from '@/components/shell/flow-shell'
import { Shell412 } from '@/components/shell/shell-412'
import { NotificationInbox } from '@/components/navigation/notification-inbox'
import { LegalDocumentLayout } from '@/components/legal-document-layout'
import UpgradeScreen from '@/app/upgrade'
import { WrappedPlayer } from '@/components/wrapped/wrapped-player'
import { LoginContent } from '@/components/auth/login-content'
import { ProfileSubscreen } from '@/app/(tabs)/profile/_components/profile-subscreen'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { ThrottleScreen } from '@/components/throttle-screen'
import { UpgradeRequiredScreen } from '@/components/upgrade-required-screen'
import { HabitCreateFrame } from '@/components/habits/habit-create-frame'
import { OverlayHost } from '@/components/ui/overlay-host'
import { NativeDialog } from '@/components/ui/native-dialog'
import { SafeAreaView } from 'react-native-safe-area-context'
import { AppErrorScreen } from '@/components/ui/app-error-boundary'
import { createTokensV2 } from '@/lib/theme'
import { useThrottleStore } from '@/stores/throttle-store'
import { useVersionGateStore } from '@/stores/version-gate-store'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { measureSafeArea, type GeometryHost, type GeometryTree } from '@/__tests__/support/safe-area-geometry'

await vi.hoisted(async () => {
  const { createRequire, Module } = await import('node:module')
  const load = createRequire(import.meta.url)
  const nativePath = load.resolve('react-native')
  const nativeModule = new Module(nativePath)
  nativeModule.exports = await import('react-native')
  load.cache[nativePath] = nativeModule
  const svgPath = load.resolve('react-native-svg')
  const svgModule = new Module(svgPath)
  svgModule.exports = await import('react-native-svg')
  load.cache[svgPath] = svgModule
})
vi.mock('expo-clipboard', () => ({ }))

vi.mock('@/hooks/use-habits', () => ({}))
vi.mock('@/hooks/use-push-subscriptions', () => ({}))

const state = vi.hoisted(() => ({ top: 24, bottom: 16, left: 0, right: 0, isLive: false }))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: state.top, bottom: state.bottom, left: state.left, right: state.right }),
  SafeAreaView: ({ edges = ['top', 'right', 'bottom', 'left'], style, ...props }: ComponentProps<typeof View> & { edges?: readonly string[] }) => {
    const declared = StyleSheet.flatten(style ?? {})
    return <View {...props} testID="safe-area-owner" style={[declared, {
      paddingLeft: Number(declared.paddingLeft ?? declared.paddingHorizontal ?? declared.padding ?? 0) + (edges.includes('left') ? state.left : 0),
      paddingRight: Number(declared.paddingRight ?? declared.paddingHorizontal ?? declared.padding ?? 0) + (edges.includes('right') ? state.right : 0),
      paddingTop: Number(declared.paddingTop ?? declared.paddingVertical ?? declared.padding ?? 0) + (edges.includes('top') ? state.top : 0),
      paddingBottom: Number(declared.paddingBottom ?? declared.paddingVertical ?? declared.padding ?? 0) + (edges.includes('bottom') ? state.bottom : 0),
    }]} />
  },
}))
vi.mock('expo-router', () => ({
  useRootNavigationState: () => undefined, useRouter: () => ({ push: vi.fn(), replace: vi.fn(), dismissTo: vi.fn() }), useLocalSearchParams: () => ({}) }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark', surfaces: { screen: { backgroundColor: createTokensV2().bg } } }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: createMockProfile(), isLoading: true, refetch: vi.fn(() => Promise.resolve({ data: createMockProfile() })), patchProfile: vi.fn() }) }))
vi.mock('@/hooks/use-notification-inbox', () => ({ useNotificationInbox: () => ({ visibleNotifications: [], notifications: [], visibleUnreadCount: 0, pendingDeleteIds: [], isLoading: true }) }))
vi.mock('@/hooks/use-notifications', () => ({ useMarkNotificationRead: () => ({}), useMarkAllNotificationsRead: () => ({}), useDeleteNotification: () => ({}), useDeleteAllNotifications: () => ({}) }))
vi.mock('@/hooks/use-go-back-or-fallback', () => ({ useGoBackOrFallback: () => vi.fn() }))
vi.mock('@/hooks/use-billing', () => ({ useBilling: () => ({ isLoading: true, refetch: vi.fn() }) }))
vi.mock('@/hooks/store-billing-provider', () => ({ useStoreBilling: () => ({ clearError: vi.fn() }) }))
vi.mock('@/hooks/use-subscription-plans', async (original) => ({ ...await original<typeof import('@/hooks/use-subscription-plans')>(), useSubscriptionPlans: () => ({ isLoading: true, refetch: vi.fn() }) }))
vi.mock('@/hooks/use-subscription-status', () => ({ useSubscriptionStatus: () => ({ isLoading: true, refetch: vi.fn() }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-share-card', () => ({ useShareCard: () => ({ shareRef: { current: null }, canShareFiles: false }) }))
vi.mock('@/hooks/use-push-notifications', () => ({ usePushNotifications: () => ({ isLoading: false, isSupported: true }) }))
vi.mock('@/hooks/use-habit-suggestion', () => ({ useHabitSuggestion: () => ({ mutateAsync: vi.fn() }) }))
vi.mock('@/components/onboarding/onboarding-actions-context', () => ({ useOnboardingIsLive: () => state.isLive, useOnboardingActions: () => ({ finishOnboarding: vi.fn(), createHabit: vi.fn(), updateHabit: vi.fn(), recordCompletion: vi.fn() }) }))
vi.mock('@/app/use-login-flow', () => ({ useLoginFlow: () => ({ ...createLoginScreenFixture('email', 'en'), openTerms: vi.fn(), openPrivacyPolicy: vi.fn(), setEmail: vi.fn(), sendCode: vi.fn(), signInWithGoogle: vi.fn() }) }))
vi.mock('@/hooks/use-onboarding-plan', () => ({ useOnboardingPlan: () => ({ plan: 'Trial', profile: createMockProfile({ isTrialActive: true, hasProAccess: true }), loading: false }) }))
vi.mock('react-i18next', async (original) => ({ ...await original<typeof import('react-i18next')>(), useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/lib/i18n', () => ({ i18n: { t: (key: string) => key } }))
vi.mock('@/lib/app-version', () => ({ getAppVersion: () => '1.0.0' }))
vi.mock('react-native-gesture-handler', async (original) => {
  const actual = await original<typeof import('react-native-gesture-handler')>()
  return { ...actual, Gesture: { ...actual.Gesture, Pan: () => {
    const gesture = { activeOffsetY: () => gesture, failOffsetY: () => gesture, onEnd: () => gesture }
    return gesture
  } } }
})

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')
const recap = createMockRecap()
const tokens = createTokensV2()
const noop = () => {}
const legalProps = { title: 'Legal document', headerTitle: 'Legal', lastUpdated: 'Version', sections: [], closingNote: { id: 'closing', title: 'Closing', paragraphs: [] }, backLabel: 'Back', onBack: noop }

const surfaces: { name: string; content: () => ReactElement; modal?: boolean; aligned?: boolean; standalone?: boolean }[] = [
  { name: 'FlowShell for habit detail and step-up', content: () => <FlowShell nav={false} header={<Text accessibilityRole="header">Flow</Text>}><View /></FlowShell>, aligned: true },
  { name: 'Avisos inbox', content: () => <NotificationInbox /> },
  { name: 'legal layout', content: () => <LegalDocumentLayout {...legalProps} /> },
  { name: 'upgrade', content: () => <UpgradeScreen /> },
  { name: 'Wrapped player', content: () => <WrappedPlayer recap={recap} slides={buildWrappedSlides(recap)} period="week" tokens={tokens} onClose={noop} /> },
  { name: 'login', content: () => <LoginContent /> },
  { name: 'auth callback content', content: () => <LoginContent callback={{ state: 'account', onContinue: noop }} /> },
  { name: 'Perfil sub-screen', content: () => <ProfileSubscreen screen="preferences" /> },
  { name: 'habit create screen', content: () => <HabitCreateFrame presentation="screen" fromConversation={false} leaving={false} open title="Create" onClose={noop}><View /></HabitCreateFrame> },
  { name: 'onboarding decision modal', content: () => <OnboardingFlow />, modal: true },
  { name: 'onboarding final modal', content: () => <OnboardingFlow finalStepOnly />, modal: true },
  { name: 'throttle modal', content: () => { useThrottleStore.setState({ error: new Error('throttled') }); return <ThrottleScreen /> }, modal: true },
  { name: 'update-required modal', content: () => { useVersionGateStore.getState().markUpgradeRequired('2.0.0'); return <UpgradeRequiredScreen /> }, modal: true },
  { name: 'native window host', content: () => <NativeDialog open title="Window" onOpenChange={noop}><SafeAreaView style={{ flex: 1 }}><Text accessibilityRole="header">Window</Text></SafeAreaView></NativeDialog>, modal: true },
  { name: 'root error screen', content: () => <AppErrorScreen error={new Error('failed')} retry={noop} standalone />, standalone: true },
]

let queryClient: QueryClient
beforeEach(() => {
  state.left = 0
  state.right = 0
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClient.setQueryData(referralKeys.all, referralDashboardSchema.parse({
    code: 'PREVIEW',
    link: 'https://app.useorbit.org/r/PREVIEW',
    stats: {
      referralCode: 'PREVIEW',
      referralLink: 'https://app.useorbit.org/r/PREVIEW',
      successfulReferrals: 0,
      pendingReferrals: 0,
      maxReferrals: 10,
      rewardType: 'pro_days',
      discountPercent: 10,
      proDaysPerReferral: 7,
    },
  }))
})

afterEach(() => { queryClient.clear(); useThrottleStore.getState().clear(); useVersionGateStore.setState({ upgradeRequired: false, minVersion: null }); useOnboardingDraftStore.getState().reset() })

it.each(surfaces)('keeps $name below the top inset; new full-screen owners must join this table', async (surface) => {
  for (const top of surface.standalone ? [0, 24, 48, 96] : [0, 24, 48]) {
    state.top = top
    const content = surface.content()
    let tree!: GeometryTree
    await renderer.act(() => { tree = renderer.create(<QueryClientProvider client={queryClient}>{surface.modal ? <OverlayHost>{content}</OverlayHost> : surface.standalone ? content : <Shell412 nav={false} safeAreaTop={false}>{content}</Shell412>}</QueryClientProvider>) as GeometryTree })
    try {
      const roots = tree.toJSON() as GeometryHost | GeometryHost[]
      const host = Array.isArray(roots) ? roots.find((root) => root.type === 'Modal')! : roots
      expect(host, surface.name).toBeDefined()
      let headerCount = 0
      const geometry = measureSafeArea(host, (host) => {
        if (host.props.accessibilityRole === 'header') return `header-${headerCount++}`
        if (host.props.testID === 'safe-area-owner' || host.props.testID === 'shell-background') return 'owner'
        if (surface.standalone && host.props.testID === 'failure-screen') return 'owner'
        if (host.props.testID === 'wrapped-header') return 'wrapped'
        if (host.type === 'KeyboardAvoidingView' && ['login', 'auth callback content'].includes(surface.name)) return 'login'
      })
      expect(headerCount, surface.name).toBeGreaterThan(0)
      for (const [key, box] of geometry) {
        if (key.startsWith('header-')) expect(box.top, `${surface.name} ${key}`).toBeGreaterThanOrEqual(top)
      }
      const owner = geometry.get('wrapped') ?? geometry.get('login') ?? geometry.get('owner')
      expect(owner, surface.name).toBeDefined()
      expect(owner!.contentTop, surface.name).toBe(surface.name === 'Wrapped player' ? top + 8 : top)
      if (surface.aligned) expect(geometry.get('header-0')!.top).toBe(top)
      if (surface.modal) expect(tree.root.findAll((node) => String(node.type) === 'Modal' && node.props.visible === true)).toHaveLength(1)
    } finally { await renderer.act(() => tree.unmount()) }
  }
})

it.each(surfaces)('keeps $name inside asymmetric side insets', async (surface) => {
  state.left = 28
  state.right = 64
  state.top = 24
  const content = surface.content()
  let tree!: GeometryTree
  await renderer.act(() => { tree = renderer.create(<QueryClientProvider client={queryClient}>{surface.modal ? <OverlayHost><Shell412 nav={false} safeAreaTop={false}>{content}</Shell412></OverlayHost> : surface.standalone ? content : <Shell412 nav={false} safeAreaTop={false}>{content}</Shell412>}</QueryClientProvider>) as GeometryTree })
  try {
    const roots = tree.toJSON() as GeometryHost | GeometryHost[]
    const host = Array.isArray(roots) ? roots.find((root) => root.type === 'Modal')! : roots
    let headerCount = 0
    let surfaceFound = false
    const geometry = measureSafeArea(host, (node) => {
      if (!surfaceFound && (node === host && surface.modal || node.props.testID === 'shell-background' || surface.standalone && node.props.testID === 'safe-area-owner')) { surfaceFound = true; return 'surface' }
      if (node.props.testID === 'page-header') return 'divider'
      return node.props.accessibilityRole === 'header' ? `header-${headerCount++}` : undefined
    })
    const background = geometry.get('surface')!
    expect(background.left, surface.name).toBe(0)
    expect(background.width, surface.name).toBe(412)
    expect(headerCount).toBeGreaterThan(0)
    if (surface.name === 'throttle modal') expect(geometry.get('header-0')!.left).toBe(state.left + 16)
    const divider = geometry.get('divider')
    if (divider) { expect(divider.left).toBe(0); expect(divider.width).toBe(412) }
    for (const [key, box] of geometry) {
      if (key === 'surface' || key === 'divider') continue
      expect(box.left, surface.name).toBeGreaterThanOrEqual(state.left)
      expect(box.left + box.width, surface.name).toBeLessThanOrEqual(412 - state.right)
    }
  } finally { await renderer.act(() => tree.unmount()) }
})

it('adds side padding to a standalone flow without changing its gutters', async () => {
  state.left = 28
  state.right = 64
  let tree!: GeometryTree
  await renderer.act(() => { tree = renderer.create(<FlowShell nav={false} action={<Text>Continue</Text>}><Text>Flow</Text></FlowShell>) as GeometryTree })
  try {
    const owner = tree.root.findAll(node => typeof node.type === 'string' && node.props.testID === 'safe-area-owner')[0]!
    expect(StyleSheet.flatten(owner.props.style as ViewStyle).paddingLeft ?? 0).toBe(0)
    expect(StyleSheet.flatten(owner.props.style as ViewStyle).paddingRight ?? 0).toBe(0)
    const scroll = tree.root.findAll(node => String(node.type) === 'ScrollView')[0]!
    expect(StyleSheet.flatten(scroll.props.contentContainerStyle as ViewStyle)).toMatchObject({ paddingLeft: 16 + state.left, paddingRight: 16 + state.right })
  } finally { await renderer.act(() => tree.unmount()) }
})

it('shares one side inset between nested shell owners', async () => {
  state.left = 28
  state.right = 64
  let tree!: GeometryTree
  await renderer.act(() => { tree = renderer.create(<Shell412 nav={false} safeAreaTop={false}>
    <FlowShell nav={false}><Shell412 nav={false}><Text testID="nested-flow-content">Flow</Text></Shell412></FlowShell>
  </Shell412>) as GeometryTree })
  try {
    const owners = tree.root.findAll(node => typeof node.type === 'string' && (node.props.testID === 'shell-412' || node.props.testID === 'safe-area-owner'))
    expect(owners).toHaveLength(3)
    const styles = owners.map(owner => StyleSheet.flatten(owner.props.style as ViewStyle))
    expect(styles.map(style => style.paddingLeft ?? 0)).toEqual([0, 0, 0])
    expect(styles.map(style => style.paddingRight ?? 0)).toEqual([0, 0, 0])
    const geometry = measureSafeArea(tree.toJSON(), host => host.props.testID)
    expect(geometry.get('nested-flow-content')!.left).toBe(16 + state.left)
    expect(geometry.get('nested-flow-content')!.left + geometry.get('nested-flow-content')!.width).toBe(412 - state.right - 16)
  } finally { await renderer.act(() => tree.unmount()) }
})
