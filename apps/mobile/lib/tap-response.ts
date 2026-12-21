import * as Sentry from '@sentry/react-native'
import { observeTapResponse, type EventTimingObserver } from '@orbit/shared/utils/tap-response'

export function startTapResponse(): void {
  if (typeof PerformanceObserver === 'undefined') return
  observeTapResponse({
    tapEvent: 'touchend',
    // WHY: The native buffer outlives a reload of the JavaScript, such as an update, so it gives old taps again, https://github.com/facebook/react-native/blob/main/packages/react-native/ReactCommon/react/performance/timeline/PerformanceEntryReporter.cpp
    buffered: false,
    // WHY: The React Native types leave out the `event` entry that the runtime has, https://reactnative.dev/blog/2025/12/10/react-native-0.83
    createObserver: (onEntries) => new PerformanceObserver((list) => onEntries(list.getEntries())) as InstanceType<typeof PerformanceObserver> & EventTimingObserver,
    startSpan: Sentry.startInactiveSpan,
  })
}
