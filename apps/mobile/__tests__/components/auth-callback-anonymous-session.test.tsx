import React from 'react'
import { captureMessage } from '@sentry/react-native'
import { I18nextProvider } from 'react-i18next'
import { i18n } from '@/lib/i18n'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as SecureStore from 'expo-secure-store'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockConfigResponse, createMockProfile } from '@orbit/shared/__tests__/factories'
import { googleCodeAuthResponseSchema } from '@orbit/shared/types/auth'
import { DEFAULT_CONFIG } from '@orbit/shared/types/config'
import { AUTH_BACKEND_ERROR_MAP } from '@orbit/shared/utils'
import { API } from '@orbit/shared/api'
import { stackFixture } from '@/test-support/navigation-fixture'
import AuthCallbackScreen from '@/app/auth-callback'
import { LoginContent } from '@/components/auth/login-content'
import { OtpInput } from '@/components/ui/otp-input'
import { CalendarImportContent } from '@/components/calendar-sync/calendar-import-content'
import { useLoginFlow } from '@/app/use-login-flow'
import { setAccountId } from '@/lib/account-scope'
import { useConfig } from '@/hooks/use-config'
import { apiClient } from '@/lib/api-client'
import * as authSession from '@/stores/auth-store'
import { getSessionGeneration, useAuthStore } from '@/stores/auth-store'
import { reconcileSessionOnForeground } from '@/lib/session-resume'
import { clearAllTokens, getToken, getRefreshToken, setToken } from '@/lib/secure-store'
import { createAuthReturnUrlAttempt, getStoredReferralCode, storeAuthReturnUrl } from '@/lib/auth-flow'
import {
  AUTH_CALLBACK_URL, clearPendingGoogleAuthSession, getPendingGoogleAuthVerifier,
  markPendingGoogleAuthSession, setPendingGoogleAuthCallbackUrl,
} from '@/lib/google-auth-callback'
import { resolveMotionPreset, type MotionScenario } from '@orbit/shared/theme'

vi.unmock('react-i18next')

const TestRenderer = require('react-test-renderer')
const mocks = vi.hoisted(() => ({
  rawUrl: null as string | null,
  params: {},
  fetch: vi.fn(), replace: vi.fn(), showError: vi.fn(), openAuthSession: vi.fn(),
  clearCache: vi.fn(async () => {}), resetQueries: vi.fn(async () => {}),
  resetAccount: vi.fn(async () => {}), clearOffline: vi.fn(async () => {}),
  referral: vi.fn(),
  setParams: vi.fn(),
  navigationState: vi.fn(),
  widgetToken: null as string | null,
  saveWidgetToken: vi.fn((token: string) => { mocks.widgetToken = token; return Promise.resolve() }),
  clearWidgetToken: vi.fn(() => { mocks.widgetToken = null; return Promise.resolve() }),
}))

vi.mock('@react-native-async-storage/async-storage', () => {
  const entries = new Map<string, string>()
  return { default: {
    getItem: (key: string) => Promise.resolve(entries.get(key) ?? null),
    setItem: (key: string, value: string) => { entries.set(key, value); return Promise.resolve() },
    removeItem: (key: string) => { entries.delete(key); return Promise.resolve() },
    clear: () => { entries.clear(); return Promise.resolve() },
  } }
})
vi.mock('expo-router', () => ({
  useNavigation: () => ({ getState: mocks.navigationState, dispatch: vi.fn() }),
  router: { replace: mocks.replace },
  useRouter: () => ({ replace: mocks.replace, push: vi.fn(), canGoBack: () => false, setParams: mocks.setParams }),
  useLocalSearchParams: () => mocks.params,
  useFocusEffect: () => {},
}))
vi.mock('expo-linking', () => ({ useLinkingURL: () => mocks.rawUrl }))
vi.mock('expo-web-browser', () => ({
  openAuthSessionAsync: mocks.openAuthSession,
  WebBrowserResultType: { CANCEL: 'cancel', DISMISS: 'dismiss' },
}))
vi.mock('expo-crypto', () => ({
  getRandomBytesAsync: () => Promise.resolve(new Uint8Array(32).fill(1)),
  digestStringAsync: (_algorithm: string, value: string) => Promise.resolve(createHash('sha256').update(value).digest('base64')),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, CryptoEncoding: { BASE64: 'base64' },
}))
vi.mock('@/lib/auth-flow', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/auth-flow')>(), getStoredReferralCode: mocks.referral,
}))
vi.mock('@/lib/app-version', () => ({ buildAppVersionHeaders: () => ({}) }))
vi.mock('@/lib/orbit-widget', () => ({ clearWidgetToken: mocks.clearWidgetToken, saveWidgetToken: mocks.saveWidgetToken }))
vi.mock('@/lib/offline-queue', () => ({ clear: vi.fn(), retainAccount: vi.fn(), claimLegacyAccount: vi.fn(), discardLegacy: vi.fn() }))
vi.mock('@/lib/offline-mutations', () => ({ cancelScheduledFlush: vi.fn(), resumeOfflineReplay: vi.fn() }))
vi.mock('@/lib/offline-state', () => ({ clearOfflineState: mocks.clearOffline }))
vi.mock('@/lib/account-scoped-state', () => ({ startAccountScopedSession: mocks.resetAccount }))
vi.mock('@/lib/query-client', async () => ({
  queryClient: new (await import('@tanstack/react-query')).QueryClient(),
  clearPersistedQueryCache: mocks.clearCache, setQueryCacheScope: vi.fn(async () => {}),
}))
vi.mock('@orbit/shared/query', async (importOriginal) => ({
  ...await importOriginal<typeof import('@orbit/shared/query')>(), resetAccountQueries: mocks.resetQueries,
}))
vi.mock('@/stores/chat-store', () => ({ useChatStore: { getState: () => ({ resetAccountScopedChat: vi.fn(async () => {}) }) } }))
vi.mock('@/stores/review-reminder-store', () => ({ useReviewReminderStore: { getState: () => ({ setAccountScope: vi.fn() }) } }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: mocks.showError }) }))
vi.mock('@/components/auth/turnstile-widget', () => ({ TurnstileWidget: () => null }))
vi.mock('@/components/ui/pill-button', () => ({
  PillButton: ({ children, onClick }: { children?: React.ReactNode; onClick?: () => void }) =>
    React.createElement('PillButton', { onClick }, children),
}))
vi.mock('@/lib/motion', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/motion')>(), toAnimatedEasing: (value: unknown) => value, usePrefersReducedMotion: () => true, useResolvedMotionPreset: (scenario: MotionScenario) => resolveMotionPreset(scenario, true) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { hasProAccess: true }, isLoading: false }) }))

vi.mock('@/hooks/use-bulk-create-habits', () => {

return { useBulkCreateHabits: () => ({ mutateAsync: vi.fn() }) }
})
vi.mock('@/hooks/use-calendar-events', () => ({ useCalendarEvents: () => ({ data: { status: 'not-connected' }, refetch: vi.fn() }) }))
vi.mock('@/hooks/use-calendar-auto-sync', () => ({
  useCalendarAutoSyncState: () => ({ data: { hasGoogleConnection: false }, isLoading: false }),
  useCalendarSyncSuggestions: () => ({ data: [] }),
  useSetCalendarAutoSync: () => ({ mutate: vi.fn() }),
  useRunCalendarSyncNow: () => ({ mutate: vi.fn() }),
  useDismissCalendarSuggestion: () => ({ mutateAsync: vi.fn() }),
}))
vi.mock('@/hooks/use-calendars', () => ({
  useCalendars: () => ({ data: [], isLoading: false }), useSetSelectedCalendars: () => ({ mutate: vi.fn() }),
}))

const profile = createMockProfile()
const success = googleCodeAuthResponseSchema.parse({
  token: 'google-token', refreshToken: 'google-refresh', userId: 'user-1',
  name: profile.name, email: profile.email, wasReactivated: false,
})
const renderers: ReturnType<typeof TestRenderer.create>[] = []
let queryClient: QueryClient

async function mount(children: React.ReactNode) {
  let renderer!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(() => {
    renderer = TestRenderer.create(<I18nextProvider i18n={i18n}><QueryClientProvider client={queryClient}>{children}</QueryClientProvider></I18nextProvider>)
    renderers.push(renderer)
  })
  return renderer
}

type Rendered = ReturnType<typeof TestRenderer.create>
type Node = Rendered['root']

function wordButton(screen: Rendered, word: string) {
  const found = screen.root.findAll((node: Node) => node.props.children === word && typeof node.props.onClick === 'function')
  expect(found, word).not.toHaveLength(0)
  return found[0]!
}
const pressWord = (screen: Rendered, word: string) => TestRenderer.act(() => { wordButton(screen, word).props.onClick() })
const typeInto = (screen: Rendered, kind: 'email' | 'code', value: string) => TestRenderer.act(() => {
  const field = kind === 'email' ? screen.root.findAllByType('TextInput')[0]! : screen.root.findByType(OtpInput)
  field.props[kind === 'email' ? 'onChangeText' : 'onChange'](value)
})

function requestCount(path: string): number {
  return mocks.fetch.mock.calls.filter(([url]) => new URL(url).pathname === path).length
}

function expectNoTeardown() {
  expect(mocks.clearCache).not.toHaveBeenCalled()
  expect(mocks.resetQueries).not.toHaveBeenCalled()
  expect(mocks.resetAccount).not.toHaveBeenCalled()
  expect(mocks.clearOffline).not.toHaveBeenCalled()
}

beforeEach(async () => {
  vi.clearAllMocks()
  mocks.rawUrl = null
  mocks.params = {}
  const navigation = stackFixture({ initialRouteName: 'login' })
  mocks.navigationState.mockImplementation(() => navigation.getRehydratedState({
    routes: [{ name: 'login', params: mocks.params }],
  }, { routeNames: ['login'], routeGetIdList: {} }))
  mocks.widgetToken = null
  vi.stubGlobal('fetch', mocks.fetch)
  vi.stubEnv('EXPO_PUBLIC_GOOGLE_CLIENT_ID', 'test-client')
  vi.stubEnv('EXPO_PUBLIC_TURNSTILE_SITE_KEY', '')
  await clearAllTokens()
  setAccountId(null)
  await AsyncStorage.clear()
  await clearPendingGoogleAuthSession()
  useAuthStore.setState({ sessionPhase: 'signed-out', isAuthenticated: false, isLoading: false, user: null, expiresAt: null })
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  mocks.referral.mockResolvedValue(null)
  mocks.fetch.mockImplementation((url: string, options?: RequestInit) => {
    const path = new URL(url).pathname
    if (path === API.config.get) return Promise.resolve(new Headers(options?.headers).has('Authorization')
      ? new Response(JSON.stringify(createMockConfigResponse()))
      : new Response(null, { status: 401 }))
    if (path === API.auth.sendCode) return Promise.resolve(new Response('{}'))
    if (path === API.auth.verifyCode) {
      const error = Object.entries(AUTH_BACKEND_ERROR_MAP).find(([, key]) => key === 'auth.errors.invalidCode')?.[0]
      return Promise.resolve(new Response(JSON.stringify({ error }), { status: 401 }))
    }
    if (path === API.auth.googleCode) return Promise.resolve(new Response(JSON.stringify(success)))
    if (path === API.profile.get) return Promise.resolve(new Response(JSON.stringify(profile)))
    throw new Error(`Unexpected request: ${path}`)
  })
})

afterEach(async () => {
  await TestRenderer.act(() => { renderers.splice(0).forEach((renderer) => renderer.unmount()) })
  queryClient.clear()
  await clearPendingGoogleAuthSession()
  await clearAllTokens()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

it.each([1, 2])('completes one Google exchange after %i foreground checks while the referral read is pending', async (foregroundEvents) => {
  let releaseReferral!: (code: null) => void
  mocks.referral.mockReturnValue(new Promise<null>((resolve) => { releaseReferral = resolve }))
  const attemptId = createAuthReturnUrlAttempt()
  await markPendingGoogleAuthSession(attemptId, 'verifier', 'state')
  expect(setPendingGoogleAuthCallbackUrl(`${AUTH_CALLBACK_URL}?code=one-use&state=state`, attemptId)).toBe(true)
  const generation = getSessionGeneration()
  await mount(<><AuthCallbackScreen /><AuthCallbackScreen /></>)
  expect(getStoredReferralCode).toHaveBeenCalledTimes(3)
  expect(requestCount(API.auth.googleCode)).toBe(0)

  await TestRenderer.act(async () => {
    for (let index = 0; index < foregroundEvents; index += 1) await reconcileSessionOnForeground()
    releaseReferral(null)
  })

  expect(requestCount(API.auth.googleCode)).toBe(1)
  expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', user: { userId: success.userId } })
  await expect(getToken()).resolves.toBe(success.token)
  expect(mocks.replace).toHaveBeenCalledExactlyOnceWith('/(tabs)')
  expect(getSessionGeneration().epoch).toBe(generation.epoch + 1)
})

it('keeps config defaults without fetching before authentication', async () => {
  let config: ReturnType<typeof useConfig> | undefined
  function ConfigProbe() { config = useConfig(); return null }
  const generation = getSessionGeneration()
  await mount(<ConfigProbe />)
  await vi.waitFor(() => expect(config?.isFetching).toBe(false))

  expect(config?.config).toEqual(DEFAULT_CONFIG)
  expect(requestCount(API.config.get)).toBe(0)
  expect(requestCount(API.auth.refresh)).toBe(0)
  expect(mocks.replace).not.toHaveBeenCalled()
  expect(getSessionGeneration()).toEqual(generation)
  expectNoTeardown()
})

it('defers config fetching during an anonymous Google callback and foreground check', async () => {
  let releaseReferral!: (code: null) => void
  mocks.referral.mockReturnValue(new Promise<null>((resolve) => { releaseReferral = resolve }))
  const attemptId = createAuthReturnUrlAttempt()
  await markPendingGoogleAuthSession(attemptId, 'verifier', 'state')
  setPendingGoogleAuthCallbackUrl(`${AUTH_CALLBACK_URL}?code=one-use&state=state`, attemptId)
  function ConfigProbe() { useConfig(); return null }
  await mount(<><ConfigProbe /><AuthCallbackScreen /></>)
  await vi.waitFor(() => expect(requestCount(API.config.get)).toBe(0))
  await TestRenderer.act(async () => {
    await reconcileSessionOnForeground()
    releaseReferral(null)
  })

  expect(requestCount(API.auth.googleCode)).toBe(1)
  expect(requestCount(API.auth.refresh)).toBe(0)
  expect(useAuthStore.getState().isAuthenticated).toBe(true)
  expect(mocks.replace).toHaveBeenCalledExactlyOnceWith('/(tabs)')
})

it.each([
  ['/', '/(tabs)'],
  ['/?source=login', '/(tabs)?source=login'],
  ['/login', '/(tabs)'],
  ['/auth-callback?code=old', '/(tabs)'],
  ['/(onboarding)', '/(tabs)'],
  ['/(onboarding)/index', '/(tabs)'],
  ['//evil.example', '/(tabs)'],
  ['/calendar?import=1', '/calendar?import=1'],
  ['/profile', '/profile'],
])('leaves the signed-in callback on an available destination for %s', async (returnUrl, destination) => {
  const attemptId = createAuthReturnUrlAttempt()
  await storeAuthReturnUrl(returnUrl, attemptId)
  await markPendingGoogleAuthSession(attemptId, 'verifier', 'state')
  expect(setPendingGoogleAuthCallbackUrl(`${AUTH_CALLBACK_URL}?code=one-use&state=state`, attemptId)).toBe(true)

  await mount(<AuthCallbackScreen />)

  expect(requestCount(API.auth.googleCode)).toBe(1)
  expect(useAuthStore.getState().isAuthenticated).toBe(true)
  await expect(getToken()).resolves.toBe(success.token)
  expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(destination)
  expect(mocks.replace).not.toHaveBeenCalledWith('/')
  await expect(AsyncStorage.getItem('auth_return_url')).resolves.toBeNull()
})

it('reports a wrong email code as invalid without recovery or navigation', async () => {
  let flow!: ReturnType<typeof useLoginFlow>
  function LoginProbe() { flow = useLoginFlow(); return null }
  const generation = getSessionGeneration()
  await mount(<LoginProbe />)
  await TestRenderer.act(() => { flow.setEmail('person@example.com') })
  await TestRenderer.act(() => { flow.onCodeChange('123456') })

  expect(requestCount(API.auth.verifyCode)).toBe(1)
  expect(flow.errorKey).toBe('auth.errors.invalidCode')
  expect(flow.codeDigits).toEqual(['1', '2', '3', '4', '5', '6'])
  expect(flow.codeFailure).toBe('wrong')
  expect(requestCount(API.auth.refresh)).toBe(0)
  expect(mocks.replace).not.toHaveBeenCalled()
  expect(getSessionGeneration()).toEqual(generation)
  expectNoTeardown()
})

it('connects Calendar through force consent with a foreground check before the exchange', async () => {
  const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600, sub: success.userId })).toString('base64url')
  await setToken(`header.${payload}.signature`)
  useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true, user: { userId: success.userId, name: success.name, email: success.email } })
  let releaseReferral!: (code: null) => void
  mocks.referral.mockReturnValue(new Promise<null>((resolve) => { releaseReferral = resolve }))
  mocks.openAuthSession.mockImplementation((url: string, redirect: string) => {
    const authorize = new URL(url)
    expect(authorize.searchParams.get('prompt')).toBe('consent')
    expect(authorize.searchParams.get('scope')).toContain('https://www.googleapis.com/auth/calendar.readonly')
    return Promise.resolve({ type: 'success', url: `${redirect}?code=calendar-code&state=${authorize.searchParams.get('state')}` })
  })
  const screen = await mount(<CalendarImportContent reviewMode={false} initialEventId={null} onClose={() => {}} onGoToHabits={() => {}} />)
  const connect = screen.root.findAll((node: { props: Record<string, unknown> }) => node.props.children === i18n.t('calendar.notConnectedTitle') && typeof node.props.onClick === 'function')[0]
  expect(connect).toBeDefined()
  await TestRenderer.act(() => { connect.props.onClick() })
  expect(mocks.openAuthSession).toHaveBeenCalledOnce()
  await mount(<><AuthCallbackScreen /><AuthCallbackScreen /></>)
  expect(getStoredReferralCode).toHaveBeenCalledTimes(3)
  await TestRenderer.act(async () => {
    await reconcileSessionOnForeground()
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    releaseReferral(null)
  })

  expect(requestCount(API.auth.googleCode)).toBe(1)
  expect(useAuthStore.getState().isAuthenticated).toBe(true)
  expect(mocks.replace).toHaveBeenCalledExactlyOnceWith('/calendar?import=1')
  await expect(getToken()).resolves.toBe(success.token)
})

it('preserves the pending verifier when an anonymous request rejects with 401', async () => {
  const generation = getSessionGeneration()
  await markPendingGoogleAuthSession(createAuthReturnUrlAttempt(), 'verifier', 'state')
  await expect(apiClient(API.config.get)).rejects.toMatchObject({ status: 401 })
  expect(getPendingGoogleAuthVerifier('state')).toBe('verifier')
  expect(getSessionGeneration()).toEqual(generation)
  expectNoTeardown()
})

it.each(['sign-in', 'Calendar'])('retries %s on a mounted callback with one POST per attempt', async (purpose) => {
  const generation = getSessionGeneration()
  let exchanges = 0
  mocks.fetch.mockImplementation((url: string) => {
    const path = new URL(url).pathname
    if (path === API.auth.googleCode) {
      exchanges += 1
      return Promise.resolve(exchanges === 1
        ? new Response(JSON.stringify({ error: 'Exchange failed' }), { status: 500 })
        : new Response(JSON.stringify(success)))
    }
    if (path === API.profile.get) return Promise.resolve(new Response(JSON.stringify(profile)))
    throw new Error(`Unexpected request: ${path}`)
  })
  mocks.openAuthSession.mockImplementation((url: string, redirect: string) => {
    const authorize = new URL(url)
    if (purpose === 'Calendar') {
      expect(authorize.searchParams.get('prompt')).toBe('consent')
      expect(authorize.searchParams.get('scope')).toContain('https://www.googleapis.com/auth/calendar.readonly')
    }
    const callbackUrl = `${redirect}?code=attempt-${mocks.openAuthSession.mock.calls.length}&state=${authorize.searchParams.get('state')}`
    expect(setPendingGoogleAuthCallbackUrl(callbackUrl)).toBe(true)
    return Promise.resolve({ type: 'success', url: callbackUrl })
  })
  let flow!: ReturnType<typeof useLoginFlow>
  function LoginProbe() { flow = useLoginFlow(); return null }
  const source = await mount(purpose === 'Calendar' ? <CalendarImportContent reviewMode={false} initialEventId={null} onClose={() => {}} onGoToHabits={() => {}} /> : <LoginProbe />)
  const connect = () => {
    if (purpose === 'sign-in') return flow.signInWithGoogle()
    const button = source.root.findAll((node: { props: Record<string, unknown> }) =>
      node.props.children === i18n.t('calendar.notConnectedTitle') && typeof node.props.onClick === 'function',
    )[0]
    return button.props.onClick()
  }
  await TestRenderer.act(connect)
  await mount(<><AuthCallbackScreen /><AuthCallbackScreen /></>)
  expect(requestCount(API.auth.googleCode)).toBe(1)
  expect(useAuthStore.getState().isAuthenticated).toBe(false)
  expect(mocks.replace).not.toHaveBeenCalled()

  await TestRenderer.act(connect)

  expect(requestCount(API.auth.googleCode)).toBe(2)
  const exchangeRequests = mocks.fetch.mock.calls.filter(([url]) => new URL(url).pathname === API.auth.googleCode)
  expect(exchangeRequests.map(([, options]) => options.method)).toEqual(['POST', 'POST'])
  expect(exchangeRequests.map(([, options]) => JSON.parse(options.body).code)).toEqual(['attempt-1', 'attempt-2'])
  expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', user: { userId: success.userId } })
  expect(getSessionGeneration().epoch).toBe(generation.epoch + 1)
  expect(mocks.replace).toHaveBeenLastCalledWith(purpose === 'Calendar' ? '/calendar?import=1' : '/(tabs)')
  await expect(getToken()).resolves.toBe(success.token)
})

it('rejects three parallel anonymous 401s without refreshing or tearing down the session', async () => {
  const refresh = vi.spyOn(authSession, 'refreshSession')
  const generation = getSessionGeneration()
  const outcomes = await Promise.allSettled(Array.from({ length: 3 }, () => apiClient(API.config.get)))

  expect(outcomes).toEqual(Array.from({ length: 3 }, () => ({
    status: 'rejected', reason: expect.objectContaining({ status: 401 }),
  })))
  expect(refresh).not.toHaveBeenCalled()
  expect(requestCount(API.auth.refresh)).toBe(0)
  expect(mocks.replace).not.toHaveBeenCalled()
  expect(getSessionGeneration()).toEqual(generation)
  expectNoTeardown()
})


it.each([false, true])('finishes a dismissed Google attempt through the App Link screen after requesting email: %s', async (requestEmail) => {
  mocks.openAuthSession.mockResolvedValue({ type: 'dismiss' })
  let flow!: ReturnType<typeof useLoginFlow>
  function LoginProbe() { flow = useLoginFlow(); return null }
  await mount(<LoginProbe />)
  await TestRenderer.act(async () => { await flow.signInWithGoogle() })
  expect(flow.errorKey).toBe('auth.errors.googleError')
  if (requestEmail) {
    await TestRenderer.act(() => { flow.setEmail('person@example.com') })
    await TestRenderer.act(async () => { await flow.sendCode() })
    expect(requestCount(API.auth.sendCode)).toBe(1)
  }
  const authorizeUrl = new URL(mocks.openAuthSession.mock.calls[0]![0] as string)
  mocks.rawUrl = `${AUTH_CALLBACK_URL}?code=late-code&state=${authorizeUrl.searchParams.get('state')}`
  await mount(<AuthCallbackScreen />)
  await vi.waitFor(() => expect(useAuthStore.getState().isAuthenticated).toBe(true))
  expect(mocks.replace).toHaveBeenCalledExactlyOnceWith('/(tabs)')
  expect(requestCount(API.auth.googleCode)).toBe(1)
  expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', user: { userId: success.userId } })
  await expect(getToken()).resolves.toBe(success.token)
  expect(flow.errorKey).toBeNull()
  expect(flow.isGoogleLoading).toBe(false)
})

async function openGoogleThenMistypeEmailCode(browserResult: 'dismiss' | 'cancel') {
  mocks.openAuthSession.mockResolvedValue({ type: browserResult })
  const loginScreen = await mount(<LoginContent />)
  await pressWord(loginScreen, i18n.t('auth.signInWithGoogle'))
  const authorizeUrl = new URL(mocks.openAuthSession.mock.calls[0]![0] as string)
  const googleState = authorizeUrl.searchParams.get('state')
  await typeInto(loginScreen, 'email', 'person@example.com')
  await pressWord(loginScreen, i18n.t('auth.sendCode'))
  expect(requestCount(API.auth.sendCode)).toBe(1)
  await typeInto(loginScreen, 'code', '123456')
  expect(requestCount(API.auth.verifyCode)).toBe(1)
  expect(loginScreen.root.findByType(OtpInput).props.error, 'the wrong code is named on the code field').toBeTruthy()

  mocks.rawUrl = `${AUTH_CALLBACK_URL}?code=late-code&state=${googleState}`
  return googleState!
}

it('signs in on the Google page that stayed open while the person typed a wrong email code', async () => {
  await openGoogleThenMistypeEmailCode('dismiss')
  mocks.fetch.mockImplementation((url: string) => {
    const path = new URL(url).pathname
    if (path === API.auth.googleCode) return Promise.resolve(Response.json(success))
    if (path === API.profile.get) return Promise.resolve(Response.json(profile))
    throw new Error(`Unexpected request: ${path}`)
  })
  await mount(<AuthCallbackScreen />)
  await vi.waitFor(() => { expect(useAuthStore.getState().isAuthenticated).toBe(true) })
  expect(requestCount(API.auth.googleCode)).toBe(1)
  expect(mocks.replace).toHaveBeenCalledExactlyOnceWith('/(tabs)')
})

it('refuses the callback of a Google page that the browser cancelled', async () => {
  const googleState = await openGoogleThenMistypeEmailCode('cancel')
  vi.useFakeTimers()
  const callbackScreen = await mount(<AuthCallbackScreen />)
  await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(60_000) })

  expect(callbackScreen.root.findByType(LoginContent).props.callback.state).toBe('failed')
  expect(callbackScreen.root.findAll((node: Node) => node.props.accessibilityState?.busy === true), 'no button waits after the failed callback').toHaveLength(0)
  expect(getPendingGoogleAuthVerifier(googleState)).toBeNull()
  expect(requestCount(API.auth.googleCode)).toBe(0)
  expect(useAuthStore.getState().isAuthenticated).toBe(false)
  expect(mocks.replace).not.toHaveBeenCalled()
})


it('retains email return navigation when the successful session removes its login screen', async () => {
  const ordinaryLogin = useAuthStore.getState().login
  let signalSessionWritten!: () => void
  const sessionWritten = new Promise<void>((resolve) => { signalSessionWritten = resolve })
  let releaseLogin!: () => void
  const completionReleased = new Promise<void>((resolve) => { releaseLogin = resolve })
  useAuthStore.setState({ login: async (...arguments_: Parameters<typeof ordinaryLogin>) => {
    const result = await ordinaryLogin(...arguments_)
    signalSessionWritten()
    await completionReleased
    return result
  } })
  mocks.params = { returnUrl: '/profile' }
  mocks.fetch.mockImplementation((url: string) => {
    const path = new URL(url).pathname
    if (path === API.auth.sendCode) return Promise.resolve(new Response('{}'))
    if (path === API.auth.verifyCode) return Promise.resolve(Response.json(success))
    if (path === API.profile.get) return Promise.resolve(Response.json(profile))
    throw new Error('Unexpected request in email completion')
  })
  function ProtectedEmailLogin() {
    const authenticated = useAuthStore((state) => state.isAuthenticated)
    return authenticated ? null : <LoginContent />
  }
  try {
    const screen = await mount(<ProtectedEmailLogin />)
    await typeInto(screen, 'email', profile.email)
    await pressWord(screen, i18n.t('auth.sendCode'))
    await TestRenderer.act(async () => {
      screen.root.findByType(OtpInput).props.onChange('123456')
      await sessionWritten
    })
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(screen.root.findAllByType(LoginContent).length).toBe(0)
    await TestRenderer.act(() => { releaseLogin(); return Promise.resolve() })
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith('/profile')
  } finally {
    releaseLogin()
    useAuthStore.setState({ login: ordinaryLogin })
  }
})

function holdAccessTokenPersistence() {
  let enter!: () => void
  let release!: () => void
  let resolve!: () => void
  const entered = new Promise<void>((signal) => { enter = signal })
  const released = new Promise<void>((signal) => { release = signal })
  const resolved = new Promise<void>((signal) => { resolve = signal })
  const write = SecureStore.setItemAsync
  vi.spyOn(SecureStore, 'setItemAsync').mockImplementationOnce(async (...arguments_) => {
    enter()
    await released
    await write(...arguments_)
    resolve()
  })
  return { entered, release, resolved }
}

it.each(['unmount', 'warm replacement'])('cancels the actual email session during persistence on %s', async (change) => {
  const generation = getSessionGeneration()
  const successor = { ...success, token: 'next-access', refreshToken: 'next-refresh', userId: 'next-user', email: 'next@example.com' }
  const published: string[] = []
  const unsubscribe = useAuthStore.subscribe((state) => { if (state.user) published.push(state.user.userId) })
  mocks.params = { email: success.email, code: '123456', returnUrl: '/profile' }
  mocks.fetch.mockImplementation((url: string, options?: RequestInit) => {
    const path = new URL(url).pathname
    if (path === API.auth.verifyCode) {
      if (typeof options?.body !== 'string') throw new Error('Expected serialized email verification')
      return Promise.resolve(Response.json(JSON.parse(options.body).email === successor.email ? successor : success))
    }
    if (path === API.profile.get) return Promise.resolve(Response.json(profile))
    throw new Error('Unexpected request in credential cancellation')
  })
  const port = holdAccessTokenPersistence()
  const screen = await mount(<LoginContent />)
  try {
    await port.entered
    expect(requestCount(API.auth.verifyCode)).toBe(1)
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    await TestRenderer.act(() => {
      if (change === 'unmount') screen.unmount()
      else {
        mocks.params = { email: successor.email, code: '654321', returnUrl: '/profile' }
        screen.update(<I18nextProvider i18n={i18n}><QueryClientProvider client={queryClient}><LoginContent /></QueryClientProvider></I18nextProvider>)
      }
    })
  } finally { port.release() }
  await TestRenderer.act(async () => { await port.resolved })
  unsubscribe()
  expect.soft(published.includes(success.userId)).toBe(false)
  if (change === 'unmount') {
    expect.soft(useAuthStore.getState().user === null && !useAuthStore.getState().isAuthenticated).toBe(true)
    expect.soft((await getToken()) === null && (await getRefreshToken()) === null && mocks.widgetToken === null).toBe(true)
    expect.soft(getSessionGeneration()).toEqual(generation)
    expect.soft(mocks.replace).not.toHaveBeenCalled()
    expect(requestCount(API.profile.get)).toBe(0)
  } else {
    expect.soft(requestCount(API.auth.verifyCode)).toBe(2)
    expect.soft(useAuthStore.getState().user?.userId === successor.userId && useAuthStore.getState().isAuthenticated).toBe(true)
    expect.soft((await getToken()) === successor.token && (await getRefreshToken()) === successor.refreshToken && mocks.widgetToken === successor.token).toBe(true)
    expect.soft(getSessionGeneration()).toEqual({ epoch: generation.epoch + 1, credentialVersion: generation.credentialVersion + 1 })
    expect.soft(mocks.replace).toHaveBeenCalledExactlyOnceWith('/profile')
    expect(requestCount(API.profile.get)).toBe(1)
  }
})


it.each(['network', 'gateway'])('reports one failed Google exchange when the API is unavailable: %s', async (failure) => {
  mocks.fetch.mockImplementation((url: string) => {
    if (new URL(url).pathname !== API.auth.googleCode) throw new Error('Unexpected request')
    if (failure === 'network') return Promise.reject(new TypeError('Network request failed'))
    return Promise.resolve(new Response(null, { status: 503 }))
  })
  const attemptId = createAuthReturnUrlAttempt()
  await markPendingGoogleAuthSession(attemptId, 'verifier', 'state')
  setPendingGoogleAuthCallbackUrl(`${AUTH_CALLBACK_URL}?code=one-use&state=state`, attemptId)
  await mount(<><AuthCallbackScreen /><AuthCallbackScreen /></>)
  await vi.waitFor(() => expect(captureMessage).toHaveBeenCalledOnce())
  expect(captureMessage).toHaveBeenCalledExactlyOnceWith('auth_callback_failed', {
    level: 'error', tags: { provider: 'google', reason: 'exchange_failed' }, fingerprint: ['auth_callback_failed', 'google', 'exchange_failed'],
  })
  expect(requestCount(API.auth.googleCode)).toBe(1)
  expect(useAuthStore.getState().isAuthenticated).toBe(false)
  await expect(getToken()).resolves.toBeNull()
})
