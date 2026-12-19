import React from 'react'
import * as Sentry from '@sentry/react-native'
import * as notificationsModule from 'expo-notifications'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import {
  __setNotificationsModuleForTests,
  PushNotificationsProvider,
  usePushNotifications,
} from '@/hooks/use-push-notifications'
import { __setOrbitWidgetModuleForTests } from '@/lib/orbit-widget'
import { clearAllTokens, setToken } from '@/lib/secure-store'
import { useAuthStore } from '@/stores/auth-store'

const TestRenderer = require('react-test-renderer')
const mocks = vi.hoisted(() => ({
  setItem: vi.fn<(key: string, value: string) => Promise<void>>(),
}))

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: () => Promise.resolve(null),
    setItem: mocks.setItem,
    removeItem: () => Promise.resolve(),
  },
}))

vi.mock('expo-crypto', () => ({ getRandomBytesAsync: () => Promise.resolve(new Uint8Array(32).fill(255)) }))

vi.mock('expo', async (importOriginal) => ({
  ...await importOriginal<typeof import('expo')>(),
  isRunningInExpoGo: () => false,
}))

vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-native')>()
  return {
    ...actual,
    Platform: { ...actual.Platform, OS: 'ios' },
    AppState: { addEventListener: () => ({ remove: () => {} }) },
  }
})

vi.mock('expo-device', () => ({ __esModule: true, default: { isDevice: true }, isDevice: true }))

vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))

describe('usePushNotifications disabled preference', () => {
  afterEach(async () => {
    await clearAllTokens()
    vi.unstubAllGlobals()
  })

  it('reports a disable that the device does not store', async () => {
    const failure = new Error('database or disk is full')
    mocks.setItem.mockImplementation((key) =>
      key.startsWith('orbit_push_disabled') ? Promise.reject(failure) : Promise.resolve())
    const routes: Record<string, () => Response> = {
      [`GET ${API.notifications.subscriptions}`]: () => Response.json({ items: [], max: 5 }),
      [`POST ${API.notifications.subscribe}`]: () => new Response(null, { status: 200 }),
      [`POST ${API.notifications.unsubscribe}`]: () => new Response(null, { status: 200 }),
    }
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
      const route = `${init?.method ?? 'GET'} ${new URL(input).pathname}`
      const respond = routes[route]
      return respond ? Promise.resolve(respond()) : Promise.reject(new Error(`Unexpected request: ${route}`))
    })
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue({
      status: 'granted', granted: true, canAskAgain: true,
    } as Awaited<ReturnType<typeof notificationsModule.getPermissionsAsync>>)
    vi.mocked(notificationsModule.getDevicePushTokenAsync).mockResolvedValue({ type: 'ios', data: 'native-token' })
    __setOrbitWidgetModuleForTests({
      saveToken: () => Promise.resolve(),
      clearToken: () => Promise.resolve(),
      syncTheme: () => Promise.resolve(),
      syncWidgetData: () => Promise.resolve(),
    })
    __setNotificationsModuleForTests(notificationsModule)
    await setToken('access-token')
    useAuthStore.setState({
      user: { userId: 'user-1', name: 'Ada', email: 'ada@example.com' },
      sessionPhase: 'signed-in',
      isAuthenticated: true,
      isLoading: false,
      expiresAt: null,
    })
    let push!: ReturnType<typeof usePushNotifications>
    function Harness() {
      push = usePushNotifications()
      return null
    }
    await TestRenderer.act(async () => {
      TestRenderer.create(<PushNotificationsProvider><Harness /></PushNotificationsProvider>)
      for (let i = 0; i < 10; i++) await Promise.resolve()
    })

    let disabled = false
    await TestRenderer.act(async () => { disabled = await push.disablePushNotifications() })

    expect(disabled).toBe(true)
    expect(Sentry.captureException).toHaveBeenCalledWith(failure, { tags: { operation: 'push_disabled_preference_write' } })
  })
})
