import { cookies } from 'next/headers'
import { API_VERSION_HEADERS } from '@/lib/api-version'
import { getServerRequestLanguage } from './request-language'
import { ACCOUNT_CHANGED_ERROR_CODE } from '@/app/actions/action-result'
import { AUTH_COOKIE, getAccountIdFromToken, resolveServerSession } from '@/lib/auth-api'
import { createApiClientError } from '@orbit/shared'
import { API } from '@orbit/shared/api'
import { APP_VERSION_HEADER, fetchWithTimeLimit, requestTimeLimitFor, validateApiResponse } from '@orbit/shared/utils'
import { z, type ZodType } from 'zod'
import { observeProxyFailure, type RecordProxyUpstream } from './proxy-failure-log'
import { normalizeUpstreamResponse } from './upstream-starting-response'

const API_BASE = process.env.API_BASE ?? 'http://localhost:5000'

/** A request from the web server to the API ends at the limit of its path, so a page or an action never waits for ever, https://github.com/orbit-habits/orbit-tickets/issues/3167 */
function limitedFetch(path: string, init: RequestInit): Promise<Response> {
  const limit = requestTimeLimitFor(path)
  return limit === null ? fetch(`${API_BASE}${path}`, init) : fetchWithTimeLimit(fetch, `${API_BASE}${path}`, init, limit)
}
const accountIntentSchema = z.object({
  accountId: z.string().nullable(),
  eventOrigin: z.string().min(1).max(128),
})

function unauthorizedError(sessionRefreshFailed: boolean): Error {
  const error = createApiClientError(401, { error: 'Unauthorized' }, 'Unauthorized')
  if (sessionRefreshFailed) {
    Object.assign(error, { sessionRefreshFailed: true })
  }
  return error
}

function parseResponseBody<T>(text: string, schema: ZodType<T> | undefined, path: string): T {
  return validateApiResponse(JSON.parse(text), schema, path)
}

function assertIntendedAccountStillHolds(
  token: string,
  intendedAccountId: string | null,
): void {
  if (!intendedAccountId) return

  const cookieAccountId = getAccountIdFromToken(token)
  if (cookieAccountId === intendedAccountId) return

  throw createApiClientError(
    409,
    {
      error: 'The signed in account changed before this request ran',
      errorCode: ACCOUNT_CHANGED_ERROR_CODE,
    },
    'The signed in account changed before this request ran',
  )
}

async function assertUnresolvedAccountCookie(
  intendedAccountId: string | null,
  sessionRefreshFailed: boolean,
): Promise<void> {
  if (!intendedAccountId || sessionRefreshFailed) return
  const cookieToken = (await cookies()).get(AUTH_COOKIE)?.value
  if (cookieToken) assertIntendedAccountStillHolds(cookieToken, intendedAccountId)
}

type MutatingMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE'

interface MutateInit extends Omit<RequestInit, 'method'> {
  skipAuthRecovery?: boolean
  method: MutatingMethod
}

type ReadInit = Omit<RequestInit, 'method'> & { method?: 'GET' | 'HEAD' }

async function fetchWithSession<T>(
  path: string,
  init: RequestInit,
  schema: ZodType<T> | undefined,
  intendedAccountId: string | null,
  recordUpstream?: RecordProxyUpstream,
  renderToken?: string,
  skipAuthRecovery = false,
): Promise<T> {
  const accountIntent = intendedAccountId?.startsWith('{')
    ? accountIntentSchema.parse(JSON.parse(intendedAccountId) as unknown)
    : { accountId: intendedAccountId, eventOrigin: null }
  const language = await getServerRequestLanguage()
  const appVersion = process.env.APP_VERSION
  const buildHeaders = (token: string): Record<string, string> => ({
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    ...(appVersion ? { [APP_VERSION_HEADER]: appVersion } : {}),
    ...(accountIntent.eventOrigin ? { 'X-Orbit-Event-Origin': accountIntent.eventOrigin } : {}),
    ...Object.fromEntries(new Headers(init.headers)),
    'Accept-Language': language,
    ...API_VERSION_HEADERS,
  })

  let session = renderToken ? { token: renderToken, refreshFailed: false } : await resolveServerSession()
  if (!session.token) {
    await assertUnresolvedAccountCookie(accountIntent.accountId, session.refreshFailed)
    throw unauthorizedError(session.refreshFailed)
  }
  assertIntendedAccountStillHolds(session.token, accountIntent.accountId)

  let res = await limitedFetch(path, {
    ...init,
    headers: buildHeaders(session.token),
  })
  recordUpstream?.(res)

  if (!skipAuthRecovery && !renderToken && res.status === 401 && path !== API.auth.refresh) {
    session = await resolveServerSession({ forceRefresh: true })
    if (session.token) {
      assertIntendedAccountStillHolds(session.token, accountIntent.accountId)
      res = await limitedFetch(path, {
        ...init,
        headers: buildHeaders(session.token),
      })
      recordUpstream?.(res)
    } else if (session.refreshFailed) {
      throw unauthorizedError(true)
    }
  }

  res = await normalizeUpstreamResponse(res)
  if (!res.ok) {
    const error = await res.json().catch(() => null) as Record<string, unknown> | null
    throw createApiClientError(res.status, error, `Failed with status ${res.status}`, res.headers.get('retry-after'))
  }
  if (res.status === 204) return null as T
  const text = await res.text()
  if (!text) return null as T
  return parseResponseBody(text, schema, path)
}

/**
 * Authenticated READ for Server Actions and server components. Every state change goes
 * through `serverAuthMutate`, which cannot be called without one.
 */
export async function serverAuthFetch<T = unknown>(
  path: string,
  init: ReadInit = {},
  schema?: ZodType<T>,
): Promise<T> {
  return fetchWithSession(path, init, schema, null)
}

export async function serverRenderFetch<T = unknown>(
  path: string,
  init: ReadInit = {},
  schema?: ZodType<T>,
): Promise<T | null> {
  const session = await resolveServerSession({ allowRefresh: false })
  if (!session.token) return null
  return fetchWithSession(path, init, schema, null, undefined, session.token)
}

/**
 * Authenticated WRITE for Server Actions, gated by the account that formed the intent. Here
 * no argument can be omitted to reach the schema, so a write either names the account or
 * does not compile.
 */
export async function serverAuthMutate<T = unknown>(
  path: string,
  init: MutateInit,
  intendedAccountId: string | null,
  schema?: ZodType<T>,
): Promise<T> {
  const { skipAuthRecovery, ...requestInit } = init
  const aiAction = /^\/api\/ai\/pending-operations\/[^/]+\/(confirm|execute)$/.exec(path.replace(/\?.*$/, ''))
  if (aiAction) {
    return observeProxyFailure(`/api/ai/pending-operations/:id/${aiAction[1]}`, (recordUpstream) =>
      fetchWithSession(path, requestInit, schema, intendedAccountId, recordUpstream, undefined, skipAuthRecovery),
    )
  }
  return fetchWithSession(path, requestInit, schema, intendedAccountId, undefined, undefined, skipAuthRecovery)
}

/**
 * Unauthenticated server fetch for public, no-auth API routes (e.g. public profiles). Sends
 * no Bearer token, forwards the app version, and returns null on 404 so callers can render a
 * not-found page.
 */
export async function serverPublicFetch<T = unknown>(
  path: string,
  init: RequestInit = {},
  schema?: ZodType<T>,
  onResponseHeaders?: (headers: Headers) => void,
): Promise<T | null> {
  const language = await getServerRequestLanguage()
  const appVersion = process.env.APP_VERSION
  let res = await limitedFetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(appVersion ? { [APP_VERSION_HEADER]: appVersion } : {}),
      ...Object.fromEntries(new Headers(init.headers)),
      'Accept-Language': language,
      ...API_VERSION_HEADERS,
    },
  })

  res = await normalizeUpstreamResponse(res)
  if (res.status === 404) return null
  if (!res.ok) {
    const error = await res.json().catch(() => null) as Record<string, unknown> | null
    throw createApiClientError(res.status, error, `Failed with status ${res.status}`, res.headers.get('retry-after'))
  }
  onResponseHeaders?.(res.headers)
  const text = await res.text()
  if (!text) return null
  return parseResponseBody(text, schema, path)
}
