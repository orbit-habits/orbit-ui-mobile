import { asyncStorageEntries, fetchMock, holdAsyncStorageRemove, installAuthSessionHarness, navigation, replaceMock, streamFetch, widgetState } from '@/__tests__/support/auth-session-harness'
import React from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { notificationKeys } from '@orbit/shared/query'
import { RootStackScreens } from '@/components/navigation/root-stack-screens'
import { __setNotificationsModuleForTests } from '@/hooks/use-push-notifications'
import { useLogout } from '@/hooks/use-logout'
import { AccountEventConnection } from '@/lib/account-event-connection'
import { createAuthReturnUrlAttempt, getAuthReturnUrlAttempt, getStoredAuthReturnUrl, storeAuthReturnUrl } from '@/lib/auth-flow'
import {
  AUTH_CALLBACK_URL, getPendingGoogleAuthVerifier, markPendingGoogleAuthSession, setPendingGoogleAuthCallbackUrl, usePendingGoogleAuthSession,
} from '@/lib/google-auth-callback'
import { buildQueuedMutation, flushQueuedMutations, getReplayState } from '@/lib/offline-mutations'
import { enqueue, getAll, subscribeQueueClear } from '@/lib/offline-queue'
import { queryClient } from '@/lib/query-client'
import { getRefreshToken, getToken, setRefreshToken, setToken } from '@/lib/secure-store'
import { useOfflineSyncStore } from '@/stores/offline-sync-store'
import {
  clearSessionAndResetAuth, getSessionGeneration, refreshSession, useAuthStore,
} from '@/stores/auth-store'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

const TestRenderer = require('react-test-renderer')

vi.unmock('@/lib/sentry')
vi.mock('expo', async (importOriginal) => ({ ...(await importOriginal<typeof import('expo')>()), isRunningInExpoGo: () => false }))

installAuthSessionHarness()

afterEach(() => {
  Platform.OS = 'android'
  __setNotificationsModuleForTests(null)
})

function makeJwtWithClaims(expirySeconds: number, userId = 'jwt-user', email = 'jwt@example.com'): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' }), 'utf8').toString('base64')
  const payload = Buffer.from(JSON.stringify({
    exp: expirySeconds,
    'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier': userId,
    'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress': email,
  }), 'utf8').toString('base64')
  return `${header}.${payload}.`
}

function urlOf(input: string | URL | Request): string {
  return typeof input === 'string' || input instanceof URL ? String(input) : input.url
}

function renderHookValue<T>(hook: () => T): T {
  let value!: T
  function Probe() {
    value = hook()
    return null
  }
  TestRenderer.act(() => TestRenderer.create(React.createElement(Probe)))
  return value
}

function holdRequest(matches: (url: string) => boolean) {
  const fallback = fetchMock.getMockImplementation()!
  let enter!: () => void
  let release!: () => void
  const entered = new Promise<void>((resolve) => { enter = resolve })
  const released = new Promise<void>((resolve) => { release = resolve })
  let held = false
  fetchMock.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
    if (held || !matches(urlOf(input))) return fallback(input, init)
    held = true
    enter()
    await released
    return new Response(null, { status: 204 })
  })
  return { entered, release }
}

const isLogoutRequest = (url: string) => url.endsWith(API.auth.logout)

function requestsTo(path: string) {
  return fetchMock.mock.calls.filter(([input]) => urlOf(input).endsWith(path))
}

function installPushToken() {
  Platform.OS = 'ios'
  asyncStorageEntries.set('orbit:ios-install', '1')
  const noop = () => ({ remove: () => {} })
  __setNotificationsModuleForTests({
    AndroidImportance: { MAX: 5 },
    setNotificationHandler: () => {},
    setNotificationChannelAsync: () => Promise.resolve(),
    getPermissionsAsync: () => Promise.resolve({ status: 'granted' }),
    requestPermissionsAsync: () => Promise.resolve({ status: 'granted' }),
    getExpoPushTokenAsync: () => Promise.resolve({ data: 'expo-token' }),
    getDevicePushTokenAsync: () => Promise.resolve({ type: 'apns', data: 'device-token' }),
    unregisterForNotificationsAsync: () => Promise.resolve(),
    getLastNotificationResponse: () => null,
    clearLastNotificationResponse: () => {},
    addNotificationReceivedListener: noop,
    addPushTokenListener: noop,
    addNotificationResponseReceivedListener: noop,
  })
}

async function mountAccountStream(): Promise<{ unmount: () => void }> {
  let view!: { unmount: () => void }
  await TestRenderer.act(async () => {
    view = TestRenderer.create(React.createElement(QueryClientProvider, { client: queryClient },
      React.createElement(RootStackScreens),
      React.createElement(AccountEventConnection),
    ))
    await vi.advanceTimersByTimeAsync(0)
  })
  return view
}

describe('mobile auth store logout race paths', () => {
  it('does not navigate an old logout after replacement login during return URL cleanup', async () => {
    const oldUser = { userId: 'old-user', email: 'old@example.com', name: 'Old' }
    const newUser = { userId: 'new-user', email: 'new@example.com', name: 'New' }
    await useAuthStore.getState().login('old-access-token', null, oldUser)
    const returnUrlCleanup = holdAsyncStorageRemove('auth_return_url')

    const oldLogout = renderHookValue(() => useLogout())()
    await returnUrlCleanup.entered
    expect(useAuthStore.getState().isAuthenticated).toBe(false)

    await useAuthStore.getState().login('new-access-token', 'new-refresh-token', newUser)
    returnUrlCleanup.release()
    await oldLogout

    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: true, user: newUser })
    expect(replaceMock).not.toHaveBeenCalled()
  })

  it('limits delayed logout return URL cleanup to the attempt visible before sign-out', async () => {
    const oldUser = { userId: 'old-user', email: 'old@example.com', name: 'Old' }
    await storeAuthReturnUrl('/old', getAuthReturnUrlAttempt())
    await useAuthStore.getState().login('old-access', 'old-refresh', oldUser)
    const revoke = holdRequest(isLogoutRequest)

    const logout = useAuthStore.getState().logout()
    await revoke.entered
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    const replacementAttempt = createAuthReturnUrlAttempt()
    await storeAuthReturnUrl('/replacement', replacementAttempt)
    revoke.release()
    await logout

    expect(await getStoredAuthReturnUrl(replacementAttempt)).toBe('/replacement')
    expect(await AsyncStorage.getItem('auth_return_url')).toBe('/replacement')
  })

  it('does not let a second logout waiting on push unsubscribe adopt a replacement session', async () => {
    const replacementToken = makeJwtWithClaims(Math.floor(Date.now() / 1000) + 3600, 'replacement-user', 'replacement@example.com')
    const replacement = { userId: 'replacement-user', email: 'replacement@example.com', name: 'Replacement user' }
    await useAuthStore.getState().login('old-access-token', 'old-refresh-token', { userId: 'old-user', email: 'old@example.com', name: 'Old user' })
    await storeAuthReturnUrl('/old-destination', getAuthReturnUrlAttempt())
    installPushToken()
    let releaseSecondUnsubscribe!: () => void
    const secondUnsubscribeReleased = new Promise<void>((resolve) => { releaseSecondUnsubscribe = resolve })
    let unsubscribeRequests = 0
    let secondLogout!: Promise<boolean>
    let secondSettled = false
    const fallback = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
      if (!urlOf(input).endsWith(API.notifications.unsubscribe)) return fallback(input, init)
      unsubscribeRequests += 1
      if (unsubscribeRequests === 1) {
        secondLogout = useAuthStore.getState().logout()
        void secondLogout.then(() => { secondSettled = true })
      } else await secondUnsubscribeReleased
      return new Response(null, { status: 204 })
    })

    const firstLogout = useAuthStore.getState().logout()
    await vi.waitFor(() => expect(unsubscribeRequests).toBe(2))
    await expect(firstLogout).resolves.toBe(true)

    await useAuthStore.getState().login(replacementToken, 'replacement-refresh-token', replacement)
    await storeAuthReturnUrl('/replacement-destination', getAuthReturnUrlAttempt())
    enqueue(buildQueuedMutation({ type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit-1'), method: 'PUT', payload: { title: 'Replacement' } }))
    expect(secondSettled).toBe(false)

    releaseSecondUnsubscribe()
    await expect(secondLogout).resolves.toBe(false)

    expect(await getToken()).toBe(replacementToken)
    expect(await getRefreshToken()).toBe('replacement-refresh-token')
    expect(await AsyncStorage.getItem('auth_return_url')).toBe('/replacement-destination')
    expect(getAll()).toHaveLength(1)
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', isAuthenticated: true, user: { userId: 'replacement-user' } })
  })

  it('leaves an anonymous Google callback and account state intact when checkAuth finds no token', async () => {
    const generation = getSessionGeneration()
    const callbackUrl = `${AUTH_CALLBACK_URL}?code=one-use&state=state`
    await markPendingGoogleAuthSession('attempt-1010', 'verifier', 'state')
    expect(setPendingGoogleAuthCallbackUrl(callbackUrl, 'attempt-1010')).toBe(true)
    queryClient.setQueryData(notificationKeys.list({}), { items: [], unreadCount: 3 })
    const queueClears = vi.fn()
    const unsubscribe = subscribeQueueClear(queueClears)
    vi.mocked(SecureStore.deleteItemAsync).mockClear()
    vi.mocked(AsyncStorage.removeItem).mockClear()

    try {
      await expect(useAuthStore.getState().checkAuth()).resolves.toBe(false)
    } finally {
      unsubscribe()
    }

    expect(getSessionGeneration()).toEqual(generation)
    expect(getPendingGoogleAuthVerifier('state')).toBe('verifier')
    expect(renderHookValue(usePendingGoogleAuthSession)).toMatchObject({ callbackUrl, returnUrlAttemptId: 'attempt-1010' })
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', isLoading: false })
    expect(SecureStore.deleteItemAsync).not.toHaveBeenCalled()
    expect(AsyncStorage.removeItem).not.toHaveBeenCalled()
    expect(queryClient.getQueryData(notificationKeys.list({}))).toEqual({ items: [], unreadCount: 3 })
    expect(queueClears).not.toHaveBeenCalled()
  })

  it('tears down a signed-in session when checkAuth finds no token', async () => {
    await setRefreshToken('stale-refresh-token')
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true })
    const generation = getSessionGeneration()

    const isValid = await useAuthStore.getState().checkAuth()

    expect(isValid).toBe(false)
    expect(getSessionGeneration().epoch).toBe(generation.epoch + 1)
    expect(await getRefreshToken()).toBeNull()
    expect(useAuthStore.getState().sessionPhase).toBe('signed-out')
  })

  it('filters queue ownership and clears offline state before establishing a new session on login', async () => {
    const mutation = (title: string) => buildQueuedMutation({ type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit-1'), method: 'PUT', payload: { title } })
    const otherAccount = { userId: 'user-2', email: 'other@example.com', name: 'Other' }
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true, user: otherAccount })
    const foreign = mutation('Queued by another account')
    enqueue(foreign)
    useAuthStore.setState({ sessionPhase: 'signed-out', isAuthenticated: false, user: null })
    const anonymous = mutation('Queued signed out')
    enqueue(anonymous)
    useOfflineSyncStore.getState().addDrop({ id: 'drop-1', type: 'updateHabit', lastError: null, mutation: foreign })
    const queueClears = vi.fn()
    const unsubscribeClear = subscribeQueueClear(queueClears)
    const atPublish: { queued: string[]; drops: number }[] = []
    const unsubscribe = useAuthStore.subscribe((state) => {
      if (state.sessionPhase === 'signed-in') atPublish.push({ queued: getAll().map((entry) => entry.id), drops: useOfflineSyncStore.getState().drops.length })
    })

    try {
      await useAuthStore.getState().login('access-token', 'refresh-token', { userId: 'user-1', email: 'user@example.com', name: 'User' })
    } finally {
      unsubscribe()
      unsubscribeClear()
    }

    expect(atPublish).toEqual([{ queued: [anonymous.id], drops: 0 }])
    expect(queueClears).not.toHaveBeenCalled()
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    useAuthStore.setState({ user: otherAccount })
    expect(getAll()).toEqual([])
  })

  it('rotates the token and derives the user from JWT claims on a successful refresh', async () => {
    const rotatedToken = makeJwtWithClaims(Math.floor(Date.now() / 1000) + 3600, 'rotated-user', 'rotated@example.com')
    await setToken('access-token')
    await setRefreshToken('refresh-token')
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true, user: { userId: 'user-1', email: 'user@example.com', name: 'User' } })
    enqueue(buildQueuedMutation({ type: 'updateHabit', scope: 'habits', endpoint: API.habits.update('habit-1'), method: 'PUT', payload: { title: 'Blocked' } }))
    const replay = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((input: string | URL | Request, init?: RequestInit) => urlOf(input).endsWith(API.auth.refresh)
      ? Promise.resolve(Response.json({ token: rotatedToken, refreshToken: 'next-refresh' }))
      : urlOf(input).endsWith(API.habits.update('habit-1')) ? Promise.resolve(Response.json({ error: 'Forbidden' }, { status: 403 })) : replay(input, init))
    await flushQueuedMutations()
    expect(getReplayState()).toBe('stopped-for-auth')
    useAuthStore.setState({ user: null })

    const outcome = await refreshSession()

    expect(outcome).toEqual({ status: 'refreshed', token: rotatedToken })
    expect(await getToken()).toBe(rotatedToken)
    expect(await getRefreshToken()).toBe('next-refresh')
    expect(widgetState.token).toBe(rotatedToken)
    expect(getReplayState()).toBe('idle')
    expect(useAuthStore.getState().user).toMatchObject({ userId: 'rotated-user', email: 'rotated@example.com' })
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('refuses teardown authorized by an older credential version', async () => {
    const generationBeforeRefresh = getSessionGeneration()
    const rotatedToken = makeJwtWithClaims(Math.floor(Date.now() / 1000) + 3600, 'rotated-user', 'rotated@example.com')
    await setToken('access-token')
    await setRefreshToken('refresh-token')
    fetchMock.mockResolvedValue(Response.json({ token: rotatedToken, refreshToken: 'next-refresh' }))
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true })

    await expect(refreshSession()).resolves.toEqual({ status: 'refreshed', token: rotatedToken })

    await expect(clearSessionAndResetAuth({ authority: 'observed-credential', ...generationBeforeRefresh })).resolves.toBe(false)
    expect(await getToken()).toBe(rotatedToken)
    expect(await getRefreshToken()).toBe('next-refresh')
    expect(useAuthStore.getState().sessionPhase).toBe('signed-in')
  })

  it.each([false, true])('ends a rejected account stream at login with onboarding marker %s', async (onboardingLocallyDone) => {
    useOnboardingDraftStore.setState({ onboardingLocallyDone })
    await setToken('expired-token')
    await setRefreshToken('rejected-refresh')
    streamFetch.mockImplementation(() => Promise.resolve(new Response(null, { status: 401 })))
    fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 401 })))
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false })
    vi.mocked(SecureStore.deleteItemAsync).mockClear()
    vi.useFakeTimers()
    let view: { unmount: () => void } | undefined
    try {
      view = await mountAccountStream()
      for (const delay of [2000, 4000, 8000, 16000, 30000]) {
        await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(delay) })
      }
      expect(requestsTo(API.auth.refresh)).toHaveLength(1)
      expect(streamFetch).toHaveBeenCalledTimes(1)
      expect(vi.mocked(SecureStore.deleteItemAsync).mock.calls.filter(([key]) => key === 'auth_token')).toHaveLength(1)
      expect(await getToken()).toBeNull()
      expect(await getRefreshToken()).toBeNull()
      expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', isAuthenticated: false })
      expect(navigation.destinations.at(-1)).toBe('login')
      expect(navigation.destinations).not.toContain('(onboarding)')
    } finally {
      await TestRenderer.act(() => { view?.unmount() })
      vi.useRealTimers()
    }
  })

  it('reconnects with backoff after a refresh network failure without signing out', async () => {
    await setToken('expired-token')
    await setRefreshToken('refresh-token')
    streamFetch.mockImplementation(() => Promise.resolve(new Response(null, { status: 401 })))
    fetchMock.mockRejectedValue(new TypeError('Network request failed'))
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false })
    vi.useFakeTimers()
    let view: { unmount: () => void } | undefined
    try {
      view = await mountAccountStream()
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(1999) })
      expect(requestsTo(API.auth.refresh)).toHaveLength(1)
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(requestsTo(API.auth.refresh)).toHaveLength(2)
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(3999) })
      expect(requestsTo(API.auth.refresh)).toHaveLength(2)
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(requestsTo(API.auth.refresh)).toHaveLength(3)
      expect(await getToken()).toBe('expired-token')
      expect(await getRefreshToken()).toBe('refresh-token')
      expect(useAuthStore.getState().isAuthenticated).toBe(true)
      expect(navigation.destinations.at(-1)).toBe('(tabs)')
      expect(navigation.destinations).not.toContain('login')
    } finally {
      await TestRenderer.act(() => { view?.unmount() })
      vi.useRealTimers()
    }
  })
})
