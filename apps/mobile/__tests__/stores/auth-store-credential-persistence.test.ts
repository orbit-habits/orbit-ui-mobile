import { asyncStorageEntries, queryCacheEntries, fetchMock, holdAsyncStorageRemove, installAuthSessionHarness, secureStoreEntries, widgetState } from '@/__tests__/support/auth-session-harness'
import * as SecureStore from 'expo-secure-store'
import { describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { notificationKeys } from '@orbit/shared/query'
import { getErrorSurface } from '@orbit/shared/utils'
import { LoginAttemptScope } from '@orbit/shared/utils/login-attempt'
import { __setOrbitWidgetModuleForTests } from '@/lib/orbit-widget'
import { queryClient, setQueryCacheScope } from '@/lib/query-client'
import { getToken } from '@/lib/secure-store'
import { SUPPORT_DRAFT_STORAGE_KEY } from '@/lib/support-draft-storage'
import { clearSessionAndResetAuth, getSessionGeneration, isAuthTransitionInFlight, refreshSession, refreshSessionToken, useAuthStore, whenProfileHydrated } from '@/stores/auth-store'
import { useThrottleStore } from '@/stores/throttle-store'

installAuthSessionHarness()

type CredentialBoundary = 'access' | 'refresh' | 'clear-refresh' | 'widget'
const credentialBoundaries: CredentialBoundary[] = ['access', 'refresh', 'clear-refresh', 'widget']

const sessionUser = { userId: 'user-1', email: 'user@example.com', name: 'User' }
const accountCacheKey = '@orbit/query-cache:user-1'
const chatDraftKey = 'orbit-chat-draft'

function makeJwt(expirySeconds: number): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' }), 'utf8').toString('base64')
  const payload = Buffer.from(JSON.stringify({ exp: expirySeconds }), 'utf8').toString('base64')
  return `${header}.${payload}.`
}

function makeJwtWithClaims(expirySeconds: number, userId = 'jwt-user', email = 'jwt@example.com'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' }), 'utf8').toString('base64')
  const payload = Buffer.from(JSON.stringify({
    exp: expirySeconds,
    'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier': userId,
    'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress': email,
  }), 'utf8').toString('base64')
  return `${header}.${payload}.`
}

function createGate() {
  let enter!: () => void
  let release!: () => void
  const entered = new Promise<void>((resolve) => { enter = resolve })
  const released = new Promise<void>((resolve) => { release = resolve })
  return { entered, release: () => release(), wait: async () => { enter(); await released } }
}

function urlOf(input: string | URL | Request): string {
  return typeof input === 'string' || input instanceof URL ? String(input) : input.url
}

function serve(path: string, respond: () => Response | Promise<Response>): void {
  const fallback = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation((input: string | URL | Request, init?: RequestInit) =>
    (urlOf(input).endsWith(path) ? Promise.resolve().then(respond) : fallback(input, init)))
}

function refreshRequests(): number {
  return fetchMock.mock.calls.filter(([input]) => urlOf(input).endsWith(API.auth.refresh)).length
}

function holdCredentialBoundary(boundary: CredentialBoundary): { entered: Promise<void>; release: () => void; writes: string[] } {
  const gate = createGate()
  const writes: string[] = []
  let held = false
  async function pass(stage: CredentialBoundary): Promise<void> {
    if (stage === boundary && !held) { held = true; await gate.wait() }
  }
  vi.mocked(SecureStore.setItemAsync).mockImplementation(async (key, value) => {
    const stage = key === 'auth_token' ? 'access' : key === 'refresh_token' ? 'refresh' : null
    if (stage) await pass(stage)
    secureStoreEntries.set(key, value)
    if (stage) writes.push(`${stage}:${value}`)
  })
  vi.mocked(SecureStore.deleteItemAsync).mockImplementation(async (key) => {
    if (key === 'refresh_token') await pass('clear-refresh')
    secureStoreEntries.delete(key)
  })
  __setOrbitWidgetModuleForTests({
    saveToken: async (token) => {
      await pass('widget')
      widgetState.token = token
      writes.push(`widget:${token}`)
    },
    clearToken: () => { widgetState.token = null; return Promise.resolve() },
    syncTheme: () => Promise.resolve(),
    syncWidgetData: () => Promise.resolve(),
  })
  return { entered: gate.entered, release: gate.release, writes }
}

const cancelledWrites: Record<CredentialBoundary, string[]> = {
  access: ['access:cancelled-access'],
  refresh: ['access:cancelled-access', 'refresh:cancelled-refresh'],
  'clear-refresh': ['access:cancelled-access'],
  widget: ['access:cancelled-access', 'refresh:cancelled-refresh', 'widget:cancelled-access'],
}

function flushTasks(): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, 0) })
}

function seedTokens(accessToken: string): void {
  secureStoreEntries.set('auth_token', accessToken)
  secureStoreEntries.set('refresh_token', 'refresh-token')
  widgetState.token = accessToken
}

function seedAccountContent(): void {
  queryClient.setQueryData(notificationKeys.list({}), { items: [], unreadCount: 1 })
  queryCacheEntries.set(accountCacheKey, 'persisted-cache')
  asyncStorageEntries.set(accountCacheKey, 'persisted-cache')
  asyncStorageEntries.set(SUPPORT_DRAFT_STORAGE_KEY, 'support-draft')
  asyncStorageEntries.set(chatDraftKey, 'chat-draft')
}

async function seedSignedInSession(expiresAt: number): Promise<void> {
  seedTokens(makeJwtWithClaims(Math.floor(expiresAt / 1000), sessionUser.userId, sessionUser.email))
  await setQueryCacheScope(sessionUser.userId)
  seedAccountContent()
  useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true, user: sessionUser, isLoading: false, expiresAt })
}

function expectSessionKept(): void {
  expect(secureStoreEntries.get('auth_token')).toBeDefined()
  expect(secureStoreEntries.get('refresh_token')).toBe('refresh-token')
  expect(widgetState.token).toBe(secureStoreEntries.get('auth_token'))
  expect(queryCacheEntries.get(accountCacheKey)).toBe('persisted-cache')
  expect(asyncStorageEntries.get(accountCacheKey)).toBe('persisted-cache')
  expect(asyncStorageEntries.get(SUPPORT_DRAFT_STORAGE_KEY)).toBe('support-draft')
  expect(asyncStorageEntries.get(chatDraftKey)).toBe('chat-draft')
  expect(queryClient.getQueryData(notificationKeys.list({}))).toEqual({ items: [], unreadCount: 1 })
  expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: true, sessionPhase: 'signed-in', user: { userId: sessionUser.userId } })
}

function expectSessionCleared(): void {
  expect(secureStoreEntries.has('auth_token')).toBe(false)
  expect(secureStoreEntries.has('refresh_token')).toBe(false)
  expect(widgetState.token).toBeNull()
  expect(queryCacheEntries.has(accountCacheKey)).toBe(false)
  expect(asyncStorageEntries.has(accountCacheKey)).toBe(false)
  expect(asyncStorageEntries.has(SUPPORT_DRAFT_STORAGE_KEY)).toBe(false)
  expect(asyncStorageEntries.has(chatDraftKey)).toBe(false)
  expect(queryClient.getQueryData(notificationKeys.list({}))).toBeUndefined()
  expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: false, sessionPhase: 'signed-out', user: null, expiresAt: null })
}

describe('mobile auth store credential persistence and refresh responses', () => {
  it.each(credentialBoundaries)('keeps the queued successor after cancelling %s persistence', async (boundary) => {
    const hold = holdCredentialBoundary(boundary)
    const generation = getSessionGeneration()
    const scope = new LoginAttemptScope()
    const attempt = scope.capture('user@example.com', generation.epoch)
    const cancelledCommit = vi.fn()
    const successorCommit = vi.fn()
    const login = useAuthStore.getState().login('cancelled-access', boundary === 'clear-refresh' ? null : 'cancelled-refresh',
      { userId: 'cancelled', email: attempt.email, name: 'Cancelled' }, attempt.epoch,
      () => scope.owns(attempt, getSessionGeneration().epoch), cancelledCommit)
    await hold.entered
    scope.invalidate()
    const successor = scope.capture('next@example.com', generation.epoch)
    const nextToken = makeJwtWithClaims(Math.floor(Date.now() / 1000) + 3600, 'next-user', successor.email)
    const nextLogin = useAuthStore.getState().login(nextToken, 'next-refresh',
      { userId: 'next-user', email: successor.email, name: 'Next' }, successor.epoch,
      () => scope.owns(successor, getSessionGeneration().epoch), successorCommit)

    try {
      await flushTasks()
      expect(successorCommit).not.toHaveBeenCalled()
      expect(secureStoreEntries.get('auth_token')).not.toBe(nextToken)
      expect(useAuthStore.getState().user).toBeNull()
      expect(getSessionGeneration()).toEqual(generation)
    } finally { hold.release() }
    const [cancelled, current] = await Promise.all([login, nextLogin])
    expect(hold.writes.filter((write) => write.includes('cancelled'))).toEqual(cancelledWrites[boundary])
    expect(cancelled).toBeNull()
    expect(current?.()).toBe(true)
    expect(cancelledCommit).not.toHaveBeenCalled()
    expect(successorCommit).toHaveBeenCalledExactlyOnceWith(generation.epoch + 1)
    expect(secureStoreEntries.get('auth_token')).toBe(nextToken)
    expect(secureStoreEntries.get('refresh_token')).toBe('next-refresh')
    expect(widgetState.token).toBe(nextToken)
    expect(useAuthStore.getState().user?.userId).toBe('next-user')
    expect(getSessionGeneration()).toEqual({ epoch: generation.epoch + 1, credentialVersion: generation.credentialVersion + 1 })
  })

  it.each(credentialBoundaries)('commits a current email login after %s persistence', async (boundary) => {
    const hold = holdCredentialBoundary(boundary)
    const generation = getSessionGeneration()
    const scope = new LoginAttemptScope()
    const attempt = scope.capture('user@example.com', generation.epoch)
    const token = makeJwtWithClaims(Math.floor(Date.now() / 1000) + 3600)
    const refreshToken = boundary === 'clear-refresh' ? null : 'refresh-token'
    const committed = vi.fn()
    const login = useAuthStore.getState().login(token, refreshToken,
      { userId: 'user-1', email: attempt.email, name: 'User' }, attempt.epoch,
      () => scope.owns(attempt, getSessionGeneration().epoch), committed)
    await hold.entered
    try {
      expect(committed).not.toHaveBeenCalled()
      expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'establishing', isAuthenticated: false })
    } finally { hold.release() }
    expect((await login)?.()).toBe(true)
    expect(committed).toHaveBeenCalledExactlyOnceWith(generation.epoch + 1)
    expect(secureStoreEntries.get('auth_token')).toBe(token)
    expect(secureStoreEntries.get('refresh_token')).toBe(refreshToken ?? undefined)
    expect(widgetState.token).toBe(token)
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', isAuthenticated: true })
  })

  it.each(credentialBoundaries)('restores prior credentials after cancelling %s persistence', async (boundary) => {
    const priorToken = makeJwtWithClaims(Math.floor(Date.now() / 1000) + 3600, 'prior-user')
    secureStoreEntries.set('auth_token', priorToken)
    secureStoreEntries.set('refresh_token', priorToken)
    widgetState.token = priorToken
    const hold = holdCredentialBoundary(boundary)
    const priorUser = { userId: 'prior-user', email: 'prior@example.com', name: 'Prior' }
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true, user: priorUser })
    const generation = getSessionGeneration()
    const scope = new LoginAttemptScope()
    const attempt = scope.capture('next@example.com', generation.epoch)
    const login = useAuthStore.getState().login('cancelled-access', boundary === 'clear-refresh' ? null : 'cancelled-refresh',
      { userId: 'cancelled', email: attempt.email, name: 'Cancelled' }, attempt.epoch,
      () => scope.owns(attempt, getSessionGeneration().epoch))
    await hold.entered
    try {
      expect(useAuthStore.getState().sessionPhase).toBe('establishing')
      scope.invalidate()
    } finally { hold.release() }
    expect(await login).toBeNull()
    expect(hold.writes.filter((write) => write.includes('cancelled'))).toEqual(cancelledWrites[boundary])
    expect(secureStoreEntries.get('auth_token')).toBe(priorToken)
    expect(secureStoreEntries.get('refresh_token')).toBe(priorToken)
    expect(widgetState.token).toBe(priorToken)
    expect(getSessionGeneration()).toEqual(generation)
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', isAuthenticated: true })
    expect(useAuthStore.getState().user).toBe(priorUser)
  })

  it.each([false, true])('completes login despite widget persistence failure with attempt ownership %s', async (ownedAttempt) => {
    const generation = getSessionGeneration()
    const committed = vi.fn()
    __setOrbitWidgetModuleForTests({
      saveToken: () => Promise.reject(new Error('Widget persistence unavailable')),
      clearToken: () => Promise.resolve(),
      syncTheme: () => Promise.resolve(),
      syncWidgetData: () => Promise.resolve(),
    })

    const login = await useAuthStore.getState().login('access-token', 'refresh-token',
      { userId: 'user-1', email: 'user@example.com', name: 'User' }, generation.epoch,
      ownedAttempt ? () => true : undefined, committed)

    expect(login?.()).toBe(true)
    expect(committed).toHaveBeenCalledExactlyOnceWith(generation.epoch + 1)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(secureStoreEntries.get('auth_token')).toBe('access-token')
    expect(secureStoreEntries.get('refresh_token')).toBe('refresh-token')
    expect(widgetState.token).toBeNull()
  })

  it('aborts a blocked login when teardown changes the session', async () => {
    const cacheClear = holdAsyncStorageRemove('@orbit/query-cache')
    const login = useAuthStore.getState().login('access-token', 'refresh-token', sessionUser)
    await cacheClear.entered
    try {
      expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'establishing', isAuthenticated: false })
      asyncStorageEntries.set('@orbit/query-cache', 'persisted-cache')
      const generation = getSessionGeneration()
      await expect(clearSessionAndResetAuth({ authority: 'observed-credential', ...generation })).resolves.toBe(true)
      expect(asyncStorageEntries.has('@orbit/query-cache')).toBe(false)
    } finally { cacheClear.release() }

    await expect(login).resolves.toBeNull()
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', isAuthenticated: false, user: null, expiresAt: null })
    expect(await getToken()).toBeNull()
  })

  it('keeps a restored session unauthenticated until cache scoping completes', async () => {
    const rotatedToken = makeJwtWithClaims(Math.floor(Date.now() / 1000) + 3600, 'restored-user', 'restored@example.com')
    seedTokens(makeJwt(Math.floor(Date.now() / 1000) - 10))
    serve(API.auth.refresh, () => Response.json({ token: rotatedToken, refreshToken: 'next-refresh' }))
    const cacheScope = holdAsyncStorageRemove('@orbit/query-cache')

    const checkAuth = useAuthStore.getState().checkAuth()
    await cacheScope.entered
    try {
      expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'establishing', isAuthenticated: false })
    } finally { cacheScope.release() }
    await expect(checkAuth).resolves.toBe(true)
    expect(secureStoreEntries.get('auth_token')).toBe(rotatedToken)
    expect(secureStoreEntries.get('refresh_token')).toBe('next-refresh')
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', isAuthenticated: true, user: { userId: 'restored-user' } })
  })

  it('flags an auth transition between persisting the token and committing the session', async () => {
    expect(isAuthTransitionInFlight()).toBe(false)
    let flagDuringSetToken = false
    vi.mocked(SecureStore.setItemAsync).mockImplementation((key, value) => {
      if (key === 'auth_token') flagDuringSetToken = isAuthTransitionInFlight()
      secureStoreEntries.set(key, value)
      return Promise.resolve()
    })

    await useAuthStore.getState().login('access-token', 'refresh-token', sessionUser)

    expect(flagDuringSetToken).toBe(true)
    expect(isAuthTransitionInFlight()).toBe(false)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('keeps the session authenticated when a concurrent clear fires mid-login', async () => {
    const previousGeneration = getSessionGeneration()
    let concurrentClear: boolean | undefined
    const fallback = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
      if (urlOf(input).endsWith(API.profile.get)) {
        concurrentClear = await clearSessionAndResetAuth({ authority: 'observed-credential', ...previousGeneration })
      }
      return fallback(input, init)
    })

    await useAuthStore.getState().login('access-token', 'refresh-token', sessionUser)

    expect(concurrentClear).toBe(false)
    expect(secureStoreEntries.get('auth_token')).toBe('access-token')
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', isAuthenticated: true, user: { userId: 'user-1' } })
  })

  it('resets local auth state when profile refresh returns unauthorized', async () => {
    seedTokens(makeJwtWithClaims(Math.floor(Date.now() / 1000) + 3600, sessionUser.userId, sessionUser.email))
    const profileResponse = createGate()
    serve(API.profile.get, async () => {
      await profileResponse.wait()
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    })
    serve(API.auth.refresh, () => Response.json({ error: 'Unauthorized' }, { status: 401 }))

    await useAuthStore.getState().initialize()
    try {
      await profileResponse.entered
      seedAccountContent()
      expectSessionKeptUntilProfileAnswers()
    } finally { profileResponse.release() }
    await whenProfileHydrated()

    expectSessionCleared()
    expect(useAuthStore.getState().isLoading).toBe(false)
  })

  it('keeps the session after a 429 refresh response and publishes the throttle', async () => {
    await seedSignedInSession(Date.now() - 1000)
    const retryAfterUtc = new Date(Date.now() + 60_000).toISOString()
    serve(API.auth.refresh, () => Response.json({
      error: 'Rate limited', requestId: 'refresh-request', limit: 1, count: 2, retryAfterUtc,
    }, { status: 429 }))

    const outcome = await refreshSession()

    expect(outcome).toEqual({ status: 'network-error' })
    expect(getErrorSurface(useThrottleStore.getState().error)).toEqual({
      retryAt: Date.parse(retryAfterUtc), requestId: 'refresh-request',
    })
    expect(refreshRequests()).toBe(1)
    expectSessionKept()
  })

  it('clears auth state when refreshSessionToken receives an invalid refresh response', async () => {
    await seedSignedInSession(Date.now() + 3600_000)
    serve(API.auth.refresh, () => new Response(null, { status: 401 }))

    const refreshedToken = await refreshSessionToken()

    expect(refreshedToken).toBeNull()
    expect(refreshRequests()).toBe(1)
    expectSessionCleared()
  })

  it('preserves the session on a transient network error during refresh', async () => {
    await seedSignedInSession(Date.now() + 3600_000)
    serve(API.auth.refresh, () => Promise.reject(new TypeError('Network request failed')))

    const outcome = await refreshSession()

    expect(outcome).toEqual({ status: 'network-error' })
    expect(refreshRequests()).toBe(1)
    expectSessionKept()
  })

  it('preserves the session when refresh receives a 502 response', async () => {
    await seedSignedInSession(Date.now() - 1000)
    serve(API.auth.refresh, () => new Response(null, { status: 502 }))

    const outcome = await refreshSession()

    expect(outcome).toEqual({ status: 'network-error' })
    expect(refreshRequests()).toBe(1)
    expectSessionKept()
  })
})

function expectSessionKeptUntilProfileAnswers(): void {
  expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', isAuthenticated: true, user: { userId: sessionUser.userId } })
  expect(secureStoreEntries.has('auth_token')).toBe(true)
  expect(queryClient.getQueryData(notificationKeys.list({}))).toEqual({ items: [], unreadCount: 1 })
}
