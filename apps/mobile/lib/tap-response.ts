import * as Sentry from '@sentry/react-native'
import { observeTapResponse } from '@orbit/shared/utils/tap-response'

export function startTapResponse(): void {
  if (typeof PerformanceObserver === 'undefined') return
  observeTapResponse({
    // WHY: the React Native typings of `PerformanceObserver` omit the `event` type that React Native 0.83 and later ship, https://reactnative.dev/blog/2025/12/10/react-native-0.83
    createObserver: (callback) => new PerformanceObserver((list) => callback(list)) as never,
    startSpan: Sentry.startInactiveSpan,
    timeOrigin: performance.timeOrigin,
    platform: 'mobile',
  })
}
