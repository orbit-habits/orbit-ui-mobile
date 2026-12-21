import * as Sentry from '@sentry/nextjs'
import { observeTapResponse } from '@orbit/shared/utils/tap-response'

export function startTapResponse(): void {
  if (typeof PerformanceObserver === 'undefined') return
  observeTapResponse({
    tapEvent: 'click',
    buffered: true,
    createObserver: (onEntries) => new PerformanceObserver((list) => onEntries(list.getEntries())),
    startSpan: Sentry.startInactiveSpan,
  })
}
