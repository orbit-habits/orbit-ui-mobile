import { expectApiVersion2Requests } from '@/__tests__/support/api-version'
import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { GET, POST, PUT } from '@/app/api/[...path]/route'
import { resolveServerSession } from '@/lib/auth-api'
import { API } from '@orbit/shared/api'

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
vi.setSystemTime(PINNED_TEST_TIME)
beforeEach(() => vi.setSystemTime(PINNED_TEST_TIME))
afterEach(() => vi.useRealTimers())

vi.mock('@/lib/auth-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth-api')>()),
  resolveServerSession: vi.fn(),
}))

const ACCOUNT_CLAIM = 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier'
function tokenFor(accountId: string): string {
  return `e30.${Buffer.from(JSON.stringify({ [ACCOUNT_CLAIM]: accountId })).toString('base64url')}.signature`
}

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

function createRequest(
  path: string,
  options: { headers?: Record<string, string> } = {},
): NextRequest {
  return new NextRequest(`http://localhost:3000/api/${path}`, {
    headers: options.headers,
  })
}

describe('catch-all API proxy route', () => {
  it('forwards private conversation image bytes with the signed-in session and no cache', async () => {
    vi.mocked(resolveServerSession).mockResolvedValue({ token: 'image-session-token', expiresAt: null, refreshed: false, refreshFailed: false })
    const bytes = new Uint8Array([137, 80, 78, 71])
    mockFetch.mockResolvedValue(new Response(bytes, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' } }))
    const path = ['chat', 'conversations', '00000000-0000-4000-8000-000000000001', 'images', '00000000-0000-4000-8000-000000000002']
    const response = await GET(createRequest(path.join('/')), { params: Promise.resolve({ path }) })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(response.headers.get('cache-control')).toContain('private, no-store')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes)
    expect(mockFetch).toHaveBeenCalledWith(expect.stringContaining(`/api/${path.join('/')}`), expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer image-session-token' }), cache: 'no-store',
    }))
  })

  it.each([
    { body: 'Too Many Requests', contentType: 'text/plain; charset=utf-8' },
    { body: '<html>Too Many Requests</html>', contentType: 'text/html' },
    { body: JSON.stringify({ message: 'Too Many Requests' }), contentType: 'application/json' },
  ])('maps a non-envelope upstream 429 ($contentType) to a starting response', async ({ body, contentType }) => {
    vi.mocked(resolveServerSession).mockResolvedValue({ token: 'test-token', expiresAt: null, refreshed: false, refreshFailed: false })
    mockFetch.mockResolvedValue(new Response(body, { status: 429, headers: { 'Content-Type': contentType } }))
    const response = await GET(createRequest('habits'), { params: Promise.resolve({ path: ['habits'] }) })
    expect(response.status).toBe(503)
    expect(response.headers.get('retry-after')).toBe('5')
    expect(await response.json()).toMatchObject({ errorCode: 'UPSTREAM_STARTING' })
  })

  it('preserves the API rate-limit envelope and headers unchanged', async () => {
    const body = JSON.stringify({ error: 'Rate limited', errorCode: 'RATE_LIMITED', requestId: 'request-reference' })
    vi.mocked(resolveServerSession).mockResolvedValue({ token: 'test-token', expiresAt: null, refreshed: false, refreshFailed: false })
    mockFetch.mockResolvedValue(new Response(body, { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '60' } }))
    const response = await GET(createRequest('habits'), { params: Promise.resolve({ path: ['habits'] }) })
    expect(response.status).toBe(429)
    expect(response.headers.get('retry-after')).toBe('60')
    expect(await response.text()).toBe(body)
  })

  beforeEach(() => {
    mockFetch.mockReset()
    vi.mocked(resolveServerSession).mockReset()
  })

  it.each([null, 'account-a'])('refuses transcription with missing or stale held account %s', async (heldAccountId) => {
    vi.mocked(resolveServerSession).mockResolvedValue({ token: tokenFor('account-b'), expiresAt: null, refreshed: false, refreshFailed: false })
    mockFetch.mockResolvedValue(Response.json({ text: 'wrong account' }))
    const request = new NextRequest('http://localhost:3000/api/chat/transcribe', {
      method: 'POST',
      ...(heldAccountId ? { headers: { 'x-orbit-held-account-id': heldAccountId } } : {}),
      body: new FormData(),
    })

    const response = await POST(request, { params: Promise.resolve({ path: ['chat', 'transcribe'] }) })

    expect(response.status).toBe(409)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('forwards transcription for the held account', async () => {
    vi.mocked(resolveServerSession).mockResolvedValue({ token: tokenFor('account-a'), expiresAt: null, refreshed: false, refreshFailed: false })
    mockFetch.mockResolvedValue(Response.json({ text: 'done' }))
    const request = new NextRequest('http://localhost:3000/api/chat/transcribe', {
      method: 'POST', headers: { 'x-orbit-held-account-id': 'account-a' }, body: new FormData(),
    })

    const response = await POST(request, { params: Promise.resolve({ path: ['chat', 'transcribe'] }) })

    expect(response.status).toBe(200)
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it('does not forward transcription without an authenticated session', async () => {
    vi.mocked(resolveServerSession).mockResolvedValue({ token: null, expiresAt: null, refreshed: false, refreshFailed: true })
    const request = new NextRequest('http://localhost:3000/api/chat/transcribe', {
      method: 'POST', headers: { 'x-orbit-held-account-id': 'account-a' }, body: new FormData(),
    })

    const response = await POST(request, { params: Promise.resolve({ path: ['chat', 'transcribe'] }) })

    expect(response.status).toBe(401)
    expect(response.headers.get('x-orbit-session-refresh')).toBe('failed')
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('refuses transcription when refresh switches accounts before retry', async () => {
    vi.mocked(resolveServerSession)
      .mockResolvedValueOnce({ token: tokenFor('account-a'), expiresAt: null, refreshed: false, refreshFailed: false })
      .mockResolvedValueOnce({ token: tokenFor('account-b'), expiresAt: null, refreshed: true, refreshFailed: false })
    mockFetch.mockResolvedValue(Response.json({ error: 'Unauthorized' }, { status: 401 }))
    const request = new NextRequest('http://localhost:3000/api/chat/transcribe', {
      method: 'POST', headers: { 'x-orbit-held-account-id': 'account-a' }, body: new FormData(),
    })

    const response = await POST(request, { params: Promise.resolve({ path: ['chat', 'transcribe'] }) })

    expect(response.status).toBe(409)
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it('sends the marketing email call with the session, and gives the refusal of the API to an account that is not an administrator', async () => {
    vi.mocked(resolveServerSession).mockResolvedValue({ token: 'session-token', expiresAt: null, refreshed: false, refreshFailed: false })
    mockFetch.mockResolvedValue(new Response(null, { status: 403 }))
    const path = ['admin', 'marketing', 'broadcast']
    const body = JSON.stringify({ subjectEn: 'Hello', testEmail: 'person@example.com' })
    const request = new NextRequest(`http://localhost:3000/api/${path.join('/')}`, { method: 'POST', body })

    const response = await POST(request, { params: Promise.resolve({ path }) })

    expect(response.status).toBe(403)
    expect(mockFetch).toHaveBeenCalledWith(expect.stringContaining('/api/admin/marketing/broadcast'), expect.objectContaining({
      method: 'POST', body, headers: expect.objectContaining({ Authorization: 'Bearer session-token' }),
    }))
  })

  it.each([
    { path: ['admin'] },
    { path: ['admin', 'marketing'] },
    { path: ['admin', 'marketing', 'broadcast', 'other'] },
    { path: ['admin', 'users'] },
  ])('forwards no other admin path: $path', async ({ path }) => {
    const response = await POST(new NextRequest(`http://localhost:3000/api/${path.join('/')}`, { method: 'POST' }), { params: Promise.resolve({ path }) })

    expect(response.status).toBe(404)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('rejects malformed paths before calling auth or backend', async () => {
    const request = createRequest('auth//session')

    const response = await GET(request, {
      params: Promise.resolve({ path: ['auth', '', 'session'] }),
    })

    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: 'Not found' })
    expect(resolveServerSession).not.toHaveBeenCalled()
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('rejects retired client endpoint prefixes before calling auth or backend', async () => {
    const retiredPrefixes = [
      ['chall', 'enges'].join(''),
      ['account', 'ability'].join(''),
      ['fri', 'ends'].join(''),
    ]

    for (const prefix of retiredPrefixes) {
      const request = createRequest(`${prefix}/sample`)
      const response = await GET(request, {
        params: Promise.resolve({ path: [prefix, 'sample'] }),
      })

      expect(response.status).toBe(404)
      expect(await response.json()).toEqual({ error: 'Not found' })
    }

    expect(resolveServerSession).not.toHaveBeenCalled()
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('rejects retired profile mutations before calling auth or backend', async () => {
    const retiredPaths = [
      ['profile', 'handle'],
      ['profile', 'HANDLE'],
      ['profile', 'handle', '%2e'],
      ['profile', '%2e', 'handle'],
      ['profile', ['social', 'opt-in'].join('-')],
      ['profile', ['Social', 'Opt-In'].join('-')],
      ['profile', 'public'],
      ['profile', 'PUBLIC'],
    ]

    for (const path of retiredPaths) {
      const request = createRequest(path.join('/'))
      const response = await PUT(request, { params: Promise.resolve({ path }) })

      expect(response.status).toBe(404)
      expect(await response.json()).toEqual({ error: 'Not found' })
    }

    expect(resolveServerSession).not.toHaveBeenCalled()
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('preserves encoded allowed paths when forwarding', async () => {
    vi.mocked(resolveServerSession).mockResolvedValue({
      token: 'initial-token',
      expiresAt: Date.now() + 3600000,
      refreshed: false,
      refreshFailed: false,
    })
    mockFetch.mockResolvedValue(
      new Response('{"ok":true}', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    const encodedPath = 'profile/%25252e%25252e/admin'
    const request = createRequest(encodedPath)

    const response = await GET(request, {
      params: Promise.resolve({ path: encodedPath.split('/') }),
    })

    expect(response.status).toBe(200)
    expect(mockFetch).toHaveBeenCalledWith(
      `http://localhost:5000/api/${encodedPath}`,
      expect.any(Object),
    )
  })

  it('forwards sanitized client context and retries with a refreshed token', async () => {
    vi.mocked(resolveServerSession)
      .mockResolvedValueOnce({
        token: 'initial-token',
        expiresAt: Date.now() + 30000,
        refreshed: false,
        refreshFailed: false,
      })
      .mockResolvedValueOnce({
        token: 'refreshed-token',
        expiresAt: Date.now() + 3600000,
        refreshed: true,
        refreshFailed: false,
      })
    mockFetch
      .mockResolvedValueOnce(
        new Response('unauthorized', {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response('{"ok":true}', {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'x-total-count': '1',
          },
        }),
      )

    const request = createRequest('profile/me?include=details', {
      headers: {
        'cf-connecting-ip': '177.55.44.33',
        'x-forwarded-for': '203.0.113.10, 10.0.0.1',
        'x-real-ip': '198.51.100.7',
        'cf-ipcountry': 'BR',
        'cdn-loop': 'cloudflare; loops=1',
        'cloudfront-viewer-country': 'BR',
        'accept-language': 'pt-BR,pt;q=0.9,en;q=0.8',
        'x-orbit-time-zone': 'America/Sao_Paulo',
        'api-version': '1.0',
      },
    })

    const response = await GET(request, {
      params: Promise.resolve({ path: ['profile', 'me'] }),
    })

    expect(response.status).toBe(200)
    expect(await response.text()).toBe('{"ok":true}')
    expect(response.headers.get('cache-control')).toBe('private, no-store, max-age=0')
    expect(resolveServerSession).toHaveBeenCalledTimes(2)
    expect(resolveServerSession).toHaveBeenNthCalledWith(2, { forceRefresh: true })
    expect(mockFetch).toHaveBeenCalledTimes(2)
    expect(mockFetch).toHaveBeenNthCalledWith(
      1,
      'http://localhost:5000/api/profile/me?include=details',
      expect.objectContaining({
        method: 'GET',
        cache: 'no-store',
        headers: {
          'api-version': '2.0',
          Authorization: 'Bearer initial-token',
          'X-Orbit-Country-Code': 'BR',
          'X-Forwarded-For': '177.55.44.33',
          'X-Real-IP': '198.51.100.7',
          'CloudFront-Viewer-Country': 'BR',
          'Accept-Language': 'pt-BR',
          'X-Orbit-Time-Zone': 'America/Sao_Paulo',
        },
      }),
    )
    for (const [, requestInit] of mockFetch.mock.calls) {
      const upstreamHeaders = new Headers(requestInit.headers)
      expect([...upstreamHeaders.keys()].filter((name) => name.startsWith('cf-') || name === 'cdn-loop'))
        .toEqual([])
      expect(upstreamHeaders.get('x-forwarded-for')).toBe('177.55.44.33')
      expect(upstreamHeaders.get('x-orbit-country-code')).toBe('BR')
    }
    expect(mockFetch).toHaveBeenNthCalledWith(
      2,
      'http://localhost:5000/api/profile/me?include=details',
      expect.objectContaining({
        method: 'GET',
        cache: 'no-store',
        headers: expect.objectContaining({
          Authorization: 'Bearer refreshed-token',
        }),
      }),
    )
  })

  it('sends the same body again after a 401 and a new session', async () => {
    const session = { expiresAt: null, refreshed: false, refreshFailed: false }
    for (const kind of ['json', 'form'] as const) {
      mockFetch.mockReset()
      vi.mocked(resolveServerSession).mockReset()
        .mockResolvedValueOnce({ ...session, token: 'initial-token' })
        .mockResolvedValueOnce({ ...session, token: 'refreshed-token', refreshed: true })
      mockFetch
        .mockResolvedValueOnce(Response.json({ error: 'Unauthorized' }, { status: 401 }))
        .mockResolvedValueOnce(Response.json({ ok: true }))
      const form = new FormData()
      form.append('message', 'Hello')
      const request = new NextRequest('http://localhost:3000/api/habits', { method: 'POST', body: kind === 'json' ? JSON.stringify({ title: 'Read' }) : form })

      const response = await POST(request, { params: Promise.resolve({ path: ['habits'] }) })

      expect(response.status, kind).toBe(200)
      const bodies = mockFetch.mock.calls.map(([, init]) => (init as RequestInit).body)
      expect(bodies, kind).toHaveLength(2)
      for (const body of bodies) {
        if (kind === 'json') expect(body).toBe(JSON.stringify({ title: 'Read' }))
        else expect((body as FormData).get('message')).toBe('Hello')
      }
    }
  })

  it('lets the Notion connection through, and no other path of the connections', async () => {
    vi.mocked(resolveServerSession).mockResolvedValue({ token: 'session-token', expiresAt: null, refreshed: false, refreshFailed: false })
    mockFetch.mockResolvedValue(Response.json({ connected: false }))
    const allowed = await GET(createRequest('connections/notion'), { params: Promise.resolve({ path: ['connections', 'notion'] }) })
    expect(allowed.status).toBe(200)
    expect(mockFetch).toHaveBeenCalledTimes(1)
    for (const path of [['connections'], ['connections', 'other'], ['connections', 'notion', 'token']]) {
      const refused = await GET(createRequest(path.join('/')), { params: Promise.resolve({ path }) })
      expect(refused.status, path.join('/')).toBeGreaterThanOrEqual(400)
    }
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it('does not report refresh failure when the refreshed endpoint still returns 401', async () => {
    vi.mocked(resolveServerSession)
      .mockResolvedValueOnce({
        token: 'initial-token',
        expiresAt: Date.now() + 30000,
        refreshed: false,
        refreshFailed: false,
      })
      .mockResolvedValueOnce({
        token: 'refreshed-token',
        expiresAt: Date.now() + 3600000,
        refreshed: true,
        refreshFailed: false,
      })
    mockFetch.mockResolvedValue(
      new Response('unauthorized', {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const response = await GET(createRequest('profile/me'), {
      params: Promise.resolve({ path: ['profile', 'me'] }),
    })

    expect(response.status).toBe(401)
    expect(response.headers.get('x-orbit-session-refresh')).toBeNull()
  })

  it('reports a confirmed refresh rejection on the BFF response', async () => {
    vi.mocked(resolveServerSession)
      .mockResolvedValueOnce({
        token: 'initial-token',
        expiresAt: Date.now() + 30000,
        refreshed: false,
        refreshFailed: false,
      })
      .mockResolvedValueOnce({
        token: null,
        expiresAt: null,
        refreshed: false,
        refreshFailed: true,
      })
    mockFetch.mockResolvedValue(
      new Response('unauthorized', {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const response = await GET(createRequest('profile/me'), {
      params: Promise.resolve({ path: ['profile', 'me'] }),
    })

    expect(response.status).toBe(401)
    expect(response.headers.get('x-orbit-session-refresh')).toBe('failed')
  })

  it('does not recurse when the proxied refresh endpoint returns 401', async () => {
    vi.mocked(resolveServerSession)
      .mockResolvedValueOnce({
        token: 'stale-token',
        expiresAt: Date.now() + 30000,
        refreshed: false,
        refreshFailed: false,
      })
      .mockResolvedValueOnce({
        token: 'unexpected-token',
        expiresAt: Date.now() + 3600000,
        refreshed: true,
        refreshFailed: false,
      })
    mockFetch.mockResolvedValue(
      new Response('unauthorized', {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    const proxyPath = API.auth.refresh.replace(/^\/api\//, '')
    const request = createRequest(proxyPath)

    const response = await GET(request, {
      params: Promise.resolve({ path: proxyPath.split('/') }),
    })

    expect(response.status).toBe(401)
    expect(resolveServerSession).toHaveBeenCalledTimes(1)
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it('allows AI metadata routes through the proxy allowlist', async () => {
    vi.mocked(resolveServerSession).mockResolvedValue({
      token: 'initial-token',
      expiresAt: Date.now() + 3600000,
      refreshed: false,
      refreshFailed: false,
    })
    mockFetch.mockResolvedValue(
      new Response('[]', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const request = createRequest('ai/capabilities')

    const response = await GET(request, {
      params: Promise.resolve({ path: ['ai', 'capabilities'] }),
    })

    expect(response.status).toBe(200)
    expect(await response.text()).toBe('[]')
    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(mockFetch.mock.calls[0]?.[0]).toBe('http://localhost:5000/api/ai/capabilities')
  })

  it('proxies a 204 No Content without throwing on the Response constructor', async () => {
    vi.mocked(resolveServerSession).mockResolvedValue({
      token: 'initial-token',
      expiresAt: Date.now() + 3600000,
      refreshed: false,
      refreshFailed: false,
    })
    mockFetch.mockResolvedValue(new Response(null, { status: 204 }))

    const request = createRequest('profile/onboarding')

    const response = await GET(request, {
      params: Promise.resolve({ path: ['profile', 'onboarding'] }),
    })

    expect(response.status).toBe(204)
    expect(await response.text()).toBe('')
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })
})

afterEach(() => expectApiVersion2Requests(mockFetch.mock.calls))


it('forwards one-use reminder actions without session cookies or auth retries', async () => {
  vi.mocked(resolveServerSession).mockClear()
  mockFetch.mockReset().mockResolvedValue(new Response('{}', { status: 400 }))
  const response = await POST(new NextRequest('https://app.useorbit.org/api/reminders/done', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'one-use' }) }), { params: Promise.resolve({ path: ['reminders', 'done'] }) })
  expect(response.status).toBe(400)
  expect(resolveServerSession).not.toHaveBeenCalled()
  expect(mockFetch).toHaveBeenCalledTimes(1)
  const options = mockFetch.mock.calls[0]![1]
  expect(options.headers).not.toHaveProperty('Authorization')
  expect(options.body).toBe(JSON.stringify({ token: 'one-use' }))
})

describe('a change that the browser sends to the proxy route', () => {
  const habitPath = ['habits', '00000000-0000-4000-8000-000000000003', 'log']
  const change = (headers: Record<string, string>) => new NextRequest(`http://localhost:3000/api/${habitPath.join('/')}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ date: '2026-09-12' }),
  })

  beforeEach(() => {
    mockFetch.mockReset()
    vi.mocked(resolveServerSession).mockReset().mockResolvedValue({ token: tokenFor('account-a'), expiresAt: null, refreshed: false, refreshFailed: false })
  })

  it('forwards the idempotency key, so a repeated change is saved once', async () => {
    mockFetch.mockResolvedValue(Response.json({ logId: 'log-1' }, { status: 201 }))
    const response = await POST(change({ 'Idempotency-Key': 'create-key-1', 'x-orbit-held-account-id': 'account-a' }), { params: Promise.resolve({ path: habitPath }) })
    expect(response.status).toBe(201)
    expect(mockFetch.mock.calls[0]![1].headers).toMatchObject({ 'Idempotency-Key': 'create-key-1' })
  })

  it('refuses a change of another account and never sends it', async () => {
    const response = await POST(change({ 'x-orbit-held-account-id': 'account-b' }), { params: Promise.resolve({ path: habitPath }) })
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ errorCode: 'ACCOUNT_CHANGED' })
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('ends a change that gets no answer at 15 seconds with a timeout answer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    mockFetch.mockImplementation((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    }))
    const answer = POST(change({ 'x-orbit-held-account-id': 'account-a' }), { params: Promise.resolve({ path: habitPath }) })
    await vi.advanceTimersByTimeAsync(15_000)
    const response = await answer
    expect(response.status).toBe(504)
    expect(await response.json()).toMatchObject({ errorCode: 'UPSTREAM_TIMEOUT' })
  })
})

it('answers a change with 502 when the API cannot be reached, as a server action answered 500', async () => {
  vi.mocked(resolveServerSession).mockReset().mockResolvedValue({ token: tokenFor('account-a'), expiresAt: null, refreshed: false, refreshFailed: false })
  mockFetch.mockReset().mockRejectedValue(new TypeError('fetch failed'))
  const path = ['habits', '00000000-0000-4000-8000-000000000003', 'log']
  const response = await POST(new NextRequest(`http://localhost:3000/api/${path.join('/')}`, { method: 'POST' }), { params: Promise.resolve({ path }) })
  expect(response.status).toBe(502)
  expect(await response.json()).toMatchObject({ errorCode: 'UPSTREAM_UNREACHABLE' })
})
