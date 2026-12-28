'use client'

import { API_VERSION_HEADERS } from '@/lib/api-version'

import { resolveRequestLanguage } from './resolve-request-language'

import { useThrottleStore } from '@/stores/throttle-store'
import {
  buildClientTimeZoneHeaders,
  extractBackendError,
  fetchWithTimeLimit,
  isPayGateError,
  requestTimeLimitFor,
  validateApiResponse,
} from '@orbit/shared/utils'
import type { ZodType } from 'zod'
import { responseReportsSessionRefreshFailure } from './session-refresh'
import { getAccountEventOrigin } from '@orbit/shared/query'
import { isUpstreamStarting } from '@orbit/shared/query'
import { wakeUpstream } from './wake-upstream'

type TranslateFn = (key: string) => string

export interface ApiFetchBehavior {
  handlesPayGate?: boolean
}

let _translate: TranslateFn | null = null

/**
 * Register the app's translation function for the messages that a refused
 * server action raises. Called once by ApiFetchI18nProvider.
 */
export function setApiFetchTranslate(t: TranslateFn) {
  _translate = t
}

export function translateApiFetchMessage(key: string): string | null {
  return _translate?.(key) ?? null
}

export class ApiError extends Error {
  status: number
  data: unknown

  constructor(status: number, message: string, data?: unknown, public retryAfter?: string | null) {
    super(message)
    this.status = status
    this.data = data
  }
}

export async function applySessionRefreshFailure(response: Response): Promise<void> {
  const { useAuthStore } = await import('@/stores/auth-store')
  if (responseReportsSessionRefreshFailure(response)) {
    await useAuthStore.getState().confirmSessionRefreshFailure()
    return
  }

  await useAuthStore.getState().recoverSessionRefreshFailure()
}

function requestPath(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input
  return input instanceof URL ? input.pathname : new URL(input.url, 'https://orbit.invalid').pathname
}

export async function fetchWithUpgradeGuidance(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers)
  const selected = typeof document === 'undefined' ? undefined : /(?:^|; )i18n_locale=([^;]*)/.exec(document.cookie)?.[1]
  for (const [name, value] of Object.entries(API_VERSION_HEADERS)) headers.set(name, value)
  headers.set('Accept-Language', resolveRequestLanguage(selected, headers.get('Accept-Language') ?? (typeof navigator === 'undefined' ? null : navigator.language)))
  const limit = requestTimeLimitFor(requestPath(input))
  const requestInit = { ...init, headers }
  const response = limit === null || init?.body instanceof FormData
    ? await fetch(input, requestInit)
    : await fetchWithTimeLimit(fetch, input, requestInit, limit)
  if (response.status === 503) {
    const payload: unknown = await response.clone().json().catch(() => null)
    const error = new ApiError(response.status, 'Upstream service is starting', payload, response.headers.get('retry-after'))
    if (isUpstreamStarting(error)) {
      wakeUpstream()
      throw error
    }
  }
  if (response.status === 426) {
    const { useVersionGateStore } = await import('@/stores/version-gate-store')
    useVersionGateStore.getState().markUpgradeRequired(null)
  }
  return response
}

export async function sessionAwareFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const method = init?.method?.toUpperCase() ?? 'GET'
  const origin = getAccountEventOrigin()
  const headers = new Headers(init?.headers)
  const requestInit = { ...init, headers }
  if (origin && method !== 'GET' && method !== 'HEAD') {
    headers.set('X-Orbit-Event-Origin', origin)
  }
  const response = await fetchWithUpgradeGuidance(input, requestInit)
  await applySessionRefreshFailure(response)
  return response
}

async function getStatusError(
  status: number,
  body: unknown,
  behavior?: ApiFetchBehavior,
): Promise<ApiError | null> {
  if (status === 401) {
    return new ApiError(status, 'Unauthorized', body)
  }

  if (isPayGateError({ status, data: body })) {
    if (
      !behavior?.handlesPayGate &&
      typeof location !== 'undefined' &&
      globalThis.location.pathname !== '/upgrade'
    ) {
      globalThis.location.href = '/upgrade'
    }
    return new ApiError(status, 'Forbidden', body)
  }

  if (status === 426) {
    const { useVersionGateStore } = await import('@/stores/version-gate-store')
    useVersionGateStore.getState().markUpgradeRequired(extractMinVersion(body))
    return new ApiError(status, 'Upgrade required', body)
  }

  return null
}

function extractMinVersion(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null
  const minVersion = (body as Record<string, unknown>).minVersion
  return typeof minVersion === 'string' ? minVersion : null
}

/**
 * Client-side API fetch with error categorization. A failure only throws: the screen that asked shows it. When a Zod `schema` is supplied the
 * successful response body is validated at the trust boundary and a typed `ApiClientError`
 * (502, `INVALID_RESPONSE_SCHEMA`) is thrown on mismatch; without one the body is returned
 * as-is (opt-in), so existing callers are unchanged.
 */
export async function apiFetch<T>(
  url: string,
  options?: RequestInit,
  schema?: ZodType<T>,
  behavior?: ApiFetchBehavior,
): Promise<T> {
  const headers = new Headers(options?.headers)
  for (const [key, value] of Object.entries(buildClientTimeZoneHeaders())) {
    headers.set(key, value)
  }

  const res = await sessionAwareFetch(url, {
    ...options,
    headers,
  })

  options?.signal?.throwIfAborted()
  if (!res.ok) {
    const body: unknown = await res.json().catch(() => null)
    options?.signal?.throwIfAborted()
    const status = res.status

    const statusError = await getStatusError(status, body, behavior)
    if (statusError) {
      throw statusError
    }

    const backendMsg = extractBackendError({ data: body })
    const error = new ApiError(status, backendMsg || `Request failed: ${status}`, body, res.headers.get('retry-after'))

    if (!['GET', 'HEAD'].includes((options?.method ?? 'GET').toUpperCase())) useThrottleStore.getState().show(status, body)
    throw error
  }

  return validateApiResponse(res.status === 204 ? null : await res.json(), schema, url)
}

/**
 * Convenience wrapper for GET requests matching the old fetchJson pattern. An optional Zod
 * `schema` is forwarded to {@link apiFetch} to validate the response at the trust boundary.
 */
export function fetchJson<T>(
  url: string,
  schema?: ZodType<T>,
  behavior?: ApiFetchBehavior,
  signal?: AbortSignal,
): Promise<T> {
  return apiFetch<T>(url, { signal }, schema, behavior)
}
