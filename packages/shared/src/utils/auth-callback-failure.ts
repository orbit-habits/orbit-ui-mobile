export type AuthCallbackFailureReason = 'missing_code' | 'missing_state' | 'provider_error' | 'state_mismatch'
  | 'exchange_failed' | 'session_changed' | 'profile_hydration_failed'

/** The state a provider callback shows. A cancel is the person leaving the consent screen of the provider, which is not a failure. */
export type AuthCallbackState = 'pending' | 'failed' | 'cancelled' | 'account'

const CANCEL_ERRORS: readonly string[] = ['access_denied', 'cancel', 'dismiss']

/** Whether the provider reported that the person left its consent screen. */
export function isAuthCallbackCancel(error: string | null | undefined): boolean {
  return typeof error === 'string' && CANCEL_ERRORS.includes(error)
}

export class AuthCallbackError extends Error {
  constructor(readonly reason: AuthCallbackFailureReason) {
    super(reason)
  }
}

export function readAuthCallbackInput(error: boolean, code: unknown, state: unknown):
  { reason: AuthCallbackFailureReason } | { reason: null; code: string; state: string } {
  if (error) return { reason: 'provider_error' }
  if (typeof code !== 'string' || !code) return { reason: 'missing_code' }
  if (typeof state !== 'string' || !state) return { reason: 'missing_state' }
  return { reason: null, code, state }
}

/**
 * Reports a callback failure once. The fingerprint gives each provider and reason its own Sentry issue, because Sentry groups a message event by its text.
 * `started` tells whether this device holds the record that the sign-in start leaves. A callback with no code and no such record is a direct visit
 * to the callback URL, so it writes a breadcrumb and sends no event.
 */
export function createAuthCallbackFailureReporter(provider: 'apple' | 'google', capture: (message: string, context: {
  level: 'error'; tags: { provider: 'apple' | 'google'; reason: AuthCallbackFailureReason }; fingerprint: string[]
}) => unknown, addBreadcrumb: (breadcrumb: {
  category: 'auth'; message: 'auth_callback_direct_visit'; level: 'info'; data: { provider: 'apple' | 'google' }
}) => unknown): (reason: AuthCallbackFailureReason, started?: boolean) => void {
  let reported = false
  return (reason, started = true) => {
    if (reported) return
    reported = true
    if (reason === 'missing_code' && !started) {
      addBreadcrumb({ category: 'auth', message: 'auth_callback_direct_visit', level: 'info', data: { provider } })
      return
    }
    capture('auth_callback_failed', { level: 'error', tags: { provider, reason }, fingerprint: ['auth_callback_failed', provider, reason] })
  }
}
