import { asyncStorageEntries, queryCacheEntries, fetchMock, installAuthSessionHarness, navigation, widgetState } from '@/__tests__/support/auth-session-harness'
import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import * as SecureStore from 'expo-secure-store'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import { ExpiryWarning } from '@/components/ui/expiry-warning'
import { RootStackScreens } from '@/components/navigation/root-stack-screens'
import { getAccountId } from '@/lib/account-scope'
import { __setOrbitWidgetModuleForTests } from '@/lib/orbit-widget'
import { persistQueryCache, queryClient } from '@/lib/query-client'
import { getRefreshToken, getToken, setRefreshToken, setToken } from '@/lib/secure-store'
import { startAccountScopedSession } from '@/lib/account-scoped-state'
import { isStepUpVerified, markStepUpVerified } from '@/lib/step-up-storage'
import { refreshSession, useAuthStore, whenProfileHydrated } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'

const TestRenderer = require('react-test-renderer')

vi.unmock('@/lib/sentry')

installAuthSessionHarness()

type RefreshHandler = (init: RequestInit) => Promise<Response>
type MountedView = {
  root: { findAllByProps: (props: { accessibilityRole: string }) => unknown[] }
  unmount: () => void
}

function makeJwt(expirySeconds: number, userId = 'jwt-user', email = 'jwt@example.com'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' }), 'utf8').toString('base64')
  const payload = Buffer.from(JSON.stringify({
    exp: expirySeconds,
    'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier': userId,
    'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress': email,
  }), 'utf8').toString('base64')
  return `${header}.${payload}.`
}

const expiresIn = (seconds: number, userId = 'user-1', email = 'user@example.com') =>
  makeJwt(Math.floor(Date.now() / 1000) + seconds, userId, email)

function serveRefresh(handler: RefreshHandler): void {
  fetchMock.mockImplementation((input: string | URL | Request, init: RequestInit = {}) => {
    const url = typeof input === 'string' || input instanceof URL ? String(input) : input.url
    if (url.endsWith(API.auth.refresh)) return handler(init)
    if (!url.endsWith(API.profile.get)) return Promise.resolve(new Response(null, { status: 204 }))
    const current = useAuthStore.getState().user
    return Promise.resolve(Response.json(createMockProfile(current ? { name: current.name, email: current.email } : {})))
  })
}

const refreshRequests = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith(API.auth.refresh))
const refreshBody = (init: RequestInit) => JSON.parse(init.body as string) as { refreshToken: string }

function signIn(): void {
  useAuthStore.setState({
    sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false,
    user: { userId: 'user-1', name: 'User', email: 'user@example.com' },
  })
}

async function mountWarning(): Promise<MountedView> {
  let view!: MountedView
  await TestRenderer.act(() => {
    view = TestRenderer.create(React.createElement(React.Fragment, null,
      React.createElement(RootStackScreens),
      React.createElement(ExpiryWarning),
    ))
  })
  return view
}

describe('mobile auth store refresh transport and initialize paths', () => {
  it('ends the session when refreshSession has no refresh token', async () => {
    await setToken('access-token')
    signIn()

    const outcome = await refreshSession()

    expect(outcome).toEqual({ status: 'unauthorized' })
    expect(await getToken()).toBeNull()
    expect(await getRefreshToken()).toBeNull()
    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: false, user: null, sessionPhase: 'signed-out' })
    expect(refreshRequests()).toHaveLength(0)
  })

  it('treats a non-TypeError network message as transient and keeps the session', async () => {
    await setToken('access-token')
    await setRefreshToken('refresh-token')
    signIn()
    serveRefresh(() => Promise.reject(new Error('Network error while fetching')))

    const outcome = await refreshSession()

    expect(outcome).toEqual({ status: 'network-error' })
    expect(await getToken()).toBe('access-token')
    expect(await getRefreshToken()).toBe('refresh-token')
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('preserves the session when fetch throws without rejecting credentials', async () => {
    await setToken('access-token')
    await setRefreshToken('refresh-token')
    signIn()
    fetchMock.mockRejectedValue('socket exploded')

    const outcome = await refreshSession()

    expect(outcome).toEqual({ status: 'network-error' })
    expect(await getToken()).toBe('access-token')
    expect(await getRefreshToken()).toBe('refresh-token')
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('renews 15-minute credentials through the mounted warning without prompting or leaving tabs', async () => {
    vi.useFakeTimers()
    await setToken(expiresIn(900))
    await setRefreshToken('refresh-token')
    serveRefresh(() => Promise.resolve(Response.json({ token: expiresIn(900), refreshToken: 'next-refresh' })))
    let view: MountedView | undefined
    try {
      await useAuthStore.getState().checkAuth()
      vi.mocked(SecureStore.setItemAsync).mockClear()
      view = await mountWarning()
      for (let minute = 0; minute < 31; minute += 1) {
        await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
        expect(view.root.findAllByProps({ accessibilityRole: 'alert' })).toHaveLength(0)
        expect(useAuthStore.getState().isAuthenticated).toBe(true)
        expect(navigation.destinations.at(-1)).toBe('(tabs)')
      }
      expect(refreshRequests()).toHaveLength(3)
      expect(vi.mocked(SecureStore.setItemAsync).mock.calls.filter(([key]) => key === 'auth_token')).toHaveLength(3)
      expect(await getRefreshToken()).toBe('next-refresh')
      expect(navigation.destinations).not.toContain('login')
    } finally {
      await TestRenderer.act(() => { view?.unmount() })
      vi.useRealTimers()
    }
  })

  it('preserves the session when a refresh is aborted', async () => {
    await setToken('access-token')
    await setRefreshToken('refresh-token')
    signIn()
    serveRefresh(() => Promise.reject(new DOMException('Aborted', 'AbortError')))

    await expect(refreshSession()).resolves.toEqual({ status: 'network-error' })

    expect(await getToken()).toBe('access-token')
    expect(await getRefreshToken()).toBe('refresh-token')
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('times out a stalled refresh at the transport ceiling and allows a later retry without signing out', async () => {
    vi.useFakeTimers()
    await setToken('access-token')
    await setRefreshToken('refresh-token')
    signIn()
    let rejectRequest!: (reason: Error) => void
    let requestSignal: AbortSignal | null | undefined
    const token = expiresIn(900)
    serveRefresh((init) => {
      if (refreshRequests().length > 1) return Promise.resolve(Response.json({ token, refreshToken: 'next-refresh' }))
      return new Promise<Response>((_resolve, reject) => {
        rejectRequest = reject
        requestSignal = init.signal
        init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      })
    })
    try {
      let completed = false
      const attempt = refreshSession().then((outcome) => { completed = true; return outcome })
      await vi.advanceTimersByTimeAsync(9_999)
      expect(completed).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(completed).toBe(true)
      await expect(attempt).resolves.toEqual({ status: 'network-error' })
      expect(await getToken()).toBe('access-token')
      expect(await getRefreshToken()).toBe('refresh-token')
      expect(useAuthStore.getState().isAuthenticated).toBe(true)
      await vi.advanceTimersByTimeAsync(49_999)
      expect(requestSignal?.aborted ?? false).toBe(false)
      const joinedAttempt = refreshSession()
      await vi.advanceTimersByTimeAsync(1)
      expect(requestSignal?.aborted).toBe(true)
      await expect(joinedAttempt).resolves.toEqual({ status: 'network-error' })
      expect(refreshRequests()).toHaveLength(1)
      await expect(refreshSession()).resolves.toEqual({ status: 'refreshed', token })
      expect(refreshRequests()).toHaveLength(2)
      expect(await getToken()).toBe(token)
      expect(await getRefreshToken()).toBe('next-refresh')
      expect(useAuthStore.getState().isAuthenticated).toBe(true)
    } finally {
      rejectRequest(new TypeError('Network request failed'))
      await vi.advanceTimersByTimeAsync(0)
      vi.useRealTimers()
    }
  })

  it('preserves a committed rotation delivered after the waiting deadline and retries with the current token', async () => {
    vi.useFakeTimers()
    const token = expiresIn(900)
    await setToken('old-access-token')
    await setRefreshToken('old-refresh-token')
    signIn()
    let serverRefreshToken = 'old-refresh-token'
    const sentRefreshTokens: string[] = []
    serveRefresh((init) => {
      const { refreshToken } = refreshBody(init)
      sentRefreshTokens.push(refreshToken)
      if (refreshToken !== serverRefreshToken) return Promise.resolve(new Response(null, { status: 401 }))
      serverRefreshToken = `rotation-${sentRefreshTokens.length}`
      const response = Response.json({ token, refreshToken: serverRefreshToken })
      if (sentRefreshTokens.length > 1) return Promise.resolve(response)
      return new Promise<Response>((resolve, reject) => {
        setTimeout(() => resolve(response), 11_000)
        init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      })
    })
    try {
      const attempt = refreshSession()
      await vi.advanceTimersByTimeAsync(10_000)
      await expect(attempt).resolves.toEqual({ status: 'network-error' })
      expect(await getRefreshToken()).toBe('old-refresh-token')
      await vi.advanceTimersByTimeAsync(30_000)
      const retry = await refreshSession()

      expect(useAuthStore.getState().isAuthenticated).toBe(true)
      expect(retry).toEqual({ status: 'refreshed', token })
      expect(await getToken()).toBe(token)
      expect(await getRefreshToken()).toBe('rotation-2')
      expect(useAuthStore.getState().expiresAt).toBeGreaterThan(Date.now())
      expect(sentRefreshTokens).toEqual(['old-refresh-token', 'rotation-1'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('joins a pending committed rotation on the mounted warning retry after thirty seconds', async () => {
    vi.useFakeTimers()
    const token = expiresIn(900)
    await setToken('old-access-token')
    await setRefreshToken('old-refresh-token')
    let serverRefreshToken = 'old-refresh-token'
    const sentRefreshTokens: string[] = []
    serveRefresh((init) => {
      const { refreshToken } = refreshBody(init)
      sentRefreshTokens.push(refreshToken)
      if (refreshToken !== serverRefreshToken) return Promise.resolve(new Response(null, { status: 401 }))
      serverRefreshToken = 'next-refresh-token'
      return new Promise<Response>((resolve, reject) => {
        setTimeout(() => resolve(Response.json({ token, refreshToken: serverRefreshToken })), 45_000)
        init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      })
    })
    useAuthStore.setState({
      sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false,
      user: { userId: 'user-1', name: 'User', email: 'user@example.com' }, expiresAt: Date.now() + 60_000,
    })
    let view: MountedView | undefined
    try {
      view = await mountWarning()
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
      expect(view.root.findAllByProps({ accessibilityRole: 'alert' }).length).toBeGreaterThan(0)
      expect(await getRefreshToken()).toBe('old-refresh-token')
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(5_000) })

      expect(useAuthStore.getState().isAuthenticated).toBe(true)
      expect(await getRefreshToken()).toBe('next-refresh-token')
      expect(await getToken()).toBe(token)
      expect(sentRefreshTokens).toEqual(['old-refresh-token'])
      expect(view.root.findAllByProps({ accessibilityRole: 'alert' })).toHaveLength(0)
      expect(navigation.destinations.at(-1)).toBe('(tabs)')
      expect(navigation.destinations).not.toContain('login')
    } finally {
      await TestRenderer.act(() => { view?.unmount() })
      vi.useRealTimers()
    }
  })

  it('returns false from checkAuth when an expired token cannot be refreshed', async () => {
    await setToken(expiresIn(-10))
    markStepUpVerified('keys')

    const isValid = await useAuthStore.getState().checkAuth()

    expect(isValid).toBe(false)
    expect(isStepUpVerified('keys')).toBe(false)
    expect(await getToken()).toBeNull()
  })

  it('refreshes an expired token in checkAuth and authenticates with the rotated token', async () => {
    const rotatedToken = expiresIn(3600, 'refreshed-user', 'refreshed@example.com')
    await startAccountScopedSession('refreshed-user')
    useUIStore.getState().setActiveView('all')
    await vi.waitFor(() => expect(asyncStorageEntries.has('orbit-ui-store:refreshed-user')).toBe(true))
    await startAccountScopedSession(null)
    expect(getAccountId()).toBeNull()
    expect(useUIStore.getState().activeView).toBe('today')
    await setToken(expiresIn(-10, 'refreshed-user', 'refreshed@example.com'))
    await setRefreshToken('refresh-token')
    serveRefresh(() => Promise.resolve(Response.json({ token: rotatedToken, refreshToken: 'next-refresh' })))

    const isValid = await useAuthStore.getState().checkAuth()

    expect(isValid).toBe(true)
    expect(await getToken()).toBe(rotatedToken)
    expect(await getRefreshToken()).toBe('next-refresh')
    expect(useAuthStore.getState().user).toMatchObject({ userId: 'refreshed-user' })
    expect(getAccountId()).toBe('refreshed-user')
    expect(useUIStore.getState().activeView).toBe('all')
    queryClient.setQueryData(profileKeys.detail(), createMockProfile())
    await persistQueryCache()
    expect(queryCacheEntries.has('@orbit/query-cache:refreshed-user')).toBe(true)
  })

  it('treats a token with an unparseable payload as expired', async () => {
    await setToken('header.@@not-base64@@.sig')

    const isValid = await useAuthStore.getState().checkAuth()

    expect(isValid).toBe(false)
    expect(await getToken()).toBeNull()
    expect(refreshRequests()).toHaveLength(0)
  })

  it('marks the session unauthenticated when initialize finds no token', async () => {
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true })
    markStepUpVerified('keys')

    await useAuthStore.getState().initialize()

    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: false, user: null, isLoading: false })
    expect(isStepUpVerified('keys')).toBe(false)
  })

  it('recovers to a signed-out state when initialize throws while reading the token', async () => {
    await setToken(expiresIn(3600))
    await setRefreshToken('refresh-token')
    vi.mocked(SecureStore.getItemAsync).mockRejectedValue(new Error('secure store unavailable'))

    await useAuthStore.getState().initialize()

    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: false, user: null, isLoading: false })
    expect(vi.mocked(SecureStore.deleteItemAsync)).toHaveBeenCalledWith('auth_token')
    expect(vi.mocked(SecureStore.deleteItemAsync)).toHaveBeenCalledWith('refresh_token')
  })

  it('finishes initialize while widget publication is still pending', async () => {
    await setToken(expiresIn(3600))
    await setRefreshToken('refresh-token')
    let finishWidget!: () => void
    const widgetStarted = vi.fn()
    __setOrbitWidgetModuleForTests({
      saveToken: (token) => {
        widgetStarted(token)
        return new Promise<void>((resolve) => { finishWidget = () => { widgetState.token = token; resolve() } })
      },
      clearToken: () => Promise.resolve(),
      syncTheme: () => Promise.resolve(), syncWidgetData: () => Promise.resolve(),
    })
    let initialized = false
    const initialization = useAuthStore.getState().initialize().then(() => { initialized = true })
    try {
      await vi.waitFor(() => expect(initialized).toBe(true), { timeout: 1000 })
      expect(widgetStarted).toHaveBeenCalledOnce()
      expect(widgetState.token).toBeNull()
      expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: true, isLoading: false })
      expect(getAccountId()).toBe('user-1')
      await persistQueryCache()
      expect(queryCacheEntries.has('@orbit/query-cache:user-1')).toBe(true)
    } finally {
      finishWidget()
      await initialization
      await whenProfileHydrated()
    }
    expect(widgetState.token).toBe(await getToken())
    expect(queryClient.getQueryData(profileKeys.detail())).toMatchObject({ email: 'user@example.com' })
  })
})
