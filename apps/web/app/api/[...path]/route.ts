import { API_VERSION_HEADERS } from '@/lib/api-version'
import { NextResponse, type NextRequest } from 'next/server'
import { APP_VERSION_HEADER, fetchWithTimeLimit, isRequestTimedOut, requestTimeLimitFor } from '@orbit/shared/utils'
import { API } from '@orbit/shared/api'
import { cookies } from 'next/headers'
import { AUTH_COOKIE, getAccountIdFromToken, resolveServerSession } from '@/lib/auth-api'
import { ACCOUNT_CHANGED_ERROR_CODE } from '@/app/actions/action-result'
import { buildForwardedClientHeaders } from '@/app/api/_utils/forwarded-client-context'
import { normalizeUpstreamResponse } from '@/lib/upstream-starting-response'
import { buildBffForwardingHeaders } from '@/app/api/_utils/bff-forwarding'
import {
  SESSION_REFRESH_FAILED_VALUE,
  SESSION_REFRESH_HEADER,
} from '@/lib/session-refresh'

const ALLOWED_PREFIXES = [
  'auth/',
  'profile/',
  'chat/',
  'ai/',
  'support/',
  'tags/',
  'notifications/',
  'subscriptions/',
  'config/',
  'calendar/',
  'goals/',
  'referrals/',
  'gamification/',
  'api-keys/',
  'checklist-templates/',
  'sync/',
  'habits/',
  'reminders/',
]

const ALLOWED_PATHS = new Set(['admin/marketing/broadcast', 'connections/notion'])

const RETIRED_PROFILE_PATHS = new Set([
  'profile/handle',
  'profile/social-opt-in',
  'profile/public',
])

function isAllowedPath(path: string): boolean {
  const normalizedPath = path.toLowerCase()
  if (
    [...RETIRED_PROFILE_PATHS].some(
      (retiredPath) =>
        normalizedPath === retiredPath || normalizedPath.startsWith(`${retiredPath}/`)
    )
  ) {
    return false
  }
  return ALLOWED_PATHS.has(normalizedPath) || ALLOWED_PREFIXES.some(
    (prefix) =>
      normalizedPath.startsWith(prefix) || normalizedPath === prefix.slice(0, -1)
  )
}

function safeDecodePath(path: string): string | null {
  try {
    return decodeURIComponent(path)
  } catch {
    return null
  }
}

function validatePath(path: string | undefined): string | null {
  if (!path) return null
  const decoded = safeDecodePath(path)
  if (!decoded) return null
  if (
    path.includes('..') ||
    decoded.includes('..') ||
    decoded.split('/').includes('.') ||
    path.includes('//') ||
    decoded.includes('//') ||
    path.includes('\\') ||
    decoded.includes('\\')
  ) {
    return null
  }
  if (!isAllowedPath(decoded)) return null
  return path
}

function buildCleanQuery(url: URL): string {
  const params = new URLSearchParams()
  url.searchParams.forEach((value, key) => {
    params.append(key, value)
  })
  return params.toString()
}

interface ProxyBody {
  content: BodyInit | undefined
  isJson: boolean
}

const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

async function readProxyBody(request: NextRequest): Promise<ProxyBody> {
  if (!BODY_METHODS.has(request.method)) return { content: undefined, isJson: false }
  const contentType = request.headers.get('content-type') ?? ''
  if (contentType.includes('multipart/form-data')) return { content: await request.formData(), isJson: false }
  const text = await request.text().catch(() => '')
  return text ? { content: text, isJson: true } : { content: undefined, isJson: false }
}

async function proxyRequest(
  request: NextRequest,
  apiPath: string,
  token: string | null,
  body: ProxyBody,
): Promise<Response> {
  const apiBase = process.env.API_BASE ?? 'http://localhost:5000'
  const queryString = buildCleanQuery(new URL(request.url))
  const targetUrl = queryString
    ? `${apiBase}/api/${apiPath}?${queryString}`
    : `${apiBase}/api/${apiPath}`

  const method = request.method
  const headers: Record<string, string> = { ...API_VERSION_HEADERS }
  const eventOrigin = request.headers.get('x-orbit-event-origin')
  if (eventOrigin && eventOrigin.length <= 128 && method !== 'GET' && method !== 'HEAD') {
    headers['X-Orbit-Event-Origin'] = eventOrigin
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }

  const appVersion = process.env.APP_VERSION
  if (appVersion) {
    headers[APP_VERSION_HEADER] = appVersion
  }

  Object.assign(headers, buildForwardedClientHeaders(request))
  if (apiPath.toLowerCase().startsWith('auth/')) {
    Object.assign(headers, buildBffForwardingHeaders(request))
  }

  if (body.isJson) headers['Content-Type'] = 'application/json'
  const idempotencyKey = request.headers.get('idempotency-key')
  if (idempotencyKey && BODY_METHODS.has(method) && IDEMPOTENCY_KEY.test(idempotencyKey)) headers['Idempotency-Key'] = idempotencyKey

  const init: RequestInit = { method, headers, body: body.content, cache: 'no-store', signal: request.signal }
  const limit = requestTimeLimitFor(`/api/${apiPath}`)
  try {
    if (limit === null || body.content instanceof FormData) return await fetch(targetUrl, init)
    return await fetchWithTimeLimit(fetch, targetUrl, init, limit)
  } catch (error) {
    if (isRequestTimedOut(error)) return Response.json({ error: 'Network request timed out', errorCode: 'UPSTREAM_TIMEOUT' }, { status: 504 })
    // WHY: the browser ended the request at its own limit, so nobody reads this answer, https://github.com/orbit-habits/orbit-tickets/issues/3167
    if (request.signal.aborted) return new Response(null, { status: 499 })
    return Response.json({ error: 'The API could not be reached', errorCode: 'UPSTREAM_UNREACHABLE' }, { status: 502 })
  }
}

const IDEMPOTENCY_KEY = /^[\w-]{1,128}$/

const SAFE_FORWARD_HEADERS = [
  'cache-control',
  'content-type',
  'x-ratelimit-limit',
  'x-ratelimit-remaining',
  'x-ratelimit-reset',
  'x-total-count',
  'x-total-pages',
  'retry-after',
]

function buildResponseHeaders(source: Response): Headers {
  const result = new Headers()
  result.set('cache-control', 'private, no-store, max-age=0')
  for (const name of SAFE_FORWARD_HEADERS) {
    const value = source.headers.get(name)
    if (value) result.set(name, value)
  }
  if (!result.has('content-type')) {
    result.set('content-type', 'application/json')
  }
  return result
}

const NULL_BODY_STATUSES = new Set([204, 205, 304])
const REFRESH_PATH = API.auth.refresh.replace(/^\/api\//, '')
function isChatWrite(request: NextRequest, path: string): boolean {
  const decodedPath = safeDecodePath(path)?.toLowerCase()
  return request.method === 'POST' && (decodedPath === 'chat' || decodedPath?.startsWith('chat/') === true)
}

// WHY: a chat write always names the account, and any other change that names one is refused for another account, as serverAuthMutate does for a server action, https://github.com/orbit-habits/orbit-tickets/issues/3167
function requiresHeldAccount(request: NextRequest, path: string): boolean {
  if (isChatWrite(request, path)) return true
  return BODY_METHODS.has(request.method) && request.headers.has('x-orbit-held-account-id') && !path.toLowerCase().startsWith('auth/')
}

function accountChangedResponse(): NextResponse {
  return NextResponse.json(
    { error: 'Account changed', errorCode: ACCOUNT_CHANGED_ERROR_CODE },
    { status: 409, headers: { 'cache-control': 'private, no-store, max-age=0' } },
  )
}

// WHY: a cookie that the session could not resolve but that names another account gets the refusal of assertUnresolvedAccountCookie of a server action, https://github.com/orbit-habits/orbit-tickets/issues/3167
async function cookieNamesAnotherAccount(heldAccountId: string | null): Promise<boolean> {
  if (!heldAccountId) return false
  const cookieToken = (await cookies()).get(AUTH_COOKIE)?.value
  return Boolean(cookieToken) && getAccountIdFromToken(cookieToken!) !== heldAccountId
}

async function initialHeldAccountRefusal(
  request: NextRequest,
  path: string,
  token: string | null,
  refreshFailed: boolean,
): Promise<NextResponse | null> {
  if (!requiresHeldAccount(request, path)) return null
  if (!token) {
    if (!refreshFailed && await cookieNamesAnotherAccount(request.headers.get('x-orbit-held-account-id'))) return accountChangedResponse()
    return NextResponse.json({ error: 'Unauthorized' }, {
      status: 401,
      headers: {
        'cache-control': 'private, no-store, max-age=0',
        ...(refreshFailed ? { [SESSION_REFRESH_HEADER]: SESSION_REFRESH_FAILED_VALUE } : {}),
      },
    })
  }
  const heldAccountId = request.headers.get('x-orbit-held-account-id')
  return heldAccountId && getAccountIdFromToken(token) === heldAccountId
    ? null
    : accountChangedResponse()
}

async function toNextResponse(
  source: Response,
  sessionRefreshFailed = false,
): Promise<NextResponse> {
  source = await normalizeUpstreamResponse(source)
  const body = NULL_BODY_STATUSES.has(source.status) ? null : await source.arrayBuffer()
  const headers = buildResponseHeaders(source)
  if (sessionRefreshFailed) {
    headers.set(SESSION_REFRESH_HEADER, SESSION_REFRESH_FAILED_VALUE)
  }
  return new NextResponse(body, {
    status: source.status,
    headers,
  })
}

async function handleProxy(request: NextRequest, path: string) {
  if (request.method === 'POST' && path.toLowerCase() === 'reminders/done') {
    return toNextResponse(await proxyRequest(request, path, null, await readProxyBody(request)))
  }
  const session = await resolveServerSession()
  if (session.refreshFailed) {
    return NextResponse.json({ error: 'Unauthorized' }, {
      status: 401,
      headers: {
        'cache-control': 'private, no-store, max-age=0',
        [SESSION_REFRESH_HEADER]: SESSION_REFRESH_FAILED_VALUE,
      },
    })
  }
  const protectHeldAccount = requiresHeldAccount(request, path)
  const heldAccountId = request.headers.get('x-orbit-held-account-id')
  const refusal = await initialHeldAccountRefusal(request, path, session.token, session.refreshFailed)
  if (refusal) return refusal
  const body = await readProxyBody(request)
  const response = await proxyRequest(request, path, session.token, body)

  if (response.status === 401 && path !== REFRESH_PATH) {
    const refreshedSession = await resolveServerSession({ forceRefresh: true })
    if (refreshedSession.token) {
      if (protectHeldAccount
        && getAccountIdFromToken(refreshedSession.token) !== heldAccountId) {
        return accountChangedResponse()
      }
      const retryResponse = await proxyRequest(request, path, refreshedSession.token, body)
      return toNextResponse(retryResponse)
    }
    return toNextResponse(
      response,
      refreshedSession.refreshFailed,
    )
  }

  return toNextResponse(response)
}

/** Single handler for all HTTP methods -- eliminates S4144 duplicate functions */
async function handler(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path: segments } = await params
  const path = segments.join('/')
  const validated = validatePath(path)
  if (!validated) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  return handleProxy(request, validated)
}

export {
  handler as GET,
  handler as POST,
  handler as PUT,
  handler as PATCH,
  handler as DELETE,
}
