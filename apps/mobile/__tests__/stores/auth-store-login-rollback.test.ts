import { asyncStorageEntries, fetchMock, holdAsyncStorageRemove, installAuthSessionHarness, posthogSdk, secureStoreEntries, widgetState } from '@/__tests__/support/auth-session-harness'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { captureException } from '@sentry/react-native'
import * as SecureStore from 'expo-secure-store'
import { describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { notificationKeys } from '@orbit/shared/query'
import { LoginAttemptScope } from '@orbit/shared/utils/login-attempt'
import { markPendingGoogleAuthSession } from '@/lib/google-auth-callback'
import { __setOrbitWidgetModuleForTests } from '@/lib/orbit-widget'
import { queryClient } from '@/lib/query-client'
import { getRefreshToken, getToken } from '@/lib/secure-store'
import { refreshSession, getSessionGeneration, useAuthStore } from '@/stores/auth-store'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

installAuthSessionHarness()

const user = { userId: 'user-1', email: 'user@example.com', name: 'User' }
const PERSISTED_CACHE_KEY = '@orbit/query-cache'
const LOGIN_REFRESH_URL = API.auth.refresh

function makeJwt(expirySeconds: number, userId = 'user-1', email = 'user@example.com'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' }), 'utf8').toString('base64')
  const payload = Buffer.from(JSON.stringify({
    exp: expirySeconds,
    'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier': userId,
    'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress': email,
  }), 'utf8').toString('base64')
  return `${header}.${payload}.`
}

function futureSeconds(offsetSeconds: number): number {
  return Math.floor(Date.now() / 1000) + offsetSeconds
}

function serveRefresh(respond: () => Promise<Response> | Response): void {
  const serveOthers = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' || input instanceof URL ? String(input) : input.url
    return url.endsWith(LOGIN_REFRESH_URL) ? Promise.resolve(respond()) : serveOthers(input, init)
  })
}

function holdRefreshResponse() {
  let release!: (response: Response) => void
  const response = new Promise<Response>((resolve) => { release = resolve })
  serveRefresh(() => response)
  return release
}

function failPersistedCacheCleanup(error: Error, hold: boolean) {
  let enter!: () => void
  let release!: () => void
  const entered = new Promise<void>((resolve) => { enter = resolve })
  const released = new Promise<void>((resolve) => { release = resolve })
  let failed = false
  vi.mocked(AsyncStorage.removeItem).mockImplementation(async (key) => {
    if (key === PERSISTED_CACHE_KEY && !failed) {
      failed = true
      enter()
      if (hold) await released
      vi.mocked(captureException).mockImplementationOnce(() => { throw error })
      throw error
    }
    asyncStorageEntries.delete(key)
  })
  return { entered, release }
}

function seedSignedInSession(account: { userId: string; email: string; name: string }, tokens: { access: string; refresh: string }): void {
  secureStoreEntries.set('auth_token', tokens.access)
  secureStoreEntries.set('refresh_token', tokens.refresh)
  useAuthStore.setState({
    sessionPhase: 'signed-in', isAuthenticated: true, user: account, isLoading: false, expiresAt: Date.now() + 60_000,
  })
}

type CredentialBoundary = 'access' | 'refresh' | 'clear-refresh' | 'widget'
const credentialBoundaries: CredentialBoundary[] = ['access', 'refresh', 'clear-refresh', 'widget']

function holdLoginCredentials(boundary: CredentialBoundary) {
  let enter!: () => void
  let release!: () => void
  const entered = new Promise<void>((resolve) => { enter = resolve })
  const released = new Promise<void>((resolve) => { release = resolve })
  let blocked = false
  async function holdOnce(stage: CredentialBoundary) {
    if (stage !== boundary || blocked) return
    blocked = true
    enter()
    await released
  }
  vi.mocked(SecureStore.setItemAsync).mockImplementation(async (key, value) => {
    if (key === 'auth_token') await holdOnce('access')
    if (key === 'refresh_token') await holdOnce('refresh')
    secureStoreEntries.set(key, value)
  })
  vi.mocked(SecureStore.deleteItemAsync).mockImplementation(async (key) => {
    if (key === 'refresh_token') await holdOnce('clear-refresh')
    secureStoreEntries.delete(key)
  })
  __setOrbitWidgetModuleForTests({
    saveToken: async (token) => { await holdOnce('widget'); widgetState.token = token },
    clearToken: () => { widgetState.token = null; return Promise.resolve() },
    syncTheme: () => Promise.resolve(), syncWidgetData: () => Promise.resolve(),
  })
  return { entered, release }
}

describe('mobile auth store login rollback and superseded refresh paths', () => {
  it('returns to signed out when account cleanup rejects during login', async () => {
    failPersistedCacheCleanup(new Error('cache cleanup failed'), false)

    await expect(useAuthStore.getState().login('access-token', 'refresh-token', user)).rejects.toThrow('cache cleanup failed')

    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', isAuthenticated: false })
    expect(await getToken()).toBeNull()
    expect(await getRefreshToken()).toBeNull()
  })

  it('does not let checkAuth complete a login transition it did not start', async () => {
    const cacheClear = holdAsyncStorageRemove(PERSISTED_CACHE_KEY)
    let signedInPublications = 0
    const unsubscribe = useAuthStore.subscribe((state) => {
      if (state.sessionPhase === 'signed-in') signedInPublications += 1
    })

    const login = useAuthStore.getState().login(makeJwt(futureSeconds(3600)), 'refresh-token', user)
    await cacheClear.entered
    const restored = await useAuthStore.getState().checkAuth()

    try {
      expect(restored).toBe(true)
      expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'establishing', isAuthenticated: false })
      expect(signedInPublications).toBe(0)
    } finally {
      cacheClear.release()
      await login
      unsubscribe()
    }

    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', isAuthenticated: true })
    expect(signedInPublications).toBe(1)
  })

  it('finishes login after a successful refresh during account cleanup', async () => {
    const loginExpirySeconds = futureSeconds(1800)
    const refreshedExpirySeconds = loginExpirySeconds + 1800
    const loginToken = makeJwt(loginExpirySeconds)
    const refreshedToken = makeJwt(refreshedExpirySeconds)
    serveRefresh(() => Response.json({ token: refreshedToken, refreshToken: 'next-refresh' }))
    const cacheClear = holdAsyncStorageRemove(PERSISTED_CACHE_KEY)

    const login = useAuthStore.getState().login(loginToken, 'refresh-token', user)
    await cacheClear.entered

    await expect(refreshSession()).resolves.toEqual({ status: 'refreshed', token: refreshedToken })
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'establishing', isAuthenticated: false })

    cacheClear.release()
    await login

    expect(useAuthStore.getState()).toMatchObject({
      sessionPhase: 'signed-in', isAuthenticated: true, expiresAt: refreshedExpirySeconds * 1000,
    })
    expect(await getToken()).toBe(refreshedToken)
    expect(await getRefreshToken()).toBe('next-refresh')
  })

  it('rolls back login after a same-session refresh when later cleanup fails', async () => {
    const loginToken = makeJwt(futureSeconds(1800))
    const refreshedToken = makeJwt(futureSeconds(3600))
    serveRefresh(() => Response.json({ token: refreshedToken, refreshToken: 'next-refresh' }))
    const cacheClear = failPersistedCacheCleanup(new Error('cache scope failed'), true)

    const login = useAuthStore.getState().login(loginToken, 'refresh-token', user)
    const rejection = expect(login).rejects.toThrow('cache scope failed')
    await cacheClear.entered

    await expect(refreshSession()).resolves.toMatchObject({ status: 'refreshed' })
    expect(await getToken()).toBe(refreshedToken)
    cacheClear.release()

    await rejection
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', isAuthenticated: false, user: null })
    expect(await getToken()).toBeNull()
    expect(await getRefreshToken()).toBeNull()
  })

  it('refuses a stale login rollback after a replacement login advances the epoch', async () => {
    const replacementToken = makeJwt(futureSeconds(3600), 'replacement-user', 'replacement@example.com')
    const cacheClear = failPersistedCacheCleanup(new Error('original cleanup failed'), true)

    const originalLogin = useAuthStore.getState().login('original-token', 'original-refresh', {
      userId: 'original-user', email: 'original@example.com', name: 'Original user',
    })
    const rejection = expect(originalLogin).rejects.toThrow('original cleanup failed')
    await cacheClear.entered

    await useAuthStore.getState().login(replacementToken, 'replacement-refresh', {
      userId: 'replacement-user', email: 'replacement@example.com', name: 'Replacement user',
    })
    vi.mocked(SecureStore.deleteItemAsync).mockClear()
    cacheClear.release()

    await rejection
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalledWith('auth_token')
    expect(await getToken()).toBe(replacementToken)
    expect(await getRefreshToken()).toBe('replacement-refresh')
    expect(useAuthStore.getState()).toMatchObject({
      sessionPhase: 'signed-in', isAuthenticated: true, user: { userId: 'replacement-user' },
    })
  })

  it('reports a refresh that lost the session race as superseded, never unauthorized', async () => {
    const refreshedToken = makeJwt(futureSeconds(3600))
    seedSignedInSession(user, { access: 'old-access-token', refresh: 'refresh-token' })
    const releaseServerRefresh = holdRefreshResponse()

    const refresh = refreshSession()
    await vi.waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith(LOGIN_REFRESH_URL))).toBe(true))

    await useAuthStore.getState().logout()
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', isAuthenticated: false })

    releaseServerRefresh(Response.json({ token: refreshedToken, refreshToken: 'next-refresh' }))

    await expect(refresh).resolves.toEqual({ status: 'superseded' })
    expect(await getToken()).toBeNull()
    expect(await getRefreshToken()).toBeNull()
  })

  it('reports a stale refresh 401 as superseded after a replacement login', async () => {
    const replacementToken = makeJwt(futureSeconds(3600), 'replacement-user', 'replacement@example.com')
    seedSignedInSession({ userId: 'old-user', email: 'old@example.com', name: 'Old user' }, {
      access: 'old-access-token', refresh: 'old-refresh-token',
    })
    const releaseServerRefresh = holdRefreshResponse()

    const refresh = refreshSession()
    await vi.waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith(LOGIN_REFRESH_URL))).toBe(true))

    await useAuthStore.getState().logout()
    await useAuthStore.getState().login(replacementToken, 'replacement-refresh-token', {
      userId: 'replacement-user', email: 'replacement@example.com', name: 'Replacement user',
    })
    expect(useAuthStore.getState().user?.userId).toBe('replacement-user')

    releaseServerRefresh(new Response(null, { status: 401 }))

    await expect(refresh).resolves.toEqual({ status: 'superseded' })
    expect(await getToken()).toBe(replacementToken)
    expect(await getRefreshToken()).toBe('replacement-refresh-token')
    expect(useAuthStore.getState()).toMatchObject({
      sessionPhase: 'signed-in', isAuthenticated: true, user: { userId: 'replacement-user' },
    })
    expect(await getToken()).toBe(replacementToken)
  })

  it('rejects an invalidated email attempt at the credential lock without writing tokens', async () => {
    const epoch = getSessionGeneration().epoch
    let current = true
    await markPendingGoogleAuthSession('attempt-1', 'verifier', 'state')
    vi.mocked(SecureStore.setItemAsync).mockClear()

    const login = useAuthStore.getState().login('access-token', null, user, epoch, () => current)
    current = false

    await expect(login).resolves.toBeNull()
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled()
    expect(await getToken()).toBeNull()
    expect(await getRefreshToken()).toBeNull()
    expect(useAuthStore.getState().sessionPhase).toBe('signed-out')
  })

  it.each(credentialBoundaries)('cancels email login during %s persistence and removes cancelled credentials', async (boundary) => {
    const cachedNotifications = { items: [], unreadCount: 1 }
    queryClient.setQueryData(notificationKeys.list({}), cachedNotifications)
    const held = holdLoginCredentials(boundary)
    const generation = getSessionGeneration()
    const scope = new LoginAttemptScope()
    const attempt = scope.capture('user@example.com', generation.epoch)
    const attemptUser = { userId: 'user-1', email: attempt.email, name: 'User' }
    const committed = vi.fn()
    const published: boolean[] = []
    const unsubscribe = useAuthStore.subscribe((state) => {
      scope.observeSession(getSessionGeneration().epoch)
      published.push(state.user?.userId === attemptUser.userId || state.isAuthenticated)
    })
    const login = useAuthStore.getState().login(makeJwt(futureSeconds(3600)),
      boundary === 'clear-refresh' ? null : 'refresh-token', attemptUser, attempt.epoch,
      () => scope.owns(attempt, getSessionGeneration().epoch), committed)
    try {
      await held.entered
      scope.invalidate()
    } finally { held.release() }
    const result = await login
    unsubscribe()
    expect.soft(result === null).toBe(true)
    expect.soft(committed).not.toHaveBeenCalled()
    expect.soft(published.some(Boolean)).toBe(false)
    expect.soft(getSessionGeneration()).toEqual(generation)
    expect.soft(secureStoreEntries.get('auth_token') ?? null).toBeNull()
    expect.soft(secureStoreEntries.get('refresh_token') ?? null).toBeNull()
    expect.soft(widgetState.token).toBeNull()
    expect.soft(useAuthStore.getState().sessionPhase).toBe('signed-out')
    expect(queryClient.getQueryData(notificationKeys.list({}))).toEqual(cachedNotifications)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(posthogSdk.identify).not.toHaveBeenCalled()
    expect(useOnboardingDraftStore.getState().onboardingLocallyDone).toBe(false)
  })
})
