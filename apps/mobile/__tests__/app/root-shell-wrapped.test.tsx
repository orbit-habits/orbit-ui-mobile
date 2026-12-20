import { Stack } from 'expo-router'
import React, { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Text, TextInput } from 'react-native'
import { Portal, PortalHost } from '@rn-primitives/portal'
import { createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { normalizeHabitQueryData } from '@orbit/shared/utils/habit-normalization'
import { buildHabitCreateHref } from '@orbit/shared/utils'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import en from '@orbit/shared/i18n/en.json'
import { __setWindowDimensions } from '../../test-mocks/react-native'
import { useUIStore } from '@/stores/ui-store'
import TodayScreen from '@/app/(tabs)/index'
import RootLayout from '@/app/_layout'
import { Shell412 } from '@/components/shell/shell-412'
import {
  dismissNotificationDeleteNotices,
  getNotificationDeleteNoticeSnapshot,
  queuePendingNotificationDelete,
  resetPendingNotificationDeletesForTests,
  subscribePendingNotificationDeleteIds,
} from '@/lib/pending-notification-deletes'

const preferenceStorage = vi.hoisted(() => new Map<string, string>())
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: (key: string) => Promise.resolve(preferenceStorage.get(key) ?? null),
  setItem: (key: string, value: string) => { preferenceStorage.set(key, value); return Promise.resolve() },
  removeItem: (key: string) => { preferenceStorage.delete(key); return Promise.resolve() },
} }))

const RootPortalContext = createContext('outside-providers')

function RootPortalProbe() {
  return React.createElement(Text, { testID: 'root-portal-probe' }, useContext(RootPortalContext))
}

const routeState = vi.hoisted(() => ({
  mountToday: false,
  hasData: false,
  hasError: false,
  habits: new Map<string, NormalizedHabit>(),
  paints: [] as boolean[],
  pathname: '/wrapped',
  segments: ['wrapped'],
  searchParams: {},
}))
const authState = vi.hoisted(() => ({ isAuthenticated: true }))
const createState = vi.hoisted(() => ({
  profile: undefined as { hasProAccess: boolean } | undefined,
  profileError: false,
  count: 0,
  countLoaded: false,
  reducedMotion: false,
  push: vi.fn(),
  showCreate: vi.fn(),
  setLastDestination: vi.fn(),
  conversationOpen: false,
  portalVisible: false,
  shellRenders: 0,
}))

vi.mock('expo-router', () => {
  const Stack = Object.assign(
    ({ children }: Readonly<{ children?: ReactNode }>) => children,
    {
      Protected: ({ children }: Readonly<{ children?: ReactNode }>) => children,
      Screen: () => null,
    },
  )

  return {
    useFocusEffect: (callback: () => void | (() => void)) => React.useEffect(callback, [callback]),
    DarkTheme: { colors: {} },
    DefaultTheme: { colors: {} },
    Stack,
    ThemeProvider: ({ children }: Readonly<{ children?: ReactNode }>) =>
      React.createElement(RootPortalContext.Provider, { value: `${useContext(RootPortalContext)}/navigation` }, children),
    useGlobalSearchParams: () => routeState.searchParams,
    usePathname: () => routeState.pathname,
    useRouter: () => ({ push: createState.push, replace: vi.fn() }),
    useSegments: () => routeState.segments,
  }
})

vi.mock('expo-linking', () => ({ useLinkingURL: () => null }))
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }))
vi.mock('expo-router/react-navigation', () => ({}))
vi.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: ({ children }: Readonly<{ children?: ReactNode }>) => children,
}))
vi.mock('@sentry/react-native', () => ({ wrap: (component: unknown) => component }))
vi.mock('@/lib/providers', () => ({
  Providers: ({ children }: Readonly<{ children?: ReactNode }>) =>
    React.createElement(RootPortalContext.Provider, { value: 'providers' }, children),
  useCaptureReady: () => false,
}))
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: (selector: (state: { isAuthenticated: boolean }) => unknown) =>
    selector(authState),
}))
vi.mock('@/hooks/use-gamification', () => ({
  useGamificationProfile: () => ({
    clearLevelUp: vi.fn(),
    crossedStreakMilestones: [],
    leveledUp: false,
    newAchievements: [],
    newLevel: null,
  }),
}))
vi.mock('@/hooks/use-profile', () => ({
  useHasProAccess: () => createState.profile?.hasProAccess ?? false,
  useProfile: () => ({ profile: createState.profile, isError: createState.profileError, refetch: vi.fn() }),
}))
vi.mock('@/hooks/use-timezone-auto-sync', () => ({ useTimezoneAutoSync: vi.fn() }))
vi.mock('@/hooks/use-habit-queries', () => {

return { EMPTY_HABITS_BY_ID: new Map(),
  useTotalHabitCount: () => createState.count,
  useHabits: () => ({ data: routeState.hasData ? { habitsById: routeState.habits, childrenByParent: new Map() } : undefined, isFetching: !routeState.hasData && !routeState.hasError, isError: routeState.hasError }),
  useHabitCountLoaded: () => ({ count: createState.count, isLoaded: createState.countLoaded }) }
})
vi.mock('@/hooks/use-habits', () => ({
  EMPTY_HABITS_BY_ID: new Map(),
  useTotalHabitCount: () => createState.count,
  useHabits: () => ({ data: routeState.hasData ? { habitsById: routeState.habits, childrenByParent: new Map() } : undefined, isFetching: !routeState.hasData && !routeState.hasError, isError: routeState.hasError }),
}))
vi.mock('@/components/navigation/root-stack-screens', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/components/navigation/root-stack-screens')>()
  return { RootStackScreens: () => <>
    <FirstPaint />{routeState.mountToday ? <TodayScreen /> : <original.RootStackScreens />}
  </> }
})
vi.mock('@/components/habit-list', () => ({ HabitList: ({ onCreatePress }: Readonly<{ onCreatePress: () => void }>) => <Text testID="today-list" onPress={onCreatePress}>Today list</Text> }))
vi.mock('@/components/today/today-astra', () => ({ TodayAstra: () => null }))
vi.mock('@/components/today/today-date-control', () => ({ TodayDateControl: () => null }))
vi.mock('@/components/today/today-modals', () => ({ TodayModals: () => null }))
vi.mock('@/app/(tabs)/use-today-motion', () => ({ useTodayMotion: () => ({ renderBulkActionBar: false }) }))
vi.mock('@/app/(tabs)/use-today-selection', () => ({ useTodaySelection: () => ({ clearSelection: vi.fn() }) }))
vi.mock('@/app/(tabs)/use-today-date', () => ({
  useCurrentDate: () => '2026-09-14',
  useTodayDate: () => ({ dateStr: '2026-09-14', today: '2026-09-14' }),
}))
vi.mock('@/lib/theme', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/theme')>()),
  createTokensV2: () => ({ bg: '#111111', fg1: '#ffffff', hairline: '#222222', primary: '#c4530f' }),
}))
vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({
    currentScheme: 'orange',
    currentTheme: 'dark',
    surfaces: {
      elevated: { backgroundColor: '#18181b' },
      screen: { backgroundColor: '#111111' },
    },
  }),
}))
vi.mock('@/lib/motion', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/motion')>(),
  usePrefersReducedMotion: () => createState.reducedMotion,
  mobileMotion: { presets: { 'route-push': { enterDuration: 200 } } },
}))
vi.mock('@/lib/orbit-widget', () => ({ syncWidgetTheme: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/back-navigation', () => ({
  dismissOrFallback: vi.fn(),
  getAndroidBackFallbackRoute: () => null,
}))
vi.mock('@/lib/overlay-stack', () => ({ dismissTopOverlay: () => false }))
vi.mock('@/lib/upgrade-route', () => ({ buildUpgradeHref: () => '/upgrade' }))
function setConversationOpen(open: boolean) { createState.conversationOpen = open }

vi.mock('@/stores/ui-store', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/stores/ui-store')>()
  return { ...original, useUIStore: Object.assign(
    (selector: (state: ReturnType<typeof original.useUIStore.getState>) => unknown) => original.useUIStore((state) => selector({
      ...state,
      astraConversationOpen: createState.conversationOpen,
      setAstraConversationOpen: setConversationOpen,
      setShowCreateModal: createState.showCreate,
      setLastDestination: createState.setLastDestination,
    })), original.useUIStore,
  ) }
})
vi.mock('@/stores/referral-prompt-store', () => ({
  useReferralPromptStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      armConsentPrompt: vi.fn(),
      armMilestoneSharePrompt: vi.fn(),
      armReferralPrompt: vi.fn(),
      armReviewPrompt: vi.fn(),
    }),
}))
vi.mock('@orbit/shared/stores', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@orbit/shared/stores')>()),
  MARKETING_CONSENT_MILESTONE_KEY: 'marketing-consent',
  getMilestoneShareAchievementKey: vi.fn(),
  getMilestoneShareStreakKey: vi.fn(),
  getReferralLevelMilestone: vi.fn(),
  getReviewMomentLevelKey: vi.fn(),
}))
vi.mock('@orbit/shared/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@orbit/shared/utils')>()),
  formatAPIDate: () => '2026-09-14',
  isShareableAchievement: () => false,
}))
vi.mock('@/stores/review-reminder-store', () => ({
  isReviewMomentEligible: () => false,
  useReviewReminderStore: { getState: () => ({}) },
}))
vi.mock('@/components/onboarding/onboarding-actions-context', () => ({
  useLiveOnboardingActions: () => ({}),
}))
vi.mock('@/stores/onboarding-draft-store', () => ({
  useOnboardingDraftStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({ hasPendingAnswers: () => false, onboardingLocallyDone: true }),
}))
vi.mock('@/hooks/use-onboarding-flush', () => ({ useOnboardingFlush: vi.fn() }))
vi.mock('@/hooks/use-retained-onboarding-guard', () => ({
  useRetainedOnboardingGuard: () => false,
}))

vi.mock('@/components/navigation/notification-delete-notice', () => ({
  NotificationDeleteNotice: () => {
    const notice = useSyncExternalStore(
      subscribePendingNotificationDeleteIds,
      getNotificationDeleteNoticeSnapshot,
      getNotificationDeleteNoticeSnapshot,
    )
    return notice?.kind === 'failed'
      ? React.createElement(Text, null, "Couldn't delete that alert. Try again.")
      : null
  },
}))
vi.mock('@/components/navigation/destination-tab-bar', () => ({
  DestinationTabBar: () => null,
}))
vi.mock('@/components/global-overlays', () => ({ OverlayLayer: 'OverlayLayer' }))
vi.mock('@/hooks/use-flag', () => ({ useFlag: () => false }))
vi.mock('@/components/offline-notice', () => ({ useOfflineNoticeContent: () => null }))
vi.mock('@/components/gamification/celebration-panel', () => ({
  CelebrationPanel: () => null,
}))
vi.mock('@/components/ui/app-toast', () => ({ AppToast: () => null }))
vi.mock('@/components/ui/app-error-boundary', () => ({ AppErrorScreen: () => null }))
vi.mock('@/components/chat/conversation', () => ({ AstraConversation: () => React.createElement(Text, { testID: 'conversation-content' }, 'Conversation') }))
vi.mock('@/components/throttle-screen', () => ({
  ThrottleScreen: () => createState.portalVisible
    ? <Portal name="root-portal-probe"><RootPortalProbe /></Portal>
    : null,
}))
vi.mock('@/components/upgrade-required-screen', () => ({
  UpgradeRequiredScreen: () => null,
}))

vi.mock('@/hooks/use-chat-composer', () => ({
  useChatComposer: () => {
    createState.shellRenders += 1
    const [value, onChangeValue] = React.useState('Keep this draft')
    return { composerProps: {
      words: en.shell.composer,
      value,
      state: 'idle',
      suggestions: [
        { id: 'first', label: 'First suggestion', onSelect: vi.fn() },
        { id: 'second', label: 'Second suggestion', onSelect: vi.fn() },
        { id: 'third', label: 'Third suggestion', onSelect: vi.fn() },
      ],
      onChangeValue,
      onSend: vi.fn(),
    } }
  },
}))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-push-notifications', () => ({
  usePushNotifications: () => ({ requestFirstUsePermission: vi.fn() }),
  PushNotificationsProvider: ({ children }: Readonly<{ children?: ReactNode }>) => children,
}))
vi.mock('@/lib/capture-mode', () => ({
  captureBuildEnabled: false,
  captureRequestProbeIdFromUrl: () => null,
  captureRouteProbeId: () => 'capture-probe',
  shouldExposeOnboardingRoute: () => false,
}))

const mountedRoots: import('react-test-renderer').ReactTestRenderer[] = []

const TestRenderer: typeof import('react-test-renderer') = require('react-test-renderer')
type ReactTestRenderer = import('react-test-renderer').ReactTestRenderer

function findByTestId(tree: ReactTestRenderer, testID: string) {
  return tree.root.findAll(
    (node) => typeof node.type === 'string' && node.props.testID === testID,
  )
}

function FirstPaint() {
  const hidden = useUIStore((state) => state.todayFabHidden)
  React.useLayoutEffect(() => { routeState.paints.push(!hidden) })
  return null
}

async function renderRoot() {
  let tree!: ReactTestRenderer
  await TestRenderer.act(() => {
    tree = TestRenderer.create(React.createElement(RootLayout))
  })
  mountedRoots.push(tree)
  return tree
}

describe('Wrapped root shell', () => {
  it('replaces the Hoje composer with one Astra button', async () => {
    routeState.pathname = '/'
    routeState.segments = ['(tabs)']
    const tree = await renderRoot()
    expect(findByTestId(tree, 'composer-field')).toHaveLength(0)
    expect(findByTestId(tree, 'astra-button')).toHaveLength(1)
  })

  it.each([true, false])('hosts portals once inside app and navigation providers when authenticated is %s', async (authenticated) => {
    authState.isAuthenticated = authenticated
    const tree = await renderRoot()
    expect(tree.root.findAll((node) => node.type === PortalHost && node.props.name === undefined)).toHaveLength(1)
    const windowHosts = tree.root.findAll((node) => node.type === PortalHost && node.props.name !== undefined)
    expect(windowHosts).toHaveLength(1)
    const windowHostName = windowHosts[0]!.props.name as string
    expect(findByTestId(tree, 'root-portal-probe')).toHaveLength(0)
    createState.portalVisible = true
    await TestRenderer.act(() => tree.update(React.createElement(RootLayout)))
    expect(findByTestId(tree, 'root-portal-probe')).toHaveLength(1)
    expect(findByTestId(tree, 'root-portal-probe')[0]?.props.children).toBe('providers/navigation')
    await TestRenderer.act(() => tree.update(React.createElement(React.Fragment)))
    createState.portalVisible = false
    await TestRenderer.act(() => tree.update(React.createElement(RootLayout)))
    expect(tree.root.findAll((node) => node.type === PortalHost && node.props.name === undefined)).toHaveLength(1)
    expect(tree.root.findAll((node) => node.type === PortalHost && node.props.name !== undefined)).toHaveLength(1)
    expect(tree.root.findAll((node) => node.type === PortalHost && node.props.name === windowHostName)).toHaveLength(0)
    expect(findByTestId(tree, 'root-portal-probe')).toHaveLength(0)
    await TestRenderer.act(() => tree.update(React.createElement(React.Fragment)))
  })

  beforeEach(() => {
    preferenceStorage.clear()
    useUIStore.setState(useUIStore.getInitialState())
    routeState.mountToday = false
    routeState.hasData = false
    routeState.hasError = false
    routeState.habits = new Map()
    routeState.paints = []
    authState.isAuthenticated = true
    createState.portalVisible = false
    routeState.pathname = '/wrapped'
    routeState.segments = ['wrapped']
    routeState.searchParams = {}
    createState.profile = undefined
    createState.profileError = false
    createState.reducedMotion = false
    createState.count = 0
    createState.countLoaded = false
    createState.conversationOpen = false
    createState.push.mockClear()
    createState.showCreate.mockClear()
    createState.setLastDestination.mockClear()
    resetPendingNotificationDeletesForTests()
  })

  afterEach(async () => {
    await TestRenderer.act(() => { for (const tree of mountedRoots.splice(0)) tree.update(<></>) })
    resetPendingNotificationDeletesForTests()
    vi.useRealTimers()
  })

  it.each([false, true])('pushes creation with reduced motion=%s and without app navigation', async (reducedMotion) => {
    createState.reducedMotion = reducedMotion
    routeState.pathname = '/habits/new'
    routeState.segments = ['habits', 'new']
    const tree = await renderRoot()
    const screen = tree.root.findAll((node) => node.props.name === 'habits/new')[0]
    const stack = tree.root.findAll((node) => node.type === Stack)[0]
    expect(screen).toBeDefined()
    expect(screen?.props.options).toEqual(reducedMotion ? undefined : { animation: 'fade_from_bottom' })
    expect(stack?.props.screenOptions).toMatchObject({ animation: reducedMotion ? 'none' : 'slide_from_right' })
    expect(findByTestId(tree, 'shell-tab-bar')).toHaveLength(0)
    expect(findByTestId(tree, 'composer-idle')).toHaveLength(0)
  })

  it('opens create while profile access is unresolved, even after the habit count loads', async () => {
    routeState.pathname = '/'
    routeState.segments = ['(tabs)']
    createState.count = 10
    createState.countLoaded = true
    useUIStore.getState().setTodayFabHidden(false)
    const tree = await renderRoot()
    const [createFab] = findByTestId(tree, 'fab')
    await TestRenderer.act(() => (createFab?.props.onPress as () => void)())
    expect(createState.showCreate).toHaveBeenCalledWith(true)
    expect(createState.push).not.toHaveBeenCalledWith('/upgrade')

    createState.profile = { hasProAccess: true }
    await TestRenderer.act(() => tree.update(React.createElement(RootLayout)))
    expect(createState.showCreate).not.toHaveBeenCalledWith(false)
  })

  it('opens the create screen on the press while the profile loads, once, and does not replay it when the profile arrives', async () => {
    routeState.pathname = '/'
    routeState.segments = ['(tabs)']
    routeState.mountToday = true
    createState.profile = undefined
    createState.showCreate.mockImplementation((open: boolean) => useUIStore.getState().setShowCreateModal(open))
    const tree = await renderRoot()
    const [createFab] = findByTestId(tree, 'fab')
    await TestRenderer.act(() => (createFab?.props.onPress as () => void)())
    expect(createState.push).toHaveBeenCalledExactlyOnceWith(buildHabitCreateHref({ from: '/', date: '2026-09-14', conversation: false }))
    expect(useUIStore.getState().showCreateModal).toBe(false)

    createState.profile = { hasProAccess: true }
    await TestRenderer.act(() => tree.update(React.createElement(RootLayout)))
    expect(createState.push).toHaveBeenCalledTimes(1)
    createState.showCreate.mockReset()
  })

  it.each(['fab', 'today-list'])('pushes create inside the %s press and renders the shell zero times', async (entry) => {
    routeState.pathname = '/'
    routeState.segments = ['(tabs)']
    routeState.mountToday = true
    createState.profile = { hasProAccess: true }
    routeState.hasData = true
    routeState.habits = normalizeHabitQueryData([createMockHabitScheduleItem()]).habitsById
    createState.showCreate.mockImplementation((open: boolean) => useUIStore.getState().setShowCreateModal(open))
    const tree = await renderRoot()
    const [control] = findByTestId(tree, entry)
    const renders = createState.shellRenders
    await TestRenderer.act(() => {
      (control?.props.onPress as () => void)()
      expect(createState.push).toHaveBeenCalledExactlyOnceWith(buildHabitCreateHref({ from: '/', date: '2026-09-14' }))
    })
    expect(createState.shellRenders).toBe(renders)
    createState.showCreate.mockReset()
  })

  it('opens the create screen on the pinned route date, not the account day', async () => {
    routeState.pathname = '/'
    routeState.segments = ['(tabs)']
    routeState.searchParams = { date: '2026-01-05' }
    createState.showCreate.mockImplementation((open: boolean) => useUIStore.getState().setShowCreateModal(open))
    const tree = await renderRoot()
    const [createFab] = findByTestId(tree, 'fab')
    await TestRenderer.act(() => (createFab?.props.onPress as () => void)())
    expect(createState.push).toHaveBeenCalledExactlyOnceWith('/habits/new?date=2026-01-05&from=%2F')
    createState.showCreate.mockReset()
  })

  it('opens the create screen with no date off the Today view', async () => {
    routeState.pathname = '/'
    routeState.segments = ['(tabs)']
    routeState.searchParams = { date: '2026-01-05' }
    useUIStore.setState({ activeView: 'all' })
    createState.showCreate.mockImplementation((open: boolean) => useUIStore.getState().setShowCreateModal(open))
    const tree = await renderRoot()
    const [createFab] = findByTestId(tree, 'fab')
    await TestRenderer.act(() => (createFab?.props.onPress as () => void)())
    expect(createState.push).toHaveBeenCalledExactlyOnceWith('/habits/new?from=%2F')
    createState.showCreate.mockReset()
  })

  it('names the Hoje create FAB for the habit action', async () => {
    routeState.pathname = '/'
    routeState.segments = ['(tabs)']
    useUIStore.getState().setTodayFabHidden(false)
    const tree = await renderRoot()

    const [createFab] = findByTestId(tree, 'fab')
    expect(createFab?.props.accessibilityLabel).toBe('nav.createHabit')
  })

  it.each([412, 1352])('keeps Hoje composer-free, preserves habit chips and an open conversation at %ipx', async (width) => {
    __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
    routeState.pathname = '/'
    routeState.segments = ['(tabs)']
    const tree = await renderRoot()
    expect(findByTestId(tree, 'composer-idle')).toHaveLength(0)
    expect(findByTestId(tree, 'composer-field')).toHaveLength(0)
    expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === 'First suggestion')).toHaveLength(0)
    routeState.pathname = '/habits/habit-1'
    routeState.segments = ['habits', '[id]']
    await TestRenderer.act(() => tree.update(React.createElement(RootLayout)))
    expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === 'First suggestion')).toHaveLength(1)
    routeState.pathname = '/'
    routeState.segments = ['(tabs)']
    await TestRenderer.act(() => tree.update(React.createElement(RootLayout)))
    const open = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === 'shell.astraButton.open')[0]
    await TestRenderer.act(() => { (open?.props.onPress as () => void)(); tree.update(React.createElement(RootLayout)) })
    expect(findByTestId(tree, 'shell-conversation')).toHaveLength(1)

    for (const pathname of ['/calendar', '/progress', '/profile']) {
      routeState.pathname = pathname
      routeState.segments = ['(tabs)', pathname.slice(1)]
      await TestRenderer.act(() => tree.update(React.createElement(RootLayout)))
      expect(findByTestId(tree, 'shell-conversation')).toHaveLength(1)
      expect(findByTestId(tree, 'conversation-content')).toHaveLength(1)
      expect(findByTestId(tree, 'shell-pinned-slot')).toHaveLength(0)
      createState.conversationOpen = false
      await TestRenderer.act(() => tree.update(React.createElement(RootLayout)))
      expect(findByTestId(tree, 'composer-idle')).toHaveLength(0)
      expect(findByTestId(tree, 'composer-field')).toHaveLength(0)
      expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === 'First suggestion')).toHaveLength(0)
      expect(findByTestId(tree, 'shell-composer-band')).toHaveLength(0)
      expect(findByTestId(tree, 'shell-tab-bar')).toHaveLength(1)
      createState.conversationOpen = true
      await TestRenderer.act(() => tree.update(React.createElement(RootLayout)))
    }
    routeState.pathname = '/'
    routeState.segments = ['(tabs)']
    createState.conversationOpen = false
    await TestRenderer.act(() => tree.update(React.createElement(RootLayout)))
    expect(findByTestId(tree, 'composer-idle')).toHaveLength(0)
    await TestRenderer.act(() => tree.update(React.createElement(React.Fragment)))
  })

  it('draws the FAB on the first empty Today render and on its remount, then removes it once the empty list settles', async () => {
    routeState.pathname = '/'
    routeState.segments = ['(tabs)']
    routeState.mountToday = true
    createState.profile = { hasProAccess: true }
    const tree = await renderRoot()
    expect(routeState.paints[0]).toBe(true)
    expect(findByTestId(tree, 'fab')).toHaveLength(1)
    routeState.hasData = true
    await TestRenderer.act(() => tree.update(<RootLayout />))
    expect(findByTestId(tree, 'fab')).toHaveLength(0)
    await TestRenderer.act(() => tree.update(<></>))
    routeState.paints.length = 0
    routeState.hasData = false
    await TestRenderer.act(() => tree.update(<RootLayout />))
    expect(routeState.paints[0]).toBe(true)
    await TestRenderer.act(() => tree.update(<></>))
  })

  it('shows a populated Today FAB once and retains it through rerenders', async () => {
    routeState.pathname = '/'
    routeState.segments = ['(tabs)']
    routeState.mountToday = true
    createState.profile = { hasProAccess: true }
    routeState.hasData = true
    routeState.habits = normalizeHabitQueryData([createMockHabitScheduleItem()]).habitsById
    const visibility: boolean[] = []
    const unsubscribe = useUIStore.subscribe((next, previous) => {
      if (next.todayFabHidden !== previous.todayFabHidden) visibility.push(!next.todayFabHidden)
    })
    try {
      const tree = await renderRoot()
      const [fab] = findByTestId(tree, 'fab')
      expect(fab).toBeDefined()
      await TestRenderer.act(() => tree.update(<RootLayout />))
      expect(findByTestId(tree, 'fab')[0]).toBe(fab)
      expect(visibility).toEqual([])
      unsubscribe()
      await TestRenderer.act(() => tree.update(<></>))
    } finally { unsubscribe() }
  })

  it('draws the create FAB and the tab bar on the first frame while the profile and the habits are pending', async () => {
    routeState.pathname = '/'
    routeState.segments = ['(tabs)']
    routeState.mountToday = true
    createState.profile = undefined
    const tree = await renderRoot()
    expect(findByTestId(tree, 'fab')).toHaveLength(1)
    expect(findByTestId(tree, 'shell-tab-bar')).toHaveLength(1)
  })

  it('retains the Today FAB and bottom viewport when its habits become available', async () => {
    routeState.pathname = '/'
    routeState.segments = ['(tabs)']
    routeState.mountToday = true
    createState.profile = { hasProAccess: true }
    const tree = await renderRoot()
    const [bottomViewport] = findByTestId(tree, 'shell-bottom-viewport')
    const [fab] = findByTestId(tree, 'fab')
    expect(fab).toBeDefined()
    expect(bottomViewport?.props.scrollEnabled).toBe(true)
    routeState.habits = normalizeHabitQueryData([createMockHabitScheduleItem()]).habitsById
    routeState.hasData = true
    await TestRenderer.act(() => tree.update(<RootLayout />))
    expect(findByTestId(tree, 'fab')[0]).toBe(fab)
    expect(findByTestId(tree, 'shell-bottom-viewport')[0]).toBe(bottomViewport)
    expect(bottomViewport?.props.scrollEnabled).toBe(true)
  })

  it.each([412, 1280].flatMap(width => [false, true].map(hasError => ({ width, hasError }))))('removes the FAB and floating viewport and leaves the Astra button in its place for settled Today at $width with load error=$hasError', async ({ width, hasError }) => {
    __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
    routeState.pathname = '/'
    routeState.segments = ['(tabs)']
    routeState.mountToday = true
    routeState.hasData = !hasError
    routeState.hasError = hasError
    createState.profile = { hasProAccess: true }
    const tree = await renderRoot()
    expect(findByTestId(tree, 'shell-fab')).toHaveLength(0)
    expect(findByTestId(tree, 'shell-fab-column')[0]?.findAll((node) => typeof node.type === 'string' && node.props.testID === 'astra-button')).toHaveLength(1)
    expect(findByTestId(tree, 'shell-bottom-viewport')[0]?.props.scrollEnabled).toBe(false)
  })

  it('removes the FAB slot and floating viewport after a profile load error', async () => {
    routeState.pathname = '/'
    routeState.segments = ['(tabs)']
    routeState.mountToday = true
    createState.profileError = true
    const tree = await renderRoot()
    expect(findByTestId(tree, 'shell-fab')).toHaveLength(0)
    expect(findByTestId(tree, 'shell-bottom-viewport')[0]?.props.scrollEnabled).toBe(false)
  })

  it.each(['/calendar', '/progress', '/profile', '/habits/habit-1'])('uses its own chrome on %s while Today is pending', async (pathname) => {
    routeState.pathname = pathname
    routeState.segments = [pathname.slice(1)]
    const tree = await renderRoot()
    expect(findByTestId(tree, 'shell-fab')).toHaveLength(0)
    expect(findByTestId(tree, 'shell-bottom-viewport')[0]?.props.scrollEnabled).toBe(false)
  })

  it('renders Wrapped without bottom chrome or notices', async () => {
    const tree = await renderRoot()

    expect(findByTestId(tree, 'shell-bottom')).toHaveLength(0)
    expect(findByTestId(tree, 'shell-notice')).toHaveLength(0)
  })

  it('keeps the not-found screen in the tab shell without a composer or header', async () => {
    routeState.pathname = '/nao-existe'
    routeState.segments = ['+not-found']
    const tree = await renderRoot()

    expect(findByTestId(tree, 'shell-tab-bar')).toHaveLength(1)
    expect(findByTestId(tree, 'shell-pinned-slot')).toHaveLength(0)
    expect(findByTestId(tree, 'composer-idle')).toHaveLength(0)
    expect(findByTestId(tree, 'shell-header')).toHaveLength(0)
    expect(tree.root.findAll((node) => node.type === Shell412)[0]?.props.safeAreaTop).toBe(true)
  })

  it('keeps the signed-out not-found screen clear of bottom chrome and below the safe area', async () => {
    authState.isAuthenticated = false
    routeState.pathname = '/nao-existe'
    routeState.segments = ['+not-found']
    const tree = await renderRoot()

    expect(findByTestId(tree, 'shell-bottom')).toHaveLength(0)
    expect(tree.root.findAll((node) => node.type === Shell412)[0]?.props.safeAreaTop).toBe(true)
  })

  it.each(['/calendar/bad', '/habits/missing'])('does not remember a destination or show a composer for unmatched path %s', async (pathname) => {
    routeState.pathname = pathname
    routeState.segments = ['+not-found']
    const tree = await renderRoot()

    expect(findByTestId(tree, 'shell-pinned-slot')).toHaveLength(0)
    expect(createState.setLastDestination).not.toHaveBeenCalled()
  })

  it.each(['/', '/calendar', '/progress', '/profile', '/habits/h1', '/search', '/about', '/support', '/preferences', '/advanced', '/ai-settings'])(
    'shows composer only on habit detail at %s', async (pathname) => {
      routeState.pathname = pathname
      routeState.segments = pathname === '/' ? ['(tabs)'] : [pathname.slice(1)]
      const tree = await renderRoot()
      expect(findByTestId(tree, 'shell-pinned-slot').length > 0).toBe(
        ['/habits/h1'].includes(pathname),
      )
      expect(findByTestId(tree, 'shell-header')).toHaveLength(0)
    },
  )

  it.each([
    'login',
    'auth-callback',
    'chat',
    'step-up',
    'upgrade',
    'privacy',
    'terms',
    'r',
  ])('keeps the authenticated %s route free of empty bottom chrome', async (segment) => {
    routeState.pathname = `/${segment}`
    routeState.segments = [segment]
    const tree = await renderRoot()

    expect(findByTestId(tree, 'shell-bottom')).toHaveLength(0)
    expect(findByTestId(tree, 'shell-notice')).toHaveLength(0)
  })

  it('keeps the overlay layer mounted and suppressed through sign-out so a presented sheet closes natively', async () => {
    routeState.pathname = '/'
    routeState.segments = ['(tabs)']
    const tree = await renderRoot()
    const layer = tree.root.findAll((node) => (node.type as unknown) === 'OverlayLayer')
    expect(layer).toHaveLength(1)
    expect(layer[0]!.props.signedIn).toBe(true)
    authState.isAuthenticated = false
    routeState.pathname = '/login'
    routeState.segments = ['login']
    await TestRenderer.act(() => { tree.update(React.createElement(RootLayout)) })
    const signedOutLayer = tree.root.findAll((node) => (node.type as unknown) === 'OverlayLayer')
    expect(signedOutLayer).toHaveLength(1)
    expect(signedOutLayer[0]).toBe(layer[0])
    expect(signedOutLayer[0]!.props.signedIn).toBe(false)
  })

  it('keeps an unauthenticated no-navigation route free of notices', async () => {
    authState.isAuthenticated = false
    routeState.pathname = '/login'
    routeState.segments = ['login']
    const tree = await renderRoot()

    expect(findByTestId(tree, 'shell-bottom')).toHaveLength(0)
    expect(findByTestId(tree, 'shell-notice')).toHaveLength(0)
  })

  it('mounts the delete notice only while a delete owns the toast', async () => {
    routeState.pathname = '/chat'
    routeState.segments = ['chat']
    const tree = await renderRoot()
    await TestRenderer.act(() => { queuePendingNotificationDelete('notif-1', () => {}) })
    expect(findByTestId(tree, 'shell-notice')).toHaveLength(1)

    await TestRenderer.act(() => { dismissNotificationDeleteNotices() })

    expect(findByTestId(tree, 'shell-notice')).toHaveLength(0)
  })

  it('keeps a delayed delete failure available after switching to an authenticated no-navigation shell', async () => {
    vi.useFakeTimers()
    routeState.pathname = '/notifications'
    routeState.segments = ['notifications']
    let rejectDelete!: (error: Error) => void
    const deleteRequest = new Promise<never>((_resolve, reject) => { rejectDelete = reject })
    const tree = await renderRoot()
    queuePendingNotificationDelete('notif-1', () => deleteRequest)
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(5000) })

    routeState.pathname = '/chat'
    routeState.segments = ['chat']
    await TestRenderer.act(() => { tree.update(React.createElement(RootLayout)) })
    rejectDelete(new Error('Server error'))
    await TestRenderer.act(async () => { await Promise.resolve(); await Promise.resolve() })

    const failureCopy = tree.root.findAll(
      (node) => (node.type as unknown) === 'Text'
        && node.props.children === "Couldn't delete that alert. Try again.",
    )
    expect(failureCopy).toHaveLength(1)
  })
})
