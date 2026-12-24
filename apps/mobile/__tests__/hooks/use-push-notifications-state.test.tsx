import React from 'react'
import { MutationObserver, type QueryClient } from '@tanstack/react-query'
import type { ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as SecureStore from 'expo-secure-store'
import { API } from '@orbit/shared/api'
import { habitKeys, habitListMutationKey, notificationKeys, proactiveKeys } from '@orbit/shared/query'
import { API_BASE } from '@/lib/api-base'

const TestRenderer = require('react-test-renderer')
const fetchMock = vi.fn<(input: string | URL | Request, init?: RequestInit) => Promise<Response>>()
vi.stubGlobal('fetch', fetchMock)
const apiUrl = (path: string) => `${API_BASE}${path}`
const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() } }))
const mocks = vi.hoisted(() => {
  const auth: { isAuthenticated: boolean; user: { userId: string } | null } = {
    isAuthenticated: true,
    user: { userId: 'user-1' },
  }
  return {
    capacity: vi.fn(() => Promise.resolve(true)),
    storage: new Map<string, string>(),
    appState: {
      listeners: new Set<(state: string) => void>(),
    },
    constants: {
      appOwnership: 'standalone',
      executionEnvironment: 'standalone',
      expoGoConfig: { name: 'Orbit' },
      expoConfig: {},
      easConfig: {},
    },
    device: {
      isDevice: true,
    },
    expoGo: false,
    platform: 'android',
    auth,
  }
})

vi.mock('@/hooks/use-push-subscriptions', () => ({ hasPushSubscriptionCapacity: mocks.capacity }))

vi.mock('expo-crypto', () => ({ getRandomBytesAsync: vi.fn(() => Promise.resolve(new Uint8Array(32).fill(255))) }))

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
      get OS() { return mocks.platform },
    },
    AppState: {
      addEventListener: vi.fn((_eventName: string, listener: (state: string) => void) => {
        mocks.appState.listeners.add(listener)
        return {
          remove: vi.fn(() => {
            mocks.appState.listeners.delete(listener)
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
  get isDevice() { return mocks.device.isDevice },
}))

vi.mock('expo-router', () => ({
  useRouter: () => router,
  router,
}))

vi.mock('@/stores/auth-store', () => {
  const useAuthStore = (
    selector: (state: { isAuthenticated: boolean; user: { userId: string } | null }) => unknown,
  ) => selector(mocks.auth)
  useAuthStore.getState = () => mocks.auth
  return { useAuthStore, getSessionGeneration: () => ({ epoch: 0, credentialVersion: 0 }) }
})

type NotificationsModule = typeof import('expo-notifications')
type PermissionResponse = Awaited<ReturnType<NotificationsModule['getPermissionsAsync']>>
type NotificationResponse = NonNullable<ReturnType<NotificationsModule['getLastNotificationResponse']>>
type UsePushNotificationsHook = typeof import('@/hooks/use-push-notifications')['usePushNotifications']
type UsePushNotificationsModule = typeof import('@/hooks/use-push-notifications')
type PushNotificationsResult = ReturnType<UsePushNotificationsHook>

function createPermissionResponse(
  status: 'granted' | 'denied' | 'undetermined',
  canAskAgain = true,
): PermissionResponse {
  return {
    status: status as PermissionResponse['status'],
    granted: status === 'granted',
    canAskAgain,
  } as PermissionResponse
}

function createNotificationResponse(identifier: string, url: string): NotificationResponse {
  return {
    actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
    notification: {
      date: 1788670800000,
      request: {
        identifier,
        trigger: { type: 'push', channelId: null },
        content: { title: 'Reminder', data: { url } },
      },
    },
  } as unknown as NotificationResponse
}

describe('usePushNotifications', () => {
  let latestResult: PushNotificationsResult | null = null
  let globalPromptResult: PushNotificationsResult | null = null
  let profileSurfaceResult: PushNotificationsResult | null = null
  let notificationsModule: NotificationsModule
  let usePushNotifications: UsePushNotificationsHook
  let pushNotificationsModule: UsePushNotificationsModule
  let PushNotificationsProvider: UsePushNotificationsModule['PushNotificationsProvider']
  let queryClient: QueryClient
  let useUIStore: typeof import('@/stores/ui-store')['useUIStore']

  function Harness() {
    latestResult = usePushNotifications()
    return null
  }

  function GlobalPromptSurface() {
    globalPromptResult = usePushNotifications()
    return null
  }

  function ProfileNotificationSurface() {
    profileSurfaceResult = usePushNotifications()
    return null
  }

  function MountedPushSurfaces() {
    return (
      <>
        <GlobalPromptSurface />
        <ProfileNotificationSurface />
      </>
    )
  }

  async function renderHarness() {
    let renderer: ReactTestRenderer | undefined
    await TestRenderer.act(async () => {
      renderer = TestRenderer.create(
        <PushNotificationsProvider>
          <Harness />
        </PushNotificationsProvider>,
      )
      for (let i = 0; i < 10; i++) await Promise.resolve()
    })
    return renderer!
  }

  async function flush() {
    await TestRenderer.act(async () => {
      for (let i = 0; i < 10; i++) await Promise.resolve()
    })
  }

  beforeEach(async () => {
    vi.resetModules()
    latestResult = null
    globalPromptResult = null
    profileSurfaceResult = null
    mocks.storage.clear()
    mocks.storage.set('orbit:ios-install', '1')
    await SecureStore.deleteItemAsync('auth_token')
    await SecureStore.setItemAsync('auth_token', 'test-auth-token')
    await SecureStore.deleteItemAsync('push_install_secret')
    await SecureStore.setItemAsync('push_install_secret', 'install-push-secret')
    mocks.capacity.mockReset().mockResolvedValue(true)
    fetchMock.mockReset().mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })))
    router.push.mockReset()
    router.replace.mockReset()
    mocks.appState.listeners.clear()
    mocks.auth.isAuthenticated = true
    mocks.auth.user = { userId: 'user-1' }
    mocks.expoGo = false
    mocks.platform = 'android'
    mocks.device.isDevice = true
    mocks.constants.executionEnvironment = 'standalone'
    notificationsModule = await import('expo-notifications')
    vi.mocked(notificationsModule.setNotificationHandler).mockClear()
    vi.mocked(notificationsModule.setNotificationChannelAsync).mockReset()
    vi.mocked(notificationsModule.setNotificationChannelAsync).mockResolvedValue(null)
    vi.mocked(notificationsModule.getPermissionsAsync).mockReset()
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(
      createPermissionResponse('undetermined'),
    )
    vi.mocked(notificationsModule.requestPermissionsAsync).mockReset()
    vi.mocked(notificationsModule.requestPermissionsAsync).mockResolvedValue(
      createPermissionResponse('granted'),
    )
    vi.mocked(notificationsModule.getExpoPushTokenAsync).mockReset()
    vi.mocked(notificationsModule.getExpoPushTokenAsync).mockResolvedValue({
      type: 'expo',
      data: 'expo-token',
    })
    vi.mocked(notificationsModule.getDevicePushTokenAsync).mockReset()
    vi.mocked(notificationsModule.getDevicePushTokenAsync).mockResolvedValue({
      type: 'android',
      data: 'native-token',
    })
    vi.mocked(notificationsModule.unregisterForNotificationsAsync).mockReset()
    vi.mocked(notificationsModule.unregisterForNotificationsAsync).mockResolvedValue()
    vi.mocked(notificationsModule.getLastNotificationResponse).mockReset()
    vi.mocked(notificationsModule.getLastNotificationResponse).mockReturnValue(null)
    vi.mocked(notificationsModule.clearLastNotificationResponse).mockReset()
    vi.mocked(notificationsModule.addNotificationResponseReceivedListener).mockReset()
    vi.mocked(notificationsModule.addNotificationResponseReceivedListener).mockImplementation(() => ({
      remove: vi.fn(),
    }))
    vi.mocked(notificationsModule.addNotificationReceivedListener).mockReset()
    vi.mocked(notificationsModule.addPushTokenListener).mockClear()
    vi.mocked(notificationsModule.addNotificationReceivedListener).mockImplementation(() => ({
      remove: vi.fn(),
    }))
    ;({ queryClient } = await import('@/lib/query-client'))
    ;({ useUIStore } = await import('@/stores/ui-store'))
    useUIStore.setState({ astraConversationOpen: false })
    pushNotificationsModule = await import('@/hooks/use-push-notifications')
    pushNotificationsModule.__setNotificationsModuleForTests(notificationsModule)
    usePushNotifications = pushNotificationsModule.usePushNotifications
    PushNotificationsProvider = pushNotificationsModule.PushNotificationsProvider
  })

  afterEach(() => {
    queryClient.clear()
  })

  it.each(['android', 'ios'])('creates and reuses the SecureStore secret for %s subscribe and unsubscribe', async (platform) => {
    mocks.platform = platform
    await SecureStore.deleteItemAsync('push_install_secret')
    const renderer = await renderHarness()
    await TestRenderer.act(async () => { await latestResult!.requestPermission() })
    const saved = await SecureStore.getItemAsync('push_install_secret')
    expect(saved).toBe(Buffer.from(new Uint8Array(32).fill(255)).toString('base64url'))
    await TestRenderer.act(async () => { await latestResult!.requestPermission() })
    await pushNotificationsModule.unsubscribePushToken()
    const requests = fetchMock.mock.calls.filter(([url]) => url === apiUrl(API.notifications.subscribe) || url === apiUrl(API.notifications.unsubscribe))
    expect(requests.filter(([url]) => url === apiUrl(API.notifications.subscribe))).toHaveLength(2)
    expect(requests.filter(([url]) => url === apiUrl(API.notifications.unsubscribe))).toHaveLength(1)
    for (const [, options] of requests) {
      expect(JSON.parse(typeof options?.body === 'string' ? options.body : 'null')).toMatchObject({ auth: saved, p256dh: platform === 'ios' ? 'apns' : 'fcm' })
    }
    TestRenderer.act(() => renderer.unmount())
  })

  it('subscribes and unsubscribes on iOS with the native APNs token', async () => {
    mocks.platform = 'ios'
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(createPermissionResponse('granted'))
    vi.mocked(notificationsModule.getDevicePushTokenAsync).mockResolvedValue({ type: 'ios', data: 'a'.repeat(64) })
    const renderer = await renderHarness()
    const payload = JSON.stringify({ endpoint: 'a'.repeat(64), p256dh: 'apns', auth: 'install-push-secret' })
    expect(fetchMock).toHaveBeenCalledWith(apiUrl(API.notifications.subscribe), expect.objectContaining({ body: payload }))
    expect(notificationsModule.setNotificationChannelAsync).not.toHaveBeenCalled()
    expect(notificationsModule.getExpoPushTokenAsync).not.toHaveBeenCalled()
    await TestRenderer.act(async () => { await latestResult?.disablePushNotifications() })
    expect(fetchMock).toHaveBeenCalledWith(apiUrl(API.notifications.unsubscribe), expect.objectContaining({ body: payload }))
    await TestRenderer.act(() => renderer.update(<></>))
  })

  it('registers an iOS simulator with its APNs token', async () => {
    mocks.platform = 'ios'
    mocks.device.isDevice = false
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(createPermissionResponse('granted'))

    await renderHarness()
    await flush()

    expect(latestResult?.isSupported).toBe(true)
    expect(latestResult?.registrationStatus).toBe('registered')
    expect(fetchMock).toHaveBeenCalledWith(apiUrl(API.notifications.subscribe), expect.objectContaining({
      body: JSON.stringify({ endpoint: 'native-token', p256dh: 'apns', auth: 'install-push-secret' }),
    }))
  })

  it('reports a missing token when an iOS simulator cannot get one', async () => {
    mocks.platform = 'ios'
    mocks.device.isDevice = false
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(createPermissionResponse('granted'))
    vi.mocked(notificationsModule.getDevicePushTokenAsync).mockRejectedValue(new Error('no APNs on this Mac'))

    await renderHarness()

    await vi.waitFor(() => expect(latestResult?.registrationStatus).toBe('token-missing'), { timeout: 2000 })
    expect(latestResult?.error).toBe('no APNs on this Mac')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('does not subscribe on an Android emulator', async () => {
    mocks.device.isDevice = false
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(createPermissionResponse('granted'))

    await renderHarness()
    await flush()
    await TestRenderer.act(async () => { await latestResult!.requestPermission() })
    await pushNotificationsModule.unsubscribePushToken()

    expect(latestResult?.isSupported).toBe(false)
    expect(latestResult?.registrationStatus).toBe('unsupported')
    expect(notificationsModule.getDevicePushTokenAsync).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('registers a rotated APNs token without requesting another native token', async () => {
    mocks.platform = 'ios'
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(createPermissionResponse('granted'))
    const renderer = await renderHarness()
    const listener = vi.mocked(notificationsModule.addPushTokenListener).mock.calls.at(-1)?.[0]
    expect(listener).toBeTypeOf('function')
    vi.mocked(notificationsModule.getDevicePushTokenAsync).mockClear()
    fetchMock.mockClear()
    await TestRenderer.act(async () => { listener?.({ type: 'ios', data: 'rotated-apns-token' }); for (let i = 0; i < 10; i++) await Promise.resolve() })
    expect(fetchMock).toHaveBeenCalledWith(apiUrl(API.notifications.subscribe), expect.objectContaining({
      body: JSON.stringify({ endpoint: 'rotated-apns-token', p256dh: 'apns', auth: 'install-push-secret' }),
    }))
    expect(notificationsModule.getDevicePushTokenAsync).not.toHaveBeenCalled()
    fetchMock.mockClear()
    mocks.storage.set('orbit_push_disabled:user-1', '1')
    await TestRenderer.act(async () => { listener?.({ type: 'ios', data: 'disabled-token' }); for (let i = 0; i < 10; i++) await Promise.resolve() })
    expect(fetchMock).not.toHaveBeenCalled()
    mocks.storage.clear()
    mocks.storage.set('orbit:ios-install', '1')
    await SecureStore.deleteItemAsync('push_install_secret')
    await SecureStore.setItemAsync('push_install_secret', 'install-push-secret')
    mocks.auth.isAuthenticated = false
    await TestRenderer.act(async () => { listener?.({ type: 'ios', data: 'signed-out-token' }); for (let i = 0; i < 10; i++) await Promise.resolve() })
    expect(fetchMock).not.toHaveBeenCalled()
    await TestRenderer.act(() => renderer.update(<></>))
    const subscription = vi.mocked(notificationsModule.addPushTokenListener).mock.results.at(-1)?.value
    expect(subscription?.remove).toHaveBeenCalled()
  })

  it('keeps Orbit notifications disabled after the user opted out locally', async () => {
    mocks.storage.set('orbit_push_disabled:user-1', '1')
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(
      createPermissionResponse('granted'),
    )

    await renderHarness()

    expect(latestResult?.registrationStatus).toBe('disabled')
    expect(latestResult?.isEnabled).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('invalidates the notification list when a push arrives', async () => {
    queryClient.setQueryData(notificationKeys.lists(), { items: [], unreadCount: 0 })
    queryClient.setQueryData(proactiveKeys.current(), null)
    await renderHarness()
    const listener = vi.mocked(notificationsModule.addNotificationReceivedListener).mock.calls[0]?.[0]
    expect(listener).toBeTypeOf('function')
    await TestRenderer.act(async () => {
      listener?.({} as Parameters<NonNullable<typeof listener>>[0])
      await Promise.resolve()
    })
    expect(queryClient.getQueryState(notificationKeys.lists())?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(proactiveKeys.current())?.isInvalidated).toBe(true)
  })

  it('loads native notifications in a standalone embedded-manifest build', async () => {
    const moduleLoader = require('node:module') as {
      _load: (request: string, ...args: unknown[]) => unknown
    }
    const originalLoad = moduleLoader._load
    moduleLoader._load = (request, ...args) =>
      request === 'expo-notifications' ? notificationsModule : originalLoad(request, ...args)

    try {
      vi.resetModules()
      pushNotificationsModule = await import('@/hooks/use-push-notifications')
      usePushNotifications = pushNotificationsModule.usePushNotifications
      PushNotificationsProvider = pushNotificationsModule.PushNotificationsProvider
    } finally {
      moduleLoader._load = originalLoad
    }

    await renderHarness()

    expect(latestResult?.isSupported).toBe(true)
    expect(latestResult?.registrationStatus).toBe('permission-undetermined')
    expect(notificationsModule.getPermissionsAsync).toHaveBeenCalled()
    expect(notificationsModule.requestPermissionsAsync).not.toHaveBeenCalled()

    await pushNotificationsModule.unsubscribePushToken()
    expect(fetchMock).toHaveBeenCalledWith(apiUrl(API.notifications.unsubscribe), expect.anything())
  })

  it('loads native notifications in a development client', async () => {
    mocks.constants.executionEnvironment = 'storeClient'
    const moduleLoader = require('node:module') as {
      _load: (request: string, ...args: unknown[]) => unknown
    }
    const originalLoad = moduleLoader._load
    moduleLoader._load = (request, ...args) =>
      request === 'expo-notifications' ? notificationsModule : originalLoad(request, ...args)

    try {
      vi.resetModules()
      pushNotificationsModule = await import('@/hooks/use-push-notifications')
      usePushNotifications = pushNotificationsModule.usePushNotifications
      PushNotificationsProvider = pushNotificationsModule.PushNotificationsProvider
    } finally {
      moduleLoader._load = originalLoad
    }

    await renderHarness()

    expect(latestResult?.isSupported).toBe(true)
    expect(notificationsModule.getPermissionsAsync).toHaveBeenCalled()
  })

  it('keeps Expo Go unsupported without loading native notifications', async () => {
    mocks.constants.executionEnvironment = 'storeClient'
    mocks.expoGo = true
    const moduleLoader = require('node:module') as {
      _load: (request: string, ...args: unknown[]) => unknown
    }
    const originalLoad = moduleLoader._load
    const loadNotifications = vi.fn(() => notificationsModule)
    moduleLoader._load = (request, ...args) =>
      request === 'expo-notifications' ? loadNotifications() : originalLoad(request, ...args)

    try {
      vi.resetModules()
      pushNotificationsModule = await import('@/hooks/use-push-notifications')
      usePushNotifications = pushNotificationsModule.usePushNotifications
      PushNotificationsProvider = pushNotificationsModule.PushNotificationsProvider
    } finally {
      moduleLoader._load = originalLoad
    }

    await renderHarness()

    expect(latestResult?.isSupported).toBe(false)
    expect(latestResult?.registrationStatus).toBe('unsupported')
    expect(loadNotifications).not.toHaveBeenCalled()
    expect(notificationsModule.getPermissionsAsync).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('re-registers for the new account when it switches while a registration is in flight', async () => {
    const { setAccountId } = await import('@/lib/account-scope')
    const { advanceSessionEpoch } = await import('@/lib/session-epoch')
    setAccountId('user-1')
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(
      createPermissionResponse('granted'),
    )

    let resolveFirstSubscribe: (() => void) | null = null
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveFirstSubscribe = () => resolve(new Response(null, { status: 204 }))
        }),
    )

    const renderer = await renderHarness()
    await TestRenderer.act(async () => {
      for (let i = 0; i < 10; i++) await Promise.resolve()
    })

    expect(typeof resolveFirstSubscribe).toBe('function')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    mocks.auth.user = { userId: 'user-2' }
    setAccountId('user-2')
    advanceSessionEpoch()

    await TestRenderer.act(async () => {
      renderer.update(<PushNotificationsProvider><Harness /></PushNotificationsProvider>)
      resolveFirstSubscribe?.()
      for (let i = 0; i < 10; i++) await Promise.resolve()
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(latestResult?.registrationStatus).toBe('registered')
    expect(mocks.storage.get('orbit_push_disabled:user-1')).toBeUndefined()
    expect(mocks.storage.get('orbit_push_disabled:user-2')).toBeUndefined()
  })

  it('does not register a token when there is no authenticated account', async () => {
    mocks.auth.isAuthenticated = false
    mocks.auth.user = null
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(
      createPermissionResponse('granted'),
    )

    await renderHarness()
    await flush()

    expect(notificationsModule.getDevicePushTokenAsync).toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(latestResult?.registrationStatus).toBe('idle')
  })

  it('subscribes with the current payload shape and unsubscribes without re-registering on resume', async () => {
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(
      createPermissionResponse('granted'),
    )

    await renderHarness()

    expect(fetchMock).toHaveBeenCalledWith(
      apiUrl(API.notifications.subscribe),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          endpoint: 'native-token',
          p256dh: 'fcm',
          auth: 'install-push-secret',
        }),
      }),
    )
    expect(latestResult?.registrationStatus).toBe('registered')
    expect(latestResult?.isEnabled).toBe(true)
    expect(notificationsModule.unregisterForNotificationsAsync).not.toHaveBeenCalled()

    await TestRenderer.act(async () => {
      await latestResult?.disablePushNotifications()
    })

    expect(fetchMock).toHaveBeenCalledWith(
      apiUrl(API.notifications.unsubscribe),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          endpoint: 'native-token',
          p256dh: 'fcm',
          auth: 'install-push-secret',
        }),
      }),
    )
    expect(latestResult?.registrationStatus).toBe('disabled')
    expect(latestResult?.isEnabled).toBe(false)
    expect(mocks.storage.get('orbit_push_disabled:user-1')).toBe('1')

    await TestRenderer.act(async () => {
      for (const listener of mocks.appState.listeners) listener('active')
      for (let i = 0; i < 10; i++) await Promise.resolve()
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(latestResult?.registrationStatus).toBe('disabled')
  })

  it('rotates an FCM token owned by another account before registering this one', async () => {
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(
      createPermissionResponse('granted'),
    )
    vi.mocked(notificationsModule.getDevicePushTokenAsync)
      .mockResolvedValueOnce({ type: 'fcm', data: 'account-a-token' })
      .mockResolvedValue({ type: 'fcm', data: 'account-b-token' })
    fetchMock.mockResolvedValueOnce(Response.json({
      error: 'Push subscription endpoint is already registered to a different user.',
      errorCode: 'PUSH_ENDPOINT_OWNED_BY_OTHER_USER',
    }, { status: 400 }))

    await renderHarness()

    expect(fetchMock).toHaveBeenNthCalledWith(1, apiUrl(API.notifications.subscribe),
      expect.objectContaining({ body: JSON.stringify({ endpoint: 'account-a-token', p256dh: 'fcm', auth: 'install-push-secret' }) }))
    expect(notificationsModule.unregisterForNotificationsAsync).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenNthCalledWith(2, apiUrl(API.notifications.subscribe),
      expect.objectContaining({ body: JSON.stringify({ endpoint: 'account-b-token', p256dh: 'fcm', auth: 'install-push-secret' }) }))
    expect(latestResult?.expoPushToken).toBe('account-b-token')
    expect(latestResult?.registrationStatus).toBe('registered')
  })

  it('leaves registration undetermined until the user is prompted', async () => {
    await renderHarness()
    await flush()

    expect(latestResult?.permissionStatus).toBe('undetermined')
    expect(latestResult?.registrationStatus).toBe('permission-undetermined')
    expect(latestResult?.isEnabled).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reports a permanently denied permission from the initial sync', async () => {
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(
      createPermissionResponse('denied', false),
    )

    await renderHarness()
    await flush()

    expect(latestResult?.permissionStatus).toBe('denied')
    expect(latestResult?.registrationStatus).toBe('permission-denied')
    expect(latestResult?.permissionCanAskAgain).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refreshes permission and registration after returning from Android Settings', async () => {
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(
      createPermissionResponse('denied', false),
    )

    await renderHarness()
    expect(latestResult?.isSupported).toBe(true)
    expect(latestResult?.registrationStatus).toBe('permission-denied')

    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(
      createPermissionResponse('granted'),
    )
    await TestRenderer.act(async () => {
      for (const listener of mocks.appState.listeners) listener('active')
      for (let i = 0; i < 10; i++) await Promise.resolve()
    })

    expect(latestResult?.isSupported).toBe(true)
    expect(latestResult?.registrationStatus).toBe('registered')
    expect(latestResult?.isEnabled).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith(apiUrl(API.notifications.subscribe), expect.anything())
  })

  it('reports token and backend failures as supported retryable states', async () => {
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(
      createPermissionResponse('granted'),
    )
    vi.mocked(notificationsModule.getDevicePushTokenAsync).mockResolvedValue({
      type: 'fcm',
      data: '',
    })

    await renderHarness()
    await TestRenderer.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1600))
    })
    expect(latestResult?.isSupported).toBe(true)
    expect(latestResult?.registrationStatus).toBe('token-missing')
    expect(latestResult?.isEnabled).toBe(false)

    vi.mocked(notificationsModule.getDevicePushTokenAsync).mockResolvedValue({
      type: 'fcm',
      data: 'native-token',
    })
    fetchMock.mockRejectedValue(new Error('offline'))
    await TestRenderer.act(async () => {
      await latestResult?.refreshPermissionStatus()
    })
    expect(latestResult?.registrationStatus).toBe('sync-failed')
    expect(latestResult?.isSupported).toBe(true)
    expect(latestResult?.isEnabled).toBe(false)
    expect(notificationsModule.unregisterForNotificationsAsync).not.toHaveBeenCalled()

    fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })))
    await TestRenderer.act(async () => {
      await latestResult?.refreshPermissionStatus()
    })
    expect(latestResult?.registrationStatus).toBe('registered')
    expect(latestResult?.isEnabled).toBe(true)
  })

  it('grants first use and registers this device once', async () => {
    await renderHarness()
    await flush()
    await TestRenderer.act(async () => {
      await Promise.all([latestResult!.requestFirstUsePermission(), latestResult!.requestFirstUsePermission()])
    })
    expect(notificationsModule.requestPermissionsAsync).toHaveBeenCalledOnce()
    expect(latestResult!.isEnabled).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith(apiUrl(API.notifications.subscribe), expect.objectContaining({ method: 'POST' }))
  })

  it('finishes first-use registration when the token arrives while Hoje stays focused', async () => {
    let finishCapacityCheck: ((hasCapacity: boolean) => void) | undefined
    mocks.capacity.mockImplementation((token?: string | null) => token
      ? new Promise<boolean>((resolve) => { finishCapacityCheck = resolve })
      : Promise.resolve(true))
    function FocusedToday() {
      const { requestFirstUsePermission } = usePushNotifications()
      React.useEffect(() => {
        let focused = true
        void requestFirstUsePermission(() => focused)
        return () => { focused = false }
      }, [requestFirstUsePermission])
      return <Harness />
    }
    await TestRenderer.act(() => {
      TestRenderer.create(<PushNotificationsProvider><FocusedToday /></PushNotificationsProvider>)
    })
    await flush()
    expect(finishCapacityCheck).toBeDefined()
    await TestRenderer.act(() => { finishCapacityCheck!(true) })
    await flush()
    expect(notificationsModule.requestPermissionsAsync).toHaveBeenCalledOnce()
    expect(latestResult!.isEnabled).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith(apiUrl(API.notifications.subscribe), expect.objectContaining({ method: 'POST' }))
  })

  it('does not prompt or register a sixth device on first use or from settings', async () => {
    mocks.capacity.mockResolvedValue(false)
    await renderHarness()
    await flush()
    await TestRenderer.act(async () => { await latestResult!.requestFirstUsePermission() })
    await TestRenderer.act(async () => { await latestResult!.requestPermission() })
    expect(notificationsModule.requestPermissionsAsync).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(latestResult!.isEnabled).toBe(false)
    expect(latestResult!.error).toBe('Turn off notifications on another device to use this one.')
  })

  it('does not prompt after focus was lost while checking capacity', async () => {
    let focused = true
    mocks.capacity.mockImplementation(() => { focused = false; return Promise.resolve(true) })
    await renderHarness()
    await flush()
    await TestRenderer.act(async () => { await latestResult!.requestFirstUsePermission(() => focused) })
    expect(notificationsModule.requestPermissionsAsync).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('asks on first use once per install, even after an askable refusal', async () => {
    vi.mocked(notificationsModule.requestPermissionsAsync).mockResolvedValue(createPermissionResponse('denied', true))
    await renderHarness()
    await flush()
    await TestRenderer.act(async () => { await latestResult!.requestFirstUsePermission() })
    await TestRenderer.act(async () => { await latestResult!.requestFirstUsePermission() })
    expect(notificationsModule.requestPermissionsAsync).toHaveBeenCalledOnce()
    expect(latestResult!.isEnabled).toBe(false)
  })

  it('keeps first use eligible after the native request rejects', async () => {
    vi.mocked(notificationsModule.requestPermissionsAsync).mockRejectedValueOnce(new Error('React context lost'))
    await renderHarness()
    await flush()
    await TestRenderer.act(async () => { await latestResult!.requestFirstUsePermission() })
    expect(latestResult!.registrationStatus).toBe('sync-failed')
    await TestRenderer.act(async () => { await latestResult!.requestFirstUsePermission() })
    expect(notificationsModule.requestPermissionsAsync).toHaveBeenCalledTimes(2)
    expect(latestResult!.isEnabled).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith(apiUrl(API.notifications.subscribe), expect.objectContaining({ method: 'POST' }))
  })

  it('keeps the answered fact across provider remounts and account changes', async () => {
    vi.mocked(notificationsModule.requestPermissionsAsync).mockResolvedValue(createPermissionResponse('denied', true))
    const first = await renderHarness()
    await flush()
    await TestRenderer.act(async () => { await latestResult!.requestFirstUsePermission() })
    await TestRenderer.act(() => { first.update(<></>) })
    mocks.auth.user = { userId: 'user-2' }
    await renderHarness()
    await flush()
    await TestRenderer.act(async () => { await latestResult!.requestFirstUsePermission() })
    expect(notificationsModule.requestPermissionsAsync).toHaveBeenCalledOnce()
  })

  it('does not ask on first use when onboarding already asked on this install', async () => {
    vi.mocked(notificationsModule.requestPermissionsAsync).mockResolvedValue(createPermissionResponse('denied', true))
    await renderHarness()
    await flush()
    await TestRenderer.act(async () => { await latestResult!.requestPermissionOutcome(false) })
    await TestRenderer.act(async () => { await latestResult!.requestFirstUsePermission() })
    expect(notificationsModule.requestPermissionsAsync).toHaveBeenCalledOnce()
  })

  it('never asks on first use after sign-out', async () => {
    await renderHarness()
    await flush()
    mocks.auth.isAuthenticated = false
    mocks.auth.user = null
    await TestRenderer.act(async () => { await latestResult!.requestFirstUsePermission() })
    expect(notificationsModule.requestPermissionsAsync).not.toHaveBeenCalled()
  })

  it('prompts for permission and registers once the user grants it', async () => {
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(
      createPermissionResponse('undetermined'),
    )
    vi.mocked(notificationsModule.requestPermissionsAsync).mockResolvedValue(
      createPermissionResponse('granted'),
    )

    await renderHarness()
    await flush()

    let outcome = false
    await TestRenderer.act(async () => {
      outcome = (await latestResult?.requestPermission()) ?? false
    })

    expect(outcome).toBe(true)
    expect(notificationsModule.requestPermissionsAsync).toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledWith(
      apiUrl(API.notifications.subscribe),
      expect.objectContaining({ method: 'POST' }),
    )
    expect(latestResult?.registrationStatus).toBe('registered')
    expect(latestResult?.isEnabled).toBe(true)
  })

  it('drops registration when the account changes while the API loads its token', async () => {
    const { setAccountId } = await import('@/lib/account-scope')
    setAccountId('user-1')
    const realGetItemAsync = SecureStore.getItemAsync.bind(SecureStore)
    let finishTokenLoad: (() => void) | null = null
    const getItemSpy = vi.spyOn(SecureStore, 'getItemAsync').mockImplementation((key) =>
      key === 'auth_token'
        ? new Promise<string | null>((resolve) => { finishTokenLoad = () => resolve('test-auth-token') })
        : realGetItemAsync(key),
    )
    try {
      await renderHarness()
      await flush()

      let registration!: Promise<unknown>
      await TestRenderer.act(async () => {
        registration = latestResult!.requestPermissionOutcome()
        await Promise.resolve()
        await Promise.resolve()
      })
      await vi.waitFor(() => expect(finishTokenLoad).toBeTypeOf('function'))
      mocks.auth.user = { userId: 'user-2' }
      setAccountId('user-2')
      await TestRenderer.act(async () => {
        finishTokenLoad?.()
        await registration
      })

      expect(fetchMock).not.toHaveBeenCalled()
    } finally {
      getItemSpy.mockRestore()
    }
  })

  it('registers again for the same user after the session changes mid-registration', async () => {
    const { setAccountId } = await import('@/lib/account-scope')
    const { advanceSessionEpoch } = await import('@/lib/session-epoch')
    setAccountId('user-1')
    let finishFirstToken!: () => void
    vi.mocked(notificationsModule.getDevicePushTokenAsync).mockReturnValueOnce(
      new Promise((resolve) => { finishFirstToken = () => resolve({ type: 'fcm', data: 'old-token' }) }),
    )
    await renderHarness()
    await flush()

    let firstRegistration!: Promise<unknown>
    await TestRenderer.act(async () => {
      firstRegistration = latestResult!.requestPermissionOutcome()
      await Promise.resolve()
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(notificationsModule.getDevicePushTokenAsync).toHaveBeenCalledTimes(1))

    advanceSessionEpoch()
    let secondRegistration!: Promise<unknown>
    await TestRenderer.act(async () => {
      secondRegistration = latestResult!.requestPermissionOutcome()
      await Promise.resolve()
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(notificationsModule.getDevicePushTokenAsync).toHaveBeenCalledTimes(2))
    await TestRenderer.act(async () => { expect(await secondRegistration).toBe('granted') })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await TestRenderer.act(async () => {
      finishFirstToken()
      expect(await firstRegistration).toBe('failed')
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(latestResult?.registrationStatus).toBe('registered')
  })

  it('keeps the replacement registration loading when the obsolete request finishes first', async () => {
    const { setAccountId } = await import('@/lib/account-scope')
    const { advanceSessionEpoch } = await import('@/lib/session-epoch')
    setAccountId('user-1')
    let finishFirstToken!: () => void
    let finishSecondToken!: () => void
    vi.mocked(notificationsModule.getDevicePushTokenAsync)
      .mockReturnValueOnce(new Promise((resolve) => {
        finishFirstToken = () => resolve({ type: 'fcm', data: 'old-token' })
      }))
      .mockReturnValueOnce(new Promise((resolve) => {
        finishSecondToken = () => resolve({ type: 'fcm', data: 'new-token' })
      }))
    await renderHarness()
    await flush()

    let firstRegistration!: Promise<unknown>
    await TestRenderer.act(async () => {
      firstRegistration = latestResult!.requestPermissionOutcome()
      await Promise.resolve()
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(notificationsModule.getDevicePushTokenAsync).toHaveBeenCalledTimes(1))

    advanceSessionEpoch()
    let secondRegistration!: Promise<unknown>
    await TestRenderer.act(async () => {
      secondRegistration = latestResult!.requestPermissionOutcome()
      await Promise.resolve()
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(notificationsModule.getDevicePushTokenAsync).toHaveBeenCalledTimes(2))

    await TestRenderer.act(async () => {
      finishFirstToken()
      expect(await firstRegistration).toBe('failed')
    })
    expect(latestResult?.isLoading).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()

    await TestRenderer.act(async () => {
      finishSecondToken()
      expect(await secondRegistration).toBe('granted')
    })
    expect(latestResult?.isLoading).toBe(false)
    expect(latestResult?.registrationStatus).toBe('registered')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('requests signed-out permission without registering the device', async () => {
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(
      createPermissionResponse('undetermined'),
    )
    vi.mocked(notificationsModule.requestPermissionsAsync).mockResolvedValue(
      createPermissionResponse('granted'),
    )

    await renderHarness()
    await flush()

    let outcome = 'failed'
    await TestRenderer.act(async () => {
      outcome = (await latestResult?.requestPermissionOutcome(false)) ?? 'failed'
    })

    expect(outcome).toBe('granted')
    expect(notificationsModule.requestPermissionsAsync).toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reports denial and registration failure as different outcomes', async () => {
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(
      createPermissionResponse('undetermined'),
    )
    vi.mocked(notificationsModule.requestPermissionsAsync)
      .mockResolvedValueOnce(createPermissionResponse('denied', true))

    await renderHarness()
    await flush()

    let outcome = 'granted'
    await TestRenderer.act(async () => {
      outcome = (await latestResult?.requestPermissionOutcome()) ?? 'granted'
    })
    expect(outcome).toBe('denied')

    vi.mocked(notificationsModule.requestPermissionsAsync)
      .mockResolvedValueOnce(createPermissionResponse('granted'))
    fetchMock.mockRejectedValueOnce(new Error('registration failed'))
    await TestRenderer.act(async () => {
      outcome = (await latestResult?.requestPermissionOutcome()) ?? 'granted'
    })
    expect(outcome).toBe('failed')
  })

  it('updates the mounted Profile surface when the global prompt registers push', async () => {
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(
      createPermissionResponse('undetermined'),
    )
    vi.mocked(notificationsModule.requestPermissionsAsync).mockResolvedValue(
      createPermissionResponse('granted'),
    )

    await TestRenderer.act(async () => {
      TestRenderer.create(
        <PushNotificationsProvider>
          <MountedPushSurfaces />
        </PushNotificationsProvider>,
      )
      await Promise.resolve()
    })
    await flush()

    await TestRenderer.act(async () => {
      await globalPromptResult?.requestPermission()
    })

    expect(profileSurfaceResult?.permissionStatus).toBe('granted')
    expect(profileSurfaceResult?.registrationStatus).toBe('registered')
    expect(profileSurfaceResult?.isEnabled).toBe(true)
  })

  it('does not re-prompt when permission is permanently denied', async () => {
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(
      createPermissionResponse('denied', false),
    )

    await renderHarness()
    await flush()

    let outcome = true
    await TestRenderer.act(async () => {
      outcome = (await latestResult?.requestPermission()) ?? true
    })

    expect(outcome).toBe(false)
    expect(notificationsModule.requestPermissionsAsync).not.toHaveBeenCalled()
    expect(latestResult?.registrationStatus).toBe('permission-denied')
  })

  it('refuses to disable push notifications while unauthenticated', async () => {
    mocks.auth.isAuthenticated = false
    vi.mocked(notificationsModule.getPermissionsAsync).mockResolvedValue(
      createPermissionResponse('granted'),
    )

    await renderHarness()
    await flush()

    let outcome = true
    await TestRenderer.act(async () => {
      outcome = (await latestResult?.disablePushNotifications()) ?? true
    })

    expect(outcome).toBe(false)
    expect(latestResult?.registrationStatus).toBe('sync-failed')
    expect(fetchMock).not.toHaveBeenCalledWith(
      apiUrl(API.notifications.unsubscribe),
      expect.anything(),
    )
  })

  it('routes a tapped notification to a safe in-app path and ignores external URLs', async () => {
    let responseListener: ((response: unknown) => void) | null = null
    vi.mocked(notificationsModule.addNotificationResponseReceivedListener).mockImplementation(
      (listener) => {
        responseListener = listener as unknown as (response: unknown) => void
        return { remove: vi.fn() }
      },
    )

    await renderHarness()
    await flush()

    const notify = responseListener as unknown as (response: unknown) => void
    expect(notify).toBeTypeOf('function')

    const buildResponse = (url: unknown) => ({
      notification: { request: { content: { data: { url } } } },
    })

    await TestRenderer.act(() => {
      notify(buildResponse('/social'))
    })
    expect(router.push).not.toHaveBeenCalled()

    await TestRenderer.act(() => {
      notify(buildResponse('https://evil.example'))
      notify(buildResponse('//evil.example'))
      notify({ notification: { request: { content: {} } } })
    })
    expect(router.push).not.toHaveBeenCalled()
  })

  it.each([
    ['/chat', '/', true],
    ['/calendar-sync', '/calendar', false],
    ['/calendar-sync?mode=review', '/calendar?mode=review', false],
    ['/streak', '/progress/streak', false],
    ['/achievements?earned=latest', '/progress/achievements?earned=latest', false],
    ['/insights?range=year', '/progress?range=year', false],
    ['/retrospective/year', '/progress', false],
    ['/', '/', false],
    ['/calendar', '/calendar', false],
    ['/progress', '/progress', false],
    ['/streak?source=push#freezes', '/progress/streak?source=push#freezes', false],
    ['/progress/streak', '/progress/streak', false],
    ['/progress/goals', '/progress/goals', false],
    ['/progress/achievements', '/progress/achievements', false],
    ['/goals?status=Active', '/progress/goals?status=Active', false],
    ['/progress?wrapped=month&year=2026&month=8', '/wrapped?period=month&year=2026&month=8', false],
    ['/profile', '/profile', false],
  ])('routes the accepted push %s and applies its Astra overlay intent', async (url, destination, opensAstra) => {
    useUIStore.getState().setAstraConversationOpen(true)
    await renderHarness()
    await flush()
    const listener = vi.mocked(notificationsModule.addNotificationResponseReceivedListener).mock.calls.at(-1)![0]
    await TestRenderer.act(() => {
      listener({
        actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
        notification: {
          date: 1788670800000,
          request: {
            identifier: 'message-1', trigger: { type: 'push', channelId: null },
            content: { title: 'Reminder', data: { url } },
          },
        },
      } as unknown as Parameters<typeof listener>[0])
    })
    await flush()
    expect(router.push).toHaveBeenCalledWith(destination)
    expect(useUIStore.getState().astraConversationOpen).toBe(opensAstra)
  })

  it('routes the Wrapped response that launched the app before listener registration', async () => {
    vi.mocked(notificationsModule.getLastNotificationResponse).mockReturnValue(
      createNotificationResponse('wrapped-startup', '/progress?wrapped=month&year=2026&month=8'),
    )

    await renderHarness()
    await flush()

    expect(router.push).toHaveBeenCalledWith('/wrapped?period=month&year=2026&month=8')
  })

  it('keeps a startup proactive push pending until the account signs in', async () => {
    mocks.auth.isAuthenticated = false
    mocks.auth.user = null
    const response = createNotificationResponse('proactive-login', '/chat')
    vi.mocked(notificationsModule.getLastNotificationResponse).mockReturnValue(response)
    vi.mocked(notificationsModule.clearLastNotificationResponse).mockImplementation(() => {
      vi.mocked(notificationsModule.getLastNotificationResponse).mockReturnValue(null)
    })
    const renderer = await renderHarness()
    await flush()
    expect(router.push).not.toHaveBeenCalled()
    expect(useUIStore.getState().astraConversationOpen).toBe(false)
    expect(notificationsModule.clearLastNotificationResponse).not.toHaveBeenCalled()
    mocks.auth.isAuthenticated = true
    mocks.auth.user = { userId: 'user-1' }
    await TestRenderer.act(() => {
      renderer.update(<PushNotificationsProvider><Harness /></PushNotificationsProvider>)
    })
    await flush()
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/')
    expect(useUIStore.getState().astraConversationOpen).toBe(true)
    expect(notificationsModule.clearLastNotificationResponse).toHaveBeenCalledTimes(1)
    await TestRenderer.act(() => renderer.update(<></>))
  })

  it('navigates once when startup recovery and the live listener receive the same response', async () => {
    const response = createNotificationResponse(
      'wrapped-duplicate',
      '/progress?wrapped=month&year=2026&month=8',
    )
    vi.mocked(notificationsModule.getLastNotificationResponse).mockReturnValue(response)

    await renderHarness()
    await flush()
    const listener = vi.mocked(
      notificationsModule.addNotificationResponseReceivedListener,
    ).mock.calls.at(-1)![0]
    await TestRenderer.act(() => listener(response))

    expect(notificationsModule.getLastNotificationResponse).toHaveBeenCalledTimes(1)
    expect(router.push).toHaveBeenCalledTimes(1)
    expect(router.push).toHaveBeenCalledWith('/wrapped?period=month&year=2026&month=8')
  })

  it('does not replay a handled startup response after the provider remounts', async () => {
    const response = createNotificationResponse(
      'wrapped-retry',
      '/progress?wrapped=month&year=2026&month=8',
    )
    vi.mocked(notificationsModule.getLastNotificationResponse).mockReturnValue(response)
    vi.mocked(notificationsModule.clearLastNotificationResponse).mockImplementation(() => {
      vi.mocked(notificationsModule.getLastNotificationResponse).mockReturnValue(null)
    })

    const firstRenderer = await renderHarness()
    await flush()
    await TestRenderer.act(() => firstRenderer.update(
      <PushNotificationsProvider key="retry">
        <Harness />
      </PushNotificationsProvider>,
    ))
    await flush()

    expect(notificationsModule.clearLastNotificationResponse).toHaveBeenCalledTimes(1)
    expect(router.push).toHaveBeenCalledTimes(1)
    expect(router.push).toHaveBeenCalledWith('/wrapped?period=month&year=2026&month=8')
  })

  it('navigates for a startup response followed by a different live response', async () => {
    const startupResponse = createNotificationResponse(
      'wrapped-startup',
      '/progress?wrapped=month&year=2026&month=8',
    )
    vi.mocked(notificationsModule.getLastNotificationResponse).mockReturnValue(startupResponse)

    await renderHarness()
    await flush()
    const listener = vi.mocked(
      notificationsModule.addNotificationResponseReceivedListener,
    ).mock.calls.at(-1)![0]
    await TestRenderer.act(() => listener(createNotificationResponse('chat-live', '/chat')))
    await flush()

    expect(router.push).toHaveBeenNthCalledWith(
      1,
      '/wrapped?period=month&year=2026&month=8',
    )
    expect(router.push).toHaveBeenNthCalledWith(2, '/')
    expect(useUIStore.getState().astraConversationOpen).toBe(true)
  })

  it('reports unsupported and no-ops the actions when the module is unavailable', async () => {
    pushNotificationsModule.__setNotificationsModuleForTests(null)

    await renderHarness()
    await flush()

    expect(latestResult?.isSupported).toBe(false)
    expect(latestResult?.registrationStatus).toBe('unsupported')

    let requestOutcome = true
    let disableOutcome = true
    await TestRenderer.act(async () => {
      requestOutcome = (await latestResult?.requestPermission()) ?? true
      disableOutcome = (await latestResult?.disablePushNotifications()) ?? true
    })

    expect(requestOutcome).toBe(false)
    expect(disableOutcome).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('best-effort unsubscribes the current device token during logout', async () => {
    await pushNotificationsModule.unsubscribePushToken()

    expect(fetchMock).toHaveBeenCalledWith(
      apiUrl(API.notifications.unsubscribe),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ endpoint: 'native-token', p256dh: 'fcm', auth: 'install-push-secret' }),
      }),
    )
  })

  it('retries a transient native-token failure before unsubscribing', async () => {
    vi.mocked(notificationsModule.getDevicePushTokenAsync).mockReset()
    vi.mocked(notificationsModule.getDevicePushTokenAsync)
      .mockRejectedValueOnce(new Error('transient'))
      .mockResolvedValue({ type: 'fcm', data: 'native-token' })

    await pushNotificationsModule.unsubscribePushToken()

    expect(notificationsModule.getDevicePushTokenAsync).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenCalledWith(
      apiUrl(API.notifications.unsubscribe),
      expect.anything(),
    )
  })

  it('swallows a token lookup failure during logout without calling the backend', async () => {
    vi.mocked(notificationsModule.getDevicePushTokenAsync).mockReset()
    vi.mocked(notificationsModule.getDevicePushTokenAsync).mockRejectedValue(new Error('no token'))

    await expect(pushNotificationsModule.unsubscribePushToken()).resolves.toBeUndefined()

    expect(fetchMock).not.toHaveBeenCalledWith(
      apiUrl(API.notifications.unsubscribe),
      expect.anything(),
    )
  })
  it('handles repeat Done without opening the app', async () => {
    await renderHarness()
    await flush()
    fetchMock.mockClear()
    const response = createNotificationResponse('repeat-done', '/habits/habit-1')
    response.actionIdentifier = 'done'
    response.notification.request.content.data = { url: '/habits/habit-1', habitId: 'habit-1', reminderAtUtc: '2026-10-28T04:00:00Z', doneToken: 'one-use' }
    const listener = vi.mocked(notificationsModule.addNotificationResponseReceivedListener).mock.calls.at(-1)![0]
    await TestRenderer.act(() => { listener(response); listener(response) })
    await flush()
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(apiUrl('/api/reminders/done'), expect.objectContaining({ method: 'POST', body: JSON.stringify({ token: 'one-use' }) }))
    expect(router.push).not.toHaveBeenCalled()
  })

  it('reads the habit list again only after the running habit write when repeat Done ends', async () => {
    await renderHarness()
    await flush()
    const listKey = habitKeys.list({ dateFrom: '2026-10-28', dateTo: '2026-10-28' })
    queryClient.setQueryData(listKey, [])
    queryClient.setQueryData(notificationKeys.lists(), { items: [], unreadCount: 0 })
    let endWrite!: () => void
    const write = new MutationObserver(queryClient, { mutationKey: habitListMutationKey, mutationFn: () => new Promise<void>((resolve) => { endWrite = resolve }) }).mutate()
    const response = createNotificationResponse('repeat-done-write', '/habits/habit-1')
    response.actionIdentifier = 'done'
    response.notification.request.content.data = { url: '/habits/habit-1', habitId: 'habit-1', reminderAtUtc: '2026-10-28T04:00:00Z', doneToken: 'one-use' }
    const listener = vi.mocked(notificationsModule.addNotificationResponseReceivedListener).mock.calls.at(-1)![0]
    await TestRenderer.act(() => { listener(response) })
    await flush()
    expect(queryClient.getQueryState(notificationKeys.lists())?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(false)
    endWrite()
    await write
    await flush()
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true)
  })

  it('opens habit detail when a recovery notification is tapped', async () => {
    await renderHarness()
    await flush()
    const listener = vi.mocked(notificationsModule.addNotificationResponseReceivedListener).mock.calls.at(-1)![0]
    await TestRenderer.act(() => listener(createNotificationResponse('recovery', '/habits/habit-1')))
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/habits/habit-1')
  })

  it('posts recovery on failed repeat Done and opens detail when that recovery is tapped', async () => {
    await renderHarness()
    await flush()
    fetchMock.mockClear()
    vi.mocked(notificationsModule.scheduleNotificationAsync).mockClear()
    fetchMock.mockRejectedValueOnce(new TypeError('Offline'))
    const response = createNotificationResponse('repeat-recovery', '/')
    response.actionIdentifier = 'done'
    response.notification.request.content.data = { habitId: 'habit-1', reminderAtUtc: '2026-10-28T04:00:00Z', doneToken: 'expired' }
    const listener = vi.mocked(notificationsModule.addNotificationResponseReceivedListener).mock.calls.at(-1)![0]
    await TestRenderer.act(() => listener(response))
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(router.push).not.toHaveBeenCalled()
    expect(notificationsModule.scheduleNotificationAsync).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ identifier: 'repeat-recovery', content: expect.objectContaining({ data: expect.objectContaining({ url: '/habits/habit-1' }) }) }))
    const recovery = createNotificationResponse('repeat-recovery', '/habits/habit-1')
    recovery.notification.request.content.data = { url: '/habits/habit-1', reminderAtUtc: '2026-10-28T04:00:00Z' }
    await TestRenderer.act(() => listener(recovery))
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/habits/habit-1')
  })

  it('opens later repeat occurrences that reuse the same notification identifier', async () => {
    await renderHarness()
    await flush()
    const listener = vi.mocked(notificationsModule.addNotificationResponseReceivedListener).mock.calls.at(-1)![0]
    for (const reminderAtUtc of ['2026-10-28T04:00:00Z', '2026-10-28T04:30:00Z']) {
      const response = createNotificationResponse('orbit-repeat-habit', '/')
      response.notification.request.content.data = { url: '/', habitId: 'habit-1', reminderAtUtc, doneToken: 'one-use' }
      await TestRenderer.act(() => listener(response))
    }
    expect(router.push).toHaveBeenCalledTimes(2)
    expect(router.push).toHaveBeenLastCalledWith('/habits/habit-1')
  })

})
