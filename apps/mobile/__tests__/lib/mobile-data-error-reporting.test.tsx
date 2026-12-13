import { createHash } from 'node:crypto'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { AppState, type AppStateStatus, Platform, View } from 'react-native'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import { finalizeHabitMutation } from '@/lib/habit-mutation-helpers'
import { clearPendingGoogleAuthSession } from '@/lib/google-auth-callback'
import { startMobileGoogleAuth } from '@/lib/google-auth'
import { __setOrbitWidgetModuleForTests } from '@/lib/orbit-widget'
import { Providers } from '@/lib/providers'
import { queryClient } from '@/lib/query-client'

const mocks = vi.hoisted(() => ({
  captureException: vi.fn(),
  saveItem: vi.fn(),
  deleteItem: vi.fn(),
  readItem: vi.fn(),
  openAuthSession: vi.fn(),
  randomBytes: vi.fn(),
  digestString: vi.fn(),
  initialize: vi.fn(),
  reconcileSessionOnForeground: vi.fn(),
}))

vi.mock('@sentry/react-native', () => ({ captureException: mocks.captureException }))
vi.mock('expo-secure-store', () => ({
  setItemAsync: mocks.saveItem,
  deleteItemAsync: mocks.deleteItem,
  getItemAsync: mocks.readItem,
}))
vi.mock('expo-web-browser', () => ({
  openAuthSessionAsync: mocks.openAuthSession,
  WebBrowserResultType: { DISMISS: 'dismiss', CANCEL: 'cancel' },
}))
vi.mock('expo-crypto', () => ({
  getRandomBytesAsync: mocks.randomBytes,
  digestStringAsync: mocks.digestString,
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  CryptoEncoding: { BASE64: 'base64' },
}))
vi.mock('expo-router', () => ({ useGlobalSearchParams: () => ({}) }))
vi.mock('expo-font', () => ({ useFonts: () => [true, null] }))
vi.mock('expo-splash-screen', () => ({ preventAutoHideAsync: vi.fn(), hideAsync: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@expo-google-fonts/geist', () => ({ Geist_400Regular: '', Geist_500Medium: '', Geist_600SemiBold: '' }))
vi.mock('@expo-google-fonts/geist-mono', () => ({ GeistMono_400Regular: '', GeistMono_500Medium: '' }))
vi.mock('@expo-google-fonts/space-grotesk', () => ({ SpaceGrotesk_500Medium: '', SpaceGrotesk_600SemiBold: '' }))
vi.mock('@/lib/query-client', () => ({
  queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  restoreQueryCache: vi.fn().mockResolvedValue(undefined),
  persistQueryCache: vi.fn().mockResolvedValue(undefined),
  clearPersistedQueryCache: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/stores/auth-store', () => {
  const state = {
    isAuthenticated: true,
    user: { userId: 'user-1' },
    initialize: () => mocks.initialize(),
  }
  const useAuthStore = (select: (snapshot: typeof state) => unknown) => select(state)
  useAuthStore.getState = () => state
  return {
    useAuthStore,
    getSessionGeneration: () => ({ epoch: 1, credentialVersion: 0 }),
    isAuthTransitionInFlight: () => false,
    refreshSession: vi.fn().mockResolvedValue({ status: 'unauthorized' }),
    clearSessionAndResetAuth: vi.fn().mockResolvedValue(false),
  }
})
vi.mock('@/stores/onboarding-draft-store', () => ({ useOnboardingDraftHydrated: () => true }))
vi.mock('@/lib/i18n', () => ({ i18n: { language: 'en' } }))
vi.mock('@/lib/account-event-connection', () => ({ AccountEventConnection: () => null }))
vi.mock('@/lib/session-resume', () => ({
  reconcileSessionOnForeground: () => mocks.reconcileSessionOnForeground(),
}))
vi.mock('@/lib/retired-persistent-reminder', () => ({ retirePersistentReminder: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/posthog', () => ({ posthog: null }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({}) }))
vi.mock('@/hooks/store-billing-provider', () => ({
  StoreBillingProvider: ({ children }: { children: React.ReactNode }) => children,
}))

const TestRenderer = require('react-test-renderer')

describe('mobile data layer error reporting', () => {
  const widgetSync = vi.fn()

  beforeEach(async () => {
    Platform.OS = 'android'
    mocks.captureException.mockReset()
    mocks.saveItem.mockReset().mockResolvedValue(undefined)
    mocks.deleteItem.mockReset().mockResolvedValue(undefined)
    mocks.readItem.mockReset().mockResolvedValue('widget-jwt')
    await clearPendingGoogleAuthSession()
    mocks.openAuthSession.mockReset()
    mocks.randomBytes.mockReset().mockResolvedValue(new Uint8Array(32).fill(1))
    mocks.digestString.mockReset().mockImplementation((_algorithm: string, input: string) =>
      Promise.resolve(createHash('sha256').update(input).digest('base64')))
    mocks.initialize.mockReset().mockResolvedValue(undefined)
    mocks.reconcileSessionOnForeground.mockReset().mockResolvedValue(undefined)
    widgetSync.mockReset().mockResolvedValue(undefined)
    __setOrbitWidgetModuleForTests({
      saveToken: vi.fn(),
      clearToken: vi.fn(),
      syncTheme: vi.fn(),
      syncWidgetData: widgetSync,
    })
    queryClient.clear()
    queryClient.setQueryData(
      profileKeys.detail(),
      createMockProfile({ themePreference: 'dark' }),
      { updatedAt: Date.now() },
    )
    vi.stubEnv('EXPO_PUBLIC_GOOGLE_CLIENT_ID', 'web-client-id')
  })

  afterEach(() => {
    queryClient.clear()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('reports a failed OAuth session cleanup while rethrowing the original auth error', async () => {
    const authFailure = new Error('browser failed to open')
    const cleanupFailure = new Error('keystore unavailable')
    mocks.openAuthSession.mockRejectedValueOnce(authFailure)
    mocks.deleteItem.mockRejectedValueOnce(cleanupFailure)

    await expect(startMobileGoogleAuth({})).rejects.toBe(authFailure)
    expect(mocks.captureException).toHaveBeenCalledExactlyOnceWith(cleanupFailure)
  })

  it('reports actionable widget sync failures after habit mutations and ignores offline or 401 failures', async () => {
    const bridgeFailure = new Error('native widget write failed')
    widgetSync.mockRejectedValueOnce(bridgeFailure)
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [] }), { status: 200 }))
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }))
    vi.stubGlobal('fetch', fetchMock)

    finalizeHabitMutation(queryClient, { ok: true }, null)
    await vi.waitFor(() => expect(mocks.captureException).toHaveBeenCalledExactlyOnceWith(bridgeFailure))

    mocks.captureException.mockClear()
    finalizeHabitMutation(queryClient, { ok: true }, null)
    finalizeHabitMutation(queryClient, { ok: true }, null)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    expect(mocks.captureException).not.toHaveBeenCalled()
  })

  it('reports startup auth, foreground resume and widget sync failures in Providers', async () => {
    let appStateListener: ((state: AppStateStatus) => void) | undefined
    vi.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
      appStateListener = listener
      return { remove: () => {} }
    })
    const bootFailure = new Error('startup teardown failed')
    const resumeFailure = new Error('foreground check failed')
    const widgetBridgeFailure = new Error('widget cache unavailable')
    mocks.initialize.mockRejectedValueOnce(bootFailure)
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify(createMockProfile({ themePreference: 'dark' })), { status: 200 })),
    ))

    TestRenderer.act(() => {
      TestRenderer.create(<Providers><View testID="child" /></Providers>)
    })
    await vi.waitFor(() => expect(mocks.captureException).toHaveBeenCalledExactlyOnceWith(bootFailure))

    mocks.captureException.mockClear()
    mocks.reconcileSessionOnForeground.mockRejectedValueOnce(resumeFailure)
    appStateListener?.('active')
    await vi.waitFor(() => expect(mocks.captureException).toHaveBeenCalledExactlyOnceWith(resumeFailure))

    mocks.captureException.mockClear()
    widgetSync.mockRejectedValueOnce(widgetBridgeFailure)
    appStateListener?.('active')
    await vi.waitFor(() => expect(mocks.captureException).toHaveBeenCalledExactlyOnceWith(widgetBridgeFailure))
  })
})
