import { AI_PROVIDER_QUOTA_EXHAUSTED } from '../types/api'
import { extractBackendErrorCode, extractBackendStatus, isMissingResourceError, isPayGateError } from '../utils/error-utils'

const NO_HABITS_FOR_PERIOD = 'NO_HABITS_FOR_PERIOD'
const RATE_LIMIT_RETRIES = 6
const FAILURE_RETRIES = 2
const FAILURE_RETRY_DELAY = 500
const MAX_RETRY_DELAY = 120_000

export function isUpstreamStarting(error: unknown): boolean {
  return extractBackendStatus(error) === 503 && extractBackendErrorCode(error) === 'UPSTREAM_STARTING'
}

/** True for a refusal that asks the caller to wait: a rate limit, or a server that still starts. */
export function isServerBusy(error: unknown): boolean {
  return extractBackendStatus(error) === 429 || isUpstreamStarting(error)
}

export function parseRetryAfter(header: string | null, now = Date.now()): number | null {
  if (!header?.trim()) return null
  const value = header.trim()
  if (/^\d+$/.test(value)) return Number(value) * 1000
  if (/^[+-]?\d/.test(value)) return null
  const deadline = Date.parse(value)
  return Number.isFinite(deadline) ? Math.max(0, deadline - now) : null
}

export function errorRetryAfter(error: unknown): number | null {
  if (typeof error !== 'object' || error === null || !('retryAfter' in error)) return null
  return typeof error.retryAfter === 'string' ? parseRetryAfter(error.retryAfter) : null
}

export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (extractBackendErrorCode(error) === AI_PROVIDER_QUOTA_EXHAUSTED) return false
  if (isPayGateError(error)) return false
  if (extractBackendErrorCode(error) === 'STALE_WEB_BUILD') return false
  if (extractBackendErrorCode(error) === NO_HABITS_FOR_PERIOD) return false
  const status = extractBackendStatus(error)
  if (status === 401 || isMissingResourceError(error)) return false
  if (isServerBusy(error)) {
    return failureCount < RATE_LIMIT_RETRIES && (errorRetryAfter(error) ?? 0) <= MAX_RETRY_DELAY
  }
  return failureCount < FAILURE_RETRIES
}

export function queryRetryDelay(failureCount: number, error: unknown): number {
  if (isServerBusy(error)) {
    const backoff = Math.min(5000 * 2 ** failureCount, 30_000)
    return Math.min(Math.max(errorRetryAfter(error) ?? 0, backoff), MAX_RETRY_DELAY)
  }
  return FAILURE_RETRY_DELAY * 2 ** failureCount
}
