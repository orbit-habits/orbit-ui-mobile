import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import * as notificationsModule from 'expo-notifications'
import {
  __setNotificationsModuleForTests,
  PushNotificationsProvider,
  usePushNotifications,
} from '@/hooks/use-push-notifications'
import { __setOrbitWidgetModuleForTests } from '@/lib/orbit-widget'
import { queryClient } from '@/lib/query-client'
import { clearAllTokens, setToken } from '@/lib/secure-store'
import { useAuthStore } from '@/stores/auth-store'
import { iosDevice } from '../../../../tools/lib/store-capture-devices.mjs'

const TestRenderer = require('react-test-renderer')
const mocks = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  router: { push: vi.fn(), replace: vi.fn() },
  appState: { listener: null as ((state: string) => void) | null },
  constants: {
    appOwnership: 'standalone',
    executionEnvironment: 'standalone',
    expoGoConfig: { name: 'Orbit' },
    expoConfig: {},
    easConfig: {},
  },
  device: { isDevice: true },
  expoGo: false,
  platform: 'ios',
}))

vi.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: (_algorithm: string, input: string) =>
    Promise.resolve(createHash('sha256').update(input).digest('hex')),
  getRandomBytesAsync: vi.fn(() => Promise.resolve(new Uint8Array(32).fill(255))),
}))

vi.mock('expo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('expo')>()),
  isRunningInExpoGo: () => mocks.expoGo,
}))

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn((key: string) => Promise.resolve(mocks.storage.get(key) ?? null)),
    setItem: vi.fn((key: string, value: string) => {
      mocks.storage.set(key, value)
      return Promise.resolve()
    }),
    removeItem: vi.fn((key: string) => {
      mocks.storage.delete(key)
      return Promise.resolve()
    }),
  },
}))

vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-native')>()
  return {
    ...actual,
    Platform: {
      ...actual.Platform,
      get OS() {
        return mocks.platform
      },
    },
    AppState: {
      addEventListener: vi.fn((_eventName: string, listener: (state: string) => void) => {
        mocks.appState.listener = listener
        return {
          remove: vi.fn(() => {
            mocks.appState.listener = null
          }),
        }
      }),
    },
  }
})

vi.mock('expo-constants', () => ({
  __esModule: true,
  default: mocks.constants,
  appOwnership: mocks.constants.appOwnership,
  expoConfig: mocks.constants.expoConfig,
  easConfig: mocks.constants.easConfig,
}))

vi.mock('expo-device', () => ({
  __esModule: true,
  default: mocks.device,
  get isDevice() {
    return mocks.device.isDevice
  },
}))

vi.mock('expo-router', () => ({ useRouter: () => mocks.router, router: mocks.router }))

type NotificationsModule = typeof import('expo-notifications')
type PermissionResponse = Awaited<ReturnType<NotificationsModule['getPermissionsAsync']>>
type PushNotificationsResult = ReturnType<typeof usePushNotifications>

function createPermissionResponse(status: 'granted' | 'denied' | 'undetermined'): PermissionResponse {
  return {
    status: status as PermissionResponse['status'],
    granted: status === 'granted',
    canAskAgain: true,
  } as PermissionResponse
}

function stubApi() {
  const routes: Record<string, () => Response> = {
    [`GET ${API.notifications.subscriptions}`]: () => Response.json({ items: [], max: 5 }, { status: 200 }),
    [`POST ${API.notifications.subscribe}`]: () => new Response(null, { status: 200 }),
  }
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url).pathname
    const route = `${(init?.method ?? 'GET').toUpperCase()} ${path}`
    const respond = routes[route]
    return respond ? Promise.resolve(respond()) : Promise.reject(new Error(`Unexpected request: ${route}`))
  })
}

describe('usePushNotifications store capture manifest', () => {
  let latestResult: PushNotificationsResult | null = null

  function Harness() {
    latestResult = usePushNotifications()
    return null
  }

  beforeEach(async () => {
    latestResult = null
    mocks.storage.clear()
    mocks.router.push.mockClear()
    mocks.router.replace.mockClear()
    mocks.appState.listener = null
    mocks.expoGo = false
    mocks.platform = 'ios'
    mocks.device.isDevice = true
    mocks.constants.executionEnvironment = 'standalone'
    stubApi()
    __setOrbitWidgetModuleForTests({
      saveToken: () => Promise.resolve(),
      clearToken: () => Promise.resolve(),
      syncTheme: () => Promise.resolve(),
      syncWidgetData: () => Promise.resolve(),
    })
    await setToken('access-token')
    useAuthStore.setState({
      user: { userId: 'user-1', name: 'Ada', email: 'ada@example.com' },
      sessionPhase: 'signed-in',
      isAuthenticated: true,
      isLoading: false,
      expiresAt: null,
    })
    vi.mocked(notificationsModule.setNotificationHandler).mockClear()
    vi.mocked(notificationsModule.setNotificationChannelAsync).mockReset().mockResolvedValue(null)
    vi.mocked(notificationsModule.getPermissionsAsync).mockReset().mockResolvedValue(
      createPermissionResponse('undetermined'),
    )
    vi.mocked(notificationsModule.requestPermissionsAsync).mockReset().mockResolvedValue(
      createPermissionResponse('granted'),
    )
    vi.mocked(notificationsModule.getDevicePushTokenAsync).mockReset().mockResolvedValue({
      type: 'ios',
      data: 'native-token',
    })
    vi.mocked(notificationsModule.getLastNotificationResponse).mockReset().mockReturnValue(null)
    vi.mocked(notificationsModule.clearLastNotificationResponse).mockReset()
    vi.mocked(notificationsModule.addNotificationResponseReceivedListener).mockReset().mockImplementation(() => ({
      remove: vi.fn(),
    }))
    vi.mocked(notificationsModule.addNotificationReceivedListener).mockReset().mockImplementation(() => ({
      remove: vi.fn(),
    }))
    vi.mocked(notificationsModule.addPushTokenListener).mockReset().mockImplementation(() => ({
      remove: vi.fn(),
    }))
    __setNotificationsModuleForTests(notificationsModule)
  })

  afterEach(async () => {
    queryClient.clear()
    await clearAllTokens()
    useAuthStore.setState({
      user: null,
      sessionPhase: 'signed-out',
      isAuthenticated: false,
      isLoading: false,
      expiresAt: null,
    })
    vi.unstubAllGlobals()
  })

  it('does not ask on first use after the iOS store capture adapter prepared the app', async () => {
    const data = mkdtempSync(join(tmpdir(), 'orbit-capture-'))
    onTestFinished(() => rmSync(data, { recursive: true, force: true }))
    const simulators = JSON.stringify({
      devices: { 'iOS-27-0': [{ udid: 'PHONE', name: 'iPhone 18 Pro Max', state: 'Booted' }] },
    })
    const exec = (_command: string, args: string[]) => {
      if (args.includes('list')) return simulators
      return args.includes('get_app_container') ? `${data}\n` : ''
    }
    await iosDevice({ name: 'iphone', app: 'Orbit.app', exec, sleep: () => Promise.resolve() }).reset()
    const file = join(data, 'Library/Application Support/org.useorbit.app/RCTAsyncLocalStorage_V1/manifest.json')
    const entries = Object.entries(JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>)
    for (const [key, value] of entries) mocks.storage.set(key, value)

    await TestRenderer.act(async () => {
      TestRenderer.create(
        <PushNotificationsProvider>
          <Harness />
        </PushNotificationsProvider>,
      )
      for (let i = 0; i < 10; i++) await Promise.resolve()
    })
    await TestRenderer.act(async () => {
      await latestResult!.requestFirstUsePermission()
    })
    expect(notificationsModule.requestPermissionsAsync).not.toHaveBeenCalled()

    mocks.storage.clear()
    await TestRenderer.act(async () => {
      await latestResult!.requestFirstUsePermission()
    })
    expect(notificationsModule.requestPermissionsAsync).toHaveBeenCalledOnce()
  })
})
