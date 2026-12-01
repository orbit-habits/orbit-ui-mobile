import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { proxy } from '@/proxy'
import { APPLE_OAUTH_COOKIE } from '@/lib/apple-oauth-cookie'
import { GOOGLE_OAUTH_COOKIE } from '@/lib/google-oauth-cookie'

const ANDROID = 'Mozilla/5.0 (Linux; Android 15) Chrome/130.0 Mobile'
const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0'
const QUERY = '?code=mobile%2Bcode&state=mobile-state&scope=openid+email&authuser=1'

function request(search: string, { userAgent = ANDROID, cookies = {}, origin = 'https://app.useorbit.org' }: {
  userAgent?: string
  cookies?: Record<string, string>
  origin?: string
} = {}) {
  const next = new NextRequest(new URL(`/auth-callback${search}`, origin), { headers: { 'user-agent': userAgent } })
  for (const [name, value] of Object.entries(cookies)) next.cookies.set(name, value)
  return next
}

describe('Android auth callback hand-off', () => {
  beforeEach(() => {
    vi.stubEnv('API_BASE', 'https://api.useorbit.org')
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://app.useorbit.org')
    vi.stubEnv('NEXT_PUBLIC_PLAY_PACKAGE_NAME', 'org.useorbit.app')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('answers an Android callback with a 302 to the intent URL on the server', async () => {
    const response = await proxy(request(QUERY))
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe(
      `intent://app.useorbit.org/auth-callback${QUERY}#Intent;scheme=https;package=org.useorbit.app;end`)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
    expect(response.headers.get('x-middleware-next')).toBeNull()
  })

  it('uses the staging package on the staging host', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://app-staging.useorbit.org')
    vi.stubEnv('NEXT_PUBLIC_PLAY_PACKAGE_NAME', 'org.useorbit.app.staging')
    const response = await proxy(request('?error=access_denied&state=s', { origin: 'https://app-staging.useorbit.org' }))
    expect(response.headers.get('location')).toBe(
      'intent://app-staging.useorbit.org/auth-callback?error=access_denied&state=s#Intent;scheme=https;package=org.useorbit.app.staging;end')
  })

  it('answers an Android callback that carries a different pending web attempt', async () => {
    const response = await proxy(request(QUERY, { cookies: { [GOOGLE_OAUTH_COOKIE]: JSON.stringify({ state: 'older-web-state' }) } }))
    expect(response.status).toBe(302)
  })

  it('keeps the desktop callback redirect ahead of the Android hand-off only when the desktop state matches', async () => {
    const desktop = { state: 'd'.repeat(64), codeChallenge: 'c'.repeat(43), redirectUri: 'http://127.0.0.1:43123/auth/callback' }
    const matching = await proxy(request(QUERY, { cookies: { [GOOGLE_OAUTH_COOKIE]: JSON.stringify({ state: 'mobile-state', desktop }) } }))
    expect(matching.status).toBe(307)
    expect(matching.headers.get('location')).toBe(
      'https://app.useorbit.org/api/auth/desktop/callback?code=mobile%2Bcode&state=mobile-state')

    const nonMatching = await proxy(request(QUERY, { cookies: { [GOOGLE_OAUTH_COOKIE]: JSON.stringify({ state: 'desktop-state', desktop }) } }))
    expect(nonMatching.status).toBe(302)
    expect(nonMatching.headers.get('location')).toBe(
      `intent://app.useorbit.org/auth-callback${QUERY}#Intent;scheme=https;package=org.useorbit.app;end`)
  })

  it.each([
    ['Google', QUERY, GOOGLE_OAUTH_COOKIE],
    ['Apple', '?provider=apple&handoff=h&state=mobile-state', APPLE_OAUTH_COOKIE],
  ])('gives the page to an Android %s callback that the web started', async (_provider, search, cookie) => {
    const response = await proxy(request(search, { cookies: { [cookie]: JSON.stringify({ state: 'mobile-state' }) } }))
    expect(response.status).toBe(200)
    expect(response.headers.get('location')).toBeNull()
  })

  it.each([
    ['a desktop browser', QUERY, { userAgent: DESKTOP }],
    ['a callback with no state', '?code=c', {}],
    ['a callback with no payload', '?state=s', {}],
    ['an Apple fragment callback, which the server cannot read', '', {}],
  ])('gives the page to %s', async (_name, search, options) => {
    const response = await proxy(request(search, options))
    expect(response.status).toBe(200)
    expect(response.headers.get('location')).toBeNull()
  })

  it('gives the page when no package name is configured', async () => {
    vi.stubEnv('NEXT_PUBLIC_PLAY_PACKAGE_NAME', '')
    expect((await proxy(request(QUERY))).status).toBe(200)
  })
})
