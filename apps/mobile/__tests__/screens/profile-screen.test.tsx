import { PortalHost } from '@rn-primitives/portal'
import { revealApiKeyExpiry } from '@/__tests__/support/api-key-creation'
import { controlBoxes, controlProblems } from '@/__tests__/support/control-geometry'
import React from 'react'
import type { ReactTestInstance } from 'react-test-renderer'
import { __setScrollToImpl, __setWindowDimensions } from '../../test-mocks/react-native'
import { Modal, Platform, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockApiKeyCreateResponse, createMockProfile } from '@orbit/shared/__tests__/factories'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import en from '@orbit/shared/i18n/en.json'
import { API } from '@orbit/shared/api'
import { createApiClientError } from '@orbit/shared/utils'
import type { StepUpTimingRecord } from '@orbit/shared/utils'
import { beginStepUpChallenge, bindStepUpStateToAccount, clearStepUpState, readApiKeyExpiryDraft } from '@/lib/step-up-storage'
import { advanceAccountGeneration } from '@/lib/session-epoch'

import { measureProfileRow } from '@/__tests__/support/profile-row-geometry'
import { ListRow } from '@/components/ui/list-row'
import { createTokensV2 } from '@/lib/theme'

import { dismissTopOverlay } from '@/lib/overlay-stack'
import { useOnboardingHold } from '@/stores/onboarding-hold'
import ProfileScreen from '@/app/(tabs)/profile'
import ProfileAccountRoute from '@/app/profile/account'
import ProfilePreferencesRoute from '@/app/profile/preferences'
import ProfileAiRoute from '@/app/profile/ai'
import ProfileNotificationsRoute from '@/app/profile/notifications'

interface MockDeviceState {
  count: number | undefined
  max: number
  isCurrentDeviceRegistered: boolean
  isLoading: boolean
  isError: boolean
  refresh: ReturnType<typeof vi.fn>
}


vi.mock('@/components/referral/referral-drawer', () => ({
  ReferralDrawer: ({ open }: { open: boolean; onClose?: () => void }) =>
    open ? React.createElement('ReferralDrawerOpen', {}) : null,
}))

vi.mock('react-native', async (importOriginal) => {
  const native = await importOriginal<typeof import('react-native')>()
  return {
    ...native,
    AccessibilityInfo: {
      ...native.AccessibilityInfo,
      sendAccessibilityEvent: mockSendAccessibilityEvent,
      announceForAccessibility: mockAnnounceForAccessibility,
    },
    Platform: { ...native.Platform, OS: 'android' },
    Linking: { ...native.Linking, openSettings: mockOpenSettings },
    AppState: { ...native.AppState, addEventListener: mockAddAppStateListener },
  }
})

const TestRenderer = require('react-test-renderer')

const {
  mockApiClient,
  mockPerformQueuedApiMutation,
  mockAuthState,
  mockShareAsync,
  mockShellNoticeSlot,
  mockUseGamificationProfile,
  mockPatchProfile,
  mockRefetchProfile,
  mockRouterPush,
  mockSetAstraConversationOpen,
  mockSendAccessibilityEvent,
  mockAnnounceForAccessibility,
  mockApplyTheme,
  mockChangeLanguage,
  mockPushSupported,
  mockPushEnabled,
  mockPushError,
  mockDeviceState,
  mockFocusCallback,
  mockPushPermissionStatus,
  mockDisablePushNotifications,
  mockOpenSettings,
  mockRequestPushPermission,
  mockRefreshPushPermissionStatus,
  mockAddAppStateListener,
  mockRemoveAppStateListener,
  mockConversationOpen,
  mockRealConsentSection,
  mockRealListRow,
  mockProfileState,
  mockSearchParams,
  mockStepUpVerified,
  mockCreateGrant,
  mockApiKeys,
  mockTranslate,
  mockLocale,
} = vi.hoisted(() => {
  const deviceState: MockDeviceState = { count: 0, max: 5, isCurrentDeviceRegistered: false, isLoading: false, isError: false, refresh: vi.fn() }
  return ({
  mockApiClient: vi.fn(),
  mockPerformQueuedApiMutation: vi.fn(),
  mockShareAsync: vi.fn(),
  mockAuthState: {
    isAuthenticated: true,
    user: { userId: 'user-1' },
    logout: vi.fn(),
  },
  mockUseGamificationProfile: vi.fn(() => ({ profile: null })),
  mockPatchProfile: vi.fn(),
  mockRefetchProfile: vi.fn(),
  mockShellNoticeSlot: vi.fn(),
  mockRouterPush: vi.fn(),
  mockSetAstraConversationOpen: vi.fn(),
  mockSendAccessibilityEvent: vi.fn(),
  mockAnnounceForAccessibility: vi.fn(),
  mockApplyTheme: vi.fn(),
  mockChangeLanguage: vi.fn(),
  mockPushSupported: { current: false },
  mockPushEnabled: { current: false },
  mockPushError: { current: null as string | null },
  mockDeviceState: { current: deviceState },
  mockFocusCallback: { current: null as null | (() => void) },
  mockPushPermissionStatus: { current: null as 'denied' | 'granted' | null },
  mockDisablePushNotifications: vi.fn(),
  mockOpenSettings: vi.fn(),
  mockRequestPushPermission: vi.fn(),
  mockRefreshPushPermissionStatus: vi.fn(),
  mockRemoveAppStateListener: vi.fn(),
  mockAddAppStateListener: vi.fn(),
  mockConversationOpen: { current: false },
  mockRealConsentSection: { current: false },
  mockRealListRow: { current: false },
  mockSearchParams: { current: {} },
  mockStepUpVerified: { current: false },
  mockCreateGrant: { consumed: false },
  mockApiKeys: { current: [] as Record<string, unknown>[] },
  mockTranslate: { current: (key: string, params?: Record<string, string | number>) => key === 'profile.settingsRows.devicesCount' ? [params?.count ?? '', 'of', params?.max ?? ''].join(' ') : key },
  mockLocale: { current: 'en' },
  mockProfileState: {
    current: {
      profile: undefined as ReturnType<typeof createMockProfile> | undefined,
      isLoading: false,
      error: null as Error | null,
    },
  },
}) })

vi.mock('expo-sharing', () => {
  return { isAvailableAsync: vi.fn().mockResolvedValue(true), shareAsync: mockShareAsync }
})

vi.mock('expo-clipboard', () => ({
  setStringAsync: vi.fn().mockResolvedValue(true), getStringAsync: vi.fn(),
}))

vi.mock('expo-device', () => ({
  __esModule: true,
  default: { isDevice: true },
  isDevice: true,
}))

vi.mock('@/hooks/use-notification-inbox', () => ({ useVisibleUnreadCount: () => 0 }))

vi.mock('expo-router', () => ({
  usePathname: () => '/profile',
  useIsFocused: () => true,
  useFocusEffect: (callback: () => void) => { mockFocusCallback.current = callback },
  useLocalSearchParams: () => mockSearchParams.current,
  useRouter: () => ({
    push: mockRouterPush,
    replace: mockRouterPush,
    dismissTo: mockRouterPush,
  }),
}))

vi.mock('react-i18next', () => ({
  initReactI18next: {
    type: '3rdParty',
    init: () => {},
  },
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) => mockTranslate.current(key, params),
    i18n: { language: mockLocale.current, changeLanguage: mockChangeLanguage, getResource: (language: string, _namespace: string, key: string) => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], language === 'pt-BR' ? ptBR : en) },
  }),
}))

vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey?: string[] }) => ({
    data: queryKey?.[0] === 'apiKeys' ? mockApiKeys.current : undefined,
    error: null,
    isLoading: false,
    isError: false,
  }),
  useQueryClient: () => ({
    invalidateQueries: vi.fn(),
    clear: vi.fn(),
    cancelQueries: vi.fn(() => Promise.resolve()),
    getQueryData: vi.fn(),
    setQueryData: vi.fn(),
  }),
  useMutation: (options: { mutationFn?: (value: boolean) => unknown }) => ({
    mutate: (value: boolean) => options.mutationFn?.(value),
    isPending: false,
  }),
}))

vi.mock('@/hooks/use-config', async () => {
  const { DEFAULT_CONFIG } = await import('@orbit/shared/types/config')
  return { useConfig: () => ({ config: { ...DEFAULT_CONFIG, features: { ...DEFAULT_CONFIG.features, notion_integration: { enabled: true } } } }) }
})
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ ...mockProfileState.current, patchProfile: mockPatchProfile, refetch: mockRefetchProfile }),
  useTrialExpired: () => true,
}))

vi.mock('@/hooks/use-push-notifications', () => ({
  usePushNotifications: () => ({
    expoPushToken: 'fcm-token',
    error: mockPushError.current,
    isSupported: mockPushSupported.current,
    isEnabled: mockPushEnabled.current,
    isRegistered: false,
    isLoading: false,
    permissionStatus: mockPushPermissionStatus.current,
    registrationStatus: 'unsupported',
    refreshPermissionStatus: mockRefreshPushPermissionStatus,
    disablePushNotifications: mockDisablePushNotifications,
    requestPermission: mockRequestPushPermission,
  }),
}))

vi.mock('@/hooks/use-push-subscriptions', () => ({
  usePushSubscriptions: () => mockDeviceState.current,
}))

vi.mock('@/hooks/use-gamification', () => ({
  useGamificationProfile: mockUseGamificationProfile,
  useReportEvent: () => ({ mutate: vi.fn() }),
  useStreakInfo: () => ({ data: { currentStreak: 0, isFrozenToday: false } }),
}))

vi.mock('@/stores/auth-store', () => {
  const useAuthStore = (selector: (state: typeof mockAuthState) => unknown) =>
    selector(mockAuthState)
  useAuthStore.getState = () => mockAuthState
  return { useAuthStore }
})

vi.mock('@/stores/ui-store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/stores/ui-store')>()
  const getState = () => ({ ...actual.useUIStore.getState(), setAstraConversationOpen: mockSetAstraConversationOpen, astraConversationOpen: mockConversationOpen.current })
  const useUIStore = (selector: (state: ReturnType<typeof getState>) => unknown) => selector(getState())
  useUIStore.getState = getState
  return { useUIStore }
})

vi.mock('@/hooks/use-offline', () => ({
  useOffline: () => ({ isOnline: true }),
}))

vi.mock('@/stores/offline-sync-store', () => ({
  useOfflineSyncStore: { getState: () => ({ clearDrops: vi.fn(() => Promise.resolve()) }) },
}))

vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({
    colors: new Proxy({}, { get: () => '#111111' }),
    currentScheme: 'purple',
    currentTheme: 'dark',
    applyTheme: mockApplyTheme,
  }),
}))

vi.mock('@/lib/theme', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/theme')>()),
  createColors: () => new Proxy({}, { get: () => '#111111' }),
  createTokensV2: () => new Proxy({}, { get: () => '#111111' }),
  spacing: {
    pageX: 20,
    pageBottom: 40,
    sectionGap: 16,
    cardPadding: 20,
    cardGap: 12,
    itemGap: 8,
  },
  radius: {
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    '2xl': 24,
    full: 9999,
  },
  shadows: {
    sm: {},
    md: {},
    lg: {},
    cardParent: {},
    cardParentHover: {},
    cardChild: {},
  },
  shadowsV2: {
    shadow1: {},
    shadow2: {},
    shadow3: {},
  },
  tintFromPrimary: () => 'rgba(17, 17, 17, 0.1)',
}))

vi.mock('@/lib/api-client', () => ({
  apiClient: mockApiClient,
}))

vi.mock('@/lib/step-up-storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/step-up-storage')>()),
  beginStepUpChallenge: vi.fn(),
  isStepUpVerified: () => mockStepUpVerified.current,
  hasApiKeyCreationGrant: () => mockStepUpVerified.current && !mockCreateGrant.consumed,
  consumeApiKeyCreationGrant: () => {
    mockCreateGrant.consumed = true
  },
  clearApiKeyCreationGrant: () => {
    mockCreateGrant.consumed = true
  },
}))

vi.mock('@/lib/queued-api-mutation', () => ({
  performQueuedApiMutation: mockPerformQueuedApiMutation,
}))

vi.mock('@/hooks/use-shell-notice-slot', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useShellNoticeSlot: mockShellNoticeSlot,
}))

vi.mock('@/lib/checklist-template-storage', () => ({
  clearChecklistTemplates: vi.fn(),
}))

vi.mock('@/lib/offline-mutations', () => ({
  buildQueuedMutation: vi.fn(),
  createQueuedAck: vi.fn(),
  isQueuedResult: vi.fn(() => false),
  queueOrExecute: vi.fn(),
}))

vi.mock('@/lib/offline-queue', () => ({
  clear: vi.fn(),
  enqueue: vi.fn(),
}))

vi.mock('@/lib/query-client', () => ({
  clearPersistedQueryCache: vi.fn(),
}))



vi.mock('@/components/ui/theme-toggle', () => ({
  ThemeToggle: () => React.createElement('ThemeToggle'),
}))

vi.mock('@/components/marketing-consent/marketing-consent-section', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/marketing-consent/marketing-consent-section')>()
  return {
    MarketingConsentSection: () =>
      mockRealConsentSection.current
        ? React.createElement(actual.MarketingConsentSection)
        : React.createElement('MarketingConsentSectionStub', { testID: 'marketing-consent-section' }),
  }
})

vi.mock('@/components/ui/offline-unavailable-state', () => ({
  OfflineUnavailableState: () => null,
}))

vi.mock('@/components/ui/app-text-input', () => ({
  AppTextInput: () => null,
}))




vi.mock('@/app/(tabs)/profile/_components/profile-nav-card', () => ({
  ProfileNavCard: () => null,
}))



vi.mock('@/components/ui/settings-group', () => ({
  SettingsGroup: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SettingsGroupRow: ({
    label,
    hint,
    onPress,
  }: {
    label: string
    hint?: string
    onPress?: () => void
  }) => React.createElement('SettingsRowStub', { label, hint, onPress }),
}))

vi.mock('@/components/ui/row-list', () => ({
  RowList: ({ children }: { children: React.ReactNode }) =>
    React.createElement('RowListStub', { rowCount: React.Children.toArray(children).length }, children),
}))

vi.mock('@/components/ui/sheet', () => ({
  useSheetHost: () => {
    const sheetRef = React.useRef<{ requestClose: (exitAction?: () => void) => void } | null>(null)
    return {
      sheetRef,
      closeSheet: (exitAction?: () => void) => sheetRef.current?.requestClose(exitAction),
    }
  },
  Sheet: React.forwardRef(function SheetStub(
    {
      title,
      actions,
      onClose,
      children,
    }: {
      title: string
      actions?: React.ReactNode
      onClose?: () => void
      children: React.ReactNode
    },
    ref: React.ForwardedRef<{ requestClose: (exitAction?: () => void) => void }>,
  ) {
    React.useImperativeHandle(ref, () => ({
      requestClose: (exitAction?: () => void) => {
        if (exitAction) exitAction()
        else onClose?.()
      },
    }), [onClose])
    return React.createElement('SheetStub', { title }, children, actions)
  }),
}))

vi.mock('@/components/ui/list-row', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/ui/list-row')>()
  function roleOf(props: React.ComponentProps<typeof actual.ListRow>) {
    if (props.toggle) return 'switch'
    return !props.readOnly && props.onClick ? 'button' : undefined
  }
  function stateOf(props: React.ComponentProps<typeof actual.ListRow>) {
    return props.toggle ? { checked: props.toggle.checked, disabled: !!props.disabled || !!props.toggle.pending, busy: !!props.toggle.pending } : undefined
  }
  return {
    ListRow: (props: React.ComponentProps<typeof actual.ListRow>) => {
      if (mockRealListRow.current) return React.createElement(actual.ListRow, props)
      const { icon, danger, title, description, value, trailing, toggle, disabled, onClick, accessibilityLabel, ref, chevron = true, action, readOnly = false } = props
      return React.createElement(
        'SettingsRowStub',
        {
          label: title,
          icon,
          danger,
          hint: description,
          value,
          hasTrailing: Boolean(trailing || toggle),
          hasValue: Boolean(value),
          onPress: toggle ? () => toggle.onChange(!toggle.checked) : readOnly ? undefined : onClick,
          chevron,
          accessibilityRole: roleOf(props),
          accessibilityState: stateOf(props),
          disabled: disabled || toggle?.pending,
          accessibilityLabel: accessibilityLabel ?? title,
          ref,
        },
        action ? React.createElement('RowActionStub', {
          accessibilityRole: 'button',
          accessibilityLabel: action.label,
          onPress: action.onPress,
        }) : null,
        trailing ?? null,
        typeof value === 'string' ? null : value ?? null,
        description ? React.createElement('Text', {}, description) : null,
      )
    },
  }
})

vi.mock('react-native-svg', () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => React.createElement('Svg', props),
  Path: () => null,
  ClipPath: () => null,
  G: () => null,
  Circle: () => null,
  Defs: () => null,
  Stop: () => null,
  Rect: () => null,
}))

interface SettingsRowStubNode {
  type: unknown
  props: {
    icon?: React.ReactNode
    label?: string
    hint?: string
    value?: string
    hasTrailing?: boolean
    hasValue?: boolean
    onPress?: () => void
    chevron?: boolean
    accessibilityRole?: string
    accessibilityState?: { disabled?: boolean }
  }
}

async function renderProfileScreen(createNodeMock?: (element: { props: { label?: string } }) => unknown) {
  let tree: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => {
    tree = TestRenderer.create(<ProfileScreen />, { createNodeMock })
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  return tree!
}

async function renderProfileSubscreen(screen: 'account' | 'preferences' | 'astra' | 'notifications') {
  let tree: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => {
    const Destination = PROFILE_ROUTES[screen]
    tree = TestRenderer.create(<View><PortalHost /><Destination /></View>)
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  return tree!
}

function findRowByLabel(
  tree: ReturnType<typeof TestRenderer.create>,
  label: string,
): SettingsRowStubNode {
  const [row] = tree.root.findAll(
    (node: SettingsRowStubNode) =>
      node.type === 'SettingsRowStub' && node.props.label === label,
  )
  if (!row) throw new Error(`No settings row with label "${label}"`)
  return row
}

function nodeText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object' || !('children' in node)) return ''
  return (node as { children: unknown[] }).children.map(nodeText).join('')
}

function expiryInput(tree: ReturnType<typeof TestRenderer.create>) {
  revealApiKeyExpiry(tree)
  return tree.root.findByProps({ accessibilityLabel: 'orbitMcp.expiresAtLabel' })
}

async function nameAndCreateApiKey(tree: ReturnType<typeof TestRenderer.create>) {
  TestRenderer.act(() => tree.root.findByProps({ accessibilityLabel: 'orbitMcp.keyName' }).props.onChangeText('Personal key'))
  await TestRenderer.act(async () => {
    findButtonByName(tree, 'profile.apiKeys.scopeAction').props.onPress()
    await Promise.resolve()
    await Promise.resolve()
  })
}

function findButtonByName(
  tree: ReturnType<typeof TestRenderer.create>,
  label: string,
) {
  return tree.root.find(
    (node: { props: { accessibilityRole?: string; accessibilityLabel?: string }; children: unknown[] }) =>
      node.props.accessibilityRole === 'button' && (node.props.accessibilityLabel ?? nodeText(node)) === label,
  )
}


const PROFILE_ROUTES = { account: ProfileAccountRoute, preferences: ProfilePreferencesRoute, astra: ProfileAiRoute, notifications: ProfileNotificationsRoute }

function expectProfileRowIcons(row: ReactTestInstance, index: number, isLifetimePro: boolean) {
  const leadingIcons = ['User', 'Crown', 'Settings', 'Svg', 'Bell']
  const contents = row.findAll((node: { type: unknown }) =>
    typeof node.type === 'string' && [...leadingIcons, 'Text', 'ChevronRight'].includes(node.type))
  const icons = contents.filter((node: { type: unknown }) => node.type !== 'Text')
  const navigates = !(index === 1 && isLifetimePro)
  expect(icons, String(row.props.title)).toHaveLength(navigates ? 2 : 1)
  expect(contents[0]!.type).toBe(leadingIcons[index])
  expect(contents[1]!.type).toBe('Text')
  expect(icons[0]!.props.size ?? icons[0]!.props.width).toBe(24)
  if (index === 3) expect(icons[0]!.props).toMatchObject({ testID: 'orbit-mascot', color: createTokensV2('orange', 'dark').fg1, accessible: false })
  if (navigates) {
    expect(contents.at(-1)!.type).toBe('ChevronRight')
  }
  const decorativeSlots = row.findAll((node: { type: unknown; props: { importantForAccessibility?: string; 'data-slot'?: string } }) =>
    node.type === 'View' && node.props.importantForAccessibility === 'no-hide-descendants' && node.props['data-slot'] !== 'list-row-fill')
  expect(decorativeSlots).toHaveLength(navigates ? 2 : 1)
  const fills = row.findAll((node: { type: unknown; props: { 'data-slot'?: string } }) => node.type === 'View' && node.props['data-slot'] === 'list-row-fill')
  expect(fills).toHaveLength(Number(navigates))
}

describe('ProfileScreen', () => {
  beforeEach(() => {
    clearStepUpState()
    bindStepUpStateToAccount('user-1')
    mockRealListRow.current = false
    mockTranslate.current = (key, params) => key === 'profile.settingsRows.devicesCount' ? [params?.count ?? '', 'of', params?.max ?? ''].join(' ') : key
    mockLocale.current = 'en'
    mockApiClient.mockReset()
    mockPerformQueuedApiMutation.mockReset()
    mockShareAsync.mockReset().mockResolvedValue(undefined)
    mockShellNoticeSlot.mockReset()
    mockRefetchProfile.mockReset()
    mockPatchProfile.mockReset()
    mockUseGamificationProfile.mockClear()
    mockRouterPush.mockClear()
    mockSetAstraConversationOpen.mockClear()
    mockSendAccessibilityEvent.mockClear()
    mockAnnounceForAccessibility.mockClear()
    mockApplyTheme.mockClear()
    mockChangeLanguage.mockReset().mockResolvedValue(undefined)
    mockPushSupported.current = false
    mockPushEnabled.current = false
    mockPushError.current = null
    mockDeviceState.current = { count: 0, max: 5, isCurrentDeviceRegistered: false, isLoading: false, isError: false, refresh: vi.fn().mockResolvedValue(undefined) }
    mockFocusCallback.current = null
    mockPushPermissionStatus.current = null
    mockDisablePushNotifications.mockReset().mockResolvedValue(undefined)
    mockOpenSettings.mockReset().mockResolvedValue(undefined)
    mockRequestPushPermission.mockReset().mockResolvedValue(undefined)
    mockRefreshPushPermissionStatus.mockReset().mockResolvedValue(undefined)
    mockRemoveAppStateListener.mockReset()
    mockAddAppStateListener.mockReset().mockReturnValue({ remove: mockRemoveAppStateListener })
    mockConversationOpen.current = false
    mockRealConsentSection.current = false
    vi.mocked(beginStepUpChallenge).mockClear()
    mockAuthState.user.userId = 'user-1'
    mockSearchParams.current = {}
    mockStepUpVerified.current = false
    mockCreateGrant.consumed = false
    mockApiKeys.current = []
    mockProfileState.current = {
      profile: createMockProfile({
        plan: 'free',
        hasProAccess: false,
        aiMessagesUsed: 2,
        aiMessagesLimit: 5,
      }),
      isLoading: false,
      error: null,
    }
  })

  const pages = ['home', 'account', 'preferences', 'astra', 'notifications'] as const
  const renderPage = (page: (typeof pages)[number]) => page === 'home' ? renderProfileScreen() : renderProfileSubscreen(page)
  const cases = ['en', 'pt-BR'].flatMap((locale) => [320, 360, 412].flatMap((width) => [1, 2].flatMap((fontScale) => pages.map((page) => ({ locale, width, fontScale, page })))))

  it.each([
    ['stays in the width of the screen', /outside the width/],
    ['is 44 points or more in each direction', /: target /],
    ['covers no other control', / covers /],
  ] as const)('every control of every Perfil page %s', async (_rule, pattern) => {
    const found: string[] = []
    for (const { locale, width, fontScale, page } of cases) {
      translateProMessages(locale as 'en' | 'pt-BR')
      mockRealListRow.current = true
      mockProfileState.current.profile = createMockProfile({ name: 'Ana Maria da Silva Pereira', email: 'ana.maria.pereira@example.com', hasProAccess: true })
      __setWindowDimensions({ width, height: 640, scale: 1, fontScale })
      const tree = await renderPage(page)
      try {
        const controls = controlBoxes(tree.toJSON(), width, { fontScale }).map((control) => ({ ...control, clips: [] }))
        expect(controls.length, `${page} has controls`).toBeGreaterThan(0)
        for (const problem of controlProblems(controls, { width, top: -1e6, bottom: 1e6 }).filter((line) => pattern.test(line))) found.push(`${page} ${locale} ${width} x${fontScale}: ${problem}`)
      } finally { TestRenderer.act(() => tree.unmount()) }
    }
    __setWindowDimensions({ width: 412, height: 892, scale: 1, fontScale: 1 })
    expect(found, found.join('\n')).toEqual([])
  })

  it.each(['en', 'pt-BR'] as const)('shows the account name, the plan and the AI allowance on the Perfil page in %s', async (locale) => {
    translateProMessages(locale)
    mockProfileState.current.profile = createMockProfile({ name: 'Ana', hasProAccess: false, aiMessagesUsed: 3, aiMessagesLimit: 10 })
    const tree = await renderProfileScreen()
    try {
      const messages = locale === 'en' ? en : ptBR
      const text = nodeText(tree.root)
      expect(text).toContain('Ana')
      expect(text).toContain(messages.profile.allowance.free)
      expect(tree.root.findByProps({ testID: 'profile-usage' }).findAll((node: { props: { accessibilityRole?: string } }) => node.props.accessibilityRole === 'link').length).toBeGreaterThan(0)
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  const ROLES = ['button', 'switch', 'link', 'radio', 'checkbox']
  const squash = (text: string) => text.replace(/\s/g, '')
  const wayOf = (tree: ReturnType<typeof TestRenderer.create>, name: string, loose = false) => tree.root.findAll((node: { type: unknown; props: { accessibilityRole?: string; accessibilityLabel?: string; onPress?: unknown } }) =>
    typeof node.type === 'string' && ROLES.includes(node.props.accessibilityRole ?? '') && typeof node.props.onPress === 'function' && (node.props.accessibilityLabel === name || nodeText(node) === name || (loose && nodeText(node).startsWith(name))))[0]!
  const wordsOf = (tree: ReturnType<typeof TestRenderer.create>) => tree.root.findAll((node: { type: unknown; props: { accessibilityLabel?: string; onPress?: unknown } }) => typeof node.type === 'string' && typeof node.props.onPress === 'function' && /^Change: /.test(node.props.accessibilityLabel ?? '')).map((node: { props: unknown }) => node.props as { accessibilityLabel: string; onPress: () => void })
  async function pressWay(tree: ReturnType<typeof TestRenderer.create>, name: string, loose = false) {
    const way = wayOf(tree, name, loose)
    if (!way) throw new Error(`No way named "${name}" in: ${nodeText(tree.root).slice(0, 400)}`)
    await TestRenderer.act(async () => { way.props.onPress(); await Promise.resolve(); await Promise.resolve() })
  }
  const proProfile = (extra: Record<string, unknown> = {}) => { mockProfileState.current = { profile: createMockProfile({ plan: 'pro', hasProAccess: true, ...extra }), isLoading: false, error: null } }

  it('names the plan in the Orbit Pro line, which opens the plans', async () => {
    proProfile()
    const tree = await renderProfileScreen()
    try {
      const line = tree.root.findAll((node: { type: unknown; props: { accessibilityLabel?: string; onPress?: unknown } }) => typeof node.type === 'string' && node.props.accessibilityLabel === 'upgrade.pitchTitle' && typeof node.props.onPress === 'function')[0]
      expect(line.props.accessibilityValue).toEqual({ text: 'profile.subscription.active' })
      TestRenderer.act(() => line.props.onPress())
      expect(mockRouterPush).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/upgrade' }))
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('opens each page of Perfil from its line and keeps the controls of the page off the Perfil page', async () => {
    const tree = await renderProfileScreen()
    try {
      for (const [label, path] of [['profile.submenus.account', '/profile/account'], ['profile.submenus.preferences', '/profile/preferences'], ['profile.groups.astra', '/profile/ai'], ['profile.groups.notifications', '/profile/notifications']] as const) {
        mockRouterPush.mockClear()
        const line = tree.root.findAll((node: { type: unknown; props: { accessibilityRole?: string; onPress?: unknown } }) => typeof node.type === 'string' && node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function' && nodeText(node).startsWith(label))[0]
        expect(line, label).toBeDefined()
        TestRenderer.act(() => line.props.onPress())
        expect(mockRouterPush).toHaveBeenCalledWith(path)
      }
      expect(tree.root.findAll((node: { props: { accessibilityRole?: string } }) => node.props.accessibilityRole === 'switch')).toHaveLength(0)
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it.each(['account', 'preferences', 'astra', 'notifications'] as const)('the %s page goes back to Perfil', async (destination) => {
    const tree = await renderProfileSubscreen(destination)
    try {
      await pressWay(tree, 'common.backToProfile')
      expect(mockRouterPush).toHaveBeenCalledWith('/profile')
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('lists the More of Orbit lines, Sign out last, and routes each one', async () => {
    proProfile()
    mockRealListRow.current = true
    const tree = await renderProfileScreen()
    try {
      const group = tree.root.findByProps({ testID: 'profile-settings-group-more' })
      const names = group.findAll((node: { type: unknown; props: { accessibilityRole?: string } }) => typeof node.type === 'string' && node.props.accessibilityRole === 'button').map(nodeText)
      expect(names).toEqual(['profile.settingsRows.wrapped', 'shareCard.entry', 'profile.widgetTitle', 'profile.calendarSync.title', 'referral.drawer.title', 'profile.support.rowTitle', 'profile.aboutRow', 'profile.settingsRows.signOut'].filter((name) => names.includes(name)))
      expect(names.at(-1)).toBe('profile.settingsRows.signOut')
      for (const [label, path] of [['profile.settingsRows.wrapped', '/wrapped'], ['profile.calendarSync.title', '/calendar?import=1'], ['profile.support.rowTitle', '/support'], ['profile.aboutRow', '/about']] as const) {
        mockRouterPush.mockClear()
        await pressWay(tree, label)
        expect(mockRouterPush).toHaveBeenCalledWith(path)
      }
      mockRouterPush.mockClear()
      await pressWay(tree, 'profile.widgetTitle')
      expect(mockRouterPush).not.toHaveBeenCalled()
      for (const step of ['step1', 'step2', 'step3']) expect(nodeText(tree.root)).toContain(`profile.widgetHow.${step}`)
      await pressWay(tree, 'profile.settingsRows.signOut')
      expect(mockAuthState.logout).toHaveBeenCalled()
      for (const gone of ['profile.sections.preferences', 'profile.sections.aiFeatures', 'profile.sections.advanced']) expect(nodeText(tree.root)).not.toContain(gone)
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('names the widget line and sheet for the iOS widget on iOS', async () => {
    const platform = Platform.OS
    Platform.OS = 'ios'
    mockRealListRow.current = true
    try {
      const tree = await renderProfileScreen()
      expect(nodeText(tree.root)).toContain('profile.widgetIos.title')
      expect(nodeText(tree.root)).not.toContain('profile.widgetTitle')
      await pressWay(tree, 'profile.widgetIos.title')
      for (const step of ['step1', 'step2', 'step3']) {
        expect(nodeText(tree.root)).toContain(`profile.widgetIos.${step}`)
        expect(nodeText(tree.root)).not.toContain(`profile.widgetHow.${step}`)
      }
      for (const messages of [en, ptBR]) expect(Object.values(messages.profile.widgetIos).join(' ')).not.toMatch(/android|"Widgets"/i)
    } finally { Platform.OS = platform }
  })

  it('redirects the Pro calendar line to upgrade for free users', async () => {
    mockRealListRow.current = true
    const tree = await renderProfileScreen()
    try {
      await pressWay(tree, 'profile.calendarSync.title', true)
      expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/upgrade', params: { from: '/profile' } })
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  describe.each([
    ['free', { hasProAccess: false, isTrialActive: false, isLifetimePro: false, aiMessagesUsed: 2, aiMessagesLimit: 5 }],
    ['trial', { hasProAccess: true, isTrialActive: true, isLifetimePro: false, aiMessagesUsed: 2, aiMessagesLimit: 50, trialEndsAt: '2099-10-09T12:00:00Z' }],
    ['paid', { hasProAccess: true, isTrialActive: false, isLifetimePro: false, aiMessagesUsed: 2, aiMessagesLimit: 50 }],
    ['spent', { hasProAccess: true, isTrialActive: false, isLifetimePro: false, aiMessagesUsed: 50, aiMessagesLimit: 50 }],
    ['lifetime', { hasProAccess: true, isTrialActive: false, isLifetimePro: true, aiMessagesUsed: 2, aiMessagesLimit: 50 }],
  ] as const)('the AI allowance line on the Perfil page for a %s account', (state, extra) => {
    it('names its action by the plan and leads to the plan page', async () => {
      mockProfileState.current = { profile: createMockProfile({ plan: extra.hasProAccess ? 'pro' : 'free', ...extra }), isLoading: false, error: null }
      const tree = await renderProfileScreen()
      try {
        const usage = tree.root.findByProps({ testID: 'profile-usage' })
        const link = usage.findAll((node: { type: unknown; props: { accessibilityRole?: string } }) => typeof node.type === 'string' && node.props.accessibilityRole === 'link')[0]
        if (state === 'lifetime') {
          expect(link, 'a lifetime account has nothing to manage or buy').toBeUndefined()
          return
        }
        const label = link.props.accessibilityLabel as string
        expect(label).toContain('profile.allowance.title')
        expect(label).toContain(extra.hasProAccess && !extra.isTrialActive ? 'profile.allowance.manageSubscription' : 'profile.allowance.seePro')
        expect(nodeText(usage).includes('profile.allowance.spent')).toBe(state === 'spent')
        TestRenderer.act(() => link.props.onPress())
        expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/upgrade', params: { from: '/profile' } })
      } finally { TestRenderer.act(() => tree.unmount()) }
    })
  })

  it.each(['en', 'pt-BR'] as const)('the Orbit page says each setting as a word in %s, and a free account goes to Pro from the two Pro words', async (locale) => {
    translateProMessages(locale)
    const messages = locale === 'en' ? en : ptBR
    mockProfileState.current.profile = createMockProfile({ plan: 'free', hasProAccess: false, language: locale })
    const tree = await renderProfileSubscreen('astra')
    try {
      const text = squash(nodeText(tree.root))
      expect(text).toContain(squash(messages.profile.orbit.proactiveOff))
      expect(text).toContain(squash(messages.profile.orbit.summaryOff))
      for (const word of [messages.profile.orbit.proactiveOff, messages.profile.orbit.summaryOff]) await pressWay(tree, messages.profile.orbit.change.replace('{value}', word))
      expect(mockRouterPush).toHaveBeenNthCalledWith(1, { pathname: '/upgrade', params: { from: '/profile/ai' } })
      expect(mockRouterPush).toHaveBeenNthCalledWith(2, { pathname: '/upgrade', params: { from: '/profile/ai' } })
      expect(mockPerformQueuedApiMutation).not.toHaveBeenCalled()
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('a Pro account turns the two Orbit words on and off through the queue', async () => {
    translateProMessages('en')
    proProfile({ proactiveAstraEnabled: true, aiSummaryEnabled: false })
    const tree = await renderProfileSubscreen('astra')
    try {
      await pressWay(tree, en.profile.orbit.change.replace('{value}', en.profile.orbit.proactiveOn))
      expect(mockPerformQueuedApiMutation).toHaveBeenCalledWith(expect.objectContaining({ type: 'setProactiveAstra', endpoint: API.profile.proactiveAstra, method: 'PUT', payload: { enabled: false } }))
      await pressWay(tree, en.profile.orbit.change.replace('{value}', en.profile.orbit.summaryOff))
      expect(mockPerformQueuedApiMutation).toHaveBeenCalledWith(expect.objectContaining({ type: 'setAiSummary', payload: { enabled: true } }))
      expect(mockRouterPush).not.toHaveBeenCalled()
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('the Orbit page opens calendar import from the Google Calendar word, and Notion from its word', async () => {
    translateProMessages('en')
    proProfile()
    const tree = await renderProfileSubscreen('astra')
    try {
      await pressWay(tree, en.profile.orbit.change.replace('{value}', en.profile.connections.googleCalendar))
      expect(mockRouterPush).toHaveBeenCalledWith('/calendar?import=1')
      expect(wayOf(tree, en.profile.orbit.change.replace('{value}', 'Notion'))).toBeDefined()
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('a free account sees the lock page for API keys with one way to Pro, and no key list', async () => {
    translateProMessages('en')
    const tree = await renderProfileSubscreen('astra')
    try {
      await TestRenderer.act(async () => { wordsOf(tree).at(-1)!.onPress(); await Promise.resolve() })
      expect(nodeText(tree.root)).toContain(en.profile.keys.lockTitle.replace('|', ''))
      expect(tree.root.findAllByProps({ testID: 'profile-api-keys' })).toHaveLength(0)
      expect(nodeText(tree.root)).not.toContain(en.profile.apiKeys.mcpTitle)
      await pressWay(tree, en.profile.apiKeys.unlock)
      expect(mockRouterPush).toHaveBeenCalledWith({ pathname: '/upgrade', params: { from: '/profile/ai' } })
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it.each([false, true])('a Pro account asks to sign in again before the API key list (hint typed by hand: %s)', async (typed) => {
    translateProMessages('en')
    proProfile()
    if (typed) mockSearchParams.current = { keysUnlocked: '1', stepUp: 'verified', operation: 'keys' }
    const tree = await renderProfileSubscreen('astra')
    try {
      await TestRenderer.act(async () => { wordsOf(tree).at(-1)!.onPress(); await Promise.resolve() })
      expect(nodeText(tree.root)).toContain(en.profile.apiKeys.stepUpAction)
      expect(tree.root.findAllByProps({ testID: 'profile-api-keys' })).toHaveLength(0)
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('a verified Pro account sees its keys with a named revoke way and the MCP line', async () => {
    translateProMessages('en')
    proProfile()
    mockStepUpVerified.current = true
    mockRealListRow.current = true
    mockApiKeys.current = [{ id: 'key-1', name: 'Work key', keyPrefix: 'orb_live_1234', scopes: [], isReadOnly: false, expiresAtUtc: null, createdAtUtc: '2026-09-14T12:00:00Z', lastUsedAtUtc: null, isRevoked: false }]
    const tree = await renderProfileSubscreen('astra')
    try {
      await TestRenderer.act(async () => { wordsOf(tree).at(-1)!.onPress(); await Promise.resolve() })
      expect(nodeText(tree.root)).toContain('Work key')
      expect(nodeText(tree.root)).toContain(en.profile.apiKeys.mcpTitle)
      await pressWay(tree, en.profile.apiKeys.revokeNamed.replace('{name}', 'Work key'))
      expect(nodeText(tree.root)).toContain(en.profile.apiKeys.revokeBody)
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('opens the MCP steps from the verified key page', async () => {
    translateProMessages('en')
    proProfile()
    mockStepUpVerified.current = true
    const tree = await renderProfileSubscreen('astra')
    try {
      await TestRenderer.act(async () => { wordsOf(tree).at(-1)!.onPress(); await Promise.resolve() })
      await pressWay(tree, en.profile.apiKeys.mcpTitle)
      expect(nodeText(tree.root)).toContain(en.orbitMcp.webStep1)
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  type Tree = ReturnType<typeof TestRenderer.create>
  const created = (key: string) => createMockApiKeyCreateResponse({ id: `id-${key}`, key })
  async function openKeys() {
    translateProMessages('en')
    proProfile()
    mockStepUpVerified.current = true
    const tree = await renderProfileSubscreen('astra')
    await TestRenderer.act(async () => { wordsOf(tree).at(-1)!.onPress(); await Promise.resolve() })
    return tree
  }
  const createWay = (mode: string) => mode === 'simple' ? en.profile.apiKeys.create : en.profile.apiKeys.createScoped
  const dateField = (tree: Tree) => tree.root.findAll((node: { props: Record<string, unknown> }) => node.props.label === en.profile.apiKeys.expiryDayLabel && typeof node.props.onChange === 'function')[0]!
  async function driveCreation(tree: Tree, mode: string, expiry: string | null, stopAtExpiry = false, readOnly = false) {
    await pressWay(tree, createWay(mode))
    const field = tree.root.findAll((node: { type: unknown }) => node.type === 'TextInput')[0]
    if (!field) throw new Error(`No name field after ${createWay(mode)}: ${nodeText(tree.root).slice(0, 300)}`)
    await TestRenderer.act(async () => { field.props.onChangeText('Personal key'); await Promise.resolve() })
    await pressWay(tree, en.common.continue)
    await pressWay(tree, readOnly ? en.orbitMcp.permReadOnly : en.orbitMcp.permReadWrite)
    if (mode === 'scoped') {
      TestRenderer.act(() => scopeRow(tree.root, en.profile.apiKeys.scopes.readHabits).props.onChange(true))
      await pressWay(tree, en.common.continue)
    }
    if (stopAtExpiry) return
    if (expiry) {
      TestRenderer.act(() => dateField(tree).props.onChange(expiry))
      await pressWay(tree, en.profile.apiKeys.scopeAction)
    } else await pressWay(tree, en.common.never)
  }
  const createBody = () => JSON.parse(String((mockApiClient.mock.calls.filter(([endpoint]) => endpoint === API.apiKeys.create).at(-1)?.[1] as { body: string }).body))
  const challenge = () => createApiClientError(428, { error: 'Confirm the emailed code before creating an API key.', errorCode: 'API_KEY_CREATION_CHALLENGE_REQUIRED' }, 'Challenge required')

  it.each(['simple', 'scoped'])('creates a %s key to the end of the chosen day and shows the key once', async (mode) => {
    mockApiClient.mockResolvedValueOnce(created('orb_secret'))
    const tree = await openKeys()
    try {
      await driveCreation(tree, mode, '2099-12-31')
      expect(createBody()).toMatchObject({ name: 'Personal key', isReadOnly: false, ...(mode === 'scoped' ? { scopes: ['read_habits'] } : {}) })
      expect(createBody().expiresAtUtc).toMatch(/^(2099-12-31|2100-01-01)T/)
      expect(nodeText(tree.root)).toContain('orb_secret')
      expect(wayOf(tree, en.orbitMcp.copy)).toBeDefined()
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it.each(['simple', 'scoped'].flatMap((mode) => [true, false].map((readOnly) => ({ mode, readOnly }))))('sends read-only permission $readOnly for a $mode key', async ({ mode, readOnly }) => {
    mockApiClient.mockResolvedValueOnce(created('orb_secret'))
    const tree = await openKeys()
    try {
      await driveCreation(tree, mode, null, false, readOnly)
      expect(createBody().isReadOnly).toBe(readOnly)
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('creates a key that never expires when the day is left out', async () => {
    mockApiClient.mockResolvedValueOnce(created('orb_secret'))
    const tree = await openKeys()
    try {
      await driveCreation(tree, 'simple', null)
      expect(createBody()).toEqual({ name: 'Personal key', expiresAtUtc: null, isReadOnly: false })
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it.each(['simple', 'scoped'])('requires a fresh verified grant before creating a second key (%s)', async (mode) => {
    mockApiClient.mockImplementation((endpoint: string) => Promise.resolve(endpoint === API.apiKeys.create ? created('orb_first') : undefined))
    const tree = await openKeys()
    await driveCreation(tree, mode, null)
    await pressWay(tree, en.orbitMcp.done)
    await pressWay(tree, createWay(mode))
    expect(mockRouterPush).toHaveBeenCalledWith('/step-up?operation=keys')
    expect(mockApiClient.mock.calls.filter(([endpoint]) => endpoint === API.apiKeys.create)).toHaveLength(1)
    TestRenderer.act(() => tree.unmount())
    mockCreateGrant.consumed = false
    mockApiClient.mockImplementation((endpoint: string) => Promise.resolve(endpoint === API.apiKeys.create ? created('orb_second') : undefined))
    const second = await openKeys()
    try {
      await driveCreation(second, mode, null)
      expect(nodeText(second.root)).toContain('orb_second')
    } finally { TestRenderer.act(() => second.unmount()) }
  })

  it.each(['simple', 'scoped'])('keeps the chosen day when the API rejects a stale create grant, and uses it after verification (%s)', async (mode) => {
    mockApiClient.mockImplementation((endpoint: string) => Promise.resolve(endpoint === API.apiKeys.create ? created('orb_second') : undefined))
    mockApiClient.mockRejectedValueOnce(challenge())
    const tree = await openKeys()
    await driveCreation(tree, mode, '2099-12-31')
    expect(mockRouterPush).toHaveBeenCalledWith('/step-up?operation=keys')
    expect(mockCreateGrant.consumed).toBe(true)
    expect(nodeText(tree.root)).not.toContain('orbitMcp.createKeyError')
    TestRenderer.act(() => tree.unmount())
    mockCreateGrant.consumed = false
    const second = await openKeys()
    try {
      await driveCreation(second, mode, null, true)
      expect(dateField(second).props.value).toBe('2099-12-31')
      await pressWay(second, en.profile.apiKeys.scopeAction)
      expect(nodeText(second.root)).toContain('orb_second')
      expect(createBody().expiresAtUtc).toMatch(/^(2099-12-31|2100-01-01)T/)
      expect(readApiKeyExpiryDraft()).toBe('')
    } finally { TestRenderer.act(() => second.unmount()) }
  })

  it('lets a retained day be cleared to never after verification', async () => {
    mockApiClient.mockRejectedValueOnce(challenge())
    const tree = await openKeys()
    await driveCreation(tree, 'simple', '2099-12-31')
    TestRenderer.act(() => tree.unmount())
    mockCreateGrant.consumed = false
    mockApiClient.mockResolvedValueOnce(created('orb_secret'))
    const second = await openKeys()
    try {
      await driveCreation(second, 'simple', null)
      expect(createBody()).toEqual({ name: 'Personal key', expiresAtUtc: null, isReadOnly: false })
    } finally { TestRenderer.act(() => second.unmount()) }
  })

  it.each(['simple', 'scoped'])('drops a late stale create response after account replacement (%s)', async (mode) => {
    let rejectGrant!: () => void
    mockApiClient.mockImplementation((endpoint: string) => endpoint === API.apiKeys.create ? new Promise((_resolve, reject) => { rejectGrant = () => reject(challenge()) }) : Promise.resolve(undefined))
    const tree = await openKeys()
    try {
      await driveCreation(tree, mode, '2099-12-31')
      expect(mockApiClient).toHaveBeenCalledTimes(1)
      TestRenderer.act(() => { mockAuthState.user.userId = 'user-2'; bindStepUpStateToAccount('user-2'); advanceAccountGeneration() })
      await TestRenderer.act(async () => { rejectGrant(); await Promise.resolve(); await Promise.resolve() })
      expect(mockApiClient).toHaveBeenCalledTimes(1)
      expect(mockRouterPush).not.toHaveBeenCalledWith('/step-up?operation=keys')
      expect(mockCreateGrant.consumed).toBe(false)
      expect(readApiKeyExpiryDraft()).toBe('')
      expect(tree.root.findAll((node: { type: unknown }) => node.type === 'TextInput')).toHaveLength(0)
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it.each(['success', 'failure'])('drops a late API key challenge %s after replacement', async (outcome) => {
    mockCreateGrant.consumed = true
    let settle!: () => void
    let reject!: (reason: Error) => void
    mockApiClient.mockReturnValue(new Promise((resolve, rejectPromise) => { settle = () => resolve({ message: 'sent' }); reject = rejectPromise }))
    const tree = await openKeys()
    await pressWay(tree, en.profile.apiKeys.create)
    expect(mockApiClient).toHaveBeenCalledWith(API.apiKeys.requestCreationChallenge, { method: 'POST' }, expect.anything())
    mockAuthState.user.userId = 'user-2'
    TestRenderer.act(() => { tree.unmount(); advanceAccountGeneration() })
    await TestRenderer.act(async () => { if (outcome === 'success') settle(); else reject(new Error('Account A failure')); await Promise.resolve(); await Promise.resolve() })
    expect(beginStepUpChallenge).not.toHaveBeenCalled()
    expect(mockRouterPush).not.toHaveBeenCalledWith('/step-up?operation=keys')
  })

  it('does not navigate when account replacement interrupts timing storage', async () => {
    mockCreateGrant.consumed = true
    mockApiClient.mockResolvedValue({ message: 'sent' })
    let settle!: () => void
    vi.mocked(beginStepUpChallenge).mockReturnValueOnce(new Promise<StepUpTimingRecord>((resolve) => { settle = () => resolve({ operation: 'keys', sentAt: Date.now() }) }))
    const tree = await openKeys()
    try {
      await pressWay(tree, en.profile.apiKeys.create)
      expect(beginStepUpChallenge).toHaveBeenCalledWith('keys', 'user-1')
      TestRenderer.act(() => advanceAccountGeneration())
      await TestRenderer.act(async () => { settle(); await Promise.resolve() })
      expect(mockRouterPush).not.toHaveBeenCalledWith('/step-up?operation=keys')
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('opens Avisos from the bell of the Perfil page', async () => {
    const tree = await renderProfileScreen()
    try {
      const bell = tree.root.findAll((node: { type: unknown; props: { accessibilityRole?: string; accessibilityLabel?: string; onPress?: unknown } }) => typeof node.type === 'string' && node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function' && /notif/i.test(node.props.accessibilityLabel ?? ''))[0]
      expect(bell).toBeDefined()
      TestRenderer.act(() => bell.props.onPress())
      expect(mockRouterPush).toHaveBeenCalledWith('/notifications')
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('keeps the Start over page in front while the profile reloads behind it, and shows the skeleton once the person leaves', async () => {
    const tree = await renderProfileSubscreen('account')
    const loaded = mockProfileState.current
    const Destination = PROFILE_ROUTES.account
    const update = () => TestRenderer.act(async () => { tree.update(<View><PortalHost /><Destination /></View>); await Promise.resolve() })
    try {
      await pressWay(tree, 'profile.settingsRows.startOver')
      expect(nodeText(tree.root)).toContain('profile.freshStart.question')
      TestRenderer.act(() => useOnboardingHold.getState().setHeld(true))
      mockProfileState.current = { profile: undefined, isLoading: true, error: null }
      await update()
      expect(nodeText(tree.root)).toContain('profile.freshStart.question')
      TestRenderer.act(() => useOnboardingHold.getState().setHeld(false))
      await update()
      expect(nodeText(tree.root)).not.toContain('profile.freshStart.question')
    } finally { mockProfileState.current = loaded; TestRenderer.act(() => tree.unmount()) }
  })

  it('opens the name page and the delete question from the account lines', async () => {
    const tree = await renderProfileSubscreen('account')
    try {
      for (const [label, shown] of [['profile.settingsRows.editName', 'profile.editName.label'], ['profile.settingsRows.deleteAccount', 'profile.deleteAccount.warning']] as const) {
        expect(nodeText(tree.root)).not.toContain(shown)
        await pressWay(tree, label)
        expect(nodeText(tree.root), label).toContain(shown)
        mockProfileState.current = { ...mockProfileState.current }
      }
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('shows Preparing on the export line, then says that the file is saved on a page of its own', async () => {
    let finishExport!: (value: Record<string, never>) => void
    mockApiClient.mockReturnValueOnce(new Promise((resolve) => { finishExport = resolve }))
    const tree = await renderProfileSubscreen('account')
    try {
      await TestRenderer.act(async () => { findRowByLabel(tree, 'profile.settingsRows.export').props.onPress?.(); await Promise.resolve() })
      expect(findRowByLabel(tree, 'profile.settingsRows.export').props.value).toBe('dataExport.preparing')
      await TestRenderer.act(async () => { finishExport({}); await Promise.resolve(); await Promise.resolve() })
      expect(nodeText(tree.root)).toContain('dataExport.ready')
      expect(nodeText(tree.root)).toContain('profile.export.title')
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('the Notifications page lists the device switch, the Orbit notifications line, the email choice, then the reminders note', async () => {
    mockPushSupported.current = true
    mockRealConsentSection.current = true
    mockRealListRow.current = true
    mockProfileState.current.profile = createMockProfile({ marketingEmailConsent: null })
    const tree = await renderProfileSubscreen('notifications')
    try {
      const text = nodeText(tree.root)
      const order = ['profile.settingsRows.alertsOnThisDevice', 'profile.proactiveAstra.title', 'profile.marketingEmails.question', 'profile.settingsRows.remindersNote'].map((part) => text.indexOf(part))
      expect(order.every((index) => index >= 0), text).toBe(true)
      expect(order).toEqual([...order].sort((left, right) => left - right))
      expect(wayOf(tree, 'profile.marketingEmails.decline')).toBeDefined()
      expect(wayOf(tree, 'profile.marketingEmails.accept')).toBeDefined()
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it.each([true, false])('the Notifications page shows an answered email choice %s as one switch', async (consent) => {
    mockPushSupported.current = true
    mockRealConsentSection.current = true
    mockRealListRow.current = true
    mockProfileState.current.profile = createMockProfile({ marketingEmailConsent: consent })
    const tree = await renderProfileSubscreen('notifications')
    try {
      const control = tree.root.findAll((node: { type: unknown; props: { accessibilityRole?: string; accessibilityLabel?: string } }) => typeof node.type === 'string' && node.props.accessibilityRole === 'switch' && node.props.accessibilityLabel === 'profile.marketingEmails.title')[0]
      expect(control.props.accessibilityState.checked).toBe(consent)
      expect(nodeText(tree.root)).not.toContain('profile.marketingEmails.decline')
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('opens the device settings from a blocked Notifications page', async () => {
    mockPushSupported.current = true
    mockPushPermissionStatus.current = 'denied'
    const tree = await renderProfileSubscreen('notifications')
    try {
      expect(nodeText(tree.root)).toContain('settings.notifications.deniedNative')
      await pressWay(tree, 'settings.notifications.openSettings')
      expect(mockOpenSettings).toHaveBeenCalledTimes(1)
      expect(mockDisablePushNotifications).not.toHaveBeenCalled()
      expect(mockRequestPushPermission).not.toHaveBeenCalled()
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('the Preferences page says each setting as a word, opens a picker from the clock, week and language words, and sends no route', async () => {
    translateProMessages('en')
    mockProfileState.current.profile = createMockProfile({ uses24HourClock: true })
    const tree = await renderProfileSubscreen('preferences')
    try {
      const words = tree.root.findAll((node: { type: unknown; props: { accessibilityRole?: string; accessibilityLabel?: string; onPress?: unknown } }) => typeof node.type === 'string' && typeof node.props.onPress === 'function' && /^Change: /.test(node.props.accessibilityLabel ?? ''))
      expect(words.length).toBeGreaterThanOrEqual(6)
      TestRenderer.act(() => words[2]!.props.onPress())
      expect(mockRouterPush).not.toHaveBeenCalled()
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('commits language and week start through the pickers of the Preferences page', async () => {
    translateProMessages('en')
    mockProfileState.current.profile = createMockProfile({ language: 'en', weekStartDay: 1 })
    const tree = await renderProfileSubscreen('preferences')
    try {
      const change = (value: string) => `Change: ${value}`
      const labelled = (prefix: RegExp) => { const found = wordsOf(tree).filter((word: { accessibilityLabel: string }) => prefix.test(word.accessibilityLabel)); if (!found.length) throw new Error(`No word ${prefix}: ${wordsOf(tree).map((word: { accessibilityLabel: string }) => word.accessibilityLabel).join(' | ')}`); return found }
      expect(change('x')).toBe('Change: x')
      await TestRenderer.act(async () => { labelled(/English/)[0]!.onPress(); await Promise.resolve() })
      await pressWay(tree, 'Português')
      expect(mockChangeLanguage).toHaveBeenCalledWith('pt-BR')
      expect(mockPerformQueuedApiMutation).toHaveBeenCalledWith(expect.objectContaining({ type: 'setLanguage', payload: { language: 'pt-BR' } }))
      await TestRenderer.act(async () => { labelled(/Monday|Sunday|Saturday/)[0]!.onPress(); await Promise.resolve() })
      await pressWay(tree, en.settings.weekStartDay.sunday)
      expect(mockPerformQueuedApiMutation).toHaveBeenCalledWith(expect.objectContaining({ type: 'setWeekStartDay', payload: { weekStartDay: 0 } }))
    } finally { TestRenderer.act(() => tree.unmount()) }
  })
  it.each(['en', 'pt-BR'].flatMap((locale) => [320, 360, 384, 412, 1280].map((width) => ({ locale, width }))))('aligns account titles and keeps the export label whole in $locale at $width', async ({ locale, width }) => {
    translateProMessages(locale as 'en' | 'pt-BR')
    mockRealListRow.current = true
    mockProfileState.current.profile = createMockProfile({ name: 'Ana', email: 'a@b.co' })
    const tree = await renderProfileSubscreen('account')
    try {
      const rows = tree.root.findAllByType(ListRow).filter((row: { props: React.ComponentProps<typeof ListRow> }) => !row.props.toggle && !row.props.readOnly)
      const measured: ({ title: string } & ReturnType<typeof measureProfileRow>)[] = rows.map((row: { props: React.ComponentProps<typeof ListRow> }) => {
        let rowTree!: ReturnType<typeof TestRenderer.create>
        TestRenderer.act(() => { rowTree = TestRenderer.create(React.createElement(ListRow, row.props)) })
        try { return { title: row.props.title, ...measureProfileRow(rowTree.toJSON(), Math.min(width, 560) - 32, 1) } }
        finally { TestRenderer.act(() => rowTree.unmount()) }
      })
      expect(measured).toHaveLength(4)
      for (const row of measured) {
        const title = row.texts.find(({ label }) => label === row.title)!
        expect(title.left, row.title).toBe(measured[0]!.texts[0]!.left)
        expect(title.clipped, row.title).toBe(false)
        expect(title.lines, row.title).toBe(1)
      }
      expect(measured[1]!.title).toBe((locale === 'pt-BR' ? ptBR : en).profile.settingsRows.export)
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  const proPlans = [
    { state: 'free', hasProAccess: false, isTrialActive: false, isLifetimePro: false, en: 'Free', pt: 'Grátis' },
    { state: 'trial', hasProAccess: true, isTrialActive: true, isLifetimePro: false, en: 'Trial', pt: 'Teste' },
    { state: 'paid', hasProAccess: true, isTrialActive: false, isLifetimePro: false, en: 'Active', pt: 'Ativo' },
    { state: 'lifetime', hasProAccess: true, isTrialActive: false, isLifetimePro: true, en: 'Lifetime', pt: 'Vitalício' },
  ] as const

  function translateProMessages(locale: 'en' | 'pt-BR') {
    mockLocale.current = locale
    const messages = locale === 'en' ? en : ptBR
    mockTranslate.current = (key, params) => {
      let message: unknown = messages
      for (const segment of key.split('.')) {
        message = message && typeof message === 'object'
          ? (message as Record<string, unknown>)[segment]
          : undefined
      }
      return typeof message === 'string'
        ? message.replace(/\{(\w+)\}/g, (_, name: string) => String(params?.[name] ?? ''))
        : key
    }
  }

  it.each([true, false])('withholds the Pro entry while the plan is unknown and loading is %s', async (isLoading) => {
    mockRealListRow.current = true
    mockProfileState.current = { profile: undefined, isLoading, error: isLoading ? null : new Error('load failed') }
    const tree = await renderProfileScreen()
    expect(nodeText(tree.root)).not.toContain('upgrade.pitchTitle')
    TestRenderer.act(() => tree.unmount())
  })

  it.each([['account', 'settings'], ['preferences', 'sentence'], ['astra', 'sentence'], ['notifications', 'settings']] as const)('keeps the way back and the %s shape while the profile loads', async (destination, shape) => {
    mockProfileState.current = { profile: undefined, isLoading: true, error: null }
    const tree = await renderProfileSubscreen(destination)
    try {
      expect(tree.root.findAllByProps({ testID: `page-skeleton-${shape}` }).length).toBeGreaterThan(0)
      await pressWay(tree, 'common.backToProfile')
      expect(mockRouterPush).toHaveBeenCalledWith('/profile')
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it.each(['account', 'preferences', 'astra', 'notifications'] as const)('offers recovery for a failed %s load and keeps its settings hidden', async (destination) => {
    mockProfileState.current = { profile: undefined, isLoading: false, error: new Error('load failed') }
    const tree = await renderProfileSubscreen(destination)
    const announced = tree.root.findAll((node: { type: unknown; props: { accessibilityRole?: string } }) => typeof node.type === 'string' && node.props.accessibilityRole === 'alert')
    expect(announced.map((node: unknown) => nodeText(node as typeof tree.root)).join(' ')).toContain('errors.loadProfile')
    TestRenderer.act(() => {
      tree.root.find((node: { type: unknown; props: { accessibilityRole?: string; accessibilityLabel?: string } }) =>
        typeof node.type === 'string' && node.props.accessibilityRole === 'button' && (node.props.accessibilityLabel === 'common.retry' || nodeText(node) === 'common.retry')).props.onPress()
    })
    expect(mockRefetchProfile).toHaveBeenCalledOnce()
    expect(tree.root.findAllByProps({ testID: 'profile-api-keys' })).toHaveLength(0)
    expect(tree.root.findAll((node: { props: { accessibilityRole?: string } }) => node.props.accessibilityRole === 'switch')).toHaveLength(0)
    TestRenderer.act(() => tree.unmount())
  })

  it('keeps the settings on the page when a refresh fails after they loaded', async () => {
    translateProMessages('en')
    mockProfileState.current = { profile: createMockProfile({ uses24HourClock: true }), isLoading: false, error: new Error('refresh failed') }
    const tree = await renderProfileSubscreen('preferences')
    expect(wordsOf(tree).length).toBeGreaterThan(0)
    expect(nodeText(tree.root)).not.toContain(en.errors.loadProfile)
    TestRenderer.act(() => tree.unmount())
  })

  it('goes back one step at a time from the keys with the Android back', async () => {
    translateProMessages('en')
    mockSearchParams.current = { view: 'keys' }
    const tree = await renderProfileSubscreen('astra')
    try {
      expect(nodeText(tree.root), 'the return from the code opens on the keys').toContain(en.profile.keys.lockTitle.replace('|', ''))
      expect(tree.root.findAll((node: { type: unknown }) => node.type === Modal), 'the page is no window, so the plans open over it').toHaveLength(0)
      let handled = false
      TestRenderer.act(() => { handled = dismissTopOverlay('system-back') })
      expect(handled).toBe(true)
      expect(nodeText(tree.root)).not.toContain(en.profile.keys.lockTitle.replace('|', ''))
      expect(dismissTopOverlay('system-back')).toBe(false)
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('closes an open preference with the Android back and with a second press of its word', async () => {
    translateProMessages('en')
    mockProfileState.current.profile = createMockProfile({ language: 'en', weekStartDay: 1 })
    const tree = await renderProfileSubscreen('preferences')
    try {
      const word = () => wordsOf(tree).find((item: { accessibilityLabel: string }) => /Monday/.test(item.accessibilityLabel))!
      const open = () => tree.root.findAll((node: { props: { accessibilityRole?: string } }) => node.props.accessibilityRole === 'radiogroup').length > 0
      for (const close of [() => word().onPress(), () => { dismissTopOverlay('system-back') }]) {
        await TestRenderer.act(async () => { word().onPress(); await Promise.resolve() })
        expect(open()).toBe(true)
        await TestRenderer.act(async () => { close(); await Promise.resolve() })
        expect(open()).toBe(false)
      }
      expect(mockPerformQueuedApiMutation).not.toHaveBeenCalled()
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('forwards a directly linked subscription success return to Astra', async () => {
    mockSearchParams.current = { subscription: 'success' }
    const tree = await renderProfileScreen()
    expect(mockRouterPush).toHaveBeenCalledWith('/profile/ai?subscription=success')
    TestRenderer.act(() => tree.unmount())
  })

  it('restores the share progress entry beside Wrapped', async () => {
    const tree = await renderProfileScreen()
    expect(
      tree.root.findAll(
        (node: SettingsRowStubNode) =>
          node.type === 'SettingsRowStub' && node.props.label === 'shareCard.entry',
      ),
    ).toHaveLength(1)
  })

  it('restores the analytics switch and announces a failed local save', async () => {
    const write = vi.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('storage failed'))
    try {
      const tree = await renderProfileSubscreen('account')
      const control = tree.root.find(
        (node: { props: { accessibilityRole?: string; accessibilityLabel?: string; onPress?: () => void } }) =>
          node.props.accessibilityRole === 'switch' &&
          node.props.accessibilityLabel === 'profile.analytics.title' &&
          typeof node.props.onPress === 'function',
      )
      await TestRenderer.act(async () => {
        control.props.onPress()
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
      expect(control.props.accessibilityState?.checked).toBe(true)
      expect(nodeText(tree.root)).toContain('profile.analytics.saveError')
      expect(mockAnnounceForAccessibility).toHaveBeenCalledWith('profile.analytics.saveError')
    } finally {
      write.mockRestore()
    }
  })

  it('refreshes push permission when the app becomes active', async () => {
    mockPushSupported.current = true
    const tree = await renderProfileSubscreen('notifications')
    expect(mockAddAppStateListener).toHaveBeenCalledWith('change', expect.any(Function))
    const onAppStateChange = mockAddAppStateListener.mock.calls[0]?.[1] as (state: string) => void
    await TestRenderer.act(async () => {
      onAppStateChange('background')
      await Promise.resolve()
    })
    expect(mockRefreshPushPermissionStatus).not.toHaveBeenCalled()
    await TestRenderer.act(async () => {
      onAppStateChange('active')
      await Promise.resolve()
    })
    expect(mockRefreshPushPermissionStatus).toHaveBeenCalledOnce()
    TestRenderer.act(() => tree.unmount())
    expect(mockRemoveAppStateListener).toHaveBeenCalledOnce()
  })

  it('uses an inline switch for this device', async () => {
    mockPushSupported.current = true
    const tree = await renderProfileSubscreen('notifications')
    await TestRenderer.act(async () => {
      tree.root.find((node: { props: { accessibilityRole?: string; accessibilityLabel?: string; onPress?: () => void } }) =>
        node.props.accessibilityRole === 'switch' && node.props.accessibilityLabel === 'profile.settingsRows.alertsOnThisDevice' && typeof node.props.onPress === 'function').props.onPress()
      await Promise.resolve()
    })
    expect(mockRequestPushPermission).toHaveBeenCalledOnce()
  })

  it.each([0, 1, 5])('shows one notification switch without a count for %i devices', async (count) => {
    mockDeviceState.current.count = count
    mockRealListRow.current = true
    const tree = await renderProfileSubscreen('notifications')
    expect(nodeText(tree.root)).toContain('profile.settingsRows.alertsOnThisDevice')
    expect(nodeText(tree.root)).not.toContain(`${count} of 5`)
    expect(nodeText(tree.root)).not.toContain('profile.settingsRows.devices')
  })

  it('turns a registered device off even at the cap', async () => {
    mockPushSupported.current = true
    mockDeviceState.current.count = 5
    mockDeviceState.current.isCurrentDeviceRegistered = true
    const tree = await renderProfileSubscreen('notifications')
    const control = tree.root.find((node: { props: { accessibilityRole?: string; onPress?: () => void } }) =>
      node.props.accessibilityRole === 'switch' && typeof node.props.onPress === 'function')
    expect(control.props.accessibilityState?.checked).toBe(true)
    await TestRenderer.act(async () => { control.props.onPress(); await Promise.resolve() })
    expect(mockDisablePushNotifications).toHaveBeenCalledOnce()
  })

  it('disables the switch while devices load', async () => {
    mockDeviceState.current.count = undefined
    mockDeviceState.current.isLoading = true
    const tree = await renderProfileSubscreen('notifications')
    expect(tree.root.findAll((node: { props: { accessibilityRole?: string; accessibilityState?: { disabled?: boolean } } }) =>
      node.props.accessibilityRole === 'switch' && node.props.accessibilityState?.disabled === true)).not.toHaveLength(0)
  })

  it('reports the cap only after an enable attempt without prompting or registering', async () => {
    mockPushPermissionStatus.current = 'granted'
    mockPushError.current = 'profile.settingsRows.pushDeviceLimit'
    mockPushSupported.current = true
    mockDeviceState.current.count = 5
    const tree = await renderProfileSubscreen('notifications')
    expect(nodeText(tree.root)).not.toContain('profile.settingsRows.pushDeviceLimit')
    const control = tree.root.find((node: { props: { accessibilityRole?: string; onPress?: () => void } }) =>
      node.props.accessibilityRole === 'switch' && typeof node.props.onPress === 'function')
    expect(control.props.accessibilityState?.disabled).not.toBe(true)
    await TestRenderer.act(async () => { control.props.onPress(); await Promise.resolve() })
    expect(nodeText(tree.root)).toContain('profile.settingsRows.pushDeviceLimit')
    expect(mockRequestPushPermission).not.toHaveBeenCalled()
    expect(control.props.accessibilityState?.checked).toBe(false)
  })

  it('offers retry when the device list fails', async () => {
    mockDeviceState.current.isError = true
    const tree = await renderProfileSubscreen('notifications')
    await TestRenderer.act(async () => {
      tree.root.find((node: { props: { accessibilityRole?: string; accessibilityLabel?: string; onPress?: () => void } }) =>
        node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === 'common.retry' && typeof node.props.onPress === 'function').props.onPress()
      await Promise.resolve()
    })
    expect(mockDeviceState.current.refresh).toHaveBeenCalledOnce()
  })

  it('refreshes the device count when Perfil regains focus', async () => {
    await renderProfileSubscreen('notifications')
    expect(mockFocusCallback.current).toBeTypeOf('function')
    await TestRenderer.act(async () => {
      mockFocusCallback.current?.()
      await Promise.resolve()
    })
    expect(mockDeviceState.current.refresh).toHaveBeenCalledOnce()
  })

  it('disables an enabled push registration from Perfil', async () => {
    mockPushSupported.current = true
    mockDeviceState.current.count = 1
    mockDeviceState.current.isCurrentDeviceRegistered = true
    const tree = await renderProfileSubscreen('notifications')
    await TestRenderer.act(async () => {
      tree.root.find((node: { props: { accessibilityRole?: string; accessibilityLabel?: string; onPress?: () => void } }) =>
        node.props.accessibilityRole === 'switch' && node.props.accessibilityLabel === 'profile.settingsRows.alertsOnThisDevice' && typeof node.props.onPress === 'function').props.onPress()
      await Promise.resolve()
    })
    expect(mockDisablePushNotifications).toHaveBeenCalledOnce()
    expect(mockRequestPushPermission).not.toHaveBeenCalled()
    expect(mockOpenSettings).not.toHaveBeenCalled()
  })

})


const SCOPE_ROW = 'profile.apiKeys.scopes.readHabits'
function scopeRow(root: { findAll: (test: (node: { props: Record<string, unknown> }) => boolean) => { props: Record<string, any> }[] }, label = SCOPE_ROW) {
  return root.findAll((node) => node.props.label === label && typeof node.props.onChange === 'function' && 'checked' in node.props)[0]!
}
function checkScope(root: Parameters<typeof scopeRow>[0], label = SCOPE_ROW) {
  scopeRow(root, label).props.onChange(true)
}

