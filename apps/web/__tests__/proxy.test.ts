import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { NextRequest, NextResponse } from 'next/server'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { config, isRouteHandlerPath, proxy } from '@/proxy'
import {
  clearSessionCookies,
  resolveSessionTokens,
  setSessionCookies,
} from '@/lib/auth-api'
import nextConfig from '../next.config'
import { createManifest } from '@/lib/manifest'
import { SENTRY_TUNNEL_ROUTE } from '@/lib/public-paths'
import { ONBOARDING_DONE_COOKIE } from '@/lib/client-cookie'

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }))
import { POST as issueEventTicket } from '@/app/api/events/ticket/route'
import { serverAuthMutate } from '@/lib/server-fetch'

vi.mock('@/lib/server-fetch', () => ({ serverAuthMutate: vi.fn() }))

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
vi.setSystemTime(PINNED_TEST_TIME)
beforeEach(() => vi.setSystemTime(PINNED_TEST_TIME))
afterEach(() => vi.useRealTimers())

vi.mock('@/lib/auth-api', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/auth-api')>(),
  clearSessionCookies: vi.fn(),
  resolveSessionTokens: vi.fn(),
  setSessionCookies: vi.fn(),
}))

vi.mock('next/server', async () => {
  const actual = await vi.importActual<typeof import('next/server')>('next/server')
  const makeResponse = (type: 'next' | 'redirect', url?: string) => ({
    type,
    url,
    cookies: { set: vi.fn() },
    headers: new Headers(),
  })

  return {
    ...actual,
    NextResponse: {
      next: vi.fn(() => makeResponse('next')),
      redirect: vi.fn((url: URL) => makeResponse('redirect', url.toString())),
      json: actual.NextResponse.json,
    },
  }
})

const FIRST_USE_DONE = { [ONBOARDING_DONE_COOKIE]: '1' }

function createRequest(path: string, options: {
  cookies?: Record<string, string>
  method?: string
  host?: string
  headers?: Record<string, string>
} = {}) {
  const url = new URL(path, 'http://localhost:3000')
  const request = new NextRequest(url, {
    method: options.method,
    headers: { ...options.headers, ...(options.host ? { host: options.host } : {}) },
  })

  if (options.cookies) {
    for (const [name, value] of Object.entries(options.cookies)) {
      request.cookies.set(name, value)
    }
  }

  return request
}

describe('proxy', () => {
  beforeEach(() => {
    vi.stubEnv('API_BASE', 'https://api.useorbit.org')
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://app.useorbit.org')
    vi.stubEnv('NEXT_PUBLIC_EVENT_API_BASE', undefined)
    vi.stubEnv('NEXT_PUBLIC_UPLOAD_BUCKET_ORIGIN', undefined)
    vi.mocked(NextResponse.next).mockReset()
    vi.mocked(NextResponse.redirect).mockClear()
    vi.mocked(resolveSessionTokens).mockReset()
    vi.mocked(clearSessionCookies).mockReset()
    vi.mocked(setSessionCookies).mockReset()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it.each(['app.useorbit.org', 'app-staging.useorbit.org'])('passes the Apple association through on %s without redirects or authentication', async (host) => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', `https://${host}`)
    const response = await proxy(createRequest('/.well-known/apple-app-site-association', { host }))
    expect(response).toMatchObject({ type: 'next' })
    expect(NextResponse.redirect).not.toHaveBeenCalled()
    expect(resolveSessionTokens).not.toHaveBeenCalled()
  })

  it('allows public legal pages and unknown paths beneath them without resolving a session', async () => {
    for (const path of ['/terms', '/terms/x', '/privacy', '/privacy/x', '/delete-account', '/about']) {
      const response = await proxy(createRequest(path))

      expect(response).toMatchObject({ type: 'next' })
    }
    expect(resolveSessionTokens).not.toHaveBeenCalled()
  })

  it.each([false, true])('serves robots.txt without resolving a session (authenticated: %s)', async (authenticated) => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({
      token: authenticated ? 'valid-token' : null,
      expiresAt: authenticated ? Date.now() + 3600000 : null,
      refreshed: false,
      refreshFailed: false,
    })

    const response = await proxy(createRequest('/robots.txt', {
      cookies: authenticated ? { auth_token: 'valid-token' } : undefined,
    }))

    expect(response).toMatchObject({ type: 'next' })
    expect(resolveSessionTokens).not.toHaveBeenCalled()
    expect(NextResponse.redirect).not.toHaveBeenCalled()
    expect(readFileSync('public/robots.txt', 'utf8')).toBe(
      'User-agent: *\nDisallow: /\n\nAllow: /terms\nAllow: /privacy\nAllow: /delete-account\n',
    )
  })

  it.each([
    ['/', '/'],
    ['/robots.txt/dashboard', '/robots.txt/dashboard'],
    ['/robots.txt.bak', '/robots.txt.bak'],
    ['/robots.txt/../dashboard', '/dashboard'],
  ])('keeps signed-out %s protected', async (path, returnUrl) => {
    const actual = await vi.importActual<typeof import('next/server')>('next/server')
    vi.mocked(NextResponse.redirect).mockImplementationOnce(actual.NextResponse.redirect)
    vi.mocked(resolveSessionTokens).mockResolvedValue({
      token: null,
      expiresAt: null,
      refreshed: false,
      refreshFailed: false,
    })

    const response = await proxy(createRequest(path, { cookies: FIRST_USE_DONE }))
    const destination = new URL('/login', 'https://app.useorbit.org')
    destination.searchParams.set('returnUrl', returnUrl)

    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe(destination.toString())
  })

  it.each([
    ['/', undefined, '/onboarding'],
    ['/login', undefined, '/onboarding'],
    ['/login?ref=ABC123&returnUrl=%2Fprofile', undefined, '/onboarding?ref=ABC123&returnUrl=%2Fprofile'],
    ['/', FIRST_USE_DONE, '/login?returnUrl=%2F'],
    ['/', { refresh_token: 'stale' }, '/login?returnUrl=%2F&signedOut=1'],
  ])('sends a signed-out GET %s with cookies %o to %s in one redirect', async (path, cookies, destination) => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({ token: null, expiresAt: null, refreshed: false, refreshFailed: false })
    await proxy(createRequest(path, { cookies }))
    expect(NextResponse.redirect).toHaveBeenCalledOnce()
    expect(vi.mocked(NextResponse.redirect).mock.calls[0]![0]).toEqual(new URL(destination, 'https://app.useorbit.org'))
  })

  it.each([
    ['/login', FIRST_USE_DONE, 'GET'],
    ['/login?email=person%40example.com&code=424242', undefined, 'GET'],
    ['/login?error=access_denied', undefined, 'GET'],
    ['/login?googleError=1', undefined, 'GET'],
    ['/login', undefined, 'POST'],
  ])('serves the sign-in of %s with cookies %o on %s with no redirect', async (path, cookies, method) => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({ token: null, expiresAt: null, refreshed: false, refreshFailed: false })
    expect(await proxy(createRequest(path, { cookies, method }))).toMatchObject({ type: 'next' })
    expect(NextResponse.redirect).not.toHaveBeenCalled()
  })

  it('passes signed-out PostHog assets and capture requests through the proxy', async () => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({
      token: null,
      expiresAt: null,
      refreshed: false,
      refreshFailed: false,
    })
    const assetUrl = 'http://localhost:3000/ingest/static/array.js'
    const captureUrl = 'http://localhost:3000/ingest/e/'
    const flagsUrl = 'http://localhost:3000/ingest/flags/?v=2'

    for (const url of [assetUrl, captureUrl, flagsUrl]) {
      expect(unstable_doesMiddlewareMatch({ config, url })).toBe(true)
    }

    const assetResponse = await proxy(createRequest('/ingest/static/array.js'))
    const captureResponse = await proxy(createRequest('/ingest/e/', { method: 'POST' }))
    const flagsResponse = await proxy(createRequest('/ingest/flags/?v=2', { method: 'POST' }))

    expect(assetResponse).toMatchObject({ type: 'next' })
    expect(captureResponse).toMatchObject({ type: 'next' })
    expect(flagsResponse).toMatchObject({ type: 'next' })
    expect(resolveSessionTokens).not.toHaveBeenCalled()
    expect(NextResponse.redirect).not.toHaveBeenCalled()
  })

  it('passes a signed-out Sentry tunnel envelope through the proxy', async () => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({
      token: null,
      expiresAt: null,
      refreshed: false,
      refreshFailed: false,
    })
    const tunnelUrl = 'http://localhost:3000/monitoring?o=1&p=2&r=us'

    expect(unstable_doesMiddlewareMatch({ config, url: tunnelUrl })).toBe(true)

    const response = await proxy(createRequest('/monitoring?o=1&p=2&r=us', { method: 'POST' }))

    expect(response).toMatchObject({ type: 'next' })
    expect(resolveSessionTokens).not.toHaveBeenCalled()
    expect(NextResponse.redirect).not.toHaveBeenCalled()
  })

  it('serves the Sentry tunnel from its route handler instead of a header-forwarding rewrite', async () => {
    const rewrites = await nextConfig.rewrites?.() ?? []
    const rules = Array.isArray(rewrites)
      ? rewrites
      : [...rewrites.beforeFiles ?? [], ...rewrites.afterFiles ?? [], ...rewrites.fallback ?? []]

    expect(rules.filter(({ source }) => source.startsWith(SENTRY_TUNNEL_ROUTE))).toEqual([])
  })

  it('keeps trailing slashes on PostHog requests', () => {
    expect(nextConfig.skipTrailingSlashRedirect).toBe(true)
  })

  it('keeps PostHog off the external rewrite proxy', async () => {
    const configured = await nextConfig.rewrites?.()
    const rewrites = Array.isArray(configured)
      ? configured
      : [...configured?.beforeFiles ?? [], ...configured?.afterFiles ?? [], ...configured?.fallback ?? []]

    expect(rewrites.filter(({ source }) => source.startsWith('/ingest'))).toEqual([])
  })

  it('rejects a stale login action before session redirects or action execution', async () => {
    vi.stubEnv('NEXT_PUBLIC_WEB_COMMIT_SHA', 'current-build')
    vi.mocked(resolveSessionTokens).mockResolvedValue({ token: null, expiresAt: null, refreshed: false, refreshFailed: false })
    const response = await proxy(createRequest('/login?returnUrl=%2F', {
      method: 'POST',
      headers: { 'next-action': '00' + 'a'.repeat(40), 'x-deployment-id': 'previous-build' },
    }))

    expect(response.status).toBe(409)
    expect(response.headers.get('x-nextjs-action-not-found')).toBe('1')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(resolveSessionTokens).not.toHaveBeenCalled()
    expect(NextResponse.next).not.toHaveBeenCalled()
    expect(NextResponse.redirect).not.toHaveBeenCalled()
  })

  it('uses the image commit as the Next deployment identifier', async () => {
    vi.stubEnv('NEXT_PUBLIC_WEB_COMMIT_SHA', 'current-build')
    vi.resetModules()
    const { default: releaseConfig } = await import('../next.config')
    expect(releaseConfig.deploymentId).toBe('current-build')
  })

  it.each(['current-build', undefined])('passes a current or unversioned action to Next (%s)', async (deploymentId) => {
    vi.stubEnv('NEXT_PUBLIC_WEB_COMMIT_SHA', 'current-build')
    vi.mocked(resolveSessionTokens).mockResolvedValue({ token: null, expiresAt: null, refreshed: false, refreshFailed: false })
    const response = await proxy(createRequest('/login', {
      method: 'POST',
      headers: { 'next-action': '00' + 'a'.repeat(40), ...(deploymentId ? { 'x-deployment-id': deploymentId } : {}) },
    }))
    expect(response.headers.has('x-nextjs-action-not-found')).toBe(false)
    expect(resolveSessionTokens).toHaveBeenCalledOnce()
    expect(NextResponse.next).toHaveBeenCalledOnce()
  })

  it.each([
    { path: '/login', method: 'GET', action: true },
    { path: '/login', method: 'POST', action: false },
    { path: '/api/auth/send-code', method: 'POST', action: true },
  ])('preserves non-action requests: $method $path with action header $action', async ({ path, method, action }) => {
    vi.stubEnv('NEXT_PUBLIC_WEB_COMMIT_SHA', 'current-build')
    vi.mocked(resolveSessionTokens).mockResolvedValue({ token: null, expiresAt: null, refreshed: false, refreshFailed: false })
    const response = await proxy(createRequest(path, {
      method,
      cookies: FIRST_USE_DONE,
      headers: { 'x-deployment-id': 'previous-build', ...(action ? { 'next-action': '00' + 'a'.repeat(40) } : {}) },
    }))
    expect(response.headers.has('x-nextjs-action-not-found')).toBe(false)
    expect(NextResponse.next).toHaveBeenCalledOnce()
  })

  it('adds an enforcing nonce-based content security policy to rendered pages', async () => {
    const response = await proxy(createRequest('/terms'))
    const nextOptions = vi.mocked(NextResponse.next).mock.calls[0]![0]
    const forwardedHeaders = nextOptions?.request?.headers as Headers
    const contentSecurityPolicy = response.headers.get('Content-Security-Policy')
    const configuredHeaders = await nextConfig.headers?.()
    const contentSecurityPolicyDefinitions = [
      contentSecurityPolicy,
      ...(configuredHeaders ?? []).flatMap(({ headers }) =>
        headers
          .filter(({ key }) => key.toLowerCase() === 'content-security-policy')
          .map(({ value }) => value),
      ),
    ].filter((value): value is string => value !== null)

    expect(contentSecurityPolicyDefinitions).toHaveLength(1)
    expect(contentSecurityPolicy).toMatch(
      /^default-src 'self'; script-src 'self' 'nonce-[^']+' 'strict-dynamic'/,
    )
    expect(contentSecurityPolicy).toContain("connect-src 'self'")
    expect(contentSecurityPolicy).toContain("base-uri 'self'")
    expect(contentSecurityPolicy).toContain("form-action 'self'")
    expect(contentSecurityPolicy).toContain("frame-ancestors 'none'")
    expect(contentSecurityPolicy).not.toContain("script-src 'self' 'unsafe-inline'")
    expect(forwardedHeaders.get('Content-Security-Policy')).toBe(contentSecurityPolicy)
    expect(forwardedHeaders.get('x-nonce')).toMatch(/^[A-Za-z0-9+/]+=*$/)
  })

  it.each([
    ['production', 'https://orbit-uploads-production-713285551626.s3.us-east-2.amazonaws.com', 'https://orbit-uploads-staging-713285551626.s3.us-east-2.amazonaws.com'],
    ['staging', 'https://orbit-uploads-staging-713285551626.s3.us-east-2.amazonaws.com', 'https://orbit-uploads-production-713285551626.s3.us-east-2.amazonaws.com'],
  ])('allows the %s upload bucket without broadening the CSP', async (_, bucketOrigin, otherBucketOrigin) => {
    vi.stubEnv('NEXT_PUBLIC_UPLOAD_BUCKET_ORIGIN', bucketOrigin)
    vi.stubEnv('API_BASE', 'https://api.example.test')

    const response = await proxy(createRequest('/terms'))
    const directives = response.headers.get('Content-Security-Policy')!.split('; ')
    const imageSources = directives.find((directive) => directive.startsWith('img-src '))!.split(' ')
    const connectionSources = directives.find((directive) => directive.startsWith('connect-src '))!.split(' ')

    for (const sources of [imageSources, connectionSources]) {
      expect(sources).toContain(bucketOrigin)
      expect(sources).not.toContain(otherBucketOrigin)
    }
    expect(imageSources).toContain('https://api.example.test')
    expect(directives.join('; ')).not.toContain('*.amazonaws.com')
  })

  it('returns the ticket API origin for the stream and allows it in connect-src', async () => {
    vi.stubEnv('API_BASE', 'http://localhost:5000')
    vi.mocked(serverAuthMutate).mockResolvedValue({ ticket: 'ticket' })
    const ticketResponse = await issueEventTicket()
    const { apiBase } = await ticketResponse.json() as { apiBase: string }
    const response = await proxy(createRequest('/terms'))
    const connectSource = response.headers.get('Content-Security-Policy')?.split('; ')
      .find((directive) => directive.startsWith('connect-src '))?.split(' ')
    expect(apiBase).toBe(process.env.API_BASE)
    expect(connectSource).toContain(new URL(apiBase).origin)
  })

  it('uses the public event origin for the stream and connect-src when the API is internal', async () => {
    vi.stubEnv('API_BASE', 'http://localhost:5000')
    vi.stubEnv('NEXT_PUBLIC_EVENT_API_BASE', 'https://events.example.test')
    vi.mocked(serverAuthMutate).mockResolvedValue({ ticket: 'ticket' })
    const ticketResponse = await issueEventTicket()
    const { apiBase } = await ticketResponse.json() as { apiBase: string }
    const response = await proxy(createRequest('/terms'))
    const connectSource = response.headers.get('Content-Security-Policy')?.split('; ')
      .find((directive) => directive.startsWith('connect-src '))?.split(' ')

    expect(apiBase).toBe('https://events.example.test')
    expect(connectSource).toContain(new URL(apiBase).origin)
    expect(connectSource).not.toContain(process.env.API_BASE)
  })

  it('keeps the production API origin for tickets and streams', async () => {
    vi.mocked(serverAuthMutate).mockResolvedValue({ ticket: 'ticket' })
    const ticketResponse = await issueEventTicket()
    expect(await ticketResponse.json()).toMatchObject({ apiBase: 'https://api.useorbit.org' })
  })

  it('allows development scripts without an external auth origin', async () => {
    vi.stubEnv('NODE_ENV', 'development')

    const response = await proxy(createRequest('/api/profile'))
    const contentSecurityPolicy = response.headers.get('Content-Security-Policy')

    expect(contentSecurityPolicy).toContain("script-src 'self'")
    expect(contentSecurityPolicy).toContain("'unsafe-eval'")
    expect(contentSecurityPolicy).toContain(
      "connect-src 'self' https://api.useorbit.org",
    )
  })

  it.each([
    ['/_next/static/chunks/app.js', false],
    ['/_next/static/chunks/app.css', false],
    ['/_next/static/media/orbit.woff2', false],
    ['/_next/image?url=%2Fimages%2Forbit-logo.png&w=640&q=75', false],
    ['/api/health', false],
    ['/api/health?check=ready', false],
    ['/', true],
    ['/profile', true],
    ['/terms', true],
    ['/login?googleError=1', true],
    ['/api/habits', true],
    ['/api/profile', true],
    ['/api/health/check', true],
    ['/api/healthcheck', true],
    ['/app-ads.txt', true],
    ['/robots.txt', true],
    ['/sw.js', true],
    ['/favicon.ico', true],
    ['/images/orbit-logo.png', true],
    ['/_next/data/build/profile.json', true],
  ])('matches %s only when proxy coverage is required (%s)', (path, matches) => {
    expect(unstable_doesMiddlewareMatch({
      config,
      url: new URL(path, 'http://localhost:3000').toString(),
    })).toBe(matches)
  })

  it('keeps the health route outside the auth proxy', async () => {
    expect(unstable_doesMiddlewareMatch({ config, url: 'http://localhost:3000/api/health' })).toBe(false)
    expect(resolveSessionTokens).not.toHaveBeenCalled()
  })

  it('keeps every public install asset outside the auth proxy', async () => {
    for (const path of ['/manifest.webmanifest', ...(await createManifest()).icons!.map(({ src }) => src)]) {
      expect(unstable_doesMiddlewareMatch({
        config,
        url: `http://localhost:3000${path}?v=1`,
      })).toBe(false)
    }
  })

  it.each([
    '/profile',
    '/profile/account',
    '/profile/preferences',
    '/profile/ai',
    '/profile/notifications',
    '/manifest.webmanifest/private',
    '/manifest.webmanifest.json',
    '/pwa-192x192.png/private',
    '/pwa-512x512.png/private',
    '/pwa-maskable-512x512.png/private',
  ])('keeps %s protected when install assets are public', async (path) => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({
      token: null,
      expiresAt: null,
      refreshed: false,
      refreshFailed: false,
    })
    expect(unstable_doesMiddlewareMatch({
      config,
      url: `http://localhost:3000${path}`,
    })).toBe(true)

    await proxy(createRequest(path))

    const redirectUrl = vi.mocked(NextResponse.redirect).mock.calls[0]![0] as URL
    expect(redirectUrl.pathname).toBe('/login')
    expect(redirectUrl.searchParams.get('returnUrl')).toBe(path)
  })

  it.each(['account', 'preferences', 'ai', 'notifications'])(
    'allows the signed-in Perfil %s submenu and redirects after session rejection', async (submenu) => {
      const path = `/profile/${submenu}`
      vi.mocked(resolveSessionTokens).mockResolvedValueOnce({
        token: 'valid-token',
        expiresAt: Date.now() + 3600000,
        refreshed: false,
        refreshFailed: false,
      }).mockResolvedValueOnce({
        token: null,
        expiresAt: null,
        refreshed: false,
        refreshFailed: true,
      })

      expect(await proxy(createRequest(path))).toMatchObject({ type: 'next' })
      expect(await proxy(createRequest(path))).toMatchObject({ type: 'redirect' })
      const redirectUrl = vi.mocked(NextResponse.redirect).mock.calls[0]![0] as URL
      expect(redirectUrl.pathname).toBe('/login')
      expect(redirectUrl.searchParams.get('returnUrl')).toBe(path)
    },
  )

  it('permanently redirects the service host to the public site before resolving a session', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://staging.useorbit.org')
    vi.mocked(resolveSessionTokens).mockResolvedValue({
      token: null,
      expiresAt: null,
      refreshed: false,
      refreshFailed: false,
    })

    await proxy(createRequest('https://0.0.0.0:10000/login?x=1', {
      host: 'orbit-web-staging-eakn.onrender.com',
    }))

    expect(NextResponse.redirect).toHaveBeenCalledWith(
      new URL('https://staging.useorbit.org/login?x=1'),
      308,
    )
    expect(resolveSessionTokens).not.toHaveBeenCalled()
  })

  it.each([
    ['/login', 'GET', null],
    ['/', 'GET', 'valid-token'],
    ['/', 'POST', 'valid-token'],
  ])('serves the Worker-forwarded %s application route with %s', async (path, method, token) => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.mocked(resolveSessionTokens).mockResolvedValue({
      token,
      expiresAt: null,
      refreshed: false,
      refreshFailed: false,
    })
    const actual = await vi.importActual<typeof import('next/server')>('next/server')
    vi.mocked(NextResponse.next).mockImplementationOnce(actual.NextResponse.next)

    const response = await proxy(createRequest(`https://0.0.0.0:10000${path}`, {
      host: 'orbit-web-staging-eakn.onrender.com',
      method,
      cookies: FIRST_USE_DONE,
      headers: {
        'x-forwarded-host': 'app.useorbit.org',
        'x-forwarded-proto': 'https',
        origin: 'https://app.useorbit.org',
      },
    }))

    expect(NextResponse.redirect).not.toHaveBeenCalled()
    expect(response.status).toBe(200)
    expect(response.headers.get('location')).toBeNull()
    expect(response.headers.get('x-middleware-next')).toBe('1')
    const forwardedHeaders = vi.mocked(NextResponse.next).mock.calls[0]![0]?.request?.headers as Headers
    expect(forwardedHeaders.get('x-forwarded-host')).toBe('app.useorbit.org')
    expect(forwardedHeaders.get('x-forwarded-proto')).toBe('https')
    expect(forwardedHeaders.get('origin')).toBe('https://app.useorbit.org')
  })

  it.each([
    undefined,
    'other.example.test',
    'app.useorbit.org.other.example.test',
    'app.useorbit.org:8443',
    'app.useorbit.org, other.example.test',
    'other.example.test, app.useorbit.org',
  ])('redirects the service host when the forwarded host is %s', async (forwardedHost) => {
    vi.stubEnv('NODE_ENV', 'production')
    await proxy(createRequest('https://0.0.0.0:10000/login?source=notification', {
      host: 'orbit-web-staging-eakn.onrender.com',
      headers: forwardedHost === undefined ? {} : { 'x-forwarded-host': forwardedHost },
    }))

    expect(NextResponse.redirect).toHaveBeenCalledWith(
      new URL('https://app.useorbit.org/login?source=notification'),
      308,
    )
    expect(resolveSessionTokens).not.toHaveBeenCalled()
  })

  it.each([
    ['/profile?source=notification', null, 'https://app.useorbit.org/login?returnUrl=%2Fprofile%3Fsource%3Dnotification'],
    ['/login', 'valid-token', 'https://app.useorbit.org/'],
  ])('uses the public origin for the Worker-forwarded %s session redirect', async (path, token, destination) => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({
      token,
      expiresAt: null,
      refreshed: false,
      refreshFailed: false,
    })

    await proxy(createRequest(`https://0.0.0.0:10000${path}`, {
      host: 'orbit-web-staging-eakn.onrender.com',
      headers: { 'x-forwarded-host': 'app.useorbit.org', 'x-forwarded-proto': 'https' },
    }))

    expect(NextResponse.redirect).toHaveBeenCalledWith(new URL(destination))
  })

  it('passes through the public site host and the service health route', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://staging.useorbit.org')

    const siteResponse = await proxy(createRequest('https://0.0.0.0:10000/terms', {
      host: 'staging.useorbit.org',
    }))
    const healthResponse = await proxy(createRequest('https://0.0.0.0:10000/api/health', {
      host: 'orbit-web-staging-eakn.onrender.com',
    }))

    expect(siteResponse).toMatchObject({ type: 'next' })
    expect(healthResponse).toMatchObject({ type: 'next' })
    expect(NextResponse.redirect).not.toHaveBeenCalled()
  })

  it.each([undefined, 'http://localhost:3000'])(
    'skips canonical redirects when the public site URL is %s',
    async (siteUrl) => {
      vi.stubEnv('NEXT_PUBLIC_SITE_URL', siteUrl)

      const response = await proxy(createRequest('https://0.0.0.0:10000/terms', {
        host: 'orbit-web-staging-eakn.onrender.com',
      }))

      expect(response).toMatchObject({ type: 'next' })
      expect(NextResponse.redirect).not.toHaveBeenCalled()
    },
  )

  it('adds the policy to static image responses without resolving a session', async () => {
    for (const path of ['/favicon.ico', '/images/orbit-logo.png']) {
      const response = await proxy(createRequest(path))

      expect(response.headers.get('Content-Security-Policy')).toMatch(
        /^default-src 'self'; script-src 'self' 'nonce-[^']+' 'strict-dynamic'/,
      )
    }
    expect(resolveSessionTokens).not.toHaveBeenCalled()
  })

  it('serves the push service worker without a session and keeps the policy', async () => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({
      token: null,
      expiresAt: null,
      refreshed: false,
      refreshFailed: false,
    })
    expect(unstable_doesMiddlewareMatch({ config, url: 'http://localhost:3000/sw.js' })).toBe(true)

    const response = await proxy(createRequest('/sw.js'))

    expect(response).toMatchObject({ type: 'next' })
    expect(response.headers.get('Content-Security-Policy')).toMatch(
      /^default-src 'self'; script-src 'self' 'nonce-[^']+' 'strict-dynamic'/,
    )
    expect(resolveSessionTokens).not.toHaveBeenCalled()
    expect(NextResponse.redirect).not.toHaveBeenCalled()
  })

  it.each(['/sw.js/x', '/sw.jsx'])('still sends a signed-out %s to login', async (path) => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({
      token: null,
      expiresAt: null,
      refreshed: false,
      refreshFailed: false,
    })

    const response = await proxy(createRequest(path))

    expect(response).toMatchObject({ type: 'redirect' })
    const redirectUrl = vi.mocked(NextResponse.redirect).mock.calls[0]![0] as URL
    expect(redirectUrl.pathname).toBe('/login')
    expect(redirectUrl.searchParams.get('returnUrl')).toBe(path)
  })

  it('keeps the notification a signed-out launch link carries on the way to login', async () => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({
      token: null,
      expiresAt: null,
      refreshed: false,
      refreshFailed: false,
    })

    await proxy(createRequest('/?notificationUrl=%2Fprofile'))

    const redirectUrl = vi.mocked(NextResponse.redirect).mock.calls[0]![0] as URL
    expect(redirectUrl.pathname).toBe('/login')
    expect([...redirectUrl.searchParams.entries()]).toEqual([
      ['returnUrl', '/?notificationUrl=%2Fprofile'],
    ])
  })

  it('stops browsers from caching the push service worker script', async () => {
    const configuredHeaders = await nextConfig.headers?.()
    const serviceWorkerHeaders = configuredHeaders?.find(({ source }) => source === '/sw.js')

    expect(serviceWorkerHeaders?.headers).toContainEqual({
      key: 'Cache-Control',
      value: 'no-cache, no-store, must-revalidate',
    })
  })

  it('redirects protected routes to login when no session can be resolved', async () => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({
      token: null,
      expiresAt: null,
      refreshed: false,
      refreshFailed: false,
    })

    await proxy(createRequest('https://0.0.0.0:10000/profile?source=notification'))

    expect(NextResponse.redirect).toHaveBeenCalled()
    const redirectUrl = vi.mocked(NextResponse.redirect).mock.calls[0]![0] as URL
    expect(redirectUrl.origin).toBe('https://app.useorbit.org')
    expect(redirectUrl.pathname).toBe('/login')
    expect([...redirectUrl.searchParams.entries()]).toEqual([
      ['returnUrl', '/profile?source=notification'],
    ])
  })

  it('restores a missing access cookie from a valid refresh-backed session', async () => {
    vi.mocked(resolveSessionTokens).mockImplementation(async (options) => {
      await options.persistSession?.({
        token: 'fresh-token',
        refreshToken: 'fresh-refresh',
      })

      return {
        token: 'fresh-token',
        expiresAt: Date.now() + 3600000,
        refreshed: true,
        refreshFailed: false,
      }
    })

    const response = await proxy(createRequest('/', {
      cookies: { refresh_token: 'refresh-cookie' },
    }))

    expect(response).toMatchObject({ type: 'next' })
    expect(setSessionCookies).toHaveBeenCalledWith(
      'fresh-token',
      'fresh-refresh',
      expect.objectContaining({ set: expect.any(Function) }),
    )
  })

  it('does not let a stale refresh loser erase a winning rotation', async () => {
    let requestNumber = 0
    let releaseLoser = () => {}
    const loserGate = new Promise<void>((resolve) => {
      releaseLoser = resolve
    })
    vi.mocked(resolveSessionTokens).mockImplementation(async (options) => {
      requestNumber += 1
      if (requestNumber === 1) {
        await options.persistSession?.({
          token: 'fresh-token',
          refreshToken: 'fresh-refresh',
        })
        return {
          token: 'fresh-token',
          expiresAt: Date.now() + 3600000,
          refreshed: true,
          refreshFailed: false,
        }
      }

      await loserGate
      await options.clearSession?.()
      return {
        token: null,
        expiresAt: null,
        refreshed: false,
        refreshFailed: true,
      }
    })

    const requestCookies = { refresh_token: 'shared-old-refresh' }
    const winnerRequest = proxy(createRequest('/login', { cookies: requestCookies }))
    const loserRequest = proxy(createRequest('/login', { cookies: requestCookies }))
    const winnerResponse = await winnerRequest
    releaseLoser()
    const loserResponse = await loserRequest

    expect(winnerResponse).toMatchObject({ type: 'redirect' })
    expect(loserResponse).toMatchObject({ type: 'next' })
    expect(resolveSessionTokens).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ refreshToken: 'shared-old-refresh' }),
    )
    expect(resolveSessionTokens).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ refreshToken: 'shared-old-refresh' }),
    )
    expect(setSessionCookies).toHaveBeenCalledTimes(1)
    expect(clearSessionCookies).not.toHaveBeenCalled()
  })

  it('carries the Orbit launch query to login from anonymous onboarding', async () => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({
      token: null,
      expiresAt: null,
      refreshed: false,
      refreshFailed: false,
    })
    await proxy(createRequest('/?orbit=open'))
    const redirectUrl = vi.mocked(NextResponse.redirect).mock.calls[0]![0] as URL
    expect(redirectUrl.pathname).toBe('/login')
    expect([...redirectUrl.searchParams.entries()]).toEqual([['returnUrl', '/?orbit=open']])
  })

  it('redirects authenticated users away from login', async () => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({
      token: 'valid-token',
      expiresAt: Date.now() + 3600000,
      refreshed: false,
      refreshFailed: false,
    })

    await proxy(createRequest('https://0.0.0.0:10000/login', {
      cookies: { auth_token: 'valid-token' },
    }))

    expect(NextResponse.redirect).toHaveBeenCalled()
    const redirectUrl = vi.mocked(NextResponse.redirect).mock.calls[0]![0] as URL
    expect(redirectUrl.origin).toBe('https://app.useorbit.org')
    expect(redirectUrl.pathname).toBe('/')
  })

  it('shows a Google callback error on login while an existing session remains active', async () => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({
      token: 'valid-token',
      expiresAt: Date.now() + 3600000,
      refreshed: false,
      refreshFailed: false,
    })
    const response = await proxy(createRequest('/login?googleError=1', {
      cookies: { auth_token: 'valid-token' },
    }))
    expect(response).toMatchObject({ type: 'next' })
    expect(NextResponse.redirect).not.toHaveBeenCalled()
  })
})


function routeHandlerPaths(files: string[] = readdirSync('app', { recursive: true, encoding: 'utf8' })): string[] {
  return files
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => /(?:^|\/)route\.(?:ts|tsx|js)$/.test(file))
    .map((file) => `/${file.split('/').slice(0, -1)
      .filter((segment) => !/^\(.+\)$/.test(segment))
      .map((segment) => (segment.startsWith('[') ? 'segment' : segment))
      .join('/')}`)
    .filter((path) => unstable_doesMiddlewareMatch({ config, url: `https://app.useorbit.org${path}` }))
}

describe('malformed Server Action requests', () => {
  it.each([
    { 'next-action': 'a'.repeat(42), 'content-type': 'multipart/form-data' },
    { 'next-action': 'a'.repeat(42), 'content-type': 'multipart/form-data; boundary=missing' },
    { 'next-action': 'a'.repeat(40), 'content-type': 'text/plain' },
  ])('rejects malformed action input before the framework parses it: %s', async (headers) => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({ token: null, expiresAt: null, refreshed: false, refreshFailed: false })
    vi.mocked(resolveSessionTokens).mockClear()
    const response = await proxy(new NextRequest('https://app.useorbit.org/login', {
      method: 'POST', headers: Object.fromEntries(Object.entries(headers).filter((entry): entry is [string, string] => typeof entry[1] === 'string')), body: 'invalid form payload',
    }))
    expect(response.status).toBe(400)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('Content-Security-Policy')).toContain("default-src 'self'")
    expect(resolveSessionTokens).not.toHaveBeenCalled()
  })

  it('passes a well-formed multipart action through to the framework', async () => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({ token: null, expiresAt: null, refreshed: false, refreshFailed: false })
    const form = new FormData()
    form.set('0', '[]')
    await proxy(new NextRequest('https://app.useorbit.org/login', {
      method: 'POST', headers: { 'next-action': 'a'.repeat(42) }, body: form,
    }))
    expect(resolveSessionTokens).toHaveBeenCalled()
  })

  it.each([
    { path: '/login', contentType: 'multipart/form-data; boundary=x' },
    { path: '/habits', contentType: 'multipart/form-data; boundary=x' },
    { path: '/monitoring/x', contentType: 'multipart/form-data; boundary=x' },
    { path: '/monitoring/anything/deeper', contentType: 'multipart/form-data; boundary=x' },
    { path: '/login', contentType: 'multipart/form-data' },
  ])('rejects a malformed form POST without an action header at $path ($contentType)', async ({ path, contentType }) => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({ token: null, expiresAt: null, refreshed: false, refreshFailed: false })
    vi.mocked(resolveSessionTokens).mockClear()
    vi.mocked(NextResponse.next).mockClear()
    const response = await proxy(new NextRequest(`https://app.useorbit.org${path}?returnUrl=%2F`, {
      method: 'POST', headers: { 'content-type': contentType }, body: 'not form data',
    }))
    expect(response.status).toBe(400)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('Content-Security-Policy')).toContain("default-src 'self'")
    expect(resolveSessionTokens).not.toHaveBeenCalled()
    expect(NextResponse.next).not.toHaveBeenCalled()
  })

  it('passes a well-formed form POST without an action header through to the framework', async () => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({ token: null, expiresAt: null, refreshed: false, refreshFailed: false })
    vi.mocked(resolveSessionTokens).mockClear()
    const form = new FormData()
    form.set('email', 'person@example.com')
    const response = await proxy(new NextRequest('https://app.useorbit.org/login', { method: 'POST', body: form }))
    expect(response).toMatchObject({ type: 'next' })
    expect(resolveSessionTokens).toHaveBeenCalled()
  })

  it('leaves a URL-encoded POST to a page untouched', async () => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({ token: null, expiresAt: null, refreshed: false, refreshFailed: false })
    const request = new NextRequest('https://app.useorbit.org/login', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'not=form&data',
    })
    const clone = vi.spyOn(request, 'clone')
    const response = await proxy(request)
    expect(response).toMatchObject({ type: 'next' })
    expect(clone).not.toHaveBeenCalled()
    expect(await request.text()).toBe('not=form&data')
  })

  it('lists the Route Handlers of a Windows checkout through the proxy matcher', () => {
    expect(routeHandlerPaths(['monitoring\\route.ts', 'ingest\\[[...path]]\\route.ts', 'api\\health\\route.ts', '(app)\\page.tsx']))
      .toEqual(['/monitoring', '/ingest/segment'])
  })

  it.each(routeHandlerPaths())('holds the Route Handler %s in the one Route Handler predicate', (path) => {
    expect(isRouteHandlerPath(path)).toBe(true)
  })

  it.each(['/login', '/habits', '/api', '/apis/x', '/monitoring/x', '/ingestion'])('keeps the page path %s out of the Route Handler predicate', (path) => {
    expect(isRouteHandlerPath(path)).toBe(false)
  })

  it.each(['/monitoring', '/ingest/e/'])('passes a POST with an invalid action header through to the Route Handler %s', async (path) => {
    vi.mocked(resolveSessionTokens).mockClear()
    const response = await proxy(new NextRequest(`https://app.useorbit.org${path}`, {
      method: 'POST', headers: { 'next-action': 'not-an-action-id', 'content-type': 'multipart/form-data; boundary=x' }, body: 'not form data',
    }))
    expect(response).toMatchObject({ type: 'next' })
    expect(resolveSessionTokens).not.toHaveBeenCalled()
  })

  it.each(routeHandlerPaths())('leaves a malformed multipart POST without an action header unread at the Route Handler %s', async (path) => {
    vi.mocked(resolveSessionTokens).mockResolvedValue({ token: null, expiresAt: null, refreshed: false, refreshFailed: false })
    const request = new NextRequest(`https://app.useorbit.org${path}`, {
      method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=x' }, body: 'not form data',
    })
    const clone = vi.spyOn(request, 'clone')
    const response = await proxy(request)
    expect(response).toMatchObject({ type: 'next' })
    expect(clone).not.toHaveBeenCalled()
    expect(await request.text()).toBe('not form data')
  })
})
