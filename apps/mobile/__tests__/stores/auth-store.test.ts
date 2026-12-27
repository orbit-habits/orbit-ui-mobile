import React from 'react'
import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { notificationKeys, profileKeys } from '@orbit/shared/query'
import { AUTH_CALLBACK_URL, getPendingGoogleAuthVerifier, hasPendingGoogleAuthSession, markPendingGoogleAuthSession, setPendingGoogleAuthCallbackUrl, usePendingGoogleAuthSession } from '@/lib/google-auth-callback'
import { i18n } from '@/lib/i18n'
import { createTokensV2, getRuntimeTheme, setRuntimeTheme } from '@/lib/theme'
import { ThemeProvider } from '@/lib/theme-provider'
import { useLogout } from '@/hooks/use-logout'
import { useThrottleStore } from '@/stores/throttle-store'
import { getErrorSurface, getStepUpStorageKey } from '@orbit/shared/utils'
import { LoginAttemptScope } from '@orbit/shared/utils/login-attempt'
import StepUpScreen from '@/app/step-up'
import { getAccountGeneration } from '@/lib/session-epoch'
import { AccountEventConnection } from '@/lib/account-event-connection'
import { captureError } from '@/lib/sentry'
import { openAccountEventStream } from '@/lib/account-event-stream'
import { openChatStream } from '@/lib/chat-stream'
import { ExpiryWarning } from '@/components/ui/expiry-warning'
import { RootStackScreens } from '@/components/navigation/root-stack-screens'

import {
  clearSessionAndResetAuth,
  getSessionGeneration,
  isAuthTransitionInFlight,
  refreshSession,
  refreshSessionToken,
  useAuthStore,
} from '@/stores/auth-store'
import { beginStepUpChallenge, clearStepUpState, isStepUpVerified, markStepUpVerified } from '@/lib/step-up-storage'
import { shouldExposeOnboardingRoute } from '@/lib/capture-mode'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { useDeleteNotification } from '@/hooks/use-notifications'
import type { NotificationsResponse } from '@orbit/shared/types/notification'
import {
  getNotificationDeleteNoticeSnapshot,
  getPendingNotificationDeleteIdsSnapshot,
  queuePendingNotificationDelete,
  resetPendingNotificationDeletesForTests,
  retryFailedNotificationDelete,
} from '@orbit/shared/utils/pending-notification-deletes'
import { useUIStore } from '@/stores/ui-store'
import { getAccountId, setAccountId } from '@/lib/account-scope'
import * as accountScopedState from '@/lib/account-scoped-state'
import { startAccountScopedSession } from '@/lib/account-scoped-state'

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
const posthogMocks = vi.hoisted(() => ({
  identifyPostHogUser: vi.fn(),
  resetPostHogUser: vi.fn(),
  captureGuidedFlowEvent: vi.fn(),
}))

vi.mock('@/lib/posthog', () => posthogMocks)
vi.mock('@/lib/theme-provider', async () => await import('../../lib/theme-provider'))

const TestRenderer = require('react-test-renderer')
const streamFetch = vi.hoisted(() => vi.fn())
const navigation = vi.hoisted(() => ({ destinations: [] as string[] }))
vi.mock('expo/fetch', () => ({ fetch: streamFetch }))
vi.mock('@/lib/app-version', () => ({ buildAppVersionHeaders: () => ({}) }))
const asyncStorageEntries = vi.hoisted(() => new Map<string, string>())

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn((key: string) => Promise.resolve(asyncStorageEntries.get(key) ?? null)),
    setItem: vi.fn((key: string, value: string) => {
      asyncStorageEntries.set(key, value)
      return Promise.resolve()
    }),
    removeItem: vi.fn((key: string) => {
      asyncStorageEntries.delete(key)
      return Promise.resolve()
    }),
  },
}))

vi.setSystemTime(PINNED_TEST_TIME)
beforeEach(() => vi.setSystemTime(PINNED_TEST_TIME))
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })

const {
  replaceMock,
  getTokenMock,
  setTokenMock,
  setRefreshTokenMock,
  clearRefreshTokenMock,
  clearAllTokensMock,
  getRefreshTokenMock,
  clearWidgetTokenMock,
  saveWidgetTokenMock,
  apiClientMock,
  clearPersistedQueryCacheMock,
  resetAccountQueriesMock,
  setQueryDataMock,
  clearStoredAuthReturnUrlMock,
  getAuthReturnUrlAttemptMock,
  resetAccountScopedChatMock,
  forgetStoredSupportDraftMock,
  offlineQueueClearMock,
  retainAccountMock,
  clearOfflineStateMock,
  unsubscribePushTokenMock,
  fetchMock,
  setQueryCacheScopeMock,
  cancelScheduledFlushMock,
  clearCompactedCreatesForUndoMock,
  resumeOfflineReplayMock,
  cancelQueriesMock,
  getQueryDataMock,
  invalidateQueriesMock,
  queryCache,
} = vi.hoisted(() => ({
  replaceMock: vi.fn(),
  getTokenMock: vi.fn(),
  setTokenMock: vi.fn(),
  setRefreshTokenMock: vi.fn(),
  clearRefreshTokenMock: vi.fn(),
  clearAllTokensMock: vi.fn(),
  getRefreshTokenMock: vi.fn(),
  clearWidgetTokenMock: vi.fn(),
  saveWidgetTokenMock: vi.fn(),
  apiClientMock: vi.fn(),
  clearPersistedQueryCacheMock: vi.fn(),
  resetAccountQueriesMock: vi.fn(),
  setQueryDataMock: vi.fn(),
  clearStoredAuthReturnUrlMock: vi.fn(),
  getAuthReturnUrlAttemptMock: vi.fn(() => 0),
  resetAccountScopedChatMock: vi.fn(async () => {}),
  forgetStoredSupportDraftMock: vi.fn(async () => {}),
  offlineQueueClearMock: vi.fn(),
  retainAccountMock: vi.fn(),
  clearOfflineStateMock: vi.fn(),
  unsubscribePushTokenMock: vi.fn(),
  fetchMock: vi.fn(),
  setQueryCacheScopeMock: vi.fn(),
  cancelScheduledFlushMock: vi.fn(),
  clearCompactedCreatesForUndoMock: vi.fn(),
  resumeOfflineReplayMock: vi.fn(),
  cancelQueriesMock: vi.fn(async () => {}),
  getQueryDataMock: vi.fn((queryKey: readonly unknown[]) => queryCache.get(JSON.stringify(queryKey))),
  invalidateQueriesMock: vi.fn(async () => {}),
  queryCache: new Map<string, unknown>(),
}))

vi.mock('expo-router', async () => {
  const { stackFixture: StackRouter } = await import('@/test-support/navigation-fixture')
  function Protected() { return null }
  function Screen() { return null }
  const stackRouter = StackRouter({})
  function Stack({ children }: { children: React.ReactNode }) {
    const stackState = React.useRef<ReturnType<typeof stackRouter.getInitialState> | null>(null)
    const routeNames: string[] = []
    function collect(screens: React.ReactNode) {
      React.Children.forEach(screens, (screen) => {
        if (!React.isValidElement<{ guard?: boolean; name?: string; children?: React.ReactNode }>(screen)) return
        if (screen.type === Protected) {
          if (screen.props.guard) collect(screen.props.children)
        } else if (screen.props.name) routeNames.push(screen.props.name)
      })
    }
    collect(children)
    stackState.current = stackRouter.getStateForRouteNamesChange(stackState.current
      ?? stackRouter.getInitialState({ routeNames, routeGetIdList: {} }), {
      routeNames, routeGetIdList: {},
    })
    navigation.destinations.push(stackState.current.routes[stackState.current.index]!.name)
    return null
  }
  Stack.Protected = Protected
  Stack.Screen = Screen
  const router = { replace: replaceMock }
  return {
    Stack,
    router,
    useRouter: () => router,
    useLocalSearchParams: () => ({ operation: 'delete' }),
  }
})
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: { email: 'user@example.com', hasProAccess: false } }),
}))

vi.mock('@/hooks/use-date-format', () => ({
  useDateFormat: () => ({ displayDate: (value: string) => value }),
}))

vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'purple', currentTheme: 'dark', surfaces: { screen: { backgroundColor: 'transparent' } } }),
}))

vi.mock('@/components/shell/flow-shell', () => ({
  FlowShell: ({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) =>
    React.createElement('View', null, children, action),
}))

vi.mock('@/lib/secure-store', () => ({
  getToken: getTokenMock,
  setToken: setTokenMock,
  setRefreshToken: setRefreshTokenMock,
  clearRefreshToken: clearRefreshTokenMock,
  clearAllTokens: clearAllTokensMock,
  getRefreshToken: getRefreshTokenMock,
}))

vi.mock('@/lib/orbit-widget', () => ({
  clearWidgetToken: clearWidgetTokenMock,
  saveWidgetToken: saveWidgetTokenMock,
}))

vi.mock('@/lib/api-client', () => ({
  apiClient: apiClientMock,
}))

vi.mock('@/lib/offline-queue', () => ({
  clear: offlineQueueClearMock,
  retainAccount: retainAccountMock,
  claimLegacyAccount: vi.fn(),
  discardLegacy: vi.fn(),
}))

vi.mock('@/lib/offline-mutations', () => ({
  buildQueuedMutation: vi.fn((options) => ({ id: 'mutation-1', ...options })),
  createQueuedAck: vi.fn((mutationId: string) => ({ queued: true, queuedMutationId: mutationId })),
  isQueuedResult: vi.fn(() => false),
  queueOrExecute: vi.fn(({ execute }) => execute()),
  cancelScheduledFlush: cancelScheduledFlushMock,
  clearCompactedCreatesForUndo: clearCompactedCreatesForUndoMock,
  resumeOfflineReplay: resumeOfflineReplayMock,
}))

vi.mock('@/lib/offline-state', () => ({
  clearOfflineState: clearOfflineStateMock,
}))

vi.mock('@/hooks/use-push-notifications', () => ({
  unsubscribePushToken: unsubscribePushTokenMock,
}))

vi.mock('@orbit/shared/query', async (importOriginal) => ({
  ...await importOriginal<typeof import('@orbit/shared/query')>(),
  resetAccountQueries: resetAccountQueriesMock,
}))

vi.mock('@/lib/query-client', () => ({
  queryClient: {
    cancelQueries: cancelQueriesMock,
    getQueryData: getQueryDataMock,
    invalidateQueries: invalidateQueriesMock,
    setQueryData: setQueryDataMock,
  },
  clearPersistedQueryCache: clearPersistedQueryCacheMock,
  setQueryCacheScope: setQueryCacheScopeMock,
}))

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({
    cancelQueries: cancelQueriesMock,
    getQueryData: getQueryDataMock,
    invalidateQueries: invalidateQueriesMock,
    setQueryData: setQueryDataMock,
    getQueryCache: () => ({ findAll: () => [] }),
  }),
  useMutation: (config: unknown) => config,
  useQuery: vi.fn(),
}))

vi.mock('react-i18next', async () => {
  const actual = await vi.importActual<typeof import('react-i18next')>('react-i18next')
  return { ...actual, useTranslation: () => ({ t: (key: string) => key }) }
})

vi.mock('@/hooks/use-app-toast', () => ({
  useAppToast: () => ({ showError: vi.fn() }),
}))

vi.mock('@/lib/auth-flow', () => ({
  clearStoredAuthReturnUrl: clearStoredAuthReturnUrlMock,
  getAuthReturnUrlAttempt: getAuthReturnUrlAttemptMock,
}))

vi.mock('@/lib/support-draft-storage', () => ({
  forgetStoredSupportDraft: forgetStoredSupportDraftMock,
}))

vi.mock('@/stores/chat-store', () => ({
  useChatStore: {
    getState: () => ({
      resetAccountScopedChat: resetAccountScopedChatMock,
    }),
  },
}))

vi.stubGlobal('fetch', fetchMock)

function makeJwt(expirySeconds: number): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' }), 'utf8').toString('base64')
  const payload = Buffer.from(JSON.stringify({ exp: expirySeconds }), 'utf8').toString('base64')
  return `${header}.${payload}.`
}

function makeJwtWithClaims(expirySeconds: number, userId = 'jwt-user', email = 'jwt@example.com'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' }), 'utf8').toString('base64')
  const payload = Buffer.from(
    JSON.stringify({
      exp: expirySeconds,
      'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier': userId,
      'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress': email,
    }),
    'utf8',
  ).toString('base64')
  return `${header}.${payload}.`
}

function renderHookValue<T>(hook: () => T): T {
  let value!: T
  function Probe() {
    value = hook()
    return null
  }
  TestRenderer.act(() => TestRenderer.create(React.createElement(Probe)))
  return value
}

function deferredCredentialPort() {
  let enter!: () => void
  let release!: () => void
  let resolve!: () => void
  const entered = new Promise<void>((signal) => { enter = signal })
  const released = new Promise<void>((signal) => { release = signal })
  const resolved = new Promise<void>((signal) => { resolve = signal })
  return { entered, release, resolved, resolve, wait: async () => { enter(); await released } }
}

type CredentialBoundary = 'access' | 'refresh' | 'clear-refresh' | 'widget'

function holdLoginCredentials(boundary: CredentialBoundary, priorToken: string | null = null) {
  const port = deferredCredentialPort()
  const credentials = { access: priorToken, refresh: priorToken, widget: priorToken }
  let blocked = false
  async function write(stage: CredentialBoundary, mutation: () => void) {
    const held = stage === boundary && !blocked
    if (held) { blocked = true; await port.wait() }
    mutation()
    if (held) port.resolve()
  }
  getTokenMock.mockImplementation(() => Promise.resolve(credentials.access))
  getRefreshTokenMock.mockImplementation(() => Promise.resolve(credentials.refresh))
  setTokenMock.mockImplementation((token: string) => write('access', () => { credentials.access = token }))
  setRefreshTokenMock.mockImplementation((token: string) => write('refresh', () => { credentials.refresh = token }))
  clearRefreshTokenMock.mockImplementation(() => write('clear-refresh', () => { credentials.refresh = null }))
  saveWidgetTokenMock.mockImplementation((token: string) => write('widget', () => { credentials.widget = token }))
  clearAllTokensMock.mockImplementation(() => { credentials.access = null; credentials.refresh = null; return Promise.resolve() })
  clearWidgetTokenMock.mockImplementation(() => { credentials.widget = null; return Promise.resolve() })
  return { port, credentials }
}

const credentialBoundaries: CredentialBoundary[] = ['access', 'refresh', 'clear-refresh', 'widget']

describe('mobile auth store security paths', () => {
  it('refuses credentials from a callback owned by a replaced session', async () => {
    const oldEpoch = getSessionGeneration().epoch
    const replacement = { userId: 'replacement', email: 'new@example.com', name: 'New' }
    await useAuthStore.getState().login('replacement-token', null, replacement)
    setTokenMock.mockClear()

    const result = await useAuthStore.getState().login('old-google-token', 'old-refresh', {
      userId: 'old-google', email: 'old@example.com', name: 'Old',
    }, oldEpoch)

    expect(result).toBeNull()
    expect(setTokenMock).not.toHaveBeenCalled()
    expect(useAuthStore.getState().user?.userId).toBe(replacement.userId)
  })

  beforeEach(() => {
    resetPendingNotificationDeletesForTests()
    clearStepUpState()
    posthogMocks.identifyPostHogUser.mockClear()
    posthogMocks.resetPostHogUser.mockClear()
    setAccountId(null)
    asyncStorageEntries.clear()
    vi.mocked(AsyncStorage.getItem).mockImplementation((key: string) =>
      Promise.resolve(asyncStorageEntries.get(key) ?? null),
    )
    vi.mocked(AsyncStorage.setItem).mockImplementation((key: string, value: string) => {
      asyncStorageEntries.set(key, value)
      return Promise.resolve()
    })
    vi.mocked(AsyncStorage.removeItem).mockImplementation((key: string) => {
      asyncStorageEntries.delete(key)
      return Promise.resolve()
    })
    replaceMock.mockReset()
    getTokenMock.mockReset()
    setTokenMock.mockReset()
    setRefreshTokenMock.mockReset()
    clearRefreshTokenMock.mockReset()
    clearAllTokensMock.mockReset()
    getRefreshTokenMock.mockReset()
    clearWidgetTokenMock.mockReset()
    saveWidgetTokenMock.mockReset()
    apiClientMock.mockReset()
    clearPersistedQueryCacheMock.mockReset()
    resetAccountQueriesMock.mockReset()
    setQueryDataMock.mockReset()
    clearStoredAuthReturnUrlMock.mockReset()
    resetAccountScopedChatMock.mockReset()
    resetAccountScopedChatMock.mockResolvedValue(undefined)
    forgetStoredSupportDraftMock.mockReset()
    forgetStoredSupportDraftMock.mockResolvedValue(undefined)
    offlineQueueClearMock.mockReset()
    retainAccountMock.mockReset()
    clearOfflineStateMock.mockReset()
    unsubscribePushTokenMock.mockReset()
    fetchMock.mockReset()
    streamFetch.mockReset()
    navigation.destinations = []
    setQueryCacheScopeMock.mockReset()
    cancelScheduledFlushMock.mockReset()
    resumeOfflineReplayMock.mockReset()
    cancelQueriesMock.mockClear()
    getQueryDataMock.mockClear()
    invalidateQueriesMock.mockClear()
    queryCache.clear()
    resetAccountQueriesMock.mockImplementation(() => queryCache.clear())
    setQueryDataMock.mockImplementation((
      queryKey: readonly unknown[],
      updater: unknown,
    ) => {
      const cacheKey = JSON.stringify(queryKey)
      const current = queryCache.get(cacheKey)
      queryCache.set(cacheKey, typeof updater === 'function' ? updater(current) : updater)
    })
    setQueryCacheScopeMock.mockResolvedValue(undefined)

    clearWidgetTokenMock.mockResolvedValue(undefined)
    saveWidgetTokenMock.mockResolvedValue(undefined)
    clearPersistedQueryCacheMock.mockResolvedValue(undefined)
    clearStoredAuthReturnUrlMock.mockResolvedValue(undefined)
    clearOfflineStateMock.mockResolvedValue(undefined)
    unsubscribePushTokenMock.mockResolvedValue(undefined)
    apiClientMock.mockResolvedValue(undefined)

    useAuthStore.setState({
      sessionPhase: 'signed-out',
      isAuthenticated: false,
      user: null,
      isLoading: true,
      expiresAt: null,
    })
    useOnboardingDraftStore.setState({ onboardingLocallyDone: false })
  })

  it('does not carry a draft into a sign-in that replaces another account', async () => {
    const startSession = vi.spyOn(accountScopedState, 'startAccountScopedSession')
    await useAuthStore.getState().login('account-a-token', null, {
      userId: 'account-a', email: 'a@example.test', name: 'Account A',
    })
    useOnboardingDraftStore.getState().bufferHabit({ title: 'Read', frequencyUnit: 'Day', frequencyQuantity: 1 })
    expect(useOnboardingDraftStore.getState().habits).toHaveLength(1)
    startSession.mockClear()

    await useAuthStore.getState().login('account-b-token', null, {
      userId: 'account-b', email: 'b@example.test', name: 'Account B',
    })

    expect(startSession).toHaveBeenCalledWith('account-b', false)
    expect(useOnboardingDraftStore.getState().habits).toEqual([])
    expect(useAuthStore.getState().user?.userId).toBe('account-b')
  })

  it('signs out without a revocation request when no refresh token is stored', async () => {
    getRefreshTokenMock.mockResolvedValue(null)
    useAuthStore.setState({ isAuthenticated: true, sessionPhase: 'signed-in',
      user: { userId: 'user-1', email: 'user@example.test', name: 'User' }, isLoading: false })

    await useAuthStore.getState().logout()

    expect(apiClientMock.mock.calls.some(([path]) => path === API.auth.logout)).toBe(false)
    expect(clearAllTokensMock).toHaveBeenCalledOnce()
    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: false, user: null, sessionPhase: 'signed-out' })
  })

  it('clears any stale refresh token during login when no new refresh token is provided', async () => {
    await useAuthStore.getState().login('access-token', null, {
      userId: 'user-1',
      email: 'user@example.com',
      name: 'User',
    })

    expect(clearRefreshTokenMock).toHaveBeenCalledTimes(1)
    expect(setTokenMock).toHaveBeenCalledWith('access-token')
    expect(setRefreshTokenMock).not.toHaveBeenCalled()
    expect(saveWidgetTokenMock).toHaveBeenCalledWith('access-token')
    expect(posthogMocks.identifyPostHogUser).toHaveBeenCalledExactlyOnceWith('user-1', null)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('clears a mounted step up code when another account logs in', async () => {
    const userOne = { userId: 'user-1', email: 'user@example.com', name: 'User' }
    const userTwo = { userId: 'user-2', email: 'next@example.com', name: 'Next' }
    const stored = new Map<string, string>()
    vi.spyOn(AsyncStorage, 'getItem').mockImplementation((key: string) =>
      Promise.resolve(stored.get(key) ?? null),
    )
    vi.spyOn(AsyncStorage, 'setItem').mockImplementation((key: string, value: string) => {
      stored.set(key, value)
      return Promise.resolve()
    })
    await useAuthStore.getState().login('first-token', null, userOne)
    await beginStepUpChallenge('delete', userOne.userId)
    await beginStepUpChallenge('delete', userTwo.userId)
    expect(useAuthStore.getState().user?.userId).toBe('user-1')
    expect(await AsyncStorage.getItem(getStepUpStorageKey('delete', userOne.userId))).not.toBeNull()

    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(React.createElement(StepUpScreen))
      await Promise.resolve()
    })
    const codeInput = () => tree.root.findAll((node: { props: Record<string, unknown> }) =>
      node.props.accessibilityLabel === 'stepUp.codeLabel' && typeof node.props.onChangeText === 'function',
    )[0]
    const confirmButton = () => tree.root.findAll((node: { props: Record<string, unknown> }) =>
      /^button-(primary|destructive)-sm$/.test(String(node.props.testID)),
    )[0]
    expect(codeInput()).toBeDefined()
    TestRenderer.act(() => {
      codeInput().props.onChangeText('123456')
    })
    expect(codeInput().props.value).toBe('123456')
    expect(confirmButton().props.disabled).toBe(false)

    let releaseTokenWrite!: () => void
    const pendingTokenWrite = new Promise<void>((resolve) => {
      releaseTokenWrite = resolve
    })
    setTokenMock.mockReturnValueOnce(pendingTokenWrite)
    let releaseCacheClear!: () => void
    const pendingCacheClear = new Promise<void>((resolve) => {
      releaseCacheClear = resolve
    })
    clearPersistedQueryCacheMock.mockReturnValueOnce(pendingCacheClear)
    const accountGeneration = getAccountGeneration()
    let replacementLogin!: Promise<(() => boolean) | null>
    await TestRenderer.act(async () => {
      replacementLogin = useAuthStore.getState().login('second-token', null, userTwo)
      await vi.waitFor(() => expect(useAuthStore.getState().sessionPhase).toBe('establishing'))
    })
    expect(tree.toJSON()).toBeNull()
    expect(getAccountGeneration()).toBe(accountGeneration)

    await TestRenderer.act(async () => {
      releaseTokenWrite()
      await vi.waitFor(() => expect(useAuthStore.getState().user?.userId).toBe('user-2'))
    })

    expect(getAccountGeneration()).toBe(accountGeneration)
    expect(tree.toJSON()).toBeNull()
    await TestRenderer.act(async () => {
      releaseCacheClear()
      await replacementLogin
    })
    expect(codeInput().props.value).toBe('')
    expect(confirmButton().props.disabled).toBe(false)
    const sent = fetchMock.mock.calls.length
    TestRenderer.act(() => { (confirmButton().props.onPress as () => void)() })
    expect(tree.root.findAll((node: { children: unknown[] }) => node.children.includes('auth.errors.codeFormat')).length).toBeGreaterThan(0)
    expect(fetchMock.mock.calls.length).toBe(sent)
    TestRenderer.act(() => tree.unmount())
  })

  it('deletes the pending OAuth attempt when another account signs in', async () => {
    await markPendingGoogleAuthSession('attempt-1', 'verifier', 'state')
    expect(hasPendingGoogleAuthSession()).toBe(true)

    await useAuthStore.getState().login('replacement-token', null, {
      userId: 'replacement-user', email: 'replacement@example.com', name: 'Replacement',
    })

    expect(hasPendingGoogleAuthSession()).toBe(false)
  })

  it('revokes a completed login owner when a replacement login publishes', async () => {
    const firstOwner = await useAuthStore.getState().login('first-token', 'first-refresh', {
      userId: 'first-user', email: 'first@example.com', name: 'First',
    })
    expect(firstOwner?.()).toBe(true)

    const replacementOwner = await useAuthStore.getState().login('new-token', 'new-refresh', {
      userId: 'new-user', email: 'new@example.com', name: 'New',
    })

    expect(firstOwner?.()).toBe(false)
    expect(replacementOwner?.()).toBe(true)
    expect(useAuthStore.getState().user?.userId).toBe('new-user')
  })

  it('persists the new tokens before clearing cached query data on login', async () => {
    const callOrder: string[] = []
    setTokenMock.mockImplementation(() => {
      callOrder.push('setToken')
      return Promise.resolve()
    })
    setRefreshTokenMock.mockImplementation(() => {
      callOrder.push('setRefreshToken')
      return Promise.resolve()
    })
    resetAccountQueriesMock.mockImplementation(() => {
      callOrder.push('resetAccountQueries')
    })

    await useAuthStore.getState().login('access-token', 'refresh-token', {
      userId: 'user-1',
      email: 'user@example.com',
      name: 'User',
    })

    expect(callOrder.indexOf('setToken')).toBeGreaterThanOrEqual(0)
    expect(callOrder.indexOf('setToken')).toBeLessThan(callOrder.indexOf('resetAccountQueries'))
    expect(callOrder.indexOf('setRefreshToken')).toBeLessThan(callOrder.indexOf('resetAccountQueries'))
  })

  it('does not carry the support draft into a replacement account', async () => {
    await useAuthStore.getState().login('access-token', 'refresh-token', {
      userId: 'user-1',
      email: 'user@example.com',
      name: 'User',
    })

    expect(forgetStoredSupportDraftMock).toHaveBeenCalledTimes(1)
  })

  it('keeps the protected tree unavailable until account cleanup completes', async () => {
    let releasePersistedCacheClear!: () => void
    const persistedCacheClearReleased = new Promise<void>((resolve) => {
      releasePersistedCacheClear = resolve
    })
    clearPersistedQueryCacheMock.mockReturnValue(persistedCacheClearReleased)

    let protectedTreeMounts = 0
    let sharedProfileCacheReads = 0
    const unsubscribe = useAuthStore.subscribe((state) => {
      if (!state.isAuthenticated) return
      protectedTreeMounts += 1
      sharedProfileCacheReads += 1
    })

    const login = useAuthStore.getState().login('access-token', 'refresh-token', {
      userId: 'user-1',
      email: 'user@example.com',
      name: 'User',
    })

    await vi.waitFor(() => expect(clearPersistedQueryCacheMock).toHaveBeenCalledTimes(1))
    try {
      expect(useAuthStore.getState()).toMatchObject({
        sessionPhase: 'establishing',
        isAuthenticated: false,
      })
      expect(protectedTreeMounts).toBe(0)
      expect(sharedProfileCacheReads).toBe(0)
    } finally {
      releasePersistedCacheClear()
      await login
      unsubscribe()
    }

    expect(useAuthStore.getState()).toMatchObject({
      sessionPhase: 'signed-in',
      isAuthenticated: true,
    })
    expect(protectedTreeMounts).toBe(1)
    expect(sharedProfileCacheReads).toBe(1)
  })

  it('returns to signed out when account cleanup rejects during login', async () => {
    clearPersistedQueryCacheMock.mockRejectedValueOnce(new Error('cache cleanup failed'))

    await expect(useAuthStore.getState().login('access-token', 'refresh-token', {
      userId: 'user-1',
      email: 'user@example.com',
      name: 'User',
    })).rejects.toThrow('cache cleanup failed')

    expect(useAuthStore.getState()).toMatchObject({
      sessionPhase: 'signed-out',
      isAuthenticated: false,
    })
  })

  it('does not let checkAuth complete a login transition it did not start', async () => {
    const storedToken = makeJwtWithClaims(
      Math.floor(Date.now() / 1000) + 3600,
      'user-1',
      'user@example.com',
    )
    getTokenMock.mockResolvedValue(storedToken)

    let releasePersistedCacheClear!: () => void
    const persistedCacheClearReleased = new Promise<void>((resolve) => {
      releasePersistedCacheClear = resolve
    })
    clearPersistedQueryCacheMock.mockReturnValue(persistedCacheClearReleased)

    let signedInPublications = 0
    const unsubscribe = useAuthStore.subscribe((state) => {
      if (state.sessionPhase === 'signed-in') signedInPublications += 1
    })

    const login = useAuthStore.getState().login('access-token', 'refresh-token', {
      userId: 'user-1',
      email: 'user@example.com',
      name: 'User',
    })

    await vi.waitFor(() => expect(clearPersistedQueryCacheMock).toHaveBeenCalledTimes(1))
    const restored = await useAuthStore.getState().checkAuth()

    try {
      expect(restored).toBe(true)
      expect(useAuthStore.getState()).toMatchObject({
        sessionPhase: 'establishing',
        isAuthenticated: false,
      })
      expect(signedInPublications).toBe(0)
    } finally {
      releasePersistedCacheClear()
      await login
      unsubscribe()
    }

    expect(useAuthStore.getState()).toMatchObject({
      sessionPhase: 'signed-in',
      isAuthenticated: true,
    })
    expect(signedInPublications).toBe(1)
  })

  it('finishes login after a successful refresh during account cleanup', async () => {
    const loginExpirySeconds = Math.floor(Date.now() / 1000) + 1800
    const refreshedExpirySeconds = loginExpirySeconds + 1800
    const loginToken = makeJwtWithClaims(loginExpirySeconds, 'user-1', 'user@example.com')
    const refreshedToken = makeJwtWithClaims(
      refreshedExpirySeconds,
      'user-1',
      'user@example.com',
    )
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    fetchMock.mockResolvedValue(Response.json({
      token: refreshedToken,
      refreshToken: 'next-refresh',
    }))

    let releasePersistedCacheClear!: () => void
    const persistedCacheClearReleased = new Promise<void>((resolve) => {
      releasePersistedCacheClear = resolve
    })
    clearPersistedQueryCacheMock.mockReturnValue(persistedCacheClearReleased)

    const login = useAuthStore.getState().login(loginToken, 'refresh-token', {
      userId: 'user-1',
      email: 'user@example.com',
      name: 'User',
    })
    await vi.waitFor(() => expect(clearPersistedQueryCacheMock).toHaveBeenCalledTimes(1))

    await expect(refreshSession()).resolves.toEqual({
      status: 'refreshed',
      token: refreshedToken,
    })

    releasePersistedCacheClear()
    await login

    expect(useAuthStore.getState()).toMatchObject({
      sessionPhase: 'signed-in',
      isAuthenticated: true,
      expiresAt: refreshedExpirySeconds * 1000,
    })
  })

  it('rolls back login after a same-session refresh when later cleanup fails', async () => {
    const loginToken = makeJwtWithClaims(
      Math.floor(Date.now() / 1000) + 1800,
      'user-1',
      'user@example.com',
    )
    const refreshedToken = makeJwtWithClaims(
      Math.floor(Date.now() / 1000) + 3600,
      'user-1',
      'user@example.com',
    )
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    fetchMock.mockResolvedValue(Response.json({
      token: refreshedToken,
      refreshToken: 'next-refresh',
    }))

    let releasePersistedCacheClear!: () => void
    const persistedCacheClearReleased = new Promise<void>((resolve) => {
      releasePersistedCacheClear = resolve
    })
    clearPersistedQueryCacheMock.mockReturnValue(persistedCacheClearReleased)
    setQueryCacheScopeMock.mockRejectedValueOnce(new Error('cache scope failed'))

    const login = useAuthStore.getState().login(loginToken, 'refresh-token', {
      userId: 'user-1',
      email: 'user@example.com',
      name: 'User',
    })
    await vi.waitFor(() => expect(clearPersistedQueryCacheMock).toHaveBeenCalledTimes(1))

    await expect(refreshSession()).resolves.toMatchObject({ status: 'refreshed' })
    releasePersistedCacheClear()

    await expect(login).rejects.toThrow('cache scope failed')
    expect(useAuthStore.getState()).toMatchObject({
      sessionPhase: 'signed-out',
      isAuthenticated: false,
      user: null,
    })
  })

  it('refuses a stale login rollback after a replacement login advances the epoch', async () => {
    const replacementToken = makeJwtWithClaims(
      Math.floor(Date.now() / 1000) + 3600,
      'replacement-user',
      'replacement@example.com',
    )
    let rejectOriginalCleanup!: (error: Error) => void
    const originalCleanup = new Promise<void>((_resolve, reject) => {
      rejectOriginalCleanup = reject
    })
    clearPersistedQueryCacheMock
      .mockReturnValueOnce(originalCleanup)
      .mockResolvedValue(undefined)

    const originalLogin = useAuthStore.getState().login('original-token', 'original-refresh', {
      userId: 'original-user',
      email: 'original@example.com',
      name: 'Original user',
    })
    await vi.waitFor(() => expect(clearPersistedQueryCacheMock).toHaveBeenCalledTimes(1))

    await useAuthStore.getState().login(
      replacementToken,
      'replacement-refresh',
      {
        userId: 'replacement-user',
        email: 'replacement@example.com',
        name: 'Replacement user',
      },
    )
    rejectOriginalCleanup(new Error('original cleanup failed'))

    await expect(originalLogin).rejects.toThrow('original cleanup failed')
    expect(clearAllTokensMock).not.toHaveBeenCalled()
    expect(useAuthStore.getState()).toMatchObject({
      sessionPhase: 'signed-in',
      isAuthenticated: true,
      user: { userId: 'replacement-user' },
    })
  })

  it('reports a refresh that lost the session race as superseded, never unauthorized', async () => {
    const refreshedExpirySeconds = Math.floor(Date.now() / 1000) + 3600
    const refreshedToken = makeJwtWithClaims(
      refreshedExpirySeconds,
      'user-1',
      'user@example.com',
    )
    getRefreshTokenMock.mockResolvedValue('refresh-token')

    let releaseServerRefresh!: (response: Response) => void
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => {
      releaseServerRefresh = resolve
    }))

    useAuthStore.setState({
      sessionPhase: 'signed-in',
      isAuthenticated: true,
      user: { userId: 'user-1', email: 'user@example.com', name: 'User' },
      isLoading: false,
      expiresAt: Date.now() + 60_000,
    })

    const refresh = refreshSession()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    await useAuthStore.getState().logout()

    releaseServerRefresh(Response.json({
      token: refreshedToken,
      refreshToken: 'next-refresh',
    }))

    await expect(refresh).resolves.toEqual({ status: 'superseded' })
  })

  it('reports a stale refresh 401 as superseded after a replacement login', async () => {
    const replacementToken = makeJwtWithClaims(
      Math.floor(Date.now() / 1000) + 3600,
      'replacement-user',
      'replacement@example.com',
    )
    let storedToken: string | null = 'old-access-token'
    let storedRefreshToken: string | null = 'old-refresh-token'
    let releaseServerRefresh!: (response: Response) => void

    getRefreshTokenMock.mockImplementation(() => Promise.resolve(storedRefreshToken))
    setTokenMock.mockImplementation((token: string) => {
      storedToken = token
      return Promise.resolve()
    })
    setRefreshTokenMock.mockImplementation((token: string) => {
      storedRefreshToken = token
      return Promise.resolve()
    })
    clearAllTokensMock.mockImplementation(() => {
      storedToken = null
      storedRefreshToken = null
      return Promise.resolve()
    })
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => {
      releaseServerRefresh = resolve
    }))
    useAuthStore.setState({
      sessionPhase: 'signed-in',
      isAuthenticated: true,
      user: { userId: 'old-user', email: 'old@example.com', name: 'Old user' },
      isLoading: false,
      expiresAt: Date.now() + 60_000,
    })

    const refresh = refreshSession()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))

    await useAuthStore.getState().logout()
    await useAuthStore.getState().login(
      replacementToken,
      'replacement-refresh-token',
      {
        userId: 'replacement-user',
        email: 'replacement@example.com',
        name: 'Replacement user',
      },
    )

    releaseServerRefresh(new Response(null, { status: 401 }))

    await expect(refresh).resolves.toEqual({ status: 'superseded' })
    expect(storedToken).toBe(replacementToken)
    expect(storedRefreshToken).toBe('replacement-refresh-token')
    expect(replaceMock).not.toHaveBeenCalled()
    expect(useAuthStore.getState()).toMatchObject({
      sessionPhase: 'signed-in',
      isAuthenticated: true,
      user: { userId: 'replacement-user' },
    })
  })

  it('rejects an invalidated email attempt at the credential lock without writing tokens', async () => {
    const epoch = getSessionGeneration().epoch
    let current = true
    const user = { userId: 'user-1', email: 'user@example.com', name: 'User' }
    const login = useAuthStore.getState().login('access-token', null, user, epoch, () => current)
    current = false
    await expect(login).resolves.toBeNull()
    expect(setTokenMock).not.toHaveBeenCalled()
    expect(setRefreshTokenMock).not.toHaveBeenCalled()
    expect(useAuthStore.getState().sessionPhase).toBe('signed-out')
  })

  it.each(credentialBoundaries)('cancels email login during %s persistence and removes cancelled credentials', async (boundary) => {
    const { port, credentials } = holdLoginCredentials(boundary)
    const generation = getSessionGeneration()
    const scope = new LoginAttemptScope()
    const attempt = scope.capture('user@example.com', generation.epoch)
    const user = { userId: 'user-1', email: attempt.email, name: 'User' }
    const committed = vi.fn()
    const published: boolean[] = []
    const unsubscribe = useAuthStore.subscribe((state) => {
      scope.observeSession(getSessionGeneration().epoch)
      published.push(state.user?.userId === user.userId || state.isAuthenticated)
    })
    const login = useAuthStore.getState().login(makeJwt(Math.floor(Date.now() / 1000) + 3600),
      boundary === 'clear-refresh' ? null : 'refresh-token', user, attempt.epoch,
      () => scope.owns(attempt, getSessionGeneration().epoch), committed)
    try {
      await port.entered
      scope.invalidate()
    } finally { port.release() }
    const result = await login
    await port.resolved
    unsubscribe()
    expect.soft(result === null).toBe(true)
    expect.soft(committed).not.toHaveBeenCalled()
    expect.soft(published.some(Boolean)).toBe(false)
    expect.soft(getSessionGeneration()).toEqual(generation)
    expect.soft(Object.values(credentials).every((value) => value === null)).toBe(true)
    expect.soft(useAuthStore.getState().sessionPhase).toBe('signed-out')
    expect(resetAccountQueriesMock).not.toHaveBeenCalled()
    expect(apiClientMock).not.toHaveBeenCalled()
    expect(posthogMocks.identifyPostHogUser).not.toHaveBeenCalled()
    expect(useOnboardingDraftStore.getState().onboardingLocallyDone).toBe(false)
  })

  it.each(credentialBoundaries)('keeps the queued successor after cancelling %s persistence', async (boundary) => {
    const { port, credentials } = holdLoginCredentials(boundary)
    const generation = getSessionGeneration()
    const scope = new LoginAttemptScope()
    const attempt = scope.capture('user@example.com', generation.epoch)
    const cancelledCommit = vi.fn()
    const successorCommit = vi.fn()
    const login = useAuthStore.getState().login('cancelled-access', boundary === 'clear-refresh' ? null : 'cancelled-refresh',
      { userId: 'cancelled', email: attempt.email, name: 'Cancelled' }, attempt.epoch,
      () => scope.owns(attempt, getSessionGeneration().epoch), cancelledCommit)
    await port.entered
    scope.invalidate()
    const successor = scope.capture('next@example.com', generation.epoch)
    const nextToken = makeJwtWithClaims(Math.floor(Date.now() / 1000) + 3600, 'next-user', successor.email)
    const nextLogin = useAuthStore.getState().login(nextToken, 'next-refresh',
      { userId: 'next-user', email: successor.email, name: 'Next' }, successor.epoch,
      () => scope.owns(successor, getSessionGeneration().epoch), successorCommit)
    port.release()
    const [cancelled, current] = await Promise.all([login, nextLogin])
    expect.soft(cancelled === null).toBe(true)
    expect.soft(current?.()).toBe(true)
    expect.soft(cancelledCommit).not.toHaveBeenCalled()
    expect.soft(successorCommit).toHaveBeenCalledExactlyOnceWith(generation.epoch + 1)
    expect.soft(credentials.access === nextToken && credentials.refresh === 'next-refresh' && credentials.widget === nextToken).toBe(true)
    expect.soft(useAuthStore.getState().user?.userId === 'next-user').toBe(true)
    expect(getSessionGeneration()).toEqual({ epoch: generation.epoch + 1, credentialVersion: generation.credentialVersion + 1 })
  })

  it.each(credentialBoundaries)('commits a current email login after %s persistence', async (boundary) => {
    const { port, credentials } = holdLoginCredentials(boundary)
    const generation = getSessionGeneration()
    const scope = new LoginAttemptScope()
    const attempt = scope.capture('user@example.com', generation.epoch)
    const token = makeJwtWithClaims(Math.floor(Date.now() / 1000) + 3600)
    const refreshToken = boundary === 'clear-refresh' ? null : 'refresh-token'
    const committed = vi.fn()
    const login = useAuthStore.getState().login(token, refreshToken,
      { userId: 'user-1', email: attempt.email, name: 'User' }, attempt.epoch,
      () => scope.owns(attempt, getSessionGeneration().epoch), committed)
    await port.entered
    port.release()
    expect((await login)?.()).toBe(true)
    await port.resolved
    expect(committed).toHaveBeenCalledExactlyOnceWith(generation.epoch + 1)
    expect(credentials.access === token && credentials.refresh === refreshToken && credentials.widget === token).toBe(true)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it.each(credentialBoundaries)('restores prior credentials after cancelling %s persistence', async (boundary) => {
    const priorToken = makeJwtWithClaims(Math.floor(Date.now() / 1000) + 3600, 'prior-user')
    const { port, credentials } = holdLoginCredentials(boundary, priorToken)
    const priorUser = { userId: 'prior-user', email: 'prior@example.com', name: 'Prior' }
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true, user: priorUser })
    const generation = getSessionGeneration()
    const scope = new LoginAttemptScope()
    const attempt = scope.capture('next@example.com', generation.epoch)
    const login = useAuthStore.getState().login('cancelled-access', boundary === 'clear-refresh' ? null : 'cancelled-refresh',
      { userId: 'cancelled', email: attempt.email, name: 'Cancelled' }, attempt.epoch,
      () => scope.owns(attempt, getSessionGeneration().epoch))
    await port.entered
    scope.invalidate()
    port.release()
    expect((await login) === null).toBe(true)
    expect(Object.values(credentials).every((value) => value === priorToken)).toBe(true)
    expect(getSessionGeneration()).toEqual(generation)
    expect(useAuthStore.getState().user === priorUser && useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it.each([false, true])('completes login despite widget persistence failure with attempt ownership %s', async (ownedAttempt) => {
    const generation = getSessionGeneration()
    const committed = vi.fn()
    saveWidgetTokenMock.mockRejectedValueOnce(new Error('Widget persistence unavailable'))
    const login = await useAuthStore.getState().login('access-token', 'refresh-token',
      { userId: 'user-1', email: 'user@example.com', name: 'User' }, generation.epoch,
      ownedAttempt ? () => true : undefined, committed)
    expect(login?.()).toBe(true)
    expect(committed).toHaveBeenCalledExactlyOnceWith(generation.epoch + 1)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(clearAllTokensMock).not.toHaveBeenCalled()
  })

  it('aborts a blocked login when teardown changes the session', async () => {
    let releasePersistedCacheClear!: () => void
    const persistedCacheClearReleased = new Promise<void>((resolve) => {
      releasePersistedCacheClear = resolve
    })
    clearPersistedQueryCacheMock
      .mockReturnValueOnce(persistedCacheClearReleased)
      .mockResolvedValue(undefined)

    const login = useAuthStore.getState().login('access-token', 'refresh-token', {
      userId: 'user-1',
      email: 'user@example.com',
      name: 'User',
    })
    await vi.waitFor(() => expect(clearPersistedQueryCacheMock).toHaveBeenCalledTimes(1))

    const generation = getSessionGeneration()
    await clearSessionAndResetAuth({
      authority: 'observed-credential',
      ...generation,
    })
    releasePersistedCacheClear()
    await login

    expect(useAuthStore.getState()).toMatchObject({
      sessionPhase: 'signed-out',
      isAuthenticated: false,
      user: null,
      expiresAt: null,
    })
  })

  it('keeps a restored session unauthenticated until cache scoping completes', async () => {
    const rotatedToken = makeJwtWithClaims(
      Math.floor(Date.now() / 1000) + 3600,
      'restored-user',
      'restored@example.com',
    )
    getTokenMock.mockResolvedValue(makeJwt(Math.floor(Date.now() / 1000) - 10))
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    fetchMock.mockResolvedValue(Response.json({
      token: rotatedToken,
      refreshToken: 'next-refresh',
    }))

    let releaseCacheScope!: () => void
    const cacheScopeReleased = new Promise<void>((resolve) => {
      releaseCacheScope = resolve
    })
    setQueryCacheScopeMock.mockReturnValue(cacheScopeReleased)

    const checkAuth = useAuthStore.getState().checkAuth()
    await vi.waitFor(() => expect(setQueryCacheScopeMock).toHaveBeenCalledWith('restored-user'))

    try {
      expect(useAuthStore.getState()).toMatchObject({
        sessionPhase: 'establishing',
        isAuthenticated: false,
      })
    } finally {
      releaseCacheScope()
      await checkAuth
    }

    expect(useAuthStore.getState()).toMatchObject({
      sessionPhase: 'signed-in',
      isAuthenticated: true,
      user: { userId: 'restored-user' },
    })
  })

  it('flags an auth transition between persisting the token and committing the session', async () => {
    expect(isAuthTransitionInFlight()).toBe(false)

    let flagDuringSetToken = false
    setTokenMock.mockImplementation(() => {
      flagDuringSetToken = isAuthTransitionInFlight()
      return Promise.resolve()
    })

    await useAuthStore.getState().login('access-token', 'refresh-token', {
      userId: 'user-1',
      email: 'user@example.com',
      name: 'User',
    })

    expect(flagDuringSetToken).toBe(true)
    expect(isAuthTransitionInFlight()).toBe(false)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('keeps the session authenticated when a concurrent clear fires mid-login', async () => {
    const previousGeneration = getSessionGeneration()
    apiClientMock.mockImplementation(async () => {
      await clearSessionAndResetAuth({
        authority: 'observed-credential',
        ...previousGeneration,
      })
      return undefined
    })

    await useAuthStore.getState().login('access-token', 'refresh-token', {
      userId: 'user-1',
      email: 'user@example.com',
      name: 'User',
    })

    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('resets local auth state when profile refresh returns unauthorized', async () => {
    const validToken = makeJwt(Math.floor(Date.now() / 1000) + 3600)
    getTokenMock.mockResolvedValueOnce(validToken)
    getTokenMock.mockResolvedValueOnce(null)
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    apiClientMock.mockRejectedValue(new Error('Unauthorized'))

    await useAuthStore.getState().initialize()
    await vi.waitFor(() => {
      expect(clearAllTokensMock).toHaveBeenCalledTimes(1)
      expect(clearWidgetTokenMock).toHaveBeenCalledTimes(1)
      expect(clearPersistedQueryCacheMock).toHaveBeenCalledTimes(1)
      expect(resetAccountQueriesMock).toHaveBeenCalledTimes(1)
      expect(resetAccountScopedChatMock).toHaveBeenCalledTimes(1)
      expect(forgetStoredSupportDraftMock).toHaveBeenCalledTimes(1)
    })
    expect(useAuthStore.getState()).toMatchObject({
      isAuthenticated: false,
      user: null,
      isLoading: false,
      expiresAt: null,
    })
  })

  it('keeps the session after a 429 refresh response and publishes the throttle', async () => {
    useThrottleStore.getState().clear()
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    const retryAfterUtc = new Date(Date.now() + 60_000).toISOString()
    fetchMock.mockResolvedValue(Response.json({
      error: 'Rate limited', requestId: 'refresh-request', limit: 1, count: 2, retryAfterUtc,
    }, { status: 429 }))
    useAuthStore.setState({
      isAuthenticated: true,
      user: { userId: 'user-1', email: 'user@example.com', name: 'User' },
      isLoading: false,
      expiresAt: Date.now() - 1000,
    })

    const outcome = await refreshSession()

    expect(outcome).toEqual({ status: 'network-error' })
    expect(getErrorSurface(useThrottleStore.getState().error)).toEqual({
      retryAt: Date.parse(retryAfterUtc), requestId: 'refresh-request',
    })
    expect(clearAllTokensMock).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    useThrottleStore.getState().clear()
  })

  it('clears auth state when refreshSessionToken receives an invalid refresh response', async () => {
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    fetchMock.mockResolvedValue({ ok: false, status: 401 })
    useAuthStore.setState({
      isAuthenticated: true,
      user: {
        userId: 'user-1',
        email: 'user@example.com',
        name: 'User',
      },
      isLoading: false,
      expiresAt: Date.now() + 3600_000,
    })

    const refreshedToken = await refreshSessionToken()

    expect(refreshedToken).toBeNull()
    expect(clearAllTokensMock).toHaveBeenCalledTimes(1)
    expect(clearWidgetTokenMock).toHaveBeenCalledTimes(1)
    expect(clearPersistedQueryCacheMock).toHaveBeenCalledTimes(1)
    expect(resetAccountQueriesMock).toHaveBeenCalledTimes(1)
    expect(resetAccountScopedChatMock).toHaveBeenCalledTimes(1)
    expect(forgetStoredSupportDraftMock).toHaveBeenCalledTimes(1)
    expect(useAuthStore.getState()).toMatchObject({
      isAuthenticated: false,
      user: null,
      expiresAt: null,
    })
  })

  it('preserves the session on a transient network error during refresh', async () => {
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    fetchMock.mockRejectedValue(new TypeError('Network request failed'))
    useAuthStore.setState({
      isAuthenticated: true,
      user: { userId: 'user-1', email: 'user@example.com', name: 'User' },
      isLoading: false,
      expiresAt: Date.now() + 3600_000,
    })

    const outcome = await refreshSession()

    expect(outcome).toEqual({ status: 'network-error' })
    expect(clearAllTokensMock).not.toHaveBeenCalled()
    expect(resetAccountQueriesMock).not.toHaveBeenCalled()
    expect(resetAccountScopedChatMock).not.toHaveBeenCalled()
    expect(forgetStoredSupportDraftMock).not.toHaveBeenCalled()
    expect(useAuthStore.getState()).toMatchObject({
      isAuthenticated: true,
      user: { userId: 'user-1' },
    })
  })

  it('preserves the session when refresh receives a 502 response', async () => {
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    fetchMock.mockResolvedValue(new Response(null, { status: 502 }))
    useAuthStore.setState({
      isAuthenticated: true,
      user: { userId: 'user-1', email: 'user@example.com', name: 'User' },
      isLoading: false,
      expiresAt: Date.now() - 1000,
    })

    const outcome = await refreshSession()

    expect(outcome).toEqual({ status: 'network-error' })
    expect(clearAllTokensMock).not.toHaveBeenCalled()
    expect(resetAccountQueriesMock).not.toHaveBeenCalled()
    expect(resetAccountScopedChatMock).not.toHaveBeenCalled()
    expect(forgetStoredSupportDraftMock).not.toHaveBeenCalled()
    expect(useAuthStore.getState()).toMatchObject({
      isAuthenticated: true,
      user: { userId: 'user-1' },
    })
  })

  it('keeps checkAuth authenticated when an expired token cannot refresh due to a network blip', async () => {
    const expiredToken = makeJwt(Math.floor(Date.now() / 1000) - 10)
    getTokenMock.mockResolvedValue(expiredToken)
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    fetchMock.mockRejectedValue(new TypeError('Network request failed'))
    useAuthStore.setState({
      isAuthenticated: true,
      user: { userId: 'user-1', email: 'user@example.com', name: 'User' },
      isLoading: false,
      expiresAt: Date.now() - 1000,
    })

    const isValid = await useAuthStore.getState().checkAuth()

    expect(isValid).toBe(true)
    expect(clearAllTokensMock).not.toHaveBeenCalled()
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('clears auth state and tears down the session without imperatively navigating on logout', async () => {
    getRefreshTokenMock.mockResolvedValue(null)
    useAuthStore.setState({
      isAuthenticated: true,
      user: { userId: 'user-1', email: 'user@example.com', name: 'User' },
      isLoading: false,
      expiresAt: Date.now() + 3600_000,
    })

    const order: string[] = []
    const resetCountsAtSignedOut: number[] = []
    const unsubscribe = useAuthStore.subscribe((state) => {
      if (!state.isAuthenticated) {
        order.push('unauthenticated')
        resetCountsAtSignedOut.push(posthogMocks.resetPostHogUser.mock.calls.length)
      }
    })
    resetAccountQueriesMock.mockImplementation(() => {
      order.push('resetAccountQueries')
    })

    await useAuthStore.getState().logout()
    expect(posthogMocks.resetPostHogUser).toHaveBeenCalledOnce()
    unsubscribe()
    expect(resetCountsAtSignedOut).toContain(1)

    expect(replaceMock).not.toHaveBeenCalled()
    expect(clearAllTokensMock).toHaveBeenCalledTimes(1)
    expect(resetAccountQueriesMock).toHaveBeenCalledTimes(1)
    expect(offlineQueueClearMock).toHaveBeenCalledTimes(1)
    expect(clearOfflineStateMock).toHaveBeenCalledTimes(1)
    expect(order.indexOf('unauthenticated')).toBeGreaterThanOrEqual(0)
    expect(order.indexOf('unauthenticated')).toBeLessThan(
      order.indexOf('resetAccountQueries'),
    )
    expect(useAuthStore.getState()).toMatchObject({
      isAuthenticated: false,
      user: null,
      isLoading: false,
      expiresAt: null,
    })
  })

  it('deletes the pending OAuth attempt on logout', async () => {
    await markPendingGoogleAuthSession('attempt-1', 'verifier', 'state')
    expect(hasPendingGoogleAuthSession()).toBe(true)
    getRefreshTokenMock.mockResolvedValue(null)

    await useAuthStore.getState().logout()

    expect(hasPendingGoogleAuthSession()).toBe(false)
  })

  it.each([false, true])('reaches login after sign-out with onboarding marker %s', async (onboardingLocallyDone) => {
    getRefreshTokenMock.mockResolvedValue(null)
    useOnboardingDraftStore.setState({ onboardingLocallyDone })
    useAuthStore.setState({
      isAuthenticated: true,
      user: { userId: 'user-1', email: 'user@example.com', name: 'User' },
      isLoading: false,
      expiresAt: Date.now() + 3600_000,
    })

    let view!: { unmount: () => void }
    await TestRenderer.act(async () => {
      view = TestRenderer.create(React.createElement(RootStackScreens))
      await useAuthStore.getState().logout()
    })

    const { isAuthenticated } = useAuthStore.getState()
    expect(useOnboardingDraftStore.getState().onboardingLocallyDone).toBe(true)
    expect(shouldExposeOnboardingRoute(false, isAuthenticated, useOnboardingDraftStore.getState().onboardingLocallyDone)).toBe(false)
    expect(isAuthenticated).toBe(false)
    expect(navigation.destinations.at(-1)).toBe('login')
    expect(navigation.destinations).not.toContain('(onboarding)')
    await TestRenderer.act(() => view.unmount())
  })

  it('shows onboarding on a fresh installation before any session ends', async () => {
    let view!: { unmount: () => void }
    await TestRenderer.act(() => {
      view = TestRenderer.create(React.createElement(RootStackScreens))
    })
    expect(navigation.destinations.at(-1)).toBe('(onboarding)')
    await TestRenderer.act(() => view.unmount())
  })

  it('attempts a best-effort push unsubscribe before clearing tokens on logout', async () => {
    getRefreshTokenMock.mockResolvedValue(null)
    const order: string[] = []
    unsubscribePushTokenMock.mockImplementation(() => {
      order.push('unsubscribePush')
      return Promise.resolve()
    })
    clearAllTokensMock.mockImplementation(() => {
      order.push('clearAllTokens')
      return Promise.resolve()
    })
    useAuthStore.setState({
      isAuthenticated: true,
      user: { userId: 'user-1', email: 'user@example.com', name: 'User' },
      isLoading: false,
      expiresAt: Date.now() + 3600_000,
    })

    await useAuthStore.getState().logout()

    expect(unsubscribePushTokenMock).toHaveBeenCalledTimes(1)
    expect(order.indexOf('unsubscribePush')).toBeGreaterThanOrEqual(0)
    expect(order.indexOf('unsubscribePush')).toBeLessThan(
      order.indexOf('clearAllTokens'),
    )
  })

  it('does not let a failing push unsubscribe block logout teardown', async () => {
    getRefreshTokenMock.mockResolvedValue(null)
    unsubscribePushTokenMock.mockRejectedValue(new Error('network down'))
    useAuthStore.setState({
      isAuthenticated: true,
      user: { userId: 'user-1', email: 'user@example.com', name: 'User' },
      isLoading: false,
      expiresAt: Date.now() + 3600_000,
    })

    await expect(useAuthStore.getState().logout()).resolves.toBe(true)

    expect(clearAllTokensMock).toHaveBeenCalledTimes(1)
    expect(offlineQueueClearMock).toHaveBeenCalledTimes(1)
    expect(clearOfflineStateMock).toHaveBeenCalledTimes(1)
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })

  it('does not let an in-flight refresh restore credentials after logout completes', async () => {
    const rotatedToken = makeJwtWithClaims(
      Math.floor(Date.now() / 1000) + 3600,
      'rotated-user',
      'rotated@example.com',
    )
    let storedToken: string | null = 'expired-token'
    let storedRefreshToken: string | null = 'refresh-token'
    let resolveRefresh!: (response: Response) => void

    getRefreshTokenMock.mockImplementation(() => Promise.resolve(storedRefreshToken))
    setTokenMock.mockImplementation((token: string) => {
      storedToken = token
      return Promise.resolve()
    })
    setRefreshTokenMock.mockImplementation((token: string) => {
      storedRefreshToken = token
      return Promise.resolve()
    })
    clearAllTokensMock.mockImplementation(() => {
      storedToken = null
      storedRefreshToken = null
      return Promise.resolve()
    })
    fetchMock.mockImplementationOnce(
      () => new Promise<Response>((resolve) => { resolveRefresh = resolve }),
    )
    useAuthStore.setState({
      isAuthenticated: true,
      user: { userId: 'user-1', email: 'user@example.com', name: 'User' },
      isLoading: false,
      expiresAt: Date.now() - 1000,
    })

    const refresh = refreshSession()
    await vi.waitFor(() => expect(resolveRefresh).toBeTypeOf('function'))
    await useAuthStore.getState().logout()

    resolveRefresh(Response.json({ token: rotatedToken, refreshToken: 'next-refresh' }))
    await refresh

    expect(storedToken).toBeNull()
    expect(storedRefreshToken).toBeNull()
    expect(useAuthStore.getState()).toMatchObject({
      isAuthenticated: false,
      user: null,
      expiresAt: null,
    })
  })

  it('owns logout before an in-flight refresh resolves during the revoke request', async () => {
    const rotatedToken = makeJwtWithClaims(
      Math.floor(Date.now() / 1000) + 3600,
      'rotated-user',
      'rotated@example.com',
    )
    let storedToken: string | null = 'expired-token'
    let storedRefreshToken: string | null = 'refresh-token'
    let resolveRefresh!: (response: Response) => void
    let resolveRevoke!: () => void

    getRefreshTokenMock.mockImplementation(() => Promise.resolve(storedRefreshToken))
    setTokenMock.mockImplementation((token: string) => {
      storedToken = token
      return Promise.resolve()
    })
    setRefreshTokenMock.mockImplementation((token: string) => {
      storedRefreshToken = token
      return Promise.resolve()
    })
    clearAllTokensMock.mockImplementation(() => {
      storedToken = null
      storedRefreshToken = null
      return Promise.resolve()
    })
    fetchMock.mockImplementationOnce(
      () => new Promise<Response>((resolve) => { resolveRefresh = resolve }),
    )
    apiClientMock.mockImplementationOnce(
      () => new Promise<void>((resolve) => { resolveRevoke = resolve }),
    )
    useAuthStore.setState({
      isAuthenticated: true,
      user: { userId: 'user-1', email: 'user@example.com', name: 'User' },
      isLoading: false,
      expiresAt: Date.now() - 1000,
    })

    const refresh = refreshSession()
    await vi.waitFor(() => expect(resolveRefresh).toBeTypeOf('function'))
    const logout = useAuthStore.getState().logout()
    await vi.waitFor(() => expect(resolveRevoke).toBeTypeOf('function'))

    resolveRefresh(Response.json({ token: rotatedToken, refreshToken: 'next-refresh' }))
    await refresh

    try {
      expect(storedToken).toBeNull()
      expect(storedRefreshToken).toBeNull()
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
    } finally {
      resolveRevoke()
      await logout
    }
  })

  it('advances the session epoch and signs out when revocation rejects', async () => {
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    apiClientMock.mockRejectedValueOnce(new Error('network down'))
    const epochBeforeLogout = getSessionGeneration().epoch
    useAuthStore.setState({
      isAuthenticated: true,
      user: { userId: 'user-1', email: 'user@example.com', name: 'User' },
      isLoading: false,
      expiresAt: Date.now() + 3600_000,
    })

    await expect(useAuthStore.getState().logout()).resolves.toBe(true)

    expect(getSessionGeneration().epoch).toBeGreaterThan(epochBeforeLogout)
    expect(clearAllTokensMock).toHaveBeenCalledTimes(1)
    expect(useAuthStore.getState()).toMatchObject({
      isAuthenticated: false,
      user: null,
      isLoading: false,
      expiresAt: null,
    })
  })

  it('does not let deferred logout work clear replacement session state', async () => {
    const replacementToken = makeJwtWithClaims(
      Math.floor(Date.now() / 1000) + 3600,
      'replacement-user',
      'replacement@example.com',
    )
    let storedToken: string | null = 'old-access-token'
    let storedRefreshToken: string | null = 'old-refresh-token'
    let storedAuthReturnUrl: string | null = '/replacement-destination'
    const offlineEntries = ['replacement-mutation']
    let releaseRevoke!: () => void

    getRefreshTokenMock.mockImplementation(() => Promise.resolve(storedRefreshToken))
    setTokenMock.mockImplementation((token: string) => {
      storedToken = token
      return Promise.resolve()
    })
    setRefreshTokenMock.mockImplementation((token: string) => {
      storedRefreshToken = token
      return Promise.resolve()
    })
    clearAllTokensMock.mockImplementation(() => {
      storedToken = null
      storedRefreshToken = null
      return Promise.resolve()
    })
    clearStoredAuthReturnUrlMock.mockImplementation(() => {
      storedAuthReturnUrl = null
      return Promise.resolve()
    })
    offlineQueueClearMock.mockImplementation(() => {
      offlineEntries.length = 0
    })
    apiClientMock.mockImplementationOnce(
      () => new Promise<void>((resolve) => { releaseRevoke = resolve }),
    )
    useAuthStore.setState({
      sessionPhase: 'signed-in',
      isAuthenticated: true,
      user: { userId: 'old-user', email: 'old@example.com', name: 'Old user' },
      isLoading: false,
      expiresAt: Date.now() + 3600_000,
    })

    const logout = renderHookValue(() => useLogout())()
    await vi.waitFor(() => expect(releaseRevoke).toBeTypeOf('function'))

    await useAuthStore.getState().login(
      replacementToken,
      'replacement-refresh-token',
      {
        userId: 'replacement-user',
        email: 'replacement@example.com',
        name: 'Replacement user',
      },
    )
    storedAuthReturnUrl = '/replacement-destination'
    offlineEntries.splice(0, offlineEntries.length, 'replacement-mutation')

    releaseRevoke()
    await logout

    expect(storedToken).toBe(replacementToken)
    expect(storedRefreshToken).toBe('replacement-refresh-token')
    expect(storedAuthReturnUrl).toBe('/replacement-destination')
    expect(offlineEntries).toEqual(['replacement-mutation'])
    expect(useAuthStore.getState()).toMatchObject({
      sessionPhase: 'signed-in',
      isAuthenticated: true,
      user: { userId: 'replacement-user' },
    })
    expect(replaceMock).not.toHaveBeenCalled()
  })

  it('does not navigate an old logout after replacement login during return URL cleanup', async () => {
    const oldUser = { userId: 'old-user', email: 'old@example.com', name: 'Old' }
    const newUser = { userId: 'new-user', email: 'new@example.com', name: 'New' }
    let releaseReturnUrlCleanup!: () => void
    const returnUrlCleanup = new Promise<void>((resolve) => {
      releaseReturnUrlCleanup = resolve
    })
    getRefreshTokenMock.mockResolvedValue(null)
    await useAuthStore.getState().login('old-access-token', null, oldUser)
    clearStoredAuthReturnUrlMock.mockReturnValue(returnUrlCleanup)

    const logoutAndRedirect = renderHookValue(() => useLogout())
    const oldLogout = logoutAndRedirect()
    await vi.waitFor(() => expect(clearStoredAuthReturnUrlMock).toHaveBeenCalledTimes(1))
    expect(useAuthStore.getState().isAuthenticated).toBe(false)

    await useAuthStore.getState().login('new-access-token', 'new-refresh-token', newUser)
    releaseReturnUrlCleanup()
    await oldLogout

    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: true, user: newUser })
    expect(replaceMock).not.toHaveBeenCalled()
  })

  it('limits delayed logout return URL cleanup to the attempt visible before sign-out', async () => {
    const oldUser = { userId: 'old-user', email: 'old@example.com', name: 'Old' }
    let currentAttempt = 41
    let storedReturnUrl: string | null = '/old'
    let releaseRevoke!: () => void
    getAuthReturnUrlAttemptMock.mockImplementation(() => currentAttempt)
    getRefreshTokenMock.mockResolvedValue('old-refresh')
    clearStoredAuthReturnUrlMock.mockImplementation((attemptId: number) => {
      if (attemptId === currentAttempt) storedReturnUrl = null
      return Promise.resolve()
    })
    await useAuthStore.getState().login('old-access', 'old-refresh', oldUser)
    apiClientMock.mockImplementationOnce(() => new Promise<void>((resolve) => { releaseRevoke = resolve }))

    const logout = useAuthStore.getState().logout()
    await vi.waitFor(() => expect(releaseRevoke).toBeTypeOf('function'))
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    currentAttempt = 42
    storedReturnUrl = '/replacement'
    releaseRevoke()
    await logout

    expect(clearStoredAuthReturnUrlMock).toHaveBeenCalledWith(41, expect.any(Function))
    expect(storedReturnUrl).toBe('/replacement')
  })

  it('does not let a second logout waiting on push unsubscribe adopt a replacement session', async () => {
    const replacementToken = makeJwtWithClaims(
      Math.floor(Date.now() / 1000) + 3600,
      'replacement-user',
      'replacement@example.com',
    )
    let storedToken: string | null = 'old-access-token'
    let storedRefreshToken: string | null = 'old-refresh-token'
    let storedAuthReturnUrl: string | null = '/old-destination'
    const offlineEntries = ['old-mutation']
    let releaseSecondUnsubscribe!: () => void
    let secondLogout!: Promise<boolean>
    const secondUnsubscribeReleased = new Promise<void>((resolve) => {
      releaseSecondUnsubscribe = resolve
    })

    getRefreshTokenMock.mockImplementation(() => Promise.resolve(storedRefreshToken))
    setTokenMock.mockImplementation((token: string) => {
      storedToken = token
      return Promise.resolve()
    })
    setRefreshTokenMock.mockImplementation((token: string) => {
      storedRefreshToken = token
      return Promise.resolve()
    })
    clearAllTokensMock.mockImplementation(() => {
      storedToken = null
      storedRefreshToken = null
      return Promise.resolve()
    })
    clearStoredAuthReturnUrlMock.mockImplementation(() => {
      storedAuthReturnUrl = null
      return Promise.resolve()
    })
    offlineQueueClearMock.mockImplementation(() => {
      offlineEntries.length = 0
    })
    unsubscribePushTokenMock
      .mockImplementationOnce(() => {
        secondLogout = useAuthStore.getState().logout()
        return Promise.resolve()
      })
      .mockReturnValueOnce(secondUnsubscribeReleased)
    useAuthStore.setState({
      sessionPhase: 'signed-in',
      isAuthenticated: true,
      user: { userId: 'old-user', email: 'old@example.com', name: 'Old user' },
      isLoading: false,
      expiresAt: Date.now() + 3600_000,
    })

    const firstLogout = useAuthStore.getState().logout()
    await vi.waitFor(() => expect(unsubscribePushTokenMock).toHaveBeenCalledTimes(2))
    await expect(firstLogout).resolves.toBe(true)

    await useAuthStore.getState().login(
      replacementToken,
      'replacement-refresh-token',
      {
        userId: 'replacement-user',
        email: 'replacement@example.com',
        name: 'Replacement user',
      },
    )
    storedAuthReturnUrl = '/replacement-destination'
    offlineEntries.splice(0, offlineEntries.length, 'replacement-mutation')

    releaseSecondUnsubscribe()
    await expect(secondLogout).resolves.toBe(false)

    expect(storedToken).toBe(replacementToken)
    expect(storedRefreshToken).toBe('replacement-refresh-token')
    expect(storedAuthReturnUrl).toBe('/replacement-destination')
    expect(offlineEntries).toEqual(['replacement-mutation'])
    expect(useAuthStore.getState()).toMatchObject({
      sessionPhase: 'signed-in',
      isAuthenticated: true,
      user: { userId: 'replacement-user' },
    })
  })

  it('leaves an anonymous Google callback and account state intact when checkAuth finds no token', async () => {
    getTokenMock.mockResolvedValue(null)
    const generation = getSessionGeneration()
    const callbackUrl = `${AUTH_CALLBACK_URL}?code=one-use&state=state`
    await markPendingGoogleAuthSession('attempt-1010', 'verifier', 'state')
    expect(setPendingGoogleAuthCallbackUrl(callbackUrl, 'attempt-1010')).toBe(true)

    await expect(useAuthStore.getState().checkAuth()).resolves.toBe(false)

    expect(getSessionGeneration()).toEqual(generation)
    expect(getPendingGoogleAuthVerifier('state')).toBe('verifier')
    expect(renderHookValue(usePendingGoogleAuthSession)).toMatchObject({ callbackUrl, returnUrlAttemptId: 'attempt-1010' })
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', isLoading: false })
    expect(clearAllTokensMock).not.toHaveBeenCalled()
    expect(clearPersistedQueryCacheMock).not.toHaveBeenCalled()
    expect(setQueryCacheScopeMock).not.toHaveBeenCalled()
    expect(offlineQueueClearMock).not.toHaveBeenCalled()
  })

  it('tears down a signed-in session when checkAuth finds no token', async () => {
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true })
    getTokenMock.mockResolvedValue(null)
    const generation = getSessionGeneration()

    const isValid = await useAuthStore.getState().checkAuth()

    expect(isValid).toBe(false)
    expect(getSessionGeneration().epoch).toBe(generation.epoch + 1)
    expect(clearAllTokensMock).toHaveBeenCalledOnce()
    expect(useAuthStore.getState().sessionPhase).toBe('signed-out')
  })

  it('filters queue ownership and clears offline state before establishing a new session on login', async () => {
    const order: string[] = []
    retainAccountMock.mockImplementation(() => {
      order.push('offlineQueue.retainAccount')
    })
    clearOfflineStateMock.mockImplementation(() => {
      order.push('clearOfflineState')
      return Promise.resolve()
    })

    await useAuthStore.getState().login('access-token', 'refresh-token', {
      userId: 'user-1',
      email: 'user@example.com',
      name: 'User',
    })

    expect(retainAccountMock).toHaveBeenCalledWith('user-1')
    expect(offlineQueueClearMock).not.toHaveBeenCalled()
    expect(clearOfflineStateMock).toHaveBeenCalledTimes(1)
    expect(order).toContain('offlineQueue.retainAccount')
    expect(order).toContain('clearOfflineState')
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('rotates the token and derives the user from JWT claims on a successful refresh', async () => {
    const rotatedToken = makeJwtWithClaims(Math.floor(Date.now() / 1000) + 3600, 'rotated-user', 'rotated@example.com')
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    fetchMock.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ token: rotatedToken, refreshToken: 'next-refresh' }),
    })
    useAuthStore.setState({
      sessionPhase: 'signed-in',
      isAuthenticated: true,
    })

    const outcome = await refreshSession()

    expect(outcome).toEqual({ status: 'refreshed', token: rotatedToken })
    expect(setTokenMock).toHaveBeenCalledWith(rotatedToken)
    expect(setRefreshTokenMock).toHaveBeenCalledWith('next-refresh')
    expect(saveWidgetTokenMock).toHaveBeenCalledWith(rotatedToken)
    expect(resumeOfflineReplayMock).toHaveBeenCalledTimes(1)
    expect(useAuthStore.getState().user).toMatchObject({
      userId: 'rotated-user',
      email: 'rotated@example.com',
    })
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('refuses teardown authorized by an older credential version', async () => {
    const generationBeforeRefresh = getSessionGeneration()
    const rotatedToken = makeJwtWithClaims(
      Math.floor(Date.now() / 1000) + 3600,
      'rotated-user',
      'rotated@example.com',
    )
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    fetchMock.mockResolvedValue(Response.json({
      token: rotatedToken,
      refreshToken: 'next-refresh',
    }))
    useAuthStore.setState({
      sessionPhase: 'signed-in',
      isAuthenticated: true,
    })

    await expect(refreshSession()).resolves.toEqual({
      status: 'refreshed',
      token: rotatedToken,
    })

    await expect(clearSessionAndResetAuth({
      authority: 'observed-credential',
      ...generationBeforeRefresh,
    })).resolves.toBe(false)
    expect(clearAllTokensMock).not.toHaveBeenCalled()
    expect(useAuthStore.getState().sessionPhase).toBe('signed-in')
  })

  it.each([false, true])('ends a rejected account stream at login with onboarding marker %s', async (onboardingLocallyDone) => {
    useOnboardingDraftStore.setState({ onboardingLocallyDone })
    getTokenMock.mockResolvedValue('expired-token')
    getRefreshTokenMock.mockResolvedValue('rejected-refresh')
    streamFetch.mockImplementation(() => Promise.resolve(new Response(null, { status: 401 })))
    fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 401 })))
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false })
    vi.useFakeTimers()
    let view: { unmount: () => void } | undefined
    try {
      await TestRenderer.act(async () => {
        view = TestRenderer.create(React.createElement(React.Fragment, null,
          React.createElement(RootStackScreens),
          React.createElement(AccountEventConnection),
        ))
        await vi.advanceTimersByTimeAsync(0)
      })
      for (const delay of [2000, 4000, 8000, 16000, 30000]) {
        await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(delay) })
      }
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(streamFetch).toHaveBeenCalledTimes(1)
      expect(clearAllTokensMock).toHaveBeenCalledTimes(1)
      expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', isAuthenticated: false })
      expect(navigation.destinations.at(-1)).toBe('login')
      expect(navigation.destinations).not.toContain('(onboarding)')
    } finally {
      await TestRenderer.act(() => { view?.unmount() })
      vi.useRealTimers()
    }
  })

  it('reconnects with backoff after a refresh network failure without signing out', async () => {
    getTokenMock.mockResolvedValue('expired-token')
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    streamFetch.mockImplementation(() => Promise.resolve(new Response(null, { status: 401 })))
    fetchMock.mockRejectedValue(new TypeError('Network request failed'))
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false })
    vi.useFakeTimers()
    let view: { unmount: () => void } | undefined
    try {
      await TestRenderer.act(async () => {
        view = TestRenderer.create(React.createElement(React.Fragment, null,
          React.createElement(RootStackScreens),
          React.createElement(AccountEventConnection),
        ))
        await vi.advanceTimersByTimeAsync(0)
      })
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(1999) })
      expect(fetchMock).toHaveBeenCalledTimes(1)
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(fetchMock).toHaveBeenCalledTimes(2)
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(3999) })
      expect(fetchMock).toHaveBeenCalledTimes(2)
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(fetchMock).toHaveBeenCalledTimes(3)
      expect(clearAllTokensMock).not.toHaveBeenCalled()
      expect(useAuthStore.getState().isAuthenticated).toBe(true)
      expect(navigation.destinations.at(-1)).toBe('(tabs)')
      expect(navigation.destinations).not.toContain('login')
    } finally {
      await TestRenderer.act(() => { view?.unmount() })
      vi.useRealTimers()
    }
  })

  it.each(['network', 'upstream', 'timeout'])('reopens a foreground account stream after a %s refresh failure recovers', async (failure) => {
    const capture = vi.mocked(captureError)
    capture.mockClear()
    const freshToken = makeJwtWithClaims(Math.floor(Date.now() / 1000) + 3600, 'user-1', 'user@example.com')
    getTokenMock.mockResolvedValue('expired-token')
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    let finishRefresh!: (response: Response) => void
    if (failure === 'network') fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'))
    else if (failure === 'upstream') fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }))
    else fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { finishRefresh = resolve }))
    fetchMock.mockResolvedValue(Response.json({ token: freshToken, refreshToken: 'rotated-refresh' }))
    streamFetch.mockImplementation((_url: string, init: RequestInit) => Promise.resolve(
      new Headers(init.headers).get('Authorization') === `Bearer ${freshToken}`
        ? { ok: true, status: 200, body: new ReadableStream<Uint8Array>({ start() {} }) }
        : new Response(null, { status: 401 }),
    ))
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false })
    vi.useFakeTimers()
    let view: { unmount: () => void } | undefined
    try {
      await TestRenderer.act(async () => {
        view = TestRenderer.create(React.createElement(React.Fragment, null,
          React.createElement(RootStackScreens),
          React.createElement(AccountEventConnection),
        ))
        await vi.advanceTimersByTimeAsync(0)
      })
      if (failure === 'timeout') {
        await TestRenderer.act(async () => {
          await vi.advanceTimersByTimeAsync(10_000)
          finishRefresh(new Response(null, { status: 503 }))
          await vi.advanceTimersByTimeAsync(0)
        })
      }
      expect(useAuthStore.getState().isAuthenticated).toBe(true)
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(1999) })
      expect(streamFetch).toHaveBeenCalledTimes(1)
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(streamFetch).toHaveBeenCalledTimes(3)
      expect(streamFetch).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
        headers: { Authorization: `Bearer ${freshToken}` },
      }))
      expect(clearAllTokensMock).not.toHaveBeenCalled()
      expect(useAuthStore.getState().isAuthenticated).toBe(true)
      expect(navigation.destinations.at(-1)).toBe('(tabs)')
      expect(navigation.destinations).not.toContain('login')
      expect(capture).not.toHaveBeenCalled()
    } finally {
      await TestRenderer.act(() => { view?.unmount() })
      vi.useRealTimers()
    }
  })

  it.each([false, true])('shares rejection across API, account and chat callers and reaches login with marker %s', async (onboardingLocallyDone) => {
    useOnboardingDraftStore.setState({ onboardingLocallyDone })
    const { apiClient: request } = await vi.importActual<typeof import('@/lib/api-client')>('@/lib/api-client')
    getTokenMock.mockResolvedValue('expired-token')
    getRefreshTokenMock.mockResolvedValue('rejected-refresh')
    streamFetch.mockImplementation(() => Promise.resolve(new Response(null, { status: 401 })))
    fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 401 })))
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false })
    let view!: { unmount: () => void }
    await TestRenderer.act(() => {
      view = TestRenderer.create(React.createElement(RootStackScreens))
    })
    let releaseDeletion!: () => void
    let signalDeletion!: () => void
    const deletionStarted = new Promise<void>((resolve) => { signalDeletion = resolve })
    clearAllTokensMock.mockImplementationOnce(() => {
      signalDeletion()
      return new Promise<void>((resolve) => { releaseDeletion = resolve })
    })
    clearAllTokensMock.mockResolvedValue(undefined)
    const first = request('/secure').catch((error: unknown) => error)
    await Promise.race([deletionStarted, first.then((error) => { throw error })])
    const callers = Array.from({ length: 30 }, (_, index) => {
      const signal = new AbortController().signal
      if (index % 3 === 0) return request('/secure').catch((error: unknown) => error)
      return index % 3 === 1 ? openAccountEventStream(signal, null) : openChatStream(new FormData(), signal)
    })
    try {
      await vi.waitFor(() => expect(streamFetch).toHaveBeenCalledTimes(20))
    } finally {
      releaseDeletion()
      await TestRenderer.act(async () => { await Promise.all([first, ...callers]) })
    }
    const refreshCalls = fetchMock.mock.calls.filter(([url]) => url.endsWith(API.auth.refresh))
    expect(refreshCalls).toHaveLength(1)
    expect(clearAllTokensMock).toHaveBeenCalledTimes(1)
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', isAuthenticated: false })
    expect(navigation.destinations.at(-1)).toBe('login')
    expect(navigation.destinations).not.toContain('(onboarding)')
    await TestRenderer.act(() => view.unmount())
  })

  it('shares one token rotation across concurrent refresh callers', async () => {
    const rotatedToken = makeJwtWithClaims(
      Math.floor(Date.now() / 1000) + 3600,
      'rotated-user',
      'rotated@example.com',
    )
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    useAuthStore.setState({
      isAuthenticated: true,
      user: { userId: 'user-1', email: 'user@example.com', name: 'User' },
      isLoading: false,
      expiresAt: Date.now() - 1000,
    })

    let resolveWinningRequest!: (response: Response) => void
    let resolveLosingRequest: ((response: Response) => void) | undefined
    fetchMock
      .mockImplementationOnce(
        () => new Promise<Response>((resolve) => { resolveWinningRequest = resolve }),
      )
      .mockImplementationOnce(
        () => new Promise<Response>((resolve) => { resolveLosingRequest = resolve }),
      )

    const bannerRefresh = refreshSession()
    const apiRefresh = refreshSession()
    await vi.waitFor(() => expect(resolveWinningRequest).toBeTypeOf('function'))

    resolveWinningRequest(Response.json({
      token: rotatedToken,
      refreshToken: 'next-refresh',
    }))
    await vi.waitFor(() => expect(setTokenMock).toHaveBeenCalledWith(rotatedToken))
    resolveLosingRequest?.(new Response(null, { status: 401 }))

    const outcomes = await Promise.all([bannerRefresh, apiRefresh])

    expect(outcomes).toEqual([
      { status: 'refreshed', token: rotatedToken },
      { status: 'refreshed', token: rotatedToken },
    ])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(clearAllTokensMock).not.toHaveBeenCalled()
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('keeps a replacement login when an older rejected refresh finishes teardown', async () => {
    const rotatedExpirySeconds = Math.floor(Date.now() / 1000) + 3600
    const rotatedToken = makeJwtWithClaims(
      rotatedExpirySeconds,
      'rotated-user',
      'rotated@example.com',
    )
    let storedToken: string | null = 'expired-token'
    let storedRefreshToken: string | null = 'refresh-token'
    let releaseTeardown!: () => void

    getRefreshTokenMock.mockResolvedValue('refresh-token')
    setTokenMock.mockImplementation((token: string) => {
      storedToken = token
      return Promise.resolve()
    })
    setRefreshTokenMock.mockImplementation((token: string) => {
      storedRefreshToken = token
      return Promise.resolve()
    })
    clearAllTokensMock.mockImplementation(() => {
      storedToken = null
      storedRefreshToken = null
      return Promise.resolve()
    })
    clearPersistedQueryCacheMock
      .mockImplementationOnce(
        () => new Promise<void>((resolve) => { releaseTeardown = resolve }),
      )
      .mockResolvedValue(undefined)
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }))
    useAuthStore.setState({
      sessionPhase: 'signed-in',
      isAuthenticated: true,
      user: { userId: 'user-1', email: 'user@example.com', name: 'User' },
      isLoading: false,
      expiresAt: Date.now() - 1000,
    })

    let view!: { unmount: () => void }
    await TestRenderer.act(() => {
      view = TestRenderer.create(React.createElement(RootStackScreens))
    })

    const failedRefresh = refreshSession()
    await vi.waitFor(() => expect(releaseTeardown).toBeTypeOf('function'))

    const replacementLogin = useAuthStore.getState().login(rotatedToken, 'next-refresh', {
      userId: 'user-1', email: 'user@example.com', name: 'User',
    })
    await TestRenderer.act(async () => { await replacementLogin })
    releaseTeardown()
    await TestRenderer.act(async () => {
      await expect(failedRefresh).resolves.toEqual({ status: 'superseded' })
    })

    expect(storedToken).toBe(rotatedToken)
    expect(storedRefreshToken).toBe('next-refresh')
    expect(useAuthStore.getState()).toMatchObject({
      isAuthenticated: true,
      user: { userId: 'user-1' },
      expiresAt: rotatedExpirySeconds * 1000,
    })
    expect(navigation.destinations.at(-1)).toBe('(tabs)')
    expect(navigation.destinations).not.toContain('(onboarding)')
    await TestRenderer.act(() => view.unmount())
  })

  it('serializes credential deletion with a replacement login', async () => {
    const rotatedExpirySeconds = Math.floor(Date.now() / 1000) + 3600
    const rotatedToken = makeJwtWithClaims(
      rotatedExpirySeconds,
      'rotated-user',
      'rotated@example.com',
    )
    let storedToken: string | null = 'expired-token'
    let storedRefreshToken: string | null = 'refresh-token'
    let signalDeletionStarted!: () => void
    let releaseDeletion!: () => void
    const deletionStarted = new Promise<void>((resolve) => { signalDeletionStarted = resolve })
    const deletionReleased = new Promise<void>((resolve) => { releaseDeletion = resolve })

    getRefreshTokenMock.mockResolvedValue('refresh-token')
    setTokenMock.mockImplementation((token: string) => {
      storedToken = token
      return Promise.resolve()
    })
    setRefreshTokenMock.mockImplementation((token: string) => {
      storedRefreshToken = token
      return Promise.resolve()
    })
    clearAllTokensMock.mockImplementation(async () => {
      signalDeletionStarted()
      await deletionReleased
      storedToken = null
      storedRefreshToken = null
    })
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }))
    useAuthStore.setState({
      sessionPhase: 'signed-in',
      isAuthenticated: true,
      user: { userId: 'user-1', email: 'user@example.com', name: 'User' },
      isLoading: false,
      expiresAt: Date.now() - 1000,
    })

    const rejectedRefresh = refreshSession()
    await deletionStarted
    const replacementLogin = useAuthStore.getState().login(rotatedToken, 'next-refresh', {
      userId: 'user-1', email: 'user@example.com', name: 'User',
    })
    expect(useAuthStore.getState().sessionPhase).toBe('establishing')

    try {
      expect(setTokenMock).not.toHaveBeenCalled()
    } finally {
      releaseDeletion()
      await Promise.all([rejectedRefresh, replacementLogin])
    }

    expect(storedToken).toBe(rotatedToken)
    expect(storedRefreshToken).toBe('next-refresh')
    expect(useAuthStore.getState()).toMatchObject({
      isAuthenticated: true,
      user: { userId: 'user-1' },
      expiresAt: rotatedExpirySeconds * 1000,
    })
  })

  it('clears the session when refreshSession finds no stored refresh token', async () => {
    getRefreshTokenMock.mockResolvedValue(null)

    const outcome = await refreshSession()

    expect(outcome).toEqual({ status: 'unauthorized' })
    expect(clearAllTokensMock).toHaveBeenCalledTimes(1)
  })

  it('completes logout after push unsubscribe refreshes the same session', async () => {
    const refreshedToken = makeJwtWithClaims(
      Math.floor(Date.now() / 1000) + 3600,
      'user-1',
      'user@example.com',
    )
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    fetchMock.mockResolvedValue(Response.json({
      token: refreshedToken,
      refreshToken: 'next-refresh',
    }))
    unsubscribePushTokenMock.mockImplementation(async () => {
      await refreshSession()
    })
    useAuthStore.setState({
      sessionPhase: 'signed-in',
      isAuthenticated: true,
      user: { userId: 'user-1', email: 'user@example.com', name: 'User' },
      isLoading: false,
      expiresAt: Date.now() + 60_000,
    })

    await expect(useAuthStore.getState().logout()).resolves.toBe(true)

    expect(clearAllTokensMock).toHaveBeenCalledTimes(1)
    expect(resetAccountQueriesMock).toHaveBeenCalledTimes(1)
    expect(useAuthStore.getState()).toMatchObject({
      sessionPhase: 'signed-out',
      isAuthenticated: false,
      user: null,
    })
  })

  it('ends the session when refreshSession has no refresh token', async () => {
    getRefreshTokenMock.mockResolvedValue(null)

    const outcome = await refreshSession()

    expect(outcome).toEqual({ status: 'unauthorized' })
    expect(clearAllTokensMock).toHaveBeenCalledTimes(1)
  })

  it('treats a non-TypeError network message as transient and keeps the session', async () => {
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    fetchMock.mockRejectedValue(new Error('Network error while fetching'))

    const outcome = await refreshSession()

    expect(outcome).toEqual({ status: 'network-error' })
    expect(clearAllTokensMock).not.toHaveBeenCalled()
  })

  it('preserves the session when fetch throws without rejecting credentials', async () => {
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    fetchMock.mockRejectedValue('socket exploded')
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true })

    const outcome = await refreshSession()

    expect(outcome).toEqual({ status: 'network-error' })
    expect(clearAllTokensMock).not.toHaveBeenCalled()
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('renews 15-minute credentials through the mounted warning without prompting or leaving tabs', async () => {
    vi.useFakeTimers()
    const mintToken = () => makeJwtWithClaims(Math.floor(Date.now() / 1000) + 900, 'user-1', 'user@example.com')
    getTokenMock.mockResolvedValue(mintToken())
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    fetchMock.mockImplementation(() => Promise.resolve(Response.json({ token: mintToken(), refreshToken: 'next-refresh' })))
    let view: {
      root: { findAllByProps: (props: { accessibilityRole: string }) => unknown[] }
      unmount: () => void
    } | undefined
    try {
      await useAuthStore.getState().checkAuth()
      await TestRenderer.act(() => {
        view = TestRenderer.create(React.createElement(React.Fragment, null,
          React.createElement(RootStackScreens),
          React.createElement(ExpiryWarning),
        ))
      })
      for (let minute = 0; minute < 31; minute += 1) {
        await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
        expect(view?.root.findAllByProps({ accessibilityRole: 'alert' })).toHaveLength(0)
        expect(useAuthStore.getState().isAuthenticated).toBe(true)
        expect(navigation.destinations.at(-1)).toBe('(tabs)')
      }
      expect(fetchMock).toHaveBeenCalledTimes(3)
      expect(setTokenMock).toHaveBeenCalledTimes(3)
      expect(clearAllTokensMock).not.toHaveBeenCalled()
      expect(navigation.destinations).not.toContain('login')
    } finally {
      await TestRenderer.act(() => { view?.unmount() })
      vi.useRealTimers()
    }
  })

  it('preserves the session when a refresh is aborted', async () => {
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    fetchMock.mockRejectedValue(new DOMException('Aborted', 'AbortError'))
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true })

    await expect(refreshSession()).resolves.toEqual({ status: 'network-error' })
    expect(clearAllTokensMock).not.toHaveBeenCalled()
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('times out a stalled refresh at the transport ceiling and allows a later retry without signing out', async () => {
    vi.useFakeTimers()
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    let rejectRequest!: (reason: Error) => void
    let requestSignal: AbortSignal | null | undefined
    fetchMock.mockImplementationOnce((_url: string, options: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        rejectRequest = reject
        requestSignal = options.signal
        options.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      }),
    )
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true })
    try {
      let completed = false
      const attempt = refreshSession().then((outcome) => { completed = true; return outcome })
      await vi.advanceTimersByTimeAsync(9_999)
      expect(completed).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(completed).toBe(true)
      await expect(attempt).resolves.toEqual({ status: 'network-error' })
      expect(clearAllTokensMock).not.toHaveBeenCalled()
      expect(useAuthStore.getState().isAuthenticated).toBe(true)
      await vi.advanceTimersByTimeAsync(49_999)
      expect(requestSignal?.aborted ?? false).toBe(false)
      const joinedAttempt = refreshSession()
      await vi.advanceTimersByTimeAsync(1)
      expect(requestSignal?.aborted).toBe(true)
      await expect(joinedAttempt).resolves.toEqual({ status: 'network-error' })
      expect(fetchMock).toHaveBeenCalledOnce()
      const token = makeJwtWithClaims(Math.floor(Date.now() / 1000) + 900, 'user-1', 'user@example.com')
      fetchMock.mockResolvedValueOnce(Response.json({ token, refreshToken: 'next-refresh' }))
      await expect(refreshSession()).resolves.toEqual({ status: 'refreshed', token })
      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(setTokenMock).toHaveBeenCalledWith(token)
      expect(setRefreshTokenMock).toHaveBeenCalledWith('next-refresh')
      expect(clearAllTokensMock).not.toHaveBeenCalled()
      expect(useAuthStore.getState().isAuthenticated).toBe(true)
    } finally {
      rejectRequest(new TypeError('Network request failed'))
      await vi.advanceTimersByTimeAsync(0)
      vi.useRealTimers()
    }
  })

  it('preserves a committed rotation delivered after the waiting deadline and retries with the current token', async () => {
    vi.useFakeTimers()
    const token = makeJwtWithClaims(Math.floor(Date.now() / 1000) + 900, 'user-1', 'user@example.com')
    let storedToken = 'old-access-token'
    let storedRefreshToken = 'old-refresh-token'
    let serverRefreshToken = storedRefreshToken
    const sentRefreshTokens: string[] = []
    getRefreshTokenMock.mockImplementation(() => Promise.resolve(storedRefreshToken))
    setTokenMock.mockImplementation((value: string) => {
      storedToken = value
      return Promise.resolve()
    })
    setRefreshTokenMock.mockImplementation((value: string) => {
      storedRefreshToken = value
      return Promise.resolve()
    })
    fetchMock.mockImplementation((_url: string, options: RequestInit) => {
      const { refreshToken } = JSON.parse(options.body as string) as { refreshToken: string }
      sentRefreshTokens.push(refreshToken)
      if (refreshToken !== serverRefreshToken) return Promise.resolve(new Response(null, { status: 401 }))
      serverRefreshToken = `rotation-${sentRefreshTokens.length}`
      const response = Response.json({ token, refreshToken: serverRefreshToken })
      if (sentRefreshTokens.length > 1) return Promise.resolve(response)
      return new Promise<Response>((resolve, reject) => {
        setTimeout(() => resolve(response), 11_000)
        options.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      })
    })
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true })
    try {
      const attempt = refreshSession()
      await vi.advanceTimersByTimeAsync(10_000)
      await expect(attempt).resolves.toEqual({ status: 'network-error' })
      await vi.advanceTimersByTimeAsync(30_000)
      const retry = await refreshSession()

      expect(useAuthStore.getState().isAuthenticated).toBe(true)
      expect(retry).toEqual({ status: 'refreshed', token })
      expect(storedToken).toBe(token)
      expect(storedRefreshToken).toBe('rotation-2')
      expect(useAuthStore.getState().expiresAt).toBeGreaterThan(Date.now())
      expect(sentRefreshTokens).toEqual(['old-refresh-token', 'rotation-1'])
      expect(clearAllTokensMock).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('joins a pending committed rotation on the mounted warning retry after thirty seconds', async () => {
    vi.useFakeTimers()
    const token = makeJwtWithClaims(Math.floor(Date.now() / 1000) + 900, 'user-1', 'user@example.com')
    let storedRefreshToken = 'old-refresh-token'
    let serverRefreshToken = storedRefreshToken
    const sentRefreshTokens: string[] = []
    getRefreshTokenMock.mockImplementation(() => Promise.resolve(storedRefreshToken))
    setRefreshTokenMock.mockImplementation((value: string) => {
      storedRefreshToken = value
      return Promise.resolve()
    })
    fetchMock.mockImplementation((_url: string, options: RequestInit) => {
      const { refreshToken } = JSON.parse(options.body as string) as { refreshToken: string }
      sentRefreshTokens.push(refreshToken)
      if (refreshToken !== serverRefreshToken) return Promise.resolve(new Response(null, { status: 401 }))
      serverRefreshToken = 'next-refresh-token'
      return new Promise<Response>((resolve, reject) => {
        setTimeout(() => resolve(Response.json({ token, refreshToken: serverRefreshToken })), 45_000)
        options.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      })
    })
    useAuthStore.setState({
      sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false,
      user: { userId: 'user-1', name: 'User', email: 'user@example.com' }, expiresAt: Date.now() + 60_000,
    })
    let view: {
      root: { findAllByProps: (props: { accessibilityRole: string }) => unknown[] }
      unmount: () => void
    } | undefined
    try {
      await TestRenderer.act(() => {
        view = TestRenderer.create(React.createElement(React.Fragment, null,
          React.createElement(RootStackScreens),
          React.createElement(ExpiryWarning),
        ))
      })
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
      expect(view?.root.findAllByProps({ accessibilityRole: 'alert' }).length).toBeGreaterThan(0)
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(5_000) })

      expect(useAuthStore.getState().isAuthenticated).toBe(true)
      expect(storedRefreshToken).toBe('next-refresh-token')
      expect(sentRefreshTokens).toEqual(['old-refresh-token'])
      expect(view?.root.findAllByProps({ accessibilityRole: 'alert' })).toHaveLength(0)
      expect(navigation.destinations.at(-1)).toBe('(tabs)')
      expect(navigation.destinations).not.toContain('login')
      expect(clearAllTokensMock).not.toHaveBeenCalled()
    } finally {
      await TestRenderer.act(() => { view?.unmount() })
      vi.useRealTimers()
    }
  })

  it('returns false from checkAuth when an expired token cannot be refreshed', async () => {
    getTokenMock.mockResolvedValue(makeJwt(Math.floor(Date.now() / 1000) - 10))
    getRefreshTokenMock.mockResolvedValue(null)
    markStepUpVerified('keys')

    const isValid = await useAuthStore.getState().checkAuth()

    expect(isValid).toBe(false)
    expect(isStepUpVerified('keys')).toBe(false)
  })

  it('refreshes an expired token in checkAuth and authenticates with the rotated token', async () => {
    const rotatedToken = makeJwtWithClaims(Math.floor(Date.now() / 1000) + 3600, 'refreshed-user', 'refreshed@example.com')
    await startAccountScopedSession('refreshed-user')
    useUIStore.getState().setActiveView('all')
    await vi.waitFor(() => expect(asyncStorageEntries.has('orbit-ui-store:refreshed-user')).toBe(true))
    await startAccountScopedSession(null)
    expect(getAccountId()).toBeNull()
    expect(useUIStore.getState().activeView).toBe('today')
    getTokenMock.mockResolvedValue(makeJwt(Math.floor(Date.now() / 1000) - 10))
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    fetchMock.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ token: rotatedToken, refreshToken: 'next-refresh' }),
    })

    const isValid = await useAuthStore.getState().checkAuth()

    expect(isValid).toBe(true)
    expect(setQueryCacheScopeMock).toHaveBeenCalledWith('refreshed-user')
    expect(useAuthStore.getState().user).toMatchObject({ userId: 'refreshed-user' })
    expect(getAccountId()).toBe('refreshed-user')
    expect(useUIStore.getState().activeView).toBe('all')
  })

  it('treats a token with an unparseable payload as expired', async () => {
    getTokenMock.mockResolvedValue('header.@@not-base64@@.sig')
    getRefreshTokenMock.mockResolvedValue(null)

    const isValid = await useAuthStore.getState().checkAuth()

    expect(isValid).toBe(false)
  })

  it('marks the session unauthenticated when initialize finds no token', async () => {
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true })
    getTokenMock.mockResolvedValue(null)
    markStepUpVerified('keys')

    await useAuthStore.getState().initialize()

    expect(useAuthStore.getState()).toMatchObject({
      isAuthenticated: false,
      user: null,
      isLoading: false,
    })
    expect(isStepUpVerified('keys')).toBe(false)
  })

  it('recovers to a signed-out state when initialize throws while reading the token', async () => {
    getTokenMock.mockRejectedValue(new Error('secure store unavailable'))

    await useAuthStore.getState().initialize()

    expect(useAuthStore.getState()).toMatchObject({
      isAuthenticated: false,
      user: null,
      isLoading: false,
    })
  })

  it('finishes initialize while widget publication is still pending', async () => {
    getTokenMock.mockResolvedValue(makeJwtWithClaims(Math.floor(Date.now() / 1000) + 3600, 'user-1', 'user@example.com'))
    apiClientMock.mockResolvedValue({ name: 'User', email: 'user@example.com' })
    let finishWidget!: () => void
    saveWidgetTokenMock.mockImplementationOnce(() => new Promise<void>((resolve) => { finishWidget = resolve }))
    let initialized = false
    const initialization = useAuthStore.getState().initialize().then(() => { initialized = true })
    try {
      await vi.waitFor(() => expect(initialized).toBe(true), { timeout: 1000 })
      expect(saveWidgetTokenMock).toHaveBeenCalledOnce()
      expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: true, isLoading: false })
      expect(setQueryCacheScopeMock).toHaveBeenCalledWith('user-1')
    } finally {
      finishWidget()
      await initialization
      await vi.waitFor(() => expect(useAuthStore.getState().user).toMatchObject({ name: 'User' }))
    }
  })

  it('hydrates the cached profile and merges its name and email after initialize', async () => {
    getTokenMock.mockResolvedValue(makeJwtWithClaims(Math.floor(Date.now() / 1000) + 3600, 'user-1', 'stale@example.com'))
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    apiClientMock.mockResolvedValue({
      name: 'Fresh Name',
      email: 'fresh@example.com',
      language: 'pt-BR',
      colorScheme: 'ocean',
      themePreference: 'dark',
    })

    await useAuthStore.getState().initialize()
    await vi.waitFor(() => expect(useAuthStore.getState().user).toMatchObject({ name: 'Fresh Name' }))

    expect(posthogMocks.identifyPostHogUser).toHaveBeenCalledWith('user-1')

    expect(useAuthStore.getState().user).toMatchObject({
      name: 'Fresh Name',
      email: 'fresh@example.com',
    })
  })

  it('calls the logout endpoint when a refresh token is present', async () => {
    getRefreshTokenMock.mockResolvedValue('refresh-token')
    useAuthStore.setState({
      isAuthenticated: true,
      user: { userId: 'user-1', email: 'user@example.com', name: 'User' },
      isLoading: false,
      expiresAt: Date.now() + 3600_000,
    })

    await useAuthStore.getState().logout()

    expect(apiClientMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ method: 'POST' }),
    )
  })

  it('does not carry API key visibility into a replacement account', async () => {
    await useAuthStore.getState().login('account-a-token', null, {
      userId: 'account-a',
      email: 'account-a@example.com',
      name: 'Account A',
    })
    markStepUpVerified('keys')

    await useAuthStore.getState().logout()
    await useAuthStore.getState().login('account-b-token', null, {
      userId: 'account-b',
      email: 'account-b@example.com',
      name: 'Account B',
    })

    expect(isStepUpVerified('keys')).toBe(false)
  })

  it('does not carry delayed notification deletes into a replacement account', async () => {
    vi.useFakeTimers()
    const failedDelete = vi.fn(() => { throw new Error('Server error') })
    let rejectActiveDelete!: (error: Error) => void
    const activeDeleteRequest = new Promise<never>((_resolve, reject) => {
      rejectActiveDelete = reject
    })
    const deleteMutation = useDeleteNotification() as unknown as {
      mutationFn: (notificationId: string) => Promise<unknown>
      onMutate: (notificationId: string) => Promise<{
        previous: NotificationsResponse | undefined
        sessionEpoch: number
      }>
      onError: (error: Error, notificationId: string, context: {
        previous: NotificationsResponse | undefined
        sessionEpoch: number
      }) => void
      onSettled: (
        data: unknown,
        error: Error | null,
        notificationId: string,
        context: { previous: NotificationsResponse | undefined; sessionEpoch: number },
      ) => void
    }
    const executeActiveDelete = async () => {
      const context = await deleteMutation.onMutate('active-notification')
      try {
        const result = await activeDeleteRequest
        deleteMutation.onSettled(result, null, 'active-notification', context)
      } catch (error: unknown) {
        deleteMutation.onError(error as Error, 'active-notification', context)
        deleteMutation.onSettled(undefined, error as Error, 'active-notification', context)
        throw error
      }
    }
    const pendingDelete = vi.fn()
    const accountANotifications: NotificationsResponse = {
      items: [{
        id: 'active-notification',
        title: 'Account A',
        body: 'Account A body',
        url: null,
        habitId: null,
        isRead: false,
        createdAtUtc: '2025-01-01T00:00:00Z',
      }],
      unreadCount: 1,
    }
    const accountBNotifications: NotificationsResponse = {
      items: [{
        id: 'account-b-notification',
        title: 'Account B',
        body: 'Account B body',
        url: null,
        habitId: null,
        isRead: false,
        createdAtUtc: '2025-01-02T00:00:00Z',
      }],
      unreadCount: 1,
    }
    try {
      await useAuthStore.getState().login('account-a-token', null, {
        userId: 'account-a',
        email: 'account-a@example.com',
        name: 'Account A',
      })
      setQueryDataMock(notificationKeys.lists(), accountANotifications)
      queuePendingNotificationDelete('active-notification', executeActiveDelete)
      queuePendingNotificationDelete('failed-notification', failedDelete)
      await vi.advanceTimersByTimeAsync(5000)
      expect(getNotificationDeleteNoticeSnapshot()).toEqual({ kind: 'failed', id: 'failed-notification' })
      queuePendingNotificationDelete('pending-notification', pendingDelete)

      await useAuthStore.getState().logout()
      await useAuthStore.getState().login('account-b-token', null, {
        userId: 'account-b',
        email: 'account-b@example.com',
        name: 'Account B',
      })
      setQueryDataMock(notificationKeys.lists(), accountBNotifications)
      setQueryDataMock.mockClear()
      invalidateQueriesMock.mockClear()
      rejectActiveDelete(new Error('Late server error'))
      await Promise.resolve()
      await Promise.resolve()
      await vi.advanceTimersByTimeAsync(5000)

      expect(getPendingNotificationDeleteIdsSnapshot()).toEqual([])
      expect(getNotificationDeleteNoticeSnapshot()?.kind).not.toBe('failed')
      expect(retryFailedNotificationDelete('failed-notification')).toBe(false)
      expect(retryFailedNotificationDelete('active-notification')).toBe(false)
      expect(failedDelete).toHaveBeenCalledTimes(1)
      expect(pendingDelete).not.toHaveBeenCalled()
      expect(getQueryDataMock(notificationKeys.lists())).toEqual(accountBNotifications)
      expect(setQueryDataMock).not.toHaveBeenCalled()
      expect(invalidateQueriesMock).not.toHaveBeenCalled()
    } finally {
      resetPendingNotificationDeletesForTests()
      vi.useRealTimers()
    }
  })

  it('does not carry a failed notification delete into a replacement account', async () => {
    vi.useFakeTimers()
    const executeDelete = vi.fn(() => { throw new Error('Server error') })
    try {
      await useAuthStore.getState().login('account-a-token', null, {
        userId: 'account-a',
        email: 'account-a@example.com',
        name: 'Account A',
      })
      queuePendingNotificationDelete('account-a-notification', executeDelete)
      await vi.advanceTimersByTimeAsync(5000)
      expect(getNotificationDeleteNoticeSnapshot()).toEqual({ kind: 'failed', id: 'account-a-notification' })

      await useAuthStore.getState().logout()

      expect(getNotificationDeleteNoticeSnapshot()?.kind).not.toBe('failed')
      expect(retryFailedNotificationDelete('account-a-notification')).toBe(false)

      await useAuthStore.getState().login('account-b-token', null, {
        userId: 'account-b',
        email: 'account-b@example.com',
        name: 'Account B',
      })

      expect(getNotificationDeleteNoticeSnapshot()?.kind).not.toBe('failed')
      expect(executeDelete).toHaveBeenCalledTimes(1)
    } finally {
      resetPendingNotificationDeletesForTests()
      vi.useRealTimers()
    }
  })

  it('drops a previous account pending delete when a login follows no teardown', async () => {
    vi.useFakeTimers()
    const staleDelete = vi.fn(() => Promise.resolve())
    try {
      queuePendingNotificationDelete('account-a-notification', staleDelete)
      expect(getPendingNotificationDeleteIdsSnapshot()).toEqual(['account-a-notification'])

      await useAuthStore.getState().login('account-b-token', null, {
        userId: 'account-b',
        email: 'account-b@example.com',
        name: 'Account B',
      })

      expect(getPendingNotificationDeleteIdsSnapshot()).toEqual([])
      await vi.advanceTimersByTimeAsync(5000)
      expect(staleDelete).not.toHaveBeenCalled()
    } finally {
      resetPendingNotificationDeletesForTests()
      vi.useRealTimers()
    }
  })

  it('applies the profile language and theme during login hydration', async () => {
    apiClientMock.mockResolvedValue({
      name: 'Login Name',
      email: 'login@example.com',
      language: 'pt-BR',
      colorScheme: 'ocean',
      themePreference: 'light',
    })

    await useAuthStore.getState().login('access-token', 'refresh-token', {
      userId: 'user-1',
      email: 'user@example.com',
      name: 'User',
    })

    expect(useAuthStore.getState().user).toMatchObject({
      name: 'Login Name',
      email: 'login@example.com',
    })
  })

  it.each(['light', 'dark'] as const)('retains provider-resolved %s tokens after login hydrates a null theme preference', async (themeMode) => {
    let provider: ReturnType<typeof TestRenderer.create>
    const previousTheme = { ...getRuntimeTheme() }
    apiClientMock.mockResolvedValue(createMockProfile({ themePreference: null }))
    try {
      await TestRenderer.act(() => {
        provider = TestRenderer.create(React.createElement(ThemeProvider, { captureTheme: themeMode } as React.ComponentProps<typeof ThemeProvider>, null))
      })
      const resolved = createTokensV2()
      expect(getRuntimeTheme().themeMode).toBe(themeMode)

      await useAuthStore.getState().login('access-token', 'refresh-token', {
        userId: 'user-1', email: 'user@example.com', name: 'User',
      })

      expect(createTokensV2()).toEqual(resolved)
      expect(getRuntimeTheme().themeMode).toBe(themeMode)
      expect(useAuthStore.getState().isAuthenticated).toBe(true)
    } finally {
      await TestRenderer.act(() => provider?.unmount())
      setRuntimeTheme(previousTheme)
    }
  })

  it('does not publish an old profile after a replacement login scopes the cache', async () => {
    const oldUser = { userId: 'old-user', email: 'old@example.com', name: 'Old' }
    const newUser = { userId: 'new-user', email: 'new@example.com', name: 'New' }
    const oldProfile = { name: 'Old', email: oldUser.email, language: 'pt-BR', colorScheme: 'rose', themePreference: 'light' }
    const newProfile = { name: 'New', email: newUser.email, language: 'en', colorScheme: 'blue', themePreference: 'dark' }
    let releaseOldProfile!: (profile: typeof oldProfile) => void
    apiClientMock
      .mockImplementationOnce(() => new Promise<typeof oldProfile>((resolve) => { releaseOldProfile = resolve }))
      .mockResolvedValueOnce(newProfile)

    const oldLogin = useAuthStore.getState().login('old-token', 'old-refresh', oldUser)
    await vi.waitFor(() => expect(releaseOldProfile).toBeTypeOf('function'))
    await useAuthStore.getState().login('new-token', 'new-refresh', newUser)
    releaseOldProfile(oldProfile)
    await oldLogin

    expect(setQueryDataMock).toHaveBeenCalledTimes(1)
    expect(setQueryDataMock).toHaveBeenCalledWith(profileKeys.detail(), newProfile)
    expect(i18n.language).toBe('en')
    expect(getRuntimeTheme()).toMatchObject({ scheme: 'orange', themeMode: 'dark' })
    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: true, user: newUser })
  })

  it('refuses a rejected refresh logout after a replacement login', async () => {
    const oldUser = { userId: 'old-user', email: 'old@example.com', name: 'Old' }
    const newUser = { userId: 'new-user', email: 'new@example.com', name: 'New' }
    await useAuthStore.getState().login('old-token', 'old-refresh', oldUser)
    const oldOwnership = getSessionGeneration()
    await useAuthStore.getState().login('new-token', 'new-refresh', newUser)

    const logoutAndRedirect = renderHookValue(() => useLogout())
    await logoutAndRedirect(oldOwnership)

    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: true, user: newUser })
    expect(replaceMock).not.toHaveBeenCalled()
    expect(clearAllTokensMock).not.toHaveBeenCalled()
    expect(apiClientMock).not.toHaveBeenCalledWith(API.auth.logout, expect.anything())
  })
})
