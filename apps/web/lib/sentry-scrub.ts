import type { ErrorEvent, EventHint } from '@sentry/nextjs'
import { isExpectedApiClientError } from '@orbit/shared/utils/expected-api-error'
import { scrubAuthNavigation } from '@orbit/shared/utils/auth-navigation-privacy'
import { titleSentryEventByContent } from '@orbit/shared/utils/sentry-event-title'

const SENSITIVE_HEADERS = new Set(['authorization', 'cookie', 'set-cookie'])

/**
 * Sentry `beforeSend` hook: drops expected, user-handled ApiClientErrors (see
 * {@link isExpectedApiClientError}) so they never reach Sentry, then scrubs PII from everything else.
 */
export function beforeSendEvent(event: ErrorEvent, hint: EventHint): ErrorEvent | null {
  if (isExpectedApiClientError(hint.originalException)) return null
  return scrubEvent(event)
}

/**
 * Strips PII from a Sentry event before it leaves the browser/server: removes the user's email,
 * username, and IP; drops auth/cookie request headers, all request cookies, and the request body
 * (which can carry the email submitted to the send-code/verify-code auth flows, habit names, or
 * chat content). The opaque user id, route, and HTTP method are retained as non-PII diagnostics.
 */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    const version = (window as Window & { __ORBIT_DESKTOP_VERSION__?: unknown }).__ORBIT_DESKTOP_VERSION__
    event.tags = { ...event.tags, desktop_shell_version: typeof version === 'string' ? version : 'unknown' }
  }
  if (event.user) {
    delete event.user.email
    delete event.user.username
    delete event.user.ip_address
  }

  event.breadcrumbs = event.breadcrumbs?.map((breadcrumb) => {
    if (!breadcrumb.category?.startsWith('ui.')) return breadcrumb
    const { message: _message, data: _data, ...safe } = breadcrumb
    return safe
  })

  if (event.request) {
    if (event.request.headers) {
      for (const key of Object.keys(event.request.headers)) {
        if (SENSITIVE_HEADERS.has(key.toLowerCase())) {
          delete event.request.headers[key]
        }
      }
    }
    delete event.request.cookies
    delete event.request.data
  }

  return titleSentryEventByContent(scrubAuthNavigation(event))
}
