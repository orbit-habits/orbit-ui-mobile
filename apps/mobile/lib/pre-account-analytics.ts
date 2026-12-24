import AsyncStorage from '@react-native-async-storage/async-storage'
import { Platform } from 'react-native'
import { PostHog } from 'posthog-react-native'
import {
  createPreAccountSession,
  type PreAccountEvent,
  type PreAccountSession,
  type PreAccountTransport,
} from '@orbit/shared/utils'
import { getAppVersion } from '@/lib/app-version'
import { getAnalyticsOptOut, setPreAccountRelay } from '@/lib/posthog'

const OPENED_BEFORE_KEY = 'opened-before'

async function isFirstOpening(): Promise<boolean> {
  const first = (await AsyncStorage.getItem(OPENED_BEFORE_KEY)) === null
  if (first) await AsyncStorage.setItem(OPENED_BEFORE_KEY, 'true')
  return first
}

function connectMobileTransport(): Promise<PreAccountTransport | null> {
  const key = process.env.EXPO_PUBLIC_POSTHOG_KEY
  if (!key) return Promise.resolve(null)
  const client = new PostHog(key, {
    host: 'https://us.i.posthog.com',
    persistence: 'memory',
    personProfiles: 'never',
    flushAt: 1,
    disableRemoteFeatureFlags: true,
    preloadFeatureFlags: false,
    enableSessionReplay: false,
    captureAppLifecycleEvents: false,
  })
  const platform = { platform: Platform.OS, app_version: getAppVersion() ?? 'unknown' }
  return Promise.resolve({
    capture: (event: PreAccountEvent) => {
      void client.capture(event.name, { ...event.properties, ...platform })
    },
    stop: () => {
      void client.flush()
        .then(() => { client.reset() })
        .then(() => client.shutdown())
        .catch(() => {
          // WHY: The count has ended and this client keeps its state in memory, so a failure only loses the last events: https://github.com/thomasluizon/orbit-tickets/issues/2704
        })
    },
  })
}

/** The count before the account. Its client keeps all state in memory and makes no person profile, so it stores no identifier on the device. Each opening of the app makes a new random name. The device keeps only a yes or no mark, so the first opening after an install counts once. */
export const preAccountSession: PreAccountSession = createPreAccountSession({
  isOptedOut: getAnalyticsOptOut,
  isFirstOpening,
  connect: connectMobileTransport,
})

/** Starts the count of this opening, and joins it to the steps that the guided flows report. */
export function openPreAccount(): void {
  preAccountSession.open()
  setPreAccountRelay(preAccountSession)
}
