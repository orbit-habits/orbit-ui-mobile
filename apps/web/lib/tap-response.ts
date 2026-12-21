import * as Sentry from '@sentry/nextjs'
import { observeTapResponse } from '@orbit/shared/utils/tap-response'

export function startTapResponse(): void {
  if (typeof PerformanceObserver === 'undefined') return
  observeTapResponse({
    createObserver: (callback) => new PerformanceObserver((list) => callback(list)),
    startSpan: Sentry.startInactiveSpan,
    timeOrigin: performance.timeOrigin,
    platform: 'web',
  })
}
