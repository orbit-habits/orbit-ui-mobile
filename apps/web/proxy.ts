import { resolveRequestLanguage } from '@/lib/resolve-request-language'
import { NextResponse, type NextRequest } from 'next/server'
import {
  ACCOUNT_ID_HEADER,
  AUTH_COOKIE,
  REFRESH_COOKIE,
  getAccountIdFromToken,
  resolveSessionTokens,
  setSessionCookies,
  type SessionTokens,
} from '@/lib/auth-api'
import { RENDER_DATE_HEADER, RENDER_PATHNAME_HEADER } from '@/lib/server-preload-headers'
import { accountEventApiBase } from '@/lib/account-event-api-base'
import { isPublicPath, SENTRY_TUNNEL_ROUTE } from '@/lib/public-paths'
import { z } from 'zod'
import { GOOGLE_OAUTH_COOKIE } from '@/lib/google-oauth-cookie'
import { APPLE_OAUTH_COOKIE } from '@/lib/apple-oauth-cookie'
import { readPendingState } from '@/lib/pending-oauth-state'
import { getGoogleAuthAppIntent } from '@/lib/google-auth-app-intent'
import { desktopAttemptSchema } from '@/lib/desktop-auth'
import { mightBeServerReferenceId } from 'next/dist/shared/lib/server-reference-info'
import { ONBOARDING_DONE_COOKIE } from '@/lib/client-cookie'

const CONTENT_SECURITY_POLICY = 'Content-Security-Policy'
const STATIC_IMAGE_PATH = /\.(?:svg|png|jpg|jpeg|gif|webp|ico)$/
const PUBLIC_ROOT_FILES = new Set(['/sw.js', '/robots.txt'])
const desktopCallbackAttemptSchema = z.object({
  state: z.string().min(1),
  desktop: desktopAttemptSchema,
})

function redirectDesktopCallback(request: NextRequest): NextResponse | null {
  const params = request.nextUrl.searchParams
  if (request.nextUrl.pathname !== '/auth-callback' || params.get('provider') === 'apple') return null

  let stored: unknown = null
  try {
    stored = JSON.parse(request.cookies.get(GOOGLE_OAUTH_COOKIE)?.value ?? 'null')
  } catch { stored = null }
  const pending = desktopCallbackAttemptSchema.safeParse(stored)
  if (!pending.success || params.getAll('state').length !== 1 || params.get('state') !== pending.data.state) return null

  const query = new URLSearchParams()
  for (const key of ['code', 'state', 'error']) {
    const values = params.getAll(key)
    if (values.length === 1) query.set(key, values[0]!)
  }
  return NextResponse.redirect(new URL(`/api/auth/desktop/callback?${query}`, request.url), {
    status: 307,
    headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  })
}

// WHY: Chrome on Android opens an intent:// URL with no prompt only when a redirect carries the tap, and blocks a launch from page script: https://developer.chrome.com/docs/android/intents
function redirectAndroidAppCallback(request: NextRequest): NextResponse | null {
  if (request.nextUrl.pathname !== '/auth-callback') return null
  const params = request.nextUrl.searchParams
  const provider = params.get('provider') === 'apple' ? APPLE_OAUTH_COOKIE : GOOGLE_OAUTH_COOKIE
  const site = process.env.NEXT_PUBLIC_SITE_URL ? new URL(process.env.NEXT_PUBLIC_SITE_URL) : request.nextUrl
  const intent = getGoogleAuthAppIntent({
    callback: { protocol: site.protocol, host: site.host, search: request.nextUrl.search },
    userAgent: request.headers.get('user-agent') ?? '',
    pendingWebState: readPendingState(request.cookies.get(provider)?.value),
    packageName: process.env.NEXT_PUBLIC_PLAY_PACKAGE_NAME,
  })
  if (!intent) return null
  return new NextResponse(null, {
    status: 302,
    headers: { Location: intent, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  })
}

function buildSignInRedirect(request: NextRequest, pathname: string): URL {
  const url = new URL('/login', process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000')
  if (pathname.startsWith('/') && !pathname.startsWith('//')) {
    url.searchParams.set('returnUrl', pathname + request.nextUrl.search)
  }
  if (request.cookies.has(AUTH_COOKIE) || request.cookies.has(REFRESH_COOKIE)) url.searchParams.set('signedOut', '1')
  return url
}

function publicUrl(pathname: string): URL {
  return new URL(pathname, process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000')
}

function opensFirstUse(request: NextRequest): boolean {
  return (request.method === 'GET' || request.method === 'HEAD') && request.cookies.get(ONBOARDING_DONE_COOKIE)?.value !== '1' && !request.cookies.has(AUTH_COOKIE) && !request.cookies.has(REFRESH_COOKIE)
}

function signInInProgress(params: URLSearchParams): boolean {
  return (params.has('email') && params.has('code')) || params.has('error') || params.get('googleError') === '1'
}

// WHY: a browser with no session that never finished nor skipped the first use gets the first slide as finished HTML, with one redirect and no empty page: https://web.dev/articles/rendering-on-the-web
function redirectToFirstUse(request: NextRequest, pathname: string): URL | null {
  if (!opensFirstUse(request)) return null
  if (pathname === '/' && !request.nextUrl.search) return publicUrl('/onboarding')
  if (pathname !== '/login' || signInInProgress(request.nextUrl.searchParams)) return null
  const url = publicUrl('/onboarding')
  url.search = request.nextUrl.search
  return url
}

async function resolveProxySession(request: NextRequest): Promise<{
  token: string | null
  refreshedTokens: SessionTokens | null
}> {
  const authToken = request.cookies.get(AUTH_COOKIE)?.value ?? null
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value ?? null
  let refreshedTokens: SessionTokens | null = null

  const session = await resolveSessionTokens({
    authToken,
    refreshToken,
    language: resolveRequestLanguage(request.cookies.get('i18n_locale')?.value, request.headers.get('accept-language')),
    persistSession: (tokens) => {
      refreshedTokens = tokens
    },
  })

  return {
    token: session.token,
    refreshedTokens,
  }
}

async function applyRefreshedSession(
  response: NextResponse,
  refreshedTokens: SessionTokens | null,
): Promise<NextResponse> {
  if (refreshedTokens) {
    await setSessionCookies(
      refreshedTokens.token,
      refreshedTokens.refreshToken,
      response.cookies,
    )
  }

  return response
}

function createContentSecurityPolicy(nonce: string): string {
  const uploadBucketOrigin = process.env.NEXT_PUBLIC_UPLOAD_BUCKET_ORIGIN
    ? new URL(process.env.NEXT_PUBLIC_UPLOAD_BUCKET_ORIGIN).origin
    : null
  const apiOrigin = new URL(accountEventApiBase()).origin
  const developmentScriptSource =
    process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''

  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${developmentScriptSource}`,
    "style-src 'self' 'unsafe-inline'",
    "frame-src https://challenges.cloudflare.com",
    `img-src 'self' blob: data: ${apiOrigin}${uploadBucketOrigin ? ` ${uploadBucketOrigin}` : ''}`,
    "font-src 'self' data:",
    `connect-src 'self' ${apiOrigin}${uploadBucketOrigin ? ` ${uploadBucketOrigin}` : ''} blob:`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

function secureResponse(response: NextResponse, contentSecurityPolicy: string) {
  response.headers.set(CONTENT_SECURITY_POLICY, contentSecurityPolicy)
  return response
}

function isStaleServerAction(request: NextRequest) {
  const clientDeploymentId = request.headers.get('x-deployment-id')
  const deploymentId = process.env.NEXT_PUBLIC_WEB_COMMIT_SHA
  return request.method === 'POST' && request.headers.has('next-action') &&
    deploymentId && clientDeploymentId && clientDeploymentId !== deploymentId
}

export function isRouteHandlerPath(pathname: string): boolean {
  return pathname.startsWith('/api/') || pathname === SENTRY_TUNNEL_ROUTE || pathname === '/ingest' || pathname.startsWith('/ingest/')
}

// WHY: Next treats every multipart POST to a page as a possible form action and answers 500 when the body does not parse: https://github.com/vercel/next.js/blob/v16.4.3/packages/next/src/server/lib/server-action-request-meta.ts
async function isMalformedServerAction(request: NextRequest): Promise<boolean> {
  if (request.method !== 'POST') return false
  const actionId = request.headers.get('next-action')
  if (actionId !== null && !mightBeServerReferenceId(actionId)) return true
  const contentType = request.headers.get('content-type') ?? ''
  if (!contentType.startsWith('multipart/form-data')) return false
  try {
    await request.clone().formData()
    return false
  } catch {
    return true
  }
}

async function rejectServerAction(request: NextRequest, contentSecurityPolicy: string): Promise<Response | null> {
  if (await isMalformedServerAction(request)) {
    return new Response(null, {
      status: 400,
      headers: { 'Cache-Control': 'no-store', [CONTENT_SECURITY_POLICY]: contentSecurityPolicy },
    })
  }

  if (isStaleServerAction(request)) {
    return new Response(null, {
      status: 409,
      headers: {
        'x-nextjs-action-not-found': '1',
        'Content-Type': 'text/plain',
        'Cache-Control': 'no-store',
        [CONTENT_SECURITY_POLICY]: contentSecurityPolicy,
      },
    })
  }

  return null
}

function buildProxyRequestHeaders(request: NextRequest, nonce: string, contentSecurityPolicy: string): Headers {
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-nonce', nonce)
  requestHeaders.set(CONTENT_SECURITY_POLICY, contentSecurityPolicy)
  requestHeaders.delete(ACCOUNT_ID_HEADER)
  requestHeaders.delete(RENDER_PATHNAME_HEADER)
  requestHeaders.delete(RENDER_DATE_HEADER)
  requestHeaders.set(RENDER_PATHNAME_HEADER, request.nextUrl.pathname)
  const requestedDate = request.nextUrl.searchParams.get('date')
  if (requestedDate) requestHeaders.set(RENDER_DATE_HEADER, requestedDate)
  return requestHeaders
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64')
  const contentSecurityPolicy = createContentSecurityPolicy(nonce)
  const requestHeaders = buildProxyRequestHeaders(request, nonce, contentSecurityPolicy)

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL
    ? new URL(process.env.NEXT_PUBLIC_SITE_URL)
    : null
  const requestHost = request.headers.get('host')
  if (
    pathname !== '/api/health' &&
    siteUrl &&
    siteUrl.hostname !== 'localhost' &&
    requestHost &&
    requestHost.toLowerCase() !== siteUrl.host &&
    request.headers.get('x-forwarded-host')?.toLowerCase() !== siteUrl.host
  ) {
    const redirectUrl = new URL(siteUrl.origin)
    redirectUrl.pathname = pathname
    redirectUrl.search = request.nextUrl.search
    return secureResponse(
      NextResponse.redirect(redirectUrl, 308),
      contentSecurityPolicy,
    )
  }

  if (
    isRouteHandlerPath(pathname) ||
    pathname.startsWith('/_next/') ||
    STATIC_IMAGE_PATH.test(pathname) ||
    PUBLIC_ROOT_FILES.has(pathname)
  ) {
    return secureResponse(
      NextResponse.next({ request: { headers: requestHeaders } }),
      contentSecurityPolicy,
    )
  }

  const actionRejection = await rejectServerAction(request, contentSecurityPolicy)
  if (actionRejection) return actionRejection

  const isPublic = isPublicPath(pathname)
  const shouldResolveSession = pathname === '/login' || !isPublic
  const session = shouldResolveSession
    ? await resolveProxySession(request)
    : { token: null, refreshedTokens: null }

  const accountId = session.token ? getAccountIdFromToken(session.token) : null
  if (accountId) requestHeaders.set(ACCOUNT_ID_HEADER, accountId)

  if (!session.token && !isPublic) {
    return secureResponse(NextResponse.redirect(redirectToFirstUse(request, pathname) ?? buildSignInRedirect(request, pathname)), contentSecurityPolicy)
  }

  const firstUse = session.token ? null : redirectToFirstUse(request, pathname)
  if (firstUse) return secureResponse(NextResponse.redirect(firstUse), contentSecurityPolicy)

  if (session.token && pathname === '/login' && request.nextUrl.searchParams.get('googleError') !== '1') {
    const url = new URL('/', process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000')
    return secureResponse(
      await applyRefreshedSession(
        NextResponse.redirect(url),
        session.refreshedTokens,
      ),
      contentSecurityPolicy,
    )
  }

  return secureResponse(
    redirectDesktopCallback(request) ?? redirectAndroidAppCallback(request) ?? await applyRefreshedSession(
      NextResponse.next({ request: { headers: requestHeaders } }),
      session.refreshedTokens,
    ),
    contentSecurityPolicy,
  )
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|api/health$|manifest\\.webmanifest$|pwa-(?:192x192|512x512|maskable-512x512)\\.png$).*)'],
}
