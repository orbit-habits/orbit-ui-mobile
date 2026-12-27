import { asyncStorageEntries, fetchMock, installAuthSessionHarness, navigation, posthogSdk, replaceMock, secureStoreEntries, widgetState } from '@/__tests__/support/auth-session-harness'
import React from 'react'
import { Platform } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import type { QueuedMutation } from '@orbit/shared/types/sync'
import { notificationKeys } from '@orbit/shared/query'
import { RootStackScreens } from '@/components/navigation/root-stack-screens'
import { useLogout } from '@/hooks/use-logout'
import { __setNotificationsModuleForTests } from '@/hooks/use-push-notifications'
import { getAuthReturnUrlAttempt, getStoredAuthReturnUrl, storeAuthReturnUrl } from '@/lib/auth-flow'
import { shouldExposeOnboardingRoute } from '@/lib/capture-mode'
import { hasPendingGoogleAuthSession, markPendingGoogleAuthSession } from '@/lib/google-auth-callback'
import * as offlineQueue from '@/lib/offline-queue'
import { upsertOfflineEntity } from '@/lib/offline-state'
import { queryClient } from '@/lib/query-client'
import { getRefreshToken, getToken } from '@/lib/secure-store'
import { getSessionGeneration, refreshSession, useAuthStore } from '@/stores/auth-store'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

const TestRenderer = require('react-test-renderer')

vi.mock('expo', async (importOriginal) => ({ ...(await importOriginal<typeof import('expo')>()), isRunningInExpoGo: () => false }))

installAuthSessionHarness()
afterEach(() => {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' })
  __setNotificationsModuleForTests(null)
})

const user = { userId: 'user-1', email: 'user@example.com', name: 'User' }
const signedOutState = { isAuthenticated: false, user: null, isLoading: false, expiresAt: null, sessionPhase: 'signed-out' }

function makeJwt(expirySeconds: number, userId = 'jwt-user', email = 'jwt@example.com'): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value), 'utf8').toString('base64')
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode({
    exp: expirySeconds,
    'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier': userId,
    'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress': email,
  })}.`
}
const expiredJwt = () => makeJwt(Math.floor(Date.now() / 1000) - 10)
const freshJwt = (userId?: string, email?: string) => makeJwt(Math.floor(Date.now() / 1000) + 3600, userId, email)

function signIn(token = 'access-token', refreshToken: string | null = null): Promise<unknown> {
  return useAuthStore.getState().login(token, refreshToken, user)
}

function pathOf(input: string | URL | Request): string {
  return typeof input === 'string' || input instanceof URL ? String(input) : input.url
}

function routeFetch(routes: Record<string, (init?: RequestInit) => Promise<Response>>): void {
  const fallback = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation((input: string | URL | Request, init?: RequestInit) => {
    const route = Object.keys(routes).find((path) => pathOf(input).endsWith(path))
    return route ? routes[route]!(init) : fallback(input, init)
  })
}

function holdResponse(path: string, respond: () => Response) {
  let enter!: () => void
  let release!: () => void
  const entered = new Promise<void>((resolve) => { enter = resolve })
  const released = new Promise<void>((resolve) => { release = resolve })
  routeFetch({ [path]: async () => { enter(); await released; return respond() } })
  return { entered, release }
}

function queuedMutation(id: string): QueuedMutation {
  return {
    id, timestamp: Date.now(), type: 'createHabit', scope: 'habits', endpoint: '/api/habits', method: 'POST',
    payload: { title: 'Drink Water' }, retries: 0, maxRetries: 3, entityType: 'habit', status: 'pending',
    dedupeKey: null, targetEntityId: null, clientEntityId: null, dependsOn: [], lastError: null,
  }
}

async function enablePushUnsubscribe() {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' })
  __setNotificationsModuleForTests(await import('expo-notifications'))
}

function renderHookValue<T>(hook: () => T): T {
  let value!: T
  function Probe() { value = hook(); return null }
  TestRenderer.act(() => TestRenderer.create(React.createElement(Probe)))
  return value
}

describe('mobile auth store logout paths', () => {
  it('keeps checkAuth authenticated when an expired token cannot refresh due to a network blip', async () => {
    const expiredToken = expiredJwt()
    await signIn(expiredToken, 'refresh-token')
    routeFetch({ [API.auth.refresh]: () => Promise.reject(new TypeError('Network request failed')) })

    const isValid = await useAuthStore.getState().checkAuth()

    expect(isValid).toBe(true)
    expect(await getToken()).toBe(expiredToken)
    expect(await getRefreshToken()).toBe('refresh-token')
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('clears auth state and tears down the session without imperatively navigating on logout', async () => {
    await signIn()
    const staleNotifications = { items: [], unreadCount: 1 }
    queryClient.setQueryData(notificationKeys.list({}), staleNotifications)
    offlineQueue.enqueue(queuedMutation('queued-before-logout'))
    await upsertOfflineEntity({ entityType: 'habit', tempId: 'temp-1', serverId: null, status: 'pending', tombstone: false, updatedAt: 1, lastError: null })
    expect(asyncStorageEntries.has('@orbit/offline-state')).toBe(true)
    const atSignedOut: { resets: number; cached: unknown }[] = []
    const unsubscribe = useAuthStore.subscribe((state) => {
      if (!state.isAuthenticated) {
        atSignedOut.push({ resets: posthogSdk.reset.mock.calls.length, cached: queryClient.getQueryData(notificationKeys.list({})) })
      }
    })

    await useAuthStore.getState().logout()
    unsubscribe()

    expect(posthogSdk.reset).toHaveBeenCalledOnce()
    expect(atSignedOut[0]).toEqual({ resets: 1, cached: staleNotifications })
    expect(replaceMock).not.toHaveBeenCalled()
    expect(await getToken()).toBeNull()
    expect(widgetState.token).toBeNull()
    expect(queryClient.getQueryData(notificationKeys.list({}))).toBeUndefined()
    expect(asyncStorageEntries.has('@orbit/offline-state')).toBe(false)
    expect(useAuthStore.getState()).toMatchObject(signedOutState)
    await signIn()
    expect(offlineQueue.getAll()).toEqual([])
  })

  it('keeps the changes of an ended session for the next sign-in to the same account, and another account deletes them', async () => {
    await signIn()
    offlineQueue.enqueue(queuedMutation('queued-before-expiry'))

    await useAuthStore.getState().logout(undefined, { keepQueue: true })

    expect(useAuthStore.getState()).toMatchObject(signedOutState)
    expect(offlineQueue.count()).toBe(0)
    await signIn()
    expect(offlineQueue.getAll().map((mutation) => mutation.id)).toEqual(['queued-before-expiry'])

    await useAuthStore.getState().logout(undefined, { keepQueue: true })
    await useAuthStore.getState().login('other-token', null, { userId: 'user-2', email: 'other@example.com', name: 'Other' })
    expect(offlineQueue.getAll()).toEqual([])
    await useAuthStore.getState().logout()
    await signIn()
    expect(offlineQueue.getAll()).toEqual([])
  })

  it('deletes the pending OAuth attempt on logout', async () => {
    await markPendingGoogleAuthSession('attempt-1', 'verifier', 'state')
    expect(hasPendingGoogleAuthSession()).toBe(true)

    await useAuthStore.getState().logout()

    expect(hasPendingGoogleAuthSession()).toBe(false)
    expect(await SecureStore.getItemAsync('google_auth_attempt')).toBeNull()
  })

  it.each([false, true])('reaches login after sign-out with onboarding marker %s', async (onboardingLocallyDone) => {
    await signIn()
    useOnboardingDraftStore.setState({ onboardingLocallyDone })

    let view!: { unmount: () => void }
    await TestRenderer.act(async () => {
      view = TestRenderer.create(React.createElement(RootStackScreens))
      await useAuthStore.getState().logout()
    })

    const { isAuthenticated } = useAuthStore.getState()
    expect(useOnboardingDraftStore.getState().onboardingLocallyDone).toBe(true)
    expect(shouldExposeOnboardingRoute(false, isAuthenticated, useOnboardingDraftStore.getState().onboardingLocallyDone)).toBe(false)
    expect(isAuthenticated).toBe(false)
    expect(navigation.destinations.at(-1)).toBe('login')
    expect(navigation.destinations).not.toContain('(onboarding)')
    await TestRenderer.act(() => view.unmount())
  })

  it('shows onboarding on a fresh installation before any session ends', async () => {
    useOnboardingDraftStore.setState({ onboardingLocallyDone: false })
    let view!: { unmount: () => void }
    await TestRenderer.act(() => {
      view = TestRenderer.create(React.createElement(RootStackScreens))
    })
    expect(navigation.destinations.at(-1)).toBe('(onboarding)')
    await TestRenderer.act(() => view.unmount())
  })

  it('attempts a best-effort push unsubscribe before clearing tokens on logout', async () => {
    await enablePushUnsubscribe()
    await signIn()
    const events: string[] = []
    let unsubscribeBody: unknown = null
    routeFetch({
      [API.notifications.unsubscribe]: (init) => {
        events.push(secureStoreEntries.has('auth_token') ? 'unsubscribe with token' : 'unsubscribe without token')
        unsubscribeBody = JSON.parse(init?.body as string)
        return Promise.resolve(new Response(null, { status: 204 }))
      },
    })
    const deleteItem = vi.mocked(SecureStore.deleteItemAsync).getMockImplementation()!
    vi.mocked(SecureStore.deleteItemAsync).mockImplementation((key, options) => {
      events.push(`delete ${key}`)
      return deleteItem(key, options)
    })

    await useAuthStore.getState().logout()

    expect(events.filter((event) => event.startsWith('unsubscribe') || event === 'delete auth_token'))
      .toEqual(['unsubscribe with token', 'delete auth_token'])
    expect(unsubscribeBody).toMatchObject({ endpoint: 'native-token' })
  })

  it('does not let a failing push unsubscribe block logout teardown', async () => {
    await enablePushUnsubscribe()
    await signIn()
    offlineQueue.enqueue(queuedMutation('queued-before-logout'))
    await upsertOfflineEntity({ entityType: 'habit', tempId: 'temp-1', serverId: null, status: 'pending', tombstone: false, updatedAt: 1, lastError: null })
    routeFetch({ [API.notifications.unsubscribe]: () => Promise.reject(new TypeError('network down')) })

    await expect(useAuthStore.getState().logout()).resolves.toBe(true)

    expect(fetchMock.mock.calls.some(([input]) => pathOf(input).endsWith(API.notifications.unsubscribe))).toBe(true)
    expect(await getToken()).toBeNull()
    expect(asyncStorageEntries.has('@orbit/offline-state')).toBe(false)
    expect(useAuthStore.getState()).toMatchObject(signedOutState)
    await signIn()
    expect(offlineQueue.getAll()).toEqual([])
  })

  it('does not let an in-flight refresh restore credentials after logout completes', async () => {
    await signIn(expiredJwt(), 'refresh-token')
    const refreshResponse = holdResponse(API.auth.refresh, () => Response.json({ token: freshJwt('rotated-user', 'rotated@example.com'), refreshToken: 'next-refresh' }))
    const refresh = refreshSession()
    await refreshResponse.entered

    await useAuthStore.getState().logout()
    expect(await getToken()).toBeNull()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)

    refreshResponse.release()
    await refresh

    expect(await getToken()).toBeNull()
    expect(await getRefreshToken()).toBeNull()
    expect(widgetState.token).toBeNull()
    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: false, user: null, expiresAt: null })
  })

  it('owns logout before an in-flight refresh resolves during the revoke request', async () => {
    await signIn(expiredJwt(), 'refresh-token')
    const refreshResponse = holdResponse(API.auth.refresh, () => Response.json({ token: freshJwt('rotated-user', 'rotated@example.com'), refreshToken: 'next-refresh' }))
    const revokeResponse = holdResponse(API.auth.logout, () => new Response(null, { status: 204 }))
    const refresh = refreshSession()
    await refreshResponse.entered
    const logout = useAuthStore.getState().logout()
    await revokeResponse.entered

    refreshResponse.release()
    await refresh

    try {
      expect(await getToken()).toBeNull()
      expect(await getRefreshToken()).toBeNull()
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
    } finally {
      revokeResponse.release()
      await logout
    }
  })

  it('advances the session epoch and signs out when revocation rejects', async () => {
    await signIn('access-token', 'refresh-token')
    routeFetch({ [API.auth.logout]: () => Promise.reject(new TypeError('network down')) })
    const epochBeforeLogout = getSessionGeneration().epoch

    await expect(useAuthStore.getState().logout()).resolves.toBe(true)

    expect(getSessionGeneration().epoch).toBeGreaterThan(epochBeforeLogout)
    expect(await getToken()).toBeNull()
    expect(await getRefreshToken()).toBeNull()
    expect(useAuthStore.getState()).toMatchObject(signedOutState)
  })

  it('does not let deferred logout work clear replacement session state', async () => {
    await signIn('old-access-token', 'old-refresh-token')
    const revokeResponse = holdResponse(API.auth.logout, () => new Response(null, { status: 204 }))
    const logout = renderHookValue(() => useLogout())()
    await revokeResponse.entered
    const replacementToken = freshJwt('replacement-user', 'replacement@example.com')

    await useAuthStore.getState().login(replacementToken, 'replacement-refresh-token', {
      userId: 'replacement-user', email: 'replacement@example.com', name: 'Replacement user',
    })
    await storeAuthReturnUrl('/replacement-destination', getAuthReturnUrlAttempt())
    offlineQueue.enqueue(queuedMutation('replacement-mutation'))

    revokeResponse.release()
    await logout

    expect(await getToken()).toBe(replacementToken)
    expect(await getRefreshToken()).toBe('replacement-refresh-token')
    expect(await getStoredAuthReturnUrl(getAuthReturnUrlAttempt())).toBe('/replacement-destination')
    expect(offlineQueue.getAll().map((mutation) => mutation.id)).toEqual(['replacement-mutation'])
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', isAuthenticated: true, user: { userId: 'replacement-user' } })
    expect(replaceMock).not.toHaveBeenCalled()
  })
})
