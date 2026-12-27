import { vi } from 'vitest'

type NotificationsModule = typeof import('expo-notifications')
export type PushPermissionResponse = Awaited<ReturnType<NotificationsModule['getPermissionsAsync']>>

export function createPushPermissionResponse(
  status: 'granted' | 'denied' | 'undetermined',
  canAskAgain = true,
): PushPermissionResponse {
  return {
    status: status as PushPermissionResponse['status'],
    granted: status === 'granted',
    canAskAgain,
  } as PushPermissionResponse
}

export function createAsyncStorageMapMock(storage: Map<string, string>) {
  return {
    default: {
      getItem: vi.fn((key: string) => Promise.resolve(storage.get(key) ?? null)),
      setItem: vi.fn((key: string, value: string) => {
        storage.set(key, value)
        return Promise.resolve()
      }),
      removeItem: vi.fn((key: string) => {
        storage.delete(key)
        return Promise.resolve()
      }),
    },
  }
}

export function createReactNativePushEnvironmentMock(
  actual: typeof import('react-native'),
  getPlatform: () => string,
  registerAppStateListener: (listener: (state: string) => void) => () => void,
): Record<string, unknown> {
  return {
    ...actual,
    Platform: {
      ...actual.Platform,
      get OS() {
        return getPlatform()
      },
    },
    AppState: {
      addEventListener: vi.fn((_eventName: string, listener: (state: string) => void) => {
        const unregister = registerAppStateListener(listener)
        return { remove: vi.fn(unregister) }
      }),
    },
  }
}

export function createExpoConstantsMock(constants: {
  appOwnership: string
  executionEnvironment: string
  expoGoConfig: { name: string }
  expoConfig: Record<string, unknown>
  easConfig: Record<string, unknown>
}) {
  return {
    __esModule: true,
    default: constants,
    appOwnership: constants.appOwnership,
    expoConfig: constants.expoConfig,
    easConfig: constants.easConfig,
  }
}

export function createExpoDeviceMock(device: { isDevice: boolean }) {
  return {
    __esModule: true,
    default: device,
    get isDevice() {
      return device.isDevice
    },
  }
}
