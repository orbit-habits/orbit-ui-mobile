import * as Sentry from '@sentry/react-native'
import type { Breadcrumb, ErrorEvent } from '@sentry/react-native'
import { isExpectedApiClientError } from '@orbit/shared/utils/expected-api-error'
import { sampleOrbitSpan } from '@orbit/shared/utils/tap-response'
import { startTodayLaunch } from './today-launch'
import { startTapResponse } from './tap-response'
import { scrubAuthNavigation, scrubSpanEvent } from '@orbit/shared/utils/auth-navigation-privacy'
import { titleSentryEventByContent } from '@orbit/shared/utils/sentry-event-title'

const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN

export function beforeBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb {
  if (breadcrumb.category !== 'touch' && !breadcrumb.category?.startsWith('ui.')) return breadcrumb
  const { message: _message, data: _data, ...safe } = breadcrumb
  return safe
}

/**
 * Strips PII from a Sentry event before it leaves the device: removes the user's email, username,
 * and IP, redacts auth headers and request bodies from HTTP breadcrumbs, and drops console
 * breadcrumbs (which can echo tokens or chat content). The SecureStore auth/refresh tokens are
 * never attached in the first place; this is defense-in-depth for anything that slips into context.
 */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.user) {
    delete event.user.email
    delete event.user.username
    delete event.user.ip_address
  }

  if (event.breadcrumbs) {
    const scrubbed: NonNullable<ErrorEvent['breadcrumbs']> = []
    for (const breadcrumb of event.breadcrumbs) {
      if (breadcrumb.category === 'console') continue
      if (breadcrumb.category === 'touch' || breadcrumb.category?.startsWith('ui.')) {
        scrubbed.push(beforeBreadcrumb(breadcrumb))
        continue
      }
      if (breadcrumb.category === 'http' && breadcrumb.data) {
        const scrubbedData = { ...breadcrumb.data }
        delete scrubbedData.Authorization
        delete scrubbedData.authorization
        delete scrubbedData.request_body
        scrubbed.push({ ...breadcrumb, data: scrubbedData })
      } else {
        scrubbed.push(breadcrumb)
      }
    }
    event.breadcrumbs = scrubbed
  }

  return titleSentryEventByContent(scrubAuthNavigation(event))
}

/** Sentry `beforeSend` hook: drops expected ApiClientErrors, then scrubs PII from everything else. */
export function beforeSendEvent(event: ErrorEvent, hint: { originalException?: unknown }): ErrorEvent | null {
  if (isExpectedApiClientError(hint.originalException)) return null
  return scrubEvent(event)
}

/**
 * Installs the Sentry React Native SDK with PII scrubbing. No-ops when EXPO_PUBLIC_SENTRY_DSN is
 * unset so local/dev builds without a DSN run with Sentry disabled instead of erroring.
 */
export function initSentry(): void {
  Sentry.init({
    dsn,
    enabled: Boolean(dsn),
    environment: process.env.EXPO_PUBLIC_SENTRY_ENVIRONMENT || 'production',
    sendDefaultPii: false,
    tracesSampler: sampleOrbitSpan,
    beforeSend: beforeSendEvent,
    beforeBreadcrumb,
    beforeSendTransaction: scrubSpanEvent,
  })
  startTodayLaunch()
  startTapResponse()
}

/**
 * Reports a caught error to Sentry. Used by the root render-error boundary so a crash that the
 * boundary recovers from is still captured.
 */
export function captureError(error: unknown): void {
  Sentry.captureException(error)
}
