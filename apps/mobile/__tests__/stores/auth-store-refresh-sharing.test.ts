import { asyncStorageEntries, fetchMock, holdAsyncStorageRemove, installAuthSessionHarness, navigation, secureStoreEntries, streamFetch } from '@/__tests__/support/auth-session-harness'
import React from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { captureException } from '@sentry/react-native'
import { Platform } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import { describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { habitKeys } from '@orbit/shared/query'
import { AccountEventConnection } from '@/lib/account-event-connection'
import { openAccountEventStream } from '@/lib/account-event-stream'
import { getAccountId } from '@/lib/account-scope'
import { apiClient } from '@/lib/api-client'
import { openChatStream } from '@/lib/chat-stream'
import { queryClient } from '@/lib/query-client'
import { getRefreshToken, getToken, setRefreshToken, setToken } from '@/lib/secure-store'
import { RootStackScreens } from '@/components/navigation/root-stack-screens'
import { refreshSession, useAuthStore } from '@/stores/auth-store'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

const TestRenderer = require('react-test-renderer')

vi.unmock('@/lib/sentry')
vi.mock('expo', async (importOriginal) => ({ ...(await importOriginal<typeof import('expo')>()), isRunningInExpoGo: () => false }))

installAuthSessionHarness()

const user = { userId: 'user-1', email: 'user@example.com', name: 'User' }

function makeJwtWithClaims(expirySeconds: number, userId: string, email: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' }), 'utf8').toString('base64')
  const payload = Buffer.from(JSON.stringify({
    exp: expirySeconds,
    'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier': userId,
    'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress': email,
  }), 'utf8').toString('base64')
  return `${header}.${payload}.`
}

function freshJwt(userId = 'user-1', email = 'user@example.com'): string {
  return makeJwtWithClaims(Math.floor(Date.now() / 1000) + 3600, userId, email)
}

async function seedStoredSession(token: string, refreshToken: string): Promise<void> {
  await setToken(token)
  await setRefreshToken(refreshToken)
}

function signIn(overrides: Partial<ReturnType<typeof useAuthStore.getState>> = {}): void {
  useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true, user, isLoading: false, ...overrides })
}

function urlOf(input: string | URL | Request): string {
  return typeof input === 'string' || input instanceof URL ? String(input) : input.url
}

function routeFetch(handlers: { refresh: () => Promise<Response>; other?: () => Promise<Response> }): void {
  fetchMock.mockImplementation((input: string | URL | Request) => (
    urlOf(input).endsWith(API.auth.refresh) ? handlers.refresh() : (handlers.other?.() ?? Promise.resolve(new Response(null, { status: 204 })))
  ))
}

function refreshCalls(): unknown[][] {
  return fetchMock.mock.calls.filter(([input]) => urlOf(input).endsWith(API.auth.refresh))
}

function holdSecureStoreDelete(targetKey: string) {
  let enter!: () => void
  let release!: () => void
  const entered = new Promise<void>((resolve) => { enter = resolve })
  const released = new Promise<void>((resolve) => { release = resolve })
  let held = false
  vi.mocked(SecureStore.deleteItemAsync).mockImplementation(async (key) => {
    if (key === targetKey && !held) { held = true; enter(); await released }
    secureStoreEntries.delete(key)
  })
  return { entered, release }
}

describe('mobile auth store refresh sharing paths', () => {
  it.each(['network', 'upstream', 'timeout'])('reopens a foreground account stream after a %s refresh failure recovers', async (failure) => {
    vi.mocked(captureException).mockClear()
    const freshToken = freshJwt()
    await seedStoredSession('expired-token', 'refresh-token')
    let finishRefresh!: (response: Response) => void
    let refreshAttempts = 0
    routeFetch({
      refresh: () => {
        refreshAttempts += 1
        if (refreshAttempts > 1) return Promise.resolve(Response.json({ token: freshToken, refreshToken: 'rotated-refresh' }))
        if (failure === 'network') return Promise.reject(new TypeError('Network request failed'))
        if (failure === 'upstream') return Promise.resolve(new Response(null, { status: 503 }))
        return new Promise<Response>((resolve) => { finishRefresh = resolve })
      },
    })
    streamFetch.mockImplementation((_url: string, init: RequestInit) => Promise.resolve(
      new Headers(init.headers).get('Authorization') === `Bearer ${freshToken}`
        ? { ok: true, status: 200, body: new ReadableStream<Uint8Array>({ start() {} }) }
        : new Response(null, { status: 401 }),
    ))
    signIn({ user: null })
    vi.useFakeTimers()
    let view: { unmount: () => void } | undefined
    try {
      await TestRenderer.act(async () => {
        view = TestRenderer.create(React.createElement(QueryClientProvider, { client: queryClient },
          React.createElement(RootStackScreens),
          React.createElement(AccountEventConnection),
        ))
        await vi.advanceTimersByTimeAsync(0)
      })
      if (failure === 'timeout') {
        await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
        expect(refreshCalls()).toHaveLength(1)
        expect(useAuthStore.getState().isAuthenticated).toBe(true)
        expect(await getToken()).toBe('expired-token')
        await TestRenderer.act(async () => {
          finishRefresh(new Response(null, { status: 503 }))
          await vi.advanceTimersByTimeAsync(0)
        })
      }
      expect(useAuthStore.getState().isAuthenticated).toBe(true)
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(1999) })
      expect(streamFetch).toHaveBeenCalledTimes(1)
      expect(await getToken()).toBe('expired-token')
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(refreshCalls()).toHaveLength(2)
      expect(streamFetch).toHaveBeenCalledTimes(3)
      expect(streamFetch).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
        headers: { Authorization: `Bearer ${freshToken}` },
      }))
      expect(await getToken()).toBe(freshToken)
      expect(await getRefreshToken()).toBe('rotated-refresh')
      expect(useAuthStore.getState().isAuthenticated).toBe(true)
      expect(navigation.destinations.at(-1)).toBe('(tabs)')
      expect(navigation.destinations).not.toContain('login')
      expect(captureException).not.toHaveBeenCalled()
    } finally {
      await TestRenderer.act(() => { view?.unmount() })
      vi.useRealTimers()
    }
  })

  it.each([false, true])('shares rejection across API, account and chat callers and reaches login with marker %s', async (onboardingLocallyDone) => {
    useOnboardingDraftStore.setState({ onboardingLocallyDone })
    await seedStoredSession('expired-token', 'rejected-refresh')
    streamFetch.mockImplementation(() => Promise.resolve(new Response(null, { status: 401 })))
    fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 401 })))
    signIn({ user: null })
    let view!: { unmount: () => void }
    await TestRenderer.act(() => {
      view = TestRenderer.create(React.createElement(RootStackScreens))
    })
    const deletion = holdSecureStoreDelete('auth_token')
    const first = apiClient('/secure').catch((error: unknown) => error)
    const callers = Array.from({ length: 30 }, (_, index) => {
      const signal = new AbortController().signal
      if (index % 3 === 0) return apiClient('/secure').catch((error: unknown) => error)
      return index % 3 === 1 ? openAccountEventStream(signal, null) : openChatStream(new FormData(), signal)
    })
    await Promise.race([deletion.entered, first.then((error) => { throw error })])
    try {
      await vi.waitFor(() => expect(streamFetch).toHaveBeenCalledTimes(20))
      expect(refreshCalls()).toHaveLength(1)
      expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', isAuthenticated: false })
      expect(secureStoreEntries.get('auth_token')).toBe('expired-token')
    } finally {
      deletion.release()
      await TestRenderer.act(async () => { await Promise.all([first, ...callers]) })
    }
    expect(refreshCalls()).toHaveLength(1)
    expect(vi.mocked(SecureStore.deleteItemAsync).mock.calls.filter(([key]) => key === 'auth_token')).toHaveLength(1)
    expect(await getToken()).toBeNull()
    expect(await getRefreshToken()).toBeNull()
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', isAuthenticated: false })
    expect(navigation.destinations.at(-1)).toBe('login')
    expect(navigation.destinations).not.toContain('(onboarding)')
    await TestRenderer.act(() => view.unmount())
  })

  it('shares one token rotation across concurrent refresh callers', async () => {
    const rotatedToken = freshJwt('rotated-user', 'rotated@example.com')
    await seedStoredSession('expired-token', 'refresh-token')
    signIn({ expiresAt: Date.now() - 1000 })
    let resolveWinningRequest!: (response: Response) => void
    let refreshRequests = 0
    routeFetch({
      refresh: () => {
        refreshRequests += 1
        return refreshRequests === 1
          ? new Promise<Response>((resolve) => { resolveWinningRequest = resolve })
          : Promise.resolve(new Response(null, { status: 401 }))
      },
    })

    const bannerRefresh = refreshSession()
    const apiRefresh = refreshSession()
    await vi.waitFor(() => expect(resolveWinningRequest).toBeTypeOf('function'))
    expect(refreshRequests).toBe(1)
    expect(await getToken()).toBe('expired-token')

    resolveWinningRequest(Response.json({ token: rotatedToken, refreshToken: 'next-refresh' }))
    await vi.waitFor(() => expect(secureStoreEntries.get('auth_token')).toBe(rotatedToken))

    expect(await Promise.all([bannerRefresh, apiRefresh])).toEqual([
      { status: 'refreshed', token: rotatedToken },
      { status: 'refreshed', token: rotatedToken },
    ])
    expect(refreshCalls()).toHaveLength(1)
    expect(await getRefreshToken()).toBe('next-refresh')
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('keeps a replacement login when an older rejected refresh finishes teardown', async () => {
    const rotatedExpirySeconds = Math.floor(Date.now() / 1000) + 3600
    const rotatedToken = makeJwtWithClaims(rotatedExpirySeconds, 'rotated-user', 'rotated@example.com')
    await seedStoredSession('expired-token', 'refresh-token')
    routeFetch({ refresh: () => Promise.resolve(new Response(null, { status: 401 })) })
    signIn({ expiresAt: Date.now() - 1000 })
    let view!: { unmount: () => void }
    await TestRenderer.act(() => {
      view = TestRenderer.create(React.createElement(RootStackScreens))
    })
    const teardown = holdAsyncStorageRemove('@orbit/query-cache')

    const failedRefresh = refreshSession()
    await teardown.entered
    expect(useAuthStore.getState().sessionPhase).toBe('signed-out')

    const replacementLogin = useAuthStore.getState().login(rotatedToken, 'next-refresh', user)
    await TestRenderer.act(async () => { await replacementLogin })
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', isAuthenticated: true })
    teardown.release()
    await TestRenderer.act(async () => {
      await expect(failedRefresh).resolves.toEqual({ status: 'superseded' })
    })

    expect(await getToken()).toBe(rotatedToken)
    expect(await getRefreshToken()).toBe('next-refresh')
    expect(useAuthStore.getState()).toMatchObject({
      isAuthenticated: true,
      user: { userId: 'user-1' },
      expiresAt: rotatedExpirySeconds * 1000,
    })
    expect(getAccountId()).toBe('user-1')
    expect(navigation.destinations.at(-1)).toBe('(tabs)')
    expect(navigation.destinations).not.toContain('(onboarding)')
    await TestRenderer.act(() => view.unmount())
  })

  it('serializes credential deletion with a replacement login', async () => {
    const rotatedExpirySeconds = Math.floor(Date.now() / 1000) + 3600
    const rotatedToken = makeJwtWithClaims(rotatedExpirySeconds, 'rotated-user', 'rotated@example.com')
    await seedStoredSession('expired-token', 'refresh-token')
    routeFetch({ refresh: () => Promise.resolve(new Response(null, { status: 401 })) })
    signIn({ expiresAt: Date.now() - 1000 })
    const deletion = holdSecureStoreDelete('auth_token')
    vi.mocked(SecureStore.setItemAsync).mockClear()

    const rejectedRefresh = refreshSession()
    await deletion.entered
    const replacementLogin = useAuthStore.getState().login(rotatedToken, 'next-refresh', user)
    expect(useAuthStore.getState().sessionPhase).toBe('establishing')

    try {
      await new Promise((resolve) => { setTimeout(resolve, 0) })
      expect(SecureStore.setItemAsync).not.toHaveBeenCalled()
      expect(secureStoreEntries.get('auth_token')).toBe('expired-token')
    } finally {
      deletion.release()
      await Promise.all([rejectedRefresh, replacementLogin])
    }

    expect(await getToken()).toBe(rotatedToken)
    expect(await getRefreshToken()).toBe('next-refresh')
    expect(useAuthStore.getState()).toMatchObject({
      isAuthenticated: true,
      user: { userId: 'user-1' },
      expiresAt: rotatedExpirySeconds * 1000,
    })
  })

  it('clears the session when refreshSession finds no stored refresh token', async () => {
    await setToken('access-token')
    signIn()

    const outcome = await refreshSession()

    expect(outcome).toEqual({ status: 'unauthorized' })
    expect(refreshCalls()).toHaveLength(0)
    expect(await getToken()).toBeNull()
    expect(await getRefreshToken()).toBeNull()
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', isAuthenticated: false, user: null })
  })

  it('completes logout after push unsubscribe refreshes the same session', async () => {
    const refreshedToken = freshJwt()
    await seedStoredSession('expired-token', 'refresh-token')
    signIn({ expiresAt: Date.now() + 60_000 })
    queryClient.setQueryData(habitKeys.lists(), [{ id: 'habit-1' }])
    const { __setNotificationsModuleForTests } = await import('@/hooks/use-push-notifications')
    __setNotificationsModuleForTests({
      AndroidImportance: { MAX: 5 },
      setNotificationHandler: vi.fn(),
      setNotificationChannelAsync: vi.fn(() => Promise.resolve()),
      getPermissionsAsync: vi.fn(),
      requestPermissionsAsync: vi.fn(),
      getExpoPushTokenAsync: vi.fn(),
      getDevicePushTokenAsync: vi.fn(() => Promise.resolve({ type: 'ios', data: 'device-push-token' })),
      unregisterForNotificationsAsync: vi.fn(),
      getLastNotificationResponse: vi.fn(),
      clearLastNotificationResponse: vi.fn(),
      addNotificationResponseReceivedListener: vi.fn(),
      addNotificationReceivedListener: vi.fn(),
      addPushTokenListener: vi.fn(),
    })
    asyncStorageEntries.set('orbit:ios-install', '1')
    const previousPlatform = Platform.OS
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' })
        const bearers: { path: string; authorization: string | null; body: string }[] = []
    fetchMock.mockImplementation((input: string | URL | Request, init?: RequestInit) => {
      const path = urlOf(input).replace(/^https?:\/\/[^/]+/, '')
      bearers.push({ path, authorization: new Headers(init?.headers).get('Authorization'), body: typeof init?.body === 'string' ? init.body : '' })
      if (path === API.auth.refresh) return Promise.resolve(Response.json({ token: refreshedToken, refreshToken: 'next-refresh' }))
      if (path === API.notifications.unsubscribe && new Headers(init?.headers).get('Authorization') === 'Bearer expired-token') {
        return Promise.resolve(new Response(null, { status: 401 }))
      }
      return Promise.resolve(new Response(null, { status: 204 }))
    })

    try {
      await expect(useAuthStore.getState().logout()).resolves.toBe(true)
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: previousPlatform })
      __setNotificationsModuleForTests(null)
    }

    expect(bearers.filter((request) => request.path === API.auth.refresh)).toHaveLength(1)
    expect(bearers.filter((request) => request.path === API.notifications.unsubscribe).map((request) => request.authorization))
      .toEqual(['Bearer expired-token', `Bearer ${refreshedToken}`])
    expect(JSON.parse(bearers.find((request) => request.path === API.auth.logout)?.body ?? '{}')).toEqual({ refreshToken: 'next-refresh' })
    expect(queryClient.getQueryData(habitKeys.lists())).toBeUndefined()
    expect(await getToken()).toBeNull()
    expect(await getRefreshToken()).toBeNull()
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', isAuthenticated: false, user: null })
  })
})
