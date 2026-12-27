import type { SQLInputValue } from 'node:sqlite'
import React from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as SecureStore from 'expo-secure-store'
import { afterEach, beforeEach, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { entries as savedQueryCaches } from '@/test-mocks/expo-sqlite-kv-store'
import { setAccountId } from '@/lib/account-scope'
import { startAccountScopedSession } from '@/lib/account-scoped-state'
import { createAuthReturnUrlAttempt } from '@/lib/auth-flow'
import { configCache } from '@/lib/config-cache'
import { clearGoogleErrorLogin, clearPendingGoogleAuthSession } from '@/lib/google-auth-callback'
import { cancelScheduledFlush, clearCompactedCreatesForUndo } from '@/lib/offline-mutations'
import * as offlineQueue from '@/lib/offline-queue'
import { clearOfflineState } from '@/lib/offline-state'
import { __setOrbitWidgetModuleForTests } from '@/lib/orbit-widget'
import { resetPendingNotificationDeletesForTests } from '@orbit/shared/utils/pending-notification-deletes'
import { applyPostHogGate, resetPostHogUser } from '@/lib/posthog'
import { queryClient, setQueryCacheScope } from '@/lib/query-client'
import { clearStepUpState } from '@/lib/step-up-storage'
import { setRuntimeTheme } from '@/lib/theme'
import { useAuthStore } from '@/stores/auth-store'
import { useChatStore } from '@/stores/chat-store'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { useReviewReminderStore } from '@/stores/review-reminder-store'
import { useThrottleStore } from '@/stores/throttle-store'

export const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')

const harness = await vi.hoisted(async () => {
  process.env.EXPO_PUBLIC_POSTHOG_KEY = 'phc_test'
  const { DatabaseSync } = await import('node:sqlite')
  const noopAsync = () => Promise.resolve()
  const params: Record<string, string | string[] | undefined> = { operation: 'delete' }
  return {
    database: new DatabaseSync(':memory:'),
    secureStoreEntries: new Map<string, string>(),
    asyncStorageEntries: new Map<string, string>(),
    widgetState: { token: null as string | null },
    posthogSdk: { identify: vi.fn(), reset: vi.fn(), capture: vi.fn(noopAsync), screen: vi.fn(noopAsync), optIn: vi.fn(noopAsync), optOut: vi.fn(noopAsync) },
    streamFetch: vi.fn(), fetchMock: vi.fn(), replaceMock: vi.fn(),
    navigation: { destinations: [] as string[], params },
  }
})

export const { secureStoreEntries, asyncStorageEntries, widgetState, posthogSdk, streamFetch, fetchMock, replaceMock, navigation } = harness
export const queryCacheEntries = savedQueryCaches

vi.mock('posthog-react-native', () => ({
  PostHog: class {
    identify = harness.posthogSdk.identify; reset = harness.posthogSdk.reset; capture = harness.posthogSdk.capture
    screen = harness.posthogSdk.screen; optIn = harness.posthogSdk.optIn; optOut = harness.posthogSdk.optOut
  },
  PostHogProvider: ({ children }: { children: React.ReactNode }) => children,
}))
vi.mock('expo-secure-store', () => ({ getItemAsync: vi.fn(), setItemAsync: vi.fn(), deleteItemAsync: vi.fn(), getItem: vi.fn(), setItem: vi.fn() }))
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn(), clear: vi.fn() } }))
vi.mock('expo-sqlite', () => ({
  openDatabaseSync: () => ({
    execSync: (sql: string) => harness.database.exec(sql),
    runSync: (sql: string, params: SQLInputValue[] = []) => { harness.database.prepare(sql).run(...params); return { lastInsertRowId: 0, changes: 0 } },
    getAllSync: (sql: string, params: SQLInputValue[] = []) => harness.database.prepare(sql).all(...params),
    getFirstSync: (sql: string, params: SQLInputValue[] = []) => harness.database.prepare(sql).get(...params) ?? null,
    withTransactionSync: (task: () => void) => {
      harness.database.exec('BEGIN')
      try { task(); harness.database.exec('COMMIT') } catch (error) { harness.database.exec('ROLLBACK'); throw error }
    },
  }),
}))
vi.mock('expo-device', () => ({ isDevice: false }))
vi.mock('expo-crypto', () => ({ getRandomBytesAsync: () => Promise.resolve(new Uint8Array(32).fill(1)), randomUUID: () => globalThis.crypto.randomUUID() }))
vi.mock('expo/fetch', () => ({ fetch: harness.streamFetch }))
vi.mock('@/lib/theme-provider', async () => await import('../../lib/theme-provider'))
vi.mock('@/lib/use-app-theme', async () => await import('../../lib/use-app-theme'))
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
        if (screen.type === Protected) { if (screen.props.guard) collect(screen.props.children) }
        else if (screen.props.name) routeNames.push(screen.props.name)
      })
    }
    collect(children)
    const initial = stackState.current ?? stackRouter.getInitialState({ routeNames, routeGetIdList: {} })
    stackState.current = stackRouter.getStateForRouteNamesChange(initial, { routeNames, routeGetIdList: {} })
    const activeRoute = stackState.current.routes[stackState.current.index]
    if (activeRoute) harness.navigation.destinations.push(activeRoute.name)
    return null
  }
  Stack.Protected = Protected; Stack.Screen = Screen
  const router = { replace: harness.replaceMock }
  return { Stack, router, useRouter: () => router, useLocalSearchParams: () => harness.navigation.params }
})

export function installAuthSessionHarness(): void {
  vi.setSystemTime(PINNED_TEST_TIME)
  beforeEach(async () => {
    vi.setSystemTime(PINNED_TEST_TIME); secureStoreEntries.clear(); asyncStorageEntries.clear(); queryCacheEntries.clear(); widgetState.token = null
    vi.mocked(SecureStore.getItemAsync).mockReset().mockImplementation((key) => Promise.resolve(secureStoreEntries.get(key) ?? null))
    vi.mocked(SecureStore.setItemAsync).mockReset().mockImplementation((key, value) => { secureStoreEntries.set(key, value); return Promise.resolve() })
    vi.mocked(SecureStore.deleteItemAsync).mockReset().mockImplementation((key) => { secureStoreEntries.delete(key); return Promise.resolve() })
    vi.mocked(SecureStore.getItem).mockReset().mockImplementation((key) => secureStoreEntries.get(key) ?? null)
    vi.mocked(SecureStore.setItem).mockReset().mockImplementation((key, value) => { secureStoreEntries.set(key, value) })
    vi.mocked(AsyncStorage.getItem).mockReset().mockImplementation((key) => Promise.resolve(asyncStorageEntries.get(key) ?? null))
    vi.mocked(AsyncStorage.setItem).mockReset().mockImplementation((key, value) => { asyncStorageEntries.set(key, value); return Promise.resolve() })
    vi.mocked(AsyncStorage.removeItem).mockReset().mockImplementation((key) => { asyncStorageEntries.delete(key); return Promise.resolve() })
    vi.mocked(AsyncStorage.clear).mockReset().mockImplementation(() => { asyncStorageEntries.clear(); return Promise.resolve() })
    __setOrbitWidgetModuleForTests({
      saveToken: (token) => { widgetState.token = token; return Promise.resolve() },
      clearToken: () => { widgetState.token = null; return Promise.resolve() },
      syncTheme: () => Promise.resolve(), syncWidgetData: () => Promise.resolve(),
    })
    replaceMock.mockReset(); streamFetch.mockReset(); navigation.destinations = []; navigation.params = { operation: 'delete' }
    fetchMock.mockReset().mockImplementation((input: string | URL | Request) => {
      const url = typeof input === 'string' || input instanceof URL ? String(input) : input.url
      if (!url.endsWith(API.profile.get)) return Promise.resolve(new Response(null, { status: 204 }))
      const current = useAuthStore.getState().user
      return Promise.resolve(Response.json(createMockProfile(current ? { name: current.name, email: current.email } : {})))
    })
    vi.stubGlobal('fetch', fetchMock)
    resetPendingNotificationDeletesForTests(); clearStepUpState(); configCache.setAccount(null); createAuthReturnUrlAttempt()
    await clearPendingGoogleAuthSession(); clearGoogleErrorLogin(); cancelScheduledFlush(); clearCompactedCreatesForUndo()
    offlineQueue.clear(); await clearOfflineState(); queryClient.clear(); await setQueryCacheScope(null)
    await useChatStore.getState().resetAccountScopedChat(); useReviewReminderStore.getState().setAccountScope(null)
    setAccountId(null); await startAccountScopedSession(null); useThrottleStore.getState().clear()
    setRuntimeTheme({ scheme: 'orange', themeMode: 'dark' }); resetPostHogUser(); await applyPostHogGate(true)
    posthogSdk.identify.mockClear(); posthogSdk.reset.mockClear(); posthogSdk.capture.mockClear()
    useAuthStore.setState({ sessionPhase: 'signed-out', isAuthenticated: false, user: null, isLoading: true, expiresAt: null })
    useOnboardingDraftStore.setState({ ...useOnboardingDraftStore.getInitialState(), onboardingLocallyDone: false, _hasHydrated: true })
  })
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })
}

function createGate() {
  let enter!: () => void; let release!: () => void
  const entered = new Promise<void>((r) => { enter = r }); const released = new Promise<void>((r) => { release = r })
  return { entered, release: () => release(), wait: async () => { enter(); await released } }
}

export function holdSecureStoreWrite(targetKey = 'auth_token') {
  const gate = createGate(); let held = false
  vi.mocked(SecureStore.setItemAsync).mockImplementation(async (key, value) => {
    if (key === targetKey && !held) { held = true; await gate.wait() }
    secureStoreEntries.set(key, value)
  })
  return { entered: gate.entered, release: gate.release }
}

export function holdAsyncStorageRemove(targetKey = '@orbit/query-cache') {
  const gate = createGate(); let held = false
  vi.mocked(AsyncStorage.removeItem).mockImplementation(async (key) => {
    if (key === targetKey && !held) { held = true; await gate.wait() }
    asyncStorageEntries.delete(key)
  })
  return { entered: gate.entered, release: gate.release }
}
