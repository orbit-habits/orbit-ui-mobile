import { API_VERSION_HEADERS } from '@/lib/api-version'
import { getServerRequestLanguage } from './request-language'
import { cookies } from 'next/headers'
import { API } from '@orbit/shared/api'

export const AUTH_COOKIE = 'auth_token'
export const REFRESH_COOKIE = 'refresh_token'

/** Names the account the proxy resolved, for a server render that has to know it before the client
 * has asked. The proxy removes any inbound copy first, so a request cannot name its own account. */
export const ACCOUNT_ID_HEADER = 'x-account-id'

const ACCESS_TOKEN_REFRESH_THRESHOLD_MS = 60_000
const REFRESH_TRANSPORT_TIMEOUT_MS = 60_000
const REFRESH_RESULT_RETENTION_MS = 5_000
const DEFAULT_ACCESS_COOKIE_MAX_AGE = 60 * 60 * 24 * 7
const REFRESH_COOKIE_MAX_AGE = 60 * 60 * 24 * 365

const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'strict' as const,
  secure: true,
  path: '/',
}

export type SessionTokens = {
  token: string
  refreshToken: string
}

type CookieValueReader = {
  get: (name: string) => { value?: string } | undefined
}

type CookieValueWriter = {
  set: (
    name: string,
    value: string,
    options: typeof COOKIE_OPTIONS & { maxAge: number },
  ) => unknown
}

type CookieTarget = CookieValueReader & CookieValueWriter

type ResolvedServerSession = {
  token: string | null
  expiresAt: number | null
  refreshed: boolean
  refreshFailed: boolean
}

type RefreshSessionResult =
  | { outcome: 'refreshed'; tokens: SessionTokens }
  | { outcome: 'rejected' }
  | { outcome: 'retryable' }

const refreshRuntime = globalThis as typeof globalThis & {
  orbitSessionRefreshRequests?: Map<string, Promise<RefreshSessionResult>>
}
// WHY: Separate server bundles and requests with old cookie snapshots must share a rotation. https://github.com/thomasluizon/orbit-tickets/issues/1629
const refreshRequests = refreshRuntime.orbitSessionRefreshRequests ??= new Map<string, Promise<RefreshSessionResult>>()

function getCookieValue(source: CookieValueReader, name: string): string | null {
  return source.get(name)?.value ?? null
}

function decodeBase64Url(segment: string): string {
  const normalized = segment.replaceAll('-', '+').replaceAll('_', '/')
  const padded = normalized.padEnd(
    normalized.length + ((4 - (normalized.length % 4)) % 4),
    '=',
  )

  if (typeof Buffer !== 'undefined') {
    return Buffer.from(padded, 'base64').toString('utf-8')
  }

  const binary = atob(padded)
  const bytes = Uint8Array.from(binary, (char) => char.codePointAt(0) ?? 0)
  return new TextDecoder().decode(bytes)
}

function getTokenExpiry(token: string): number | null {
  try {
    const payloadSegment = token.split('.')[1]
    if (!payloadSegment) return null
    const payload = JSON.parse(decodeBase64Url(payloadSegment)) as { exp?: number }
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null
  } catch {
    return null
  }
}

/**
 * The auth cookie is shared by every tab, so a sign in elsewhere replaces the account under a tab
 * that is still running. The browser store cannot see that from `expiresAt` alone, so the session
 * route reports who the cookie now belongs to. The claim literal is the one the API emits, pinned by
 * `JwtTokenServiceTests` in the orbit-api repository; it issues no `sub` and no `nameid`.
 */
export function getAccountIdFromToken(token: string): string | null {
  try {
    const payloadSegment = token.split('.')[1]
    if (!payloadSegment) return null
    const payload = JSON.parse(decodeBase64Url(payloadSegment)) as {
      'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier'?: string
    }
    return payload['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier'] ?? null
  } catch {
    return null
  }
}

function getAccessCookieMaxAge(token: string): number {
  const expiresAt = getTokenExpiry(token)
  if (!expiresAt) return DEFAULT_ACCESS_COOKIE_MAX_AGE

  return Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000))
}

async function getCookieStore(): Promise<CookieTarget> {
  return await cookies()
}

/**
 * Returns the raw refresh token string, or null if not present.
 */
export async function getRefreshToken(): Promise<string | null> {
  const cookieStore = await getCookieStore()
  return getCookieValue(cookieStore, REFRESH_COOKIE)
}

/**
 * Sets the auth_token httpOnly cookie. The cookie lifetime matches the JWT exp.
 */
export async function setAuthCookie(
  token: string,
  cookieTarget?: CookieValueWriter,
): Promise<void> {
  const target = cookieTarget ?? await getCookieStore()
  await target.set(AUTH_COOKIE, token, {
    ...COOKIE_OPTIONS,
    maxAge: getAccessCookieMaxAge(token),
  })
}

/**
 * Sets the refresh_token httpOnly cookie. Long-lived to preserve sign-in.
 */
export async function setRefreshCookie(
  refreshToken: string,
  cookieTarget?: CookieValueWriter,
): Promise<void> {
  const target = cookieTarget ?? await getCookieStore()
  await target.set(REFRESH_COOKIE, refreshToken, {
    ...COOKIE_OPTIONS,
    maxAge: REFRESH_COOKIE_MAX_AGE,
  })
}

export async function clearRefreshCookie(
  cookieTarget?: CookieValueWriter,
): Promise<void> {
  const target = cookieTarget ?? await getCookieStore()
  await target.set(REFRESH_COOKIE, '', { ...COOKIE_OPTIONS, maxAge: 0 })
}

/**
 * Sets both auth and refresh cookies in one call.
 */
export async function setSessionCookies(
  token: string,
  refreshToken: string | null,
  cookieTarget?: CookieValueWriter,
): Promise<void> {
  const target = cookieTarget ?? await getCookieStore()
  await setAuthCookie(token, target)
  if (refreshToken) {
    await setRefreshCookie(refreshToken, target)
  }
}

/**
 * Clears both auth and refresh cookies.
 */
export async function clearSessionCookies(
  cookieTarget?: CookieValueWriter,
): Promise<void> {
  const target = cookieTarget ?? await getCookieStore()
  await target.set(AUTH_COOKIE, '', { ...COOKIE_OPTIONS, maxAge: 0 })
  await clearRefreshCookie(target)
}

export async function refreshSessionTokens(
  refreshToken: string,
  language?: string,
): Promise<RefreshSessionResult> {
  const inFlight = refreshRequests.get(refreshToken)
  if (inFlight) {
    const result = await inFlight
    if (result.outcome === 'refreshed'
      && result.tokens.refreshToken !== refreshToken
      && refreshRequests.has(result.tokens.refreshToken)) {
      return refreshSessionTokens(result.tokens.refreshToken, language)
    }
    return result
  }

  const apiBase = process.env.API_BASE ?? 'http://localhost:5000'

  const request = (async (): Promise<RefreshSessionResult> => {
    const controller = new AbortController()
    const transportTimeout = setTimeout(() => controller.abort(), REFRESH_TRANSPORT_TIMEOUT_MS)
    try {
      const response = await fetch(`${apiBase}${API.auth.refresh}`, {
        method: 'POST',
        headers: { ...API_VERSION_HEADERS, 'Content-Type': 'application/json', 'Accept-Language': language ?? await getServerRequestLanguage() },
        body: JSON.stringify({ refreshToken }),
        signal: controller.signal,
      })

      if (!response.ok) {
        return { outcome: response.status === 401 ? 'rejected' : 'retryable' }
      }

      return {
        outcome: 'refreshed',
        tokens: (await response.json()) as SessionTokens,
      }
    } catch {
      return { outcome: 'retryable' }
    } finally {
      clearTimeout(transportTimeout)
    }
  })()

  refreshRequests.set(refreshToken, request)

  const result = await request
  const forgetRequest = () => {
    if (refreshRequests.get(refreshToken) === request) {
      refreshRequests.delete(refreshToken)
    }
  }
  if (result.outcome === 'retryable') forgetRequest()
  else setTimeout(forgetRequest, REFRESH_RESULT_RETENTION_MS)
  return result
}

export async function resolveServerSession(options?: {
  forceRefresh?: boolean
  refreshThresholdMs?: number
  allowRefresh?: boolean
}): Promise<ResolvedServerSession> {
  const cookieStore = await getCookieStore()
  const authToken = getCookieValue(cookieStore, AUTH_COOKIE)
  const refreshToken = options?.allowRefresh === false ? null : getCookieValue(cookieStore, REFRESH_COOKIE)

  return resolveSessionTokens({
    authToken,
    refreshToken,
    language: await getServerRequestLanguage(cookieStore),
    forceRefresh: options?.forceRefresh ?? false,
    refreshThresholdMs: options?.refreshThresholdMs ?? ACCESS_TOKEN_REFRESH_THRESHOLD_MS,
    persistSession: async (tokens) => {
      await setSessionCookies(tokens.token, tokens.refreshToken, cookieStore)
    },
    clearSession: async () => {
      await clearSessionCookies(cookieStore)
    },
  })
}

export async function resolveSessionTokens(options: {
  authToken: string | null
  refreshToken: string | null
  forceRefresh?: boolean
  refreshThresholdMs?: number
  persistSession?: (tokens: SessionTokens) => void | Promise<void>
  clearSession?: () => void | Promise<void>
  language?: string
}): Promise<ResolvedServerSession> {
  const forceRefresh = options.forceRefresh ?? false
  const refreshThresholdMs =
    options.refreshThresholdMs ?? ACCESS_TOKEN_REFRESH_THRESHOLD_MS
  const currentExpiry = options.authToken
    ? getTokenExpiry(options.authToken)
    : null

  if (
    options.authToken &&
    currentExpiry &&
    !forceRefresh &&
    currentExpiry - Date.now() > refreshThresholdMs
  ) {
    return {
      token: options.authToken,
      expiresAt: currentExpiry,
      refreshed: false,
      refreshFailed: false,
    }
  }

  if (options.refreshToken) {
    const refreshResult = await refreshSessionTokens(options.refreshToken, options.language)
    if (refreshResult.outcome === 'refreshed') {
      const { tokens: refreshedTokens } = refreshResult
      await options.persistSession?.(refreshedTokens)
      return {
        token: refreshedTokens.token,
        expiresAt: getTokenExpiry(refreshedTokens.token),
        refreshed: true,
        refreshFailed: false,
      }
    }

    if (refreshResult.outcome === 'retryable'
      && !forceRefresh && options.authToken && currentExpiry && currentExpiry > Date.now()) {
      return {
        token: options.authToken,
        expiresAt: currentExpiry,
        refreshed: false,
        refreshFailed: false,
      }
    }

    return {
      token: null,
      expiresAt: null,
      refreshed: false,
      refreshFailed: refreshResult.outcome === 'rejected',
    }
  }

  if (!forceRefresh && options.authToken && currentExpiry && currentExpiry > Date.now()) {
    return {
      token: options.authToken,
      expiresAt: currentExpiry,
      refreshed: false,
      refreshFailed: false,
    }
  }

  if (forceRefresh) {
    await options.clearSession?.()
  }

  return {
    token: null,
    expiresAt: null,
    refreshed: false,
    refreshFailed: false,
  }
}
