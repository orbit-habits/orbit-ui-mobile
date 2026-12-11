const TRANSIENT_GATEWAY_STATUSES = new Set([502, 503, 504, 520, 521, 522, 523, 524])
const EXPECTED_API_ERROR_CODES = new Set(['AI_UNAVAILABLE', 'CONCURRENT_UPDATE_CONFLICT'])

/**
 * Matched by shape and by status or error code. Never by localized message, and never by
 * `instanceof`: two bundles can each hold their own copy of `ApiClientError`.
 */
export function isExpectedApiClientError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const { name, status, code } = error as { name?: unknown; status?: unknown; code?: unknown }
  if (name !== 'ApiClientError' || typeof status !== 'number') return false
  if (TRANSIENT_GATEWAY_STATUSES.has(status)) return true
  return typeof code === 'string' && EXPECTED_API_ERROR_CODES.has(code)
}
