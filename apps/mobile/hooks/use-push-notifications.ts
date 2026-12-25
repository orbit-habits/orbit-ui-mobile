import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { AppState, Platform } from 'react-native'
import * as Device from 'expo-device'
import { isRunningInExpoGo } from 'expo'
import { useRouter } from 'expo-router'
import { API } from '@orbit/shared/api'
import { schemes } from '@orbit/shared/theme'
import {
  getNotificationDestination,
  type NativePushRegistrationStatus,
} from '@orbit/shared/utils'
import { i18n } from '@/lib/i18n'
import { getPushSecret } from '@/lib/secure-store'
import { apiClient } from '@/lib/api-client'
import { queryClient } from '@/lib/query-client'
import { invalidateNotificationList } from '@/lib/notification-cache-helpers'
import {
  normalizePermissionStatus,
  type NotificationPermissionStatus,
  type NotificationPermissionsResponse,
} from '@/lib/push-notification-permissions'
import { handleRepeatReminderAction } from '@/lib/repeat-reminder-action'
import * as Sentry from '@sentry/react-native'
import { useAuthStore } from '@/stores/auth-store'
import { hasPushSubscriptionCapacity } from '@/hooks/use-push-subscriptions'
import { useUIStore } from '@/stores/ui-store'
import { openCurrentProactiveItem } from '@/lib/proactive-item'
import { habitKeys, proactiveKeys, refetchHabitLists } from '@orbit/shared/query'
import { getAccountId } from '@/lib/account-scope'
import { getAccountGeneration, getSessionEpoch } from '@/lib/session-epoch'

interface ExpoNotificationResponse {
  actionIdentifier?: string
  notification: {
    request: {
      identifier: string
      content?: {
        data?: Record<string, unknown>
      }
    }
  }
}

interface ExpoNotificationsModule {
  AndroidImportance: {
    MAX: number
  }
  setBadgeCountAsync?: (badgeCount: number) => Promise<boolean>
  setNotificationHandler: (handler: {
    handleNotification: () => Promise<{
      shouldShowAlert: boolean
      shouldPlaySound: boolean
      shouldSetBadge: boolean
      shouldShowBanner: boolean
      shouldShowList: boolean
    }>
  }) => void
  setNotificationChannelAsync: (
    channelId: string,
    options: Record<string, unknown>,
  ) => Promise<void>
  getPermissionsAsync: () => Promise<NotificationPermissionsResponse>
  requestPermissionsAsync: () => Promise<NotificationPermissionsResponse>
  getExpoPushTokenAsync: (options: { projectId: string }) => Promise<{ data: string }>
  getDevicePushTokenAsync: () => Promise<{ type?: string; data: string }>
  unregisterForNotificationsAsync: () => Promise<void>
  getLastNotificationResponse: () => ExpoNotificationResponse | null
  clearLastNotificationResponse: () => void
  addNotificationResponseReceivedListener: (
    listener: (response: ExpoNotificationResponse) => void,
  ) => { remove: () => void }
  addNotificationReceivedListener: (listener: () => void) => { remove: () => void }
  addPushTokenListener: (listener: (token: { type: string; data: string }) => void) => { remove: () => void }
}
type PushRegistrationStatus = NativePushRegistrationStatus

interface UsePushNotificationsReturn {
  expoPushToken: string | null
  error: string | null
  isEnabled: boolean
  isRegistered: boolean
  isLoading: boolean
  isSupported: boolean
  permissionStatus: NotificationPermissionStatus | null
  permissionCanAskAgain: boolean
  registrationStatus: PushRegistrationStatus
  disablePushNotifications: () => Promise<boolean>
  requestFirstUsePermission: (isCurrent?: () => boolean) => Promise<void>
  requestPermission: () => Promise<boolean>
  requestPermissionOutcome: (registerDevice?: boolean, isCurrent?: () => boolean) => Promise<PushPermissionOutcome>
  refreshPermissionStatus: () => Promise<void>
}

export type PushPermissionOutcome = 'granted' | 'denied' | 'unsupported' | 'failed'

const PUSH_PERMISSION_ASKED_STORAGE_KEY = 'orbit:push-permission-asked'

const PushNotificationsContext = createContext<UsePushNotificationsReturn | null>(null)

interface ActiveRegistration {
  userId: string | null
  accountId: string | null
  accountGeneration: number
  sessionEpoch: number
  isCurrent?: () => boolean
  promise: Promise<boolean>
}

let activeRegistration: ActiveRegistration | null = null

function canReuseRegistration(
  registration: ActiveRegistration | null,
  userId: string | null,
  accountId: string | null,
  accountGeneration: number,
  sessionEpoch: number,
  isCurrent?: () => boolean,
): registration is ActiveRegistration {
  return registration?.userId === userId
    && registration.accountId === accountId
    && registration.accountGeneration === accountGeneration
    && registration.sessionEpoch === sessionEpoch
    && registration.isCurrent?.() !== false
    && isCurrent?.() !== false
}

function ownsPushRegistration(userId: string | null, stillCurrent: () => boolean): boolean {
  return (useAuthStore.getState().user?.userId ?? null) === userId && stillCurrent()
}
const PUSH_DISABLED_STORAGE_KEY_PREFIX = 'orbit_push_disabled'

function hasFunctionProperty(value: object, key: string): boolean {
  return key in value && typeof Reflect.get(value, key) === 'function'
}

function isExpoNotificationsModule(value: unknown): value is ExpoNotificationsModule {
  if (!value || typeof value !== 'object') return false

  return (
    hasFunctionProperty(value, 'setNotificationHandler') &&
    hasFunctionProperty(value, 'setNotificationChannelAsync') &&
    hasFunctionProperty(value, 'getPermissionsAsync') &&
    hasFunctionProperty(value, 'requestPermissionsAsync') &&
    hasFunctionProperty(value, 'getExpoPushTokenAsync') &&
    hasFunctionProperty(value, 'getDevicePushTokenAsync') &&
    hasFunctionProperty(value, 'unregisterForNotificationsAsync') &&
    hasFunctionProperty(value, 'getLastNotificationResponse') &&
    hasFunctionProperty(value, 'clearLastNotificationResponse') &&
    hasFunctionProperty(value, 'addNotificationReceivedListener') &&
    hasFunctionProperty(value, 'addPushTokenListener') &&
    hasFunctionProperty(value, 'addNotificationResponseReceivedListener')
  )
}

function getModuleDefaultExport(value: object): unknown {
  if (!('default' in value)) return null
  return Reflect.get(value, 'default')
}

declare const require: (id: string) => unknown

function getNotificationsModule(): ExpoNotificationsModule | null {
  if (isRunningInExpoGo()) return null

  try {
    const requiredModule = require('expo-notifications')
    if (isExpoNotificationsModule(requiredModule)) {
      return requiredModule
    }

    if (requiredModule && typeof requiredModule === 'object') {
      const defaultExport = getModuleDefaultExport(requiredModule)
      if (isExpoNotificationsModule(defaultExport)) {
        return defaultExport
      }
    }

    return null
  } catch {
    return null
  }
}

let notificationsModule: ExpoNotificationsModule | null = getNotificationsModule()

export function __setNotificationsModuleForTests(nextModule: unknown): void {
  notificationsModule = isExpoNotificationsModule(nextModule) ? nextModule : null
}

function isPhysicalDevice(): boolean {
  if (typeof Device.isDevice === 'boolean') {
    return Device.isDevice
  }

  if (!('default' in Device)) return false
  const defaultExport = Reflect.get(Device, 'default')
  if (!defaultExport || typeof defaultExport !== 'object') return false
  return Reflect.get(defaultExport, 'isDevice') === true
}

function canReceiveNativePush(): boolean {
  return Platform.OS === 'ios' || isPhysicalDevice()
}

function isGrantedStatus(status: string): status is 'granted' {
  return status === 'granted'
}

if (notificationsModule) {
  notificationsModule.setNotificationHandler({
    handleNotification: () => Promise.resolve({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  })
}

async function ensureAndroidChannel(): Promise<void> {
  if (!notificationsModule || Platform.OS !== 'android') return
  await notificationsModule.setNotificationChannelAsync('default', {
    name: i18n.t('notifications.channel.default'),
    importance: notificationsModule.AndroidImportance.MAX,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: schemes.orange.accent.dark.primary,
  })
}

async function readOrRequestNativePermission(
  notifications: ExpoNotificationsModule,
  firstUse: boolean,
  isCurrent?: () => boolean,
) {
  await ensureAndroidChannel()
  const permissions = await notifications.getPermissionsAsync()
  const status = normalizePermissionStatus(permissions)
  if ((firstUse && status !== 'undetermined') || status === 'granted' || permissions.canAskAgain === false) {
    return { permissions, asked: false }
  }
  if (isCurrent?.() === false) return null
  await AsyncStorage.setItem(PUSH_PERMISSION_ASKED_STORAGE_KEY, '1')
  if (isCurrent?.() === false) {
    await AsyncStorage.removeItem(PUSH_PERMISSION_ASKED_STORAGE_KEY)
    return null
  }
  try {
    return { permissions: await notifications.requestPermissionsAsync(), asked: true }
  } catch (error: unknown) {
    await AsyncStorage.removeItem(PUSH_PERMISSION_ASKED_STORAGE_KEY)
    throw error
  }
}

async function delay(ms: number): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

async function getCurrentPushToken(): Promise<string | null> {
  if (!notificationsModule || !canReceiveNativePush() || (Platform.OS !== 'android' && Platform.OS !== 'ios')) return null

  await ensureAndroidChannel()
  let lastError: unknown = null

  for (const retryDelayMs of [0, 750]) {
    if (retryDelayMs > 0) {
      await delay(retryDelayMs)
    }

    try {
      const tokenData = await notificationsModule.getDevicePushTokenAsync()
      if (!tokenData.data) continue
      return tokenData.data
    } catch (err: unknown) {
      lastError = err
    }
  }

  if (lastError instanceof Error) {
    throw lastError
  }

  return null
}

async function buildNativePushPayload(token: string) {
  const transport = Platform.OS === 'ios' ? 'apns' : 'fcm'
  return {
    endpoint: token,
    p256dh: transport,
    auth: await getPushSecret(),
  }
}

async function sendTokenToBackend(token: string, isCurrent: () => boolean): Promise<void> {
  await apiClient(API.notifications.subscribe, {
    method: 'POST',
    body: JSON.stringify(await buildNativePushPayload(token)),
    isCurrent,
  })
}

async function replaceForeignPushToken(
  token: string,
  userId: string | null,
  stillCurrent: () => boolean,
  ownershipError: Error,
): Promise<string | null> {
  if (!ownsPushRegistration(userId, stillCurrent) || !notificationsModule) return null
  await notificationsModule.unregisterForNotificationsAsync()
  if (!ownsPushRegistration(userId, stillCurrent)) return null
  const replacementToken = await getCurrentPushToken()
  if (!replacementToken || replacementToken === token) throw ownershipError
  await sendTokenToBackend(replacementToken, stillCurrent)
  return replacementToken
}

async function removeTokenFromBackend(token: string): Promise<void> {
  await apiClient(API.notifications.unsubscribe, {
    method: 'POST',
    body: JSON.stringify(await buildNativePushPayload(token)),
  })
}

/**
 * Best-effort unsubscribe of this device's current push token from the backend.
 * Called during logout while the auth token is still present, so a shared device
 * stops receiving the prior user's pushes. Never throws — a failure must not
 * block sign-out.
 */
export async function unsubscribePushToken(): Promise<void> {
  let token: string | null = null
  try {
    token = await getCurrentPushToken()
  } catch {
    return
  }

  if (!token) return
  await removeTokenFromBackend(token)
}

function getPushDisabledStorageKey(userId: string | null): string {
  return userId
    ? `${PUSH_DISABLED_STORAGE_KEY_PREFIX}:${userId}`
    : PUSH_DISABLED_STORAGE_KEY_PREFIX
}

function usePushNotificationsController(): UsePushNotificationsReturn {
  const router = useRouter()
  const [expoPushToken, setExpoPushToken] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [permissionStatus, setPermissionStatus] = useState<NotificationPermissionStatus | null>(null)
  const [permissionCanAskAgain, setPermissionCanAskAgain] = useState(true)
  const [registrationStatus, setRegistrationStatus] = useState<PushRegistrationStatus>('idle')
  const [isRegistered, setIsRegistered] = useState(false)
  const handledNotificationResponseIdentifiers = useRef(new Set<string>())
  const loadingRequestId = useRef(0)
  const firstUseRequestPending = useRef(false)
  const pushTokenRef = useRef(expoPushToken)
  useEffect(() => { pushTokenRef.current = expoPushToken }, [expoPushToken])
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const userId = useAuthStore((s) => s.user?.userId ?? null)
  const isSupported = !!notificationsModule && canReceiveNativePush()
  const disabledStorageKey = getPushDisabledStorageKey(userId)

  const readDisabledPreference = useCallback(async (): Promise<boolean> => {
    try {
      return (await AsyncStorage.getItem(disabledStorageKey)) === '1'
    } catch {
      return false
    }
  }, [disabledStorageKey])

  const writeDisabledPreference = useCallback(async (disabled: boolean): Promise<void> => {
    try {
      if (disabled) {
        await AsyncStorage.setItem(disabledStorageKey, '1')
        return
      }
      await AsyncStorage.removeItem(disabledStorageKey)
    } catch (error) {
      Sentry.captureException(error, { tags: { operation: 'push_disabled_preference_write' } })
    }
  }, [disabledStorageKey])

  const syncRegistrationToken = useCallback(async (token: string, stillCurrent: () => boolean): Promise<boolean> => {
    try {
      let registeredToken = token
      try {
        await sendTokenToBackend(token, stillCurrent)
      } catch (error) {
        if (!(error instanceof Error) || !('code' in error)
          || error.code !== 'PUSH_ENDPOINT_OWNED_BY_OTHER_USER') {
          throw error
        }
        const replacementToken = await replaceForeignPushToken(token, userId, stillCurrent, error)
        if (!replacementToken) return false
        registeredToken = replacementToken
      }
      if (!ownsPushRegistration(userId, stillCurrent)) return false
      setExpoPushToken(registeredToken)
      await writeDisabledPreference(false)
      if (!stillCurrent()) return false
      setRegistrationStatus('registered')
      setIsRegistered(true)
      setError(null)
      return true
    } catch (err: unknown) {
      if (!stillCurrent()) return false
      setRegistrationStatus('sync-failed')
      setError(err instanceof Error ? err.message : i18n.t('settings.notifications.syncFailed'))
      return false
    }
  }, [userId, writeDisabledPreference])

  const registerAndSync = useCallback(async (isCurrent?: () => boolean): Promise<boolean> => {
    const accountId = getAccountId()
    const accountGeneration = getAccountGeneration()
    const sessionEpoch = getSessionEpoch()
    if (canReuseRegistration(activeRegistration, userId, accountId, accountGeneration, sessionEpoch, isCurrent)) {
      return activeRegistration.promise
    }

    const stillCurrent = () => getAccountId() === accountId
      && getAccountGeneration() === accountGeneration
      && getSessionEpoch() === sessionEpoch
      && isCurrent?.() !== false

    const registrationPromise = (async () => {
      if (!stillCurrent()) return false
      setRegistrationStatus('registering')
      setError(null)
      setIsRegistered(false)

      let token: string | null = null
      try {
        token = await getCurrentPushToken()
      } catch (err: unknown) {
        if (!stillCurrent()) return false
        setExpoPushToken(null)
        setRegistrationStatus('token-missing')
        setError(err instanceof Error ? err.message : i18n.t('settings.notifications.tokenMissing'))
        return false
      }
      if (!stillCurrent()) return false
      setExpoPushToken(token)

      if (!token) {
        setRegistrationStatus('token-missing')
        setError(i18n.t('settings.notifications.tokenMissing'))
        return false
      }

      if (!ownsPushRegistration(userId, stillCurrent)) return false
      if (!isAuthenticated) {
        setRegistrationStatus('idle')
        return false
      }

      const hasCapacity = await hasPushSubscriptionCapacity(token)
      if (!stillCurrent()) return false
      if (!hasCapacity) {
        setRegistrationStatus('disabled')
        setError(i18n.t('profile.settingsRows.pushDeviceLimit'))
        return false
      }
      if (!stillCurrent()) return false
      return syncRegistrationToken(token, stillCurrent)
    })()

    const registration = { userId, accountId, accountGeneration, sessionEpoch, isCurrent, promise: registrationPromise }
    activeRegistration = registration

    try {
      return await registrationPromise
    } finally {
      if (activeRegistration === registration) {
        activeRegistration = null
      }
    }
  }, [isAuthenticated, syncRegistrationToken, userId])

  const enablePushNotifications = useCallback(async (isCurrent?: () => boolean): Promise<boolean> => {
    if (isCurrent?.() === false) return false
    await writeDisabledPreference(false)
    if (isCurrent?.() === false) return false
    return registerAndSync(isCurrent)
  }, [registerAndSync, writeDisabledPreference])

  const syncGrantedPermission = useCallback(async (): Promise<void> => {
    const activeNotificationsModule = notificationsModule
    if (!isSupported || !activeNotificationsModule) {
      setPermissionStatus(null)
      setPermissionCanAskAgain(false)
      setExpoPushToken(null)
      setRegistrationStatus('unsupported')
      setIsRegistered(false)
      return
    }

    try {
      await ensureAndroidChannel()
      const permissions = await activeNotificationsModule.getPermissionsAsync()
      const status = normalizePermissionStatus(permissions)
      const isDisabledInOrbit = await readDisabledPreference()
      setPermissionStatus(status)
      setPermissionCanAskAgain(permissions.canAskAgain !== false)
      setError(null)

      if (status === 'denied') {
        setExpoPushToken(null)
        setRegistrationStatus('permission-denied')
        setIsRegistered(false)
        return
      }

      if (status !== 'granted') {
        setExpoPushToken(null)
        setRegistrationStatus('permission-undetermined')
        setIsRegistered(false)
        return
      }

      if (isDisabledInOrbit) {
        setRegistrationStatus('disabled')
        setIsRegistered(false)
        return
      }

      await registerAndSync()
    } catch (err: unknown) {
      setPermissionStatus(null)
      setPermissionCanAskAgain(false)
      setExpoPushToken(null)
      setRegistrationStatus('sync-failed')
      setIsRegistered(false)
      setError(err instanceof Error ? err.message : i18n.t('settings.notifications.syncFailed'))
    }
  }, [isSupported, readDisabledPreference, registerAndSync])

  const canRequestPermission = useCallback(async (registerDevice: boolean, firstUse: boolean, isCurrent?: () => boolean) => {
    if (firstUse && await AsyncStorage.getItem(PUSH_PERMISSION_ASKED_STORAGE_KEY) === '1') return false
    if (isCurrent?.() === false) return false
    if (!registerDevice) return true
    const hasCapacity = await hasPushSubscriptionCapacity(pushTokenRef.current)
    if (isCurrent?.() === false) return false
    if (!hasCapacity && !firstUse) setError(i18n.t('profile.settingsRows.pushDeviceLimit'))
    return hasCapacity
  }, [])

  const requestPermissionOutcome = useCallback(async (registerDevice = true, isCurrent?: () => boolean, firstUse = false): Promise<PushPermissionOutcome> => {
    const activeNotificationsModule = notificationsModule
    if (!isSupported || !activeNotificationsModule) {
      setPermissionStatus(null)
      setPermissionCanAskAgain(false)
      setRegistrationStatus('unsupported')
      setIsRegistered(false)
      return 'unsupported'
    }

    const requestId = ++loadingRequestId.current
    setIsLoading(true)
    setError(null)
    try {
      if (!await canRequestPermission(registerDevice, firstUse, isCurrent)) return 'failed'
      const result = await readOrRequestNativePermission(activeNotificationsModule, firstUse, isCurrent)
      if (!result || isCurrent?.() === false) return 'failed'
      const { permissions } = result
      const status = normalizePermissionStatus(permissions)
      setPermissionStatus(status)
      setPermissionCanAskAgain(permissions.canAskAgain !== false)
      if (status !== 'granted') {
        setExpoPushToken(null)
        setRegistrationStatus(status === 'denied' ? 'permission-denied' : 'permission-undetermined')
        setIsRegistered(false)
        return 'denied'
      }

      if (isCurrent?.() === false) return 'failed'
      if (firstUse && !result.asked) return 'granted'
      if (!registerDevice) return 'granted'
      return await enablePushNotifications(isCurrent) ? 'granted' : 'failed'
    } catch (err: unknown) {
      setRegistrationStatus('sync-failed')
      setIsRegistered(false)
      setError(err instanceof Error ? err.message : i18n.t('settings.notifications.syncFailed'))
      return 'failed'
    } finally {
      if (loadingRequestId.current === requestId) setIsLoading(false)
    }
  }, [canRequestPermission, enablePushNotifications, isSupported])

  const requestFirstUsePermission = useCallback(async (isCurrent?: () => boolean): Promise<void> => {
    if (!useAuthStore.getState().isAuthenticated || firstUseRequestPending.current) return
    const accountId = getAccountId()
    const generation = getAccountGeneration()
    const epoch = getSessionEpoch()
    const stillCurrent = () => useAuthStore.getState().isAuthenticated
      && getAccountId() === accountId && getAccountGeneration() === generation
      && getSessionEpoch() === epoch && isCurrent?.() !== false
    firstUseRequestPending.current = true
    try {
      await requestPermissionOutcome(true, stillCurrent, true)
    } finally {
      firstUseRequestPending.current = false
    }
  }, [requestPermissionOutcome])

  const requestPermission = useCallback(async (): Promise<boolean> => (
    await requestPermissionOutcome()
  ) === 'granted', [requestPermissionOutcome])

  const disablePushNotifications = useCallback(async (): Promise<boolean> => {
    if (!isSupported) {
      setPermissionStatus(null)
      setPermissionCanAskAgain(false)
      setRegistrationStatus('unsupported')
      setIsRegistered(false)
      return false
    }

    setIsLoading(true)
    setError(null)

    try {
      let token = expoPushToken

      if (!token) {
        try {
          token = await getCurrentPushToken()
        } catch (err: unknown) {
          setRegistrationStatus('token-missing')
          setError(err instanceof Error ? err.message : i18n.t('settings.notifications.tokenMissing'))
          return false
        }

        setExpoPushToken(token)
      }

      if (!token) {
        setRegistrationStatus('token-missing')
        setError(i18n.t('settings.notifications.tokenMissing'))
        return false
      }

      if (!isAuthenticated) {
        setRegistrationStatus('sync-failed')
        setError(i18n.t('settings.notifications.syncFailed'))
        return false
      }

      await removeTokenFromBackend(token)
      await writeDisabledPreference(true)
      setRegistrationStatus(permissionStatus === 'granted' ? 'disabled' : 'idle')
      setIsRegistered(false)
      setError(null)
      return true
    } catch (err: unknown) {
      setRegistrationStatus('sync-failed')
      setError(err instanceof Error ? err.message : i18n.t('settings.notifications.syncFailed'))
      return false
    } finally {
      setIsLoading(false)
    }
  }, [expoPushToken, isAuthenticated, isSupported, permissionStatus, writeDisabledPreference])

  useEffect(() => {
    void Promise.resolve().then(() => syncGrantedPermission())
  }, [syncGrantedPermission])

  useEffect(() => {
    if (Platform.OS !== 'ios' || !notificationsModule || !isAuthenticated || !isRegistered) return
    const accountId = getAccountId()
    const generation = getAccountGeneration()
    const epoch = getSessionEpoch()
    let active = true
    const stillCurrent = () => active && useAuthStore.getState().isAuthenticated
      && (useAuthStore.getState().user?.userId ?? null) === userId
      && getAccountId() === accountId && getAccountGeneration() === generation && getSessionEpoch() === epoch
    const subscription = notificationsModule.addPushTokenListener((token) => {
      if (!stillCurrent() || !token.data || token.data === pushTokenRef.current) return
      void readDisabledPreference().then(async (disabled) => {
        if (!disabled && stillCurrent()) await syncRegistrationToken(token.data, stillCurrent)
      }).catch((error: unknown) => {
        if (!stillCurrent()) return
        setRegistrationStatus('sync-failed')
        setError(error instanceof Error ? error.message : i18n.t('settings.notifications.syncFailed'))
      })
    })
    return () => { active = false; subscription.remove() }
  }, [isAuthenticated, isRegistered, readDisabledPreference, syncRegistrationToken, userId])

  useEffect(() => {
    if (isAuthenticated && isGrantedStatus(permissionStatus ?? '') && !isRegistered) {
      void Promise.resolve().then(() => syncGrantedPermission())
    }
  }, [isAuthenticated, isRegistered, permissionStatus, syncGrantedPermission])

  useEffect(() => {
    const activeNotificationsModule = notificationsModule
    if (!isSupported || !activeNotificationsModule) return undefined

    const appStateSubscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void refetchHabitLists(queryClient, { queryKey: habitKeys.all })
        void syncGrantedPermission()
      }
    })

    const routeNotificationResponse = (response: ExpoNotificationResponse) => {
      if (response.actionIdentifier === 'done') {
        activeNotificationsModule.clearLastNotificationResponse()
        void handleRepeatReminderAction(response).then(() => {
          void refetchHabitLists(queryClient, { queryKey: habitKeys.all })
          return queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] !== habitKeys.all[0] })
        }).catch(Sentry.captureException)
        return
      }
      if (!useAuthStore.getState().isAuthenticated) return
      const maybeUrl = response.notification.request.content?.data?.url
      if (typeof maybeUrl !== 'string') return
      const habitId = response.notification.request.content?.data?.habitId
      const destination = getNotificationDestination(maybeUrl, typeof habitId === 'string' ? habitId : null)
      if (!destination) return

      const reminderAtUtc = response.notification.request.content?.data?.reminderAtUtc
      const responseIdentifier = `${response.notification.request.identifier}:${typeof reminderAtUtc === 'string' ? reminderAtUtc : ''}`
      if (handledNotificationResponseIdentifiers.current.has(responseIdentifier)) return
      handledNotificationResponseIdentifiers.current.add(responseIdentifier)
      activeNotificationsModule.clearLastNotificationResponse()
      if (!destination.opensAstra) useUIStore.getState().setAstraConversationOpen(false)
      router.push(destination.url)
      if (destination.opensAstra) void openCurrentProactiveItem(queryClient)
    }

    const responseSubscription = activeNotificationsModule.addNotificationResponseReceivedListener(
      routeNotificationResponse,
    )
    const initialResponse = activeNotificationsModule.getLastNotificationResponse()
    if (initialResponse) routeNotificationResponse(initialResponse)
    const receivedSubscription = activeNotificationsModule.addNotificationReceivedListener(() => {
      void invalidateNotificationList(queryClient)
      void queryClient.invalidateQueries({ queryKey: proactiveKeys.current() })
    })

    return () => {
      appStateSubscription.remove()
      responseSubscription.remove()
      receivedSubscription.remove()
    }
  }, [isAuthenticated, isSupported, router, syncGrantedPermission])

  return {
    expoPushToken,
    error,
    isEnabled: isRegistered,
    isRegistered,
    isLoading,
    isSupported,
    permissionStatus,
    permissionCanAskAgain,
    registrationStatus,
    disablePushNotifications,
    requestPermission,
    requestFirstUsePermission,
    requestPermissionOutcome,
    refreshPermissionStatus: syncGrantedPermission,
  }
}

export function PushNotificationsProvider({
  children,
}: Readonly<{ children: ReactNode }>) {
  const pushNotifications = usePushNotificationsController()
  return createElement(
    PushNotificationsContext.Provider,
    { value: pushNotifications },
    children,
  )
}

export function usePushNotifications(): UsePushNotificationsReturn {
  const pushNotifications = useContext(PushNotificationsContext)
  if (!pushNotifications) {
    throw new Error('usePushNotifications must be used within PushNotificationsProvider')
  }
  return pushNotifications
}
