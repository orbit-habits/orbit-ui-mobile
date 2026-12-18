import * as Sentry from '@sentry/nextjs'
import { watchTapResponse } from '@orbit/shared/utils/tap-response'

export function startTapResponse(): void {
  watchTapResponse(globalThis.PerformanceObserver, Sentry.startInactiveSpan, ['pointerdown', 'pointerup', 'click'])
}
