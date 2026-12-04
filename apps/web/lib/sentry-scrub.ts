import type { ErrorEvent, EventHint } from '@sentry/nextjs'
import { ApiClientError } from '@orbit/shared/utils/error-utils'
import { scrubAuthNavigation } from '@orbit/shared/utils/auth-navigation-privacy'
import { titleSentryEventByContent } from '@orbit/shared/utils/sentry-event-title'

const SENSITIVE_HEADERS = new Set(['authorization', 'cookie', 'set-cookie'])

const TRANSIENT_GATEWAY_STATUSES = new Set([502, 503, 504, 520, 521, 522, 523, 524])
const EXPECTED_API_ERROR_CODES = new Set(['AI_UNAVAILABLE', 'CONCURRENT_UPDATE_CONFLICT'])

/**
 * Matched by status/error code, never by localized message.
 */
export function isExpectedApiClientError(error: unknown): boolean {
  if (!(error instanceof ApiClientError)) return false
  if (TRANSIENT_GATEWAY_STATUSES.has(error.status)) return true
  return error.code !== undefined && EXPECTED_API_ERROR_CODES.has(error.code)
}

export const DESKTOP_PUSH_FAILURE_REASONS = ['registration', 'timeout', 'authorization', 'internal', 'unknown'] as const
export type DesktopPushFailureReason = (typeof DESKTOP_PUSH_FAILURE_REASONS)[number]

/**
 * A failed native desktop push request. The shell rejects a plain string, so the web layer wraps it
 * in a real Error (with a stack) that carries the reason the shell named.
 */
export class DesktopPushRequestError extends Error {
  readonly reason: DesktopPushFailureReason

  constructor(reason: DesktopPushFailureReason) {
    super(`Native push request failed: ${reason}`)
    this.name = 'DesktopPushRequestError'
    this.reason = reason
  }
}

const TEMPORARY_DESKTOP_PUSH_REASONS = new Set<DesktopPushFailureReason>(['registration', 'timeout'])

/**
 * A desktop push registration that APNs or WNS could not finish now, and that the hourly check asks
 * for again. Matched by the typed reason, never by message text.
 */
export function isExpectedDesktopPushFailure(error: unknown): boolean {
  return error instanceof DesktopPushRequestError && TEMPORARY_DESKTOP_PUSH_REASONS.has(error.reason)
}

/**
 * Sentry `beforeSend` hook: drops expected, user-handled ApiClientErrors (see
 * {@link isExpectedApiClientError}) and desktop push failures that a later try ends (see
 * {@link isExpectedDesktopPushFailure}) so they never reach Sentry, then scrubs PII from everything else.
 */
export function beforeSendEvent(event: ErrorEvent, hint: EventHint): ErrorEvent | null {
  if (isExpectedApiClientError(hint.originalException)) return null
  if (isExpectedDesktopPushFailure(hint.originalException)) return null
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
