import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import React from 'react'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { iosDevice } from '../../../../tools/lib/store-capture-devices.mjs'

const TestRenderer = require('react-test-renderer')
const mocks = vi.hoisted(() => {
  const auth: { isAuthenticated: boolean; user: { userId: string } | null } = {
    isAuthenticated: true,
    user: { userId: 'user-1' },
  }
  return {
    capacity: vi.fn(() => Promise.resolve(true)),
    storage: new Map<string, string>(),
    setAstraConversationOpen: vi.fn(),
    invalidateQueries: vi.fn(() => Promise.resolve()),
    apiClient: vi.fn(() => Promise.resolve(undefined)),
    router: { push: vi.fn() },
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
    auth,
  }
})

vi.mock('@/lib/proactive-item', () => ({
  openCurrentProactiveItem: () => {
    mocks.setAstraConversationOpen(true)
    return Promise.resolve()
  },
}))

vi.mock('@/hooks/use-push-subscriptions', () => ({ hasPushSubscriptionCapacity: mocks.capacity }))

vi.mock('expo-crypto', () => ({ getRandomBytesAsync: vi.fn(() => Promise.resolve(new Uint8Array(32).fill(255))) }))

vi.mock('expo', () => ({ isRunningInExpoGo: () => mocks.expoGo }))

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

vi.mock('expo-router', () => ({ useRouter: () => mocks.router }))

vi.mock('@/stores/ui-store', () => ({
  useUIStore: (selector: (state: { setAstraConversationOpen: typeof mocks.setAstraConversationOpen }) => unknown) =>
    selector(mocks),
}))

vi.mock('@/lib/api-client', () => ({ apiClient: mocks.apiClient }))

vi.mock('@/lib/query-client', () => ({ queryClient: { invalidateQueries: mocks.invalidateQueries } }))

vi.mock('@/stores/auth-store', () => {
  const useAuthStore = (
    selector: (state: { isAuthenticated: boolean; user: { userId: string } | null }) => unknown,
  ) => selector(mocks.auth)
  useAuthStore.getState = () => mocks.auth
  return { useAuthStore }
})

type NotificationsModule = typeof import('expo-notifications')
type PermissionResponse = Awaited<ReturnType<NotificationsModule['getPermissionsAsync']>>
type UsePushNotificationsModule = typeof import('@/hooks/use-push-notifications')
type PushNotificationsResult = ReturnType<UsePushNotificationsModule['usePushNotifications']>

function createPermissionResponse(status: 'granted' | 'denied' | 'undetermined'): PermissionResponse {
  return {
    status: status as PermissionResponse['status'],
    granted: status === 'granted',
    canAskAgain: true,
  } as PermissionResponse
}

describe('usePushNotifications store capture manifest', () => {
  let latestResult: PushNotificationsResult | null = null
  let notificationsModule: NotificationsModule
  let usePushNotifications: UsePushNotificationsModule['usePushNotifications']
  let PushNotificationsProvider: UsePushNotificationsModule['PushNotificationsProvider']

  function Harness() {
    latestResult = usePushNotifications()
    return null
  }

  beforeEach(async () => {
    vi.resetModules()
    latestResult = null
    mocks.storage.clear()
    mocks.capacity.mockReset().mockResolvedValue(true)
    mocks.apiClient.mockClear()
    mocks.invalidateQueries.mockClear()
    mocks.router.push.mockClear()
    mocks.setAstraConversationOpen.mockClear()
    mocks.appState.listener = null
    mocks.auth.isAuthenticated = true
    mocks.auth.user = { userId: 'user-1' }
    mocks.expoGo = false
    mocks.platform = 'ios'
    mocks.device.isDevice = true
    mocks.constants.executionEnvironment = 'standalone'
    notificationsModule = await import('expo-notifications')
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
    const pushNotificationsModule = await import('@/hooks/use-push-notifications')
    pushNotificationsModule.__setNotificationsModuleForTests(notificationsModule)
    usePushNotifications = pushNotificationsModule.usePushNotifications
    PushNotificationsProvider = pushNotificationsModule.PushNotificationsProvider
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
