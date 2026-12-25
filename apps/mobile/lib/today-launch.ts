import * as Sentry from '@sentry/react-native'
import { startTodayLaunchTiming } from '@orbit/shared/utils/today-launch'
import { readNativeStart } from './native-start'

let finishLaunch: ((fromCache: boolean, empty: boolean) => void) | undefined

export function startTodayLaunch(): void {
  const nativeStart = readNativeStart()
  finishLaunch = startTodayLaunchTiming(
    Sentry.startInactiveSpan, (nativeStart ?? Date.now()) / 1000, nativeStart === null ? 'javascript' : 'native',
  )
}

export function finishTodayLaunch(fromCache: boolean, empty: boolean): void {
  finishLaunch?.(fromCache, empty)
}
