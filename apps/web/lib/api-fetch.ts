'use client'

import { API_VERSION_HEADERS } from '@/lib/api-version'

import { resolveRequestLanguage } from './resolve-request-language'

import { useAppToastStore } from '@/stores/app-toast-store'
import { useThrottleStore } from '@/stores/throttle-store'
import {
  buildClientTimeZoneHeaders,
  extractBackendError,
  isMissingResourceError,
  isPayGateError,
  validateApiResponse,
} from '@orbit/shared/utils'
import type { ZodType } from 'zod'
import { responseReportsSessionRefreshFailure } from './session-refresh'
import { getAccountEventOrigin } from './account-event-origin'
import { isUpstreamStarting } from '@orbit/shared/query'
import { wakeUpstream } from './wake-upstream'

type TranslateFn = (key: string) => string

export interface ApiFetchBehavior {
  handlesError?: boolean
  /** The caller shows its own state for a missing entity, so a 404 raises no toast. Other failures still do. */
  handlesMissing?: boolean
  handlesPayGate?: boolean
}

let _translate: TranslateFn | null = null

/**
 * Register the app's translation function so apiFetch can produce
 * localised toast titles. Called once by ApiFetchI18nProvider.
 */
export function setApiFetchTranslate(t: TranslateFn) {
  _translate = t
}

export function translateApiFetchMessage(key: string): string | null {
  return _translate?.(key) ?? null
}

const TOAST_TITLES: Record<number, { fallback: string; key: string }> = {
  400: { fallback: 'Validation error', key: 'toast.errors.validation' },
  404: { fallback: 'Not found', key: 'toast.errors.notFound' },
  409: { fallback: 'Conflict', key: 'toast.errors.conflict' },
  429: { fallback: 'Too many requests', key: 'toast.errors.tooManyRequests' },
}

function getToastTitle(status: number): string {
  const title = status >= 500
    ? { fallback: 'Server error', key: 'toast.errors.server' }
    : TOAST_TITLES[status] ?? { fallback: 'Something went wrong', key: 'toast.errors.unknown' }
  return _translate ? _translate(title.key) : title.fallback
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

const reportedApiErrors = new WeakSet<ApiError>()

export function reportApiError(error: unknown): void {
  if (!(error instanceof ApiError) || reportedApiErrors.has(error)) return
  if (error.status === 401 || error.status === 426) return
  if (isPayGateError(error)) {
    return
  }

  reportedApiErrors.add(error)
  const message = extractBackendError({ data: error.data })?.trim()
  useAppToastStore.getState().showError(message || getToastTitle(error.status))
}

export async function applySessionRefreshFailure(response: Response): Promise<void> {
  const { useAuthStore } = await import('@/stores/auth-store')
  if (responseReportsSessionRefreshFailure(response)) {
    await useAuthStore.getState().confirmSessionRefreshFailure()
    return
  }

  await useAuthStore.getState().recoverSessionRefreshFailure()
}

export async function fetchWithUpgradeGuidance(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers)
  const selected = typeof document === 'undefined' ? undefined : /(?:^|; )i18n_locale=([^;]*)/.exec(document.cookie)?.[1]
  for (const [name, value] of Object.entries(API_VERSION_HEADERS)) headers.set(name, value)
  headers.set('Accept-Language', resolveRequestLanguage(selected, headers.get('Accept-Language') ?? (typeof navigator === 'undefined' ? null : navigator.language)))
  const response = await fetch(input, { ...init, headers })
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
 * Client-side API fetch with error categorization. When a Zod `schema` is supplied the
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
    const error = new ApiError(status, backendMsg || getToastTitle(status), body, res.headers.get('retry-after'))

    if (status === 429 && ['GET', 'HEAD'].includes((options?.method ?? 'GET').toUpperCase())) throw error

    const throttled = useThrottleStore.getState().show(status, body)
    if (!throttled && !behavior?.handlesError && !(behavior?.handlesMissing && isMissingResourceError(error))) reportApiError(error)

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
