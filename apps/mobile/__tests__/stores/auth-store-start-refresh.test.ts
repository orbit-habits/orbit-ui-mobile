import { fetchMock, installAuthSessionHarness, navigation, posthogSdk, queryCacheEntries, secureStoreEntries, streamFetch } from '@/__tests__/support/auth-session-harness'
import React from 'react'
import Storage from 'expo-sqlite/kv-store'
import { describe, expect, it, vi } from 'vitest'
import * as SecureStore from 'expo-secure-store'
import { API } from '@orbit/shared/api'
import { createMockHabitScheduleItem, createMockProfile } from '@orbit/shared/__tests__/factories'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import { RootStackScreens } from '@/components/navigation/root-stack-screens'
import { openAccountEventStream } from '@/lib/account-event-stream'
import { getAccountId } from '@/lib/account-scope'
import { apiClient } from '@/lib/api-client'
import { openChatStream } from '@/lib/chat-stream'
import { flushQueuedMutations } from '@/lib/offline-mutations'
import * as offlineQueue from '@/lib/offline-queue'
import { __setOrbitWidgetModuleForTests, syncWidgetData } from '@/lib/orbit-widget'
import { persistQueryCache, QUERY_CACHE_VERSION, queryClient, restoreQueryCache } from '@/lib/query-client'
import { isStepUpVerified, markStepUpVerified } from '@/lib/step-up-storage'
import { useAuthStore } from '@/stores/auth-store'

const TestRenderer = require('react-test-renderer')

installAuthSessionHarness()

const TODAY = habitKeys.list({ dateFrom: '2026-09-12', dateTo: '2026-09-12', includeOverdue: true, completeDay: true })
const savedList = (account: string) => [createMockHabitScheduleItem({ id: `habit-of-${account}` })]
const pathOf = (input: unknown) => String(input).replace(/^https?:\/\/[^/]+/, '')

function jwt(secondsLeft: number, account = 'user-1', serial = 'a'): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
  return `${encode({ alg: 'none' })}.${encode({
    exp: Math.floor(Date.now() / 1000) + secondsLeft,
    'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier': account,
    'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress': `${account}@example.com`,
  })}.${serial}`
}

function saveCache(account: string): void {
  const dataUpdatedAt = Date.now() - 3_600_000
  queryCacheEntries.set(`@orbit/query-cache:${account}`, JSON.stringify({ version: QUERY_CACHE_VERSION, entries: [
    { queryKey: profileKeys.detail(), state: { data: createMockProfile({ email: `${account}@example.com` }), dataUpdatedAt } },
    { queryKey: TODAY, state: { data: savedList(account), dataUpdatedAt } },
  ] }))
}

function seedStart({ secondsLeft = -60, cache = true, refreshToken = true } = {}): string {
  const token = jwt(secondsLeft)
  secureStoreEntries.set('auth_token', token)
  if (refreshToken) secureStoreEntries.set('refresh_token', 'refresh-1')
  if (cache) saveCache('user-1')
  return token
}

type SentRequest = { path: string; bearer: string | null }

/** Refuses each expired bearer with a 401, as the API does, and answers the refresh only on demand. */
function serveApi() {
  const sent: SentRequest[] = []
  const pending: ((answer: Response | Error) => void)[] = []
  const fresh = jwt(900, 'user-1', 'fresh')
  let refreshes = 0
  let onRefresh: (() => Response | Error) | null = null
  const answer = (input: unknown, init: RequestInit = {}) => {
    const path = pathOf(input)
    const bearer = new Headers(init.headers).get('Authorization')?.replace('Bearer ', '') ?? null
    if (path === API.auth.refresh) {
      refreshes += 1
      return new Promise<Response>((resolve, reject) => {
        const settle = (result: Response | Error) => { if (result instanceof Error) reject(result); else resolve(result) }
        init.signal?.addEventListener('abort', () => settle(new DOMException('Aborted', 'AbortError')))
        if (onRefresh) settle(onRefresh())
        else pending.push(settle)
      })
    }
    sent.push({ path, bearer })
    const expiry = bearer ? (JSON.parse(Buffer.from(bearer.split('.')[1]!, 'base64url').toString()) as { exp: number }).exp : 0
    if (expiry * 1000 <= Date.now()) return Promise.resolve(Response.json({ error: 'Unauthorized' }, { status: 401 }))
    if (path === API.profile.get) return Promise.resolve(Response.json(createMockProfile({ email: 'user-1@example.com' })))
    return Promise.resolve(new Response(null, { status: path === API.events.stream ? 200 : 204 }))
  }
  fetchMock.mockImplementation(answer)
  streamFetch.mockImplementation(answer)
  const settleAll = (result: () => Response | Error) => { for (const settle of pending.splice(0)) settle(result()) }
  return {
    sent, fresh,
    refreshes: () => refreshes,
    rotated: () => Response.json({ token: fresh, refreshToken: 'refresh-2' }),
    settleAll,
    answerNextRefreshes: (result: () => Response | Error) => { onRefresh = result },
  }
}

/** The steps of `boot` in `lib/providers.tsx` that run before the first render of the app. */
async function startApp(): Promise<void> {
  await useAuthStore.getState().initialize()
  if (useAuthStore.getState().isAuthenticated) await restoreQueryCache()
}

async function expectStarted(start: Promise<void>): Promise<void> {
  let started = false
  void start.then(() => { started = true })
  await vi.waitFor(() => expect(started).toBe(true), { timeout: 5_000 })
}

/** Runs `send` and returns when each of its requests has read the stored token, which is where it waits. */
async function sendUntilHeld<T>(count: number, send: () => T): Promise<T> {
  const reads = () => vi.mocked(SecureStore.getItemAsync).mock.calls.filter(([key]) => key === 'auth_token').length
  const before = reads()
  const result = send()
  await vi.waitFor(() => expect(reads()).toBe(before + count), { timeout: 5_000 })
  await new Promise((resolve) => { setTimeout(resolve, 0) })
  return result
}

function trackWidget() {
  const saved: string[] = []
  const tagged: (string | null | undefined)[] = []
  let token: string | null = 'token-from-the-last-run'
  __setOrbitWidgetModuleForTests({
    saveToken: (next) => { saved.push(next); token = next; return Promise.resolve() },
    clearToken: () => { token = null; return Promise.resolve() },
    syncTheme: () => Promise.resolve(),
    syncWidgetData: (_json, authorizingToken) => { tagged.push(authorizingToken); return Promise.resolve() },
  })
  return { saved, tagged, token: () => token }
}

function queueDelete(id: string): void {
  offlineQueue.enqueue({ id, timestamp: Date.now(), type: 'deleteHabit', endpoint: API.habits.delete(id), method: 'DELETE', payload: null })
}

function queueOfflineWork(id: string): void {
  useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true, user: { userId: 'user-1', email: 'user-1@example.com', name: 'user-1' } })
  queueDelete(id)
  useAuthStore.setState({ sessionPhase: 'signed-out', isAuthenticated: false, user: null })
}

async function mountRoutes(): Promise<{ unmount: () => void }> {
  let view!: { unmount: () => void }
  await TestRenderer.act(() => { view = TestRenderer.create(React.createElement(RootStackScreens)) })
  return view
}

describe('a start with an old access token', () => {
  it('shows the saved list of the stored account before the refresh answers', async () => {
    seedStart()
    saveCache('user-2')
    queueOfflineWork('queued-offline')
    markStepUpVerified('keys')
    const api = serveApi()
    const atSignIn: unknown[] = []
    const unsubscribe = useAuthStore.subscribe((state, previous) => {
      if (state.isAuthenticated && !previous.isAuthenticated) {
        atSignIn.push({ account: getAccountId(), queued: offlineQueue.getAll().map((row) => row.id), stepUp: isStepUpVerified('keys') })
      }
    })

    await expectStarted(startApp())
    unsubscribe()

    expect(queryClient.getQueryData(TODAY)).toEqual(savedList('user-1'))
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', isLoading: false, user: { userId: 'user-1' } })
    expect(atSignIn).toEqual([{ account: 'user-1', queued: ['queued-offline'], stepUp: false }])
    expect(api.refreshes()).toBe(1)
    expect(api.sent).toEqual([])
    queryClient.setQueryData(TODAY, [])
    await persistQueryCache()
    expect(queryCacheEntries.get('@orbit/query-cache:user-1')).toContain('"data":[]')
    expect(queryCacheEntries.get('@orbit/query-cache:user-2')).toContain('habit-of-user-2')
    api.settleAll(api.rotated)
    await vi.waitFor(() => expect(secureStoreEntries.get('auth_token')).toBe(api.fresh))
  })

  it('holds every request for the one refresh and sends the fresh token', async () => {
    seedStart()
    const api = serveApi()
    const widget = trackWidget()
    await expectStarted(startApp())
    const signal = new AbortController().signal
    const requests = await sendUntilHeld(16, () => [
      ...Array.from({ length: 10 }, () => apiClient('/api/habits')),
      apiClient(API.profile.get, { skipAuthRecovery: true }),
      apiClient(API.notifications.subscribe, { method: 'POST', body: '{}' }),
      openAccountEventStream(signal, null),
      openChatStream(new FormData(), signal),
      syncWidgetData(),
    ])
    expect(api.sent).toEqual([])
    expect(widget.saved).toEqual([])
    expect(posthogSdk.identify).not.toHaveBeenCalled()

    api.settleAll(api.rotated)
    await Promise.all(requests)
    await vi.waitFor(() => expect(api.sent.filter((request) => request.path === API.profile.get)).toHaveLength(2))

    expect(api.refreshes()).toBe(1)
    expect(api.sent).toHaveLength(16)
    expect(new Set(api.sent.map((request) => request.bearer))).toEqual(new Set([api.fresh]))
    expect(widget.saved).toEqual([api.fresh])
    expect(widget.tagged).toEqual([api.fresh])
    expect(posthogSdk.identify).toHaveBeenCalledExactlyOnceWith('user-1')
    expect(secureStoreEntries.get('refresh_token')).toBe('refresh-2')
    expect(useAuthStore.getState().expiresAt).toBeGreaterThan(Date.now())
  })

  it('signs out, clears the saved data and keeps the offline queue when the refresh is refused', async () => {
    seedStart()
    queueOfflineWork('queued-offline')
    const api = serveApi()
    const widget = trackWidget()
    await expectStarted(startApp())
    const view = await mountRoutes()
    try {
      expect(navigation.destinations.at(-1)).toBe('(tabs)')
      const [flush, request] = await sendUntilHeld(2, () => [
        flushQueuedMutations(),
        apiClient('/api/habits').catch((error: unknown) => error),
      ] as const)

      await TestRenderer.act(async () => {
        api.settleAll(() => new Response(null, { status: 401 }))
        await Promise.all([flush, request])
      })

      expect(await request).toMatchObject({ status: 401 })
      expect(navigation.destinations.at(-1)).toBe('login')
      expect(navigation.destinations).not.toContain('(onboarding)')
    } finally {
      await TestRenderer.act(() => view.unmount())
    }
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', isAuthenticated: false, user: null })
    expect(queryClient.getQueryData(TODAY)).toBeUndefined()
    expect(queryCacheEntries.has('@orbit/query-cache:user-1')).toBe(false)
    expect(secureStoreEntries.has('auth_token')).toBe(false)
    expect(secureStoreEntries.has('refresh_token')).toBe(false)
    expect(widget.token()).toBeNull()
    expect(posthogSdk.identify).not.toHaveBeenCalled()
    expect(api.refreshes()).toBe(1)
    expect(api.sent).toEqual([])

    await useAuthStore.getState().login(jwt(900), 'refresh-3', { userId: 'user-1', email: 'user-1@example.com', name: 'user-1' })
    expect(offlineQueue.getAll()).toMatchObject([{ id: 'queued-offline', retries: 0 }])
  })

  it('never brings the saved list back when the refresh is refused while the cache is read', async () => {
    seedStart()
    const api = serveApi()
    const saved = queryCacheEntries.get('@orbit/query-cache:user-1')!
    let finishRead!: () => void
    vi.spyOn(Storage, 'getItem').mockImplementationOnce(() => new Promise((resolve) => { finishRead = () => resolve(saved) }))
    const start = startApp()
    await vi.waitFor(() => expect(finishRead).toBeTypeOf('function'))

    api.settleAll(() => new Response(null, { status: 401 }))
    await vi.waitFor(() => expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', user: null }))
    finishRead()
    await start

    expect(queryClient.getQueryData(TODAY)).toBeUndefined()
    expect(queryCacheEntries.has('@orbit/query-cache:user-1')).toBe(false)
  })

  it('keeps the saved list and the session on a hanging connection, and a later request refreshes', async () => {
    const old = seedStart()
    queueOfflineWork('queued-offline')
    const api = serveApi()
    vi.useFakeTimers()
    let started = false
    void startApp().then(() => { started = true })
    await vi.advanceTimersByTimeAsync(0)
    expect(started).toBe(true)
    expect(queryClient.getQueryData(TODAY)).toEqual(savedList('user-1'))

    const waiting = apiClient('/api/habits').catch((error: unknown) => error)
    const flush = flushQueuedMutations()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await waiting).toMatchObject({ name: 'AuthRefreshNetworkError' })
    await flush
    expect(offlineQueue.getAll()).toMatchObject([{ id: 'queued-offline', retries: 0 }])
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', user: { userId: 'user-1' } })
    expect(queryClient.getQueryData(TODAY)).toEqual(savedList('user-1'))
    expect(secureStoreEntries.get('auth_token')).toBe(old)
    expect(api.refreshes()).toBe(1)
    expect(api.sent).toEqual([])

    api.answerNextRefreshes(api.rotated)
    await vi.advanceTimersByTimeAsync(50_000)
    await Promise.all([apiClient('/api/habits'), vi.advanceTimersByTimeAsync(0)])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(api.refreshes()).toBe(2)
    expect(api.sent.at(-1)?.bearer).toBe(api.fresh)
    expect(offlineQueue.count()).toBe(0)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it.each([
    ['the network fails', () => new TypeError('Network request failed')],
    ['the server fails', () => new Response(null, { status: 503 })],
  ])('keeps the session when %s, and the next request tries again', async (_name, failure) => {
    seedStart()
    const api = serveApi()
    await expectStarted(startApp())
    api.settleAll(failure)
    api.answerNextRefreshes(api.rotated)
    await vi.waitFor(() => expect(secureStoreEntries.get('auth_token')).toBe(api.fresh))

    await apiClient('/api/habits')

    expect(api.refreshes()).toBe(2)
    expect(api.sent.at(-1)).toEqual({ path: '/api/habits', bearer: api.fresh })
    expect(queryClient.getQueryData(TODAY)).toEqual(savedList('user-1'))
    expect(posthogSdk.identify).toHaveBeenCalledExactlyOnceWith('user-1')
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it('ends the session when the device cannot save the rotated token', async () => {
    seedStart()
    const api = serveApi()
    await expectStarted(startApp())
    vi.mocked(SecureStore.setItemAsync).mockRejectedValue(new Error('secure store unavailable'))

    api.settleAll(api.rotated)

    await vi.waitFor(() => expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', user: null }))
    expect(queryClient.getQueryData(TODAY)).toBeUndefined()
    expect(posthogSdk.identify).not.toHaveBeenCalled()
  })

  it('lets a sign out during the refresh win', async () => {
    seedStart()
    const api = serveApi()
    const widget = trackWidget()
    await expectStarted(startApp())

    await expect(useAuthStore.getState().logout()).resolves.toBe(true)
    api.settleAll(api.rotated)
    await new Promise((resolve) => { setTimeout(resolve, 20) })

    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', isAuthenticated: false, user: null })
    expect(secureStoreEntries.has('auth_token')).toBe(false)
    expect(secureStoreEntries.has('refresh_token')).toBe(false)
    expect(queryClient.getQueryData(TODAY)).toBeUndefined()
    expect(queryCacheEntries.has('@orbit/query-cache:user-1')).toBe(false)
    expect(widget.token()).toBeNull()
    expect(posthogSdk.identify).not.toHaveBeenCalled()
  })

  it('lets an account change during the refresh win', async () => {
    seedStart()
    const api = serveApi()
    const widget = trackWidget()
    await expectStarted(startApp())
    const [oldRequest] = await sendUntilHeld(1, () => [
      apiClient('/api/habits', { method: 'POST', body: '{}' }).catch((error: unknown) => error),
    ] as const)
    const nextToken = jwt(900, 'user-2')

    await useAuthStore.getState().login(nextToken, 'refresh-of-2', { userId: 'user-2', email: 'user-2@example.com', name: 'user-2' })
    api.settleAll(api.rotated)

    expect(await oldRequest).toMatchObject({ status: 401 })
    expect(api.sent.filter((request) => request.path === '/api/habits')).toEqual([])
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', user: { userId: 'user-2' } })
    expect(secureStoreEntries.get('auth_token')).toBe(nextToken)
    expect(secureStoreEntries.get('refresh_token')).toBe('refresh-of-2')
    expect(widget.token()).toBe(nextToken)
    expect(queryClient.getQueryData(TODAY)).toBeUndefined()
    expect(getAccountId()).toBe('user-2')
    expect(posthogSdk.identify).toHaveBeenCalledExactlyOnceWith('user-2')
  })

  it('waits for the refresh as before when the account has no saved list', async () => {
    seedStart({ cache: false })
    saveCache('user-2')
    const api = serveApi()
    const start = startApp()
    await vi.waitFor(() => expect(api.refreshes()).toBe(1))
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'establishing', isAuthenticated: false, isLoading: true })

    api.settleAll(api.rotated)
    await start

    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', user: { userId: 'user-1' } })
    expect(queryClient.getQueryData(TODAY)).toBeUndefined()
    await vi.waitFor(() => expect(api.sent).toEqual([{ path: API.profile.get, bearer: api.fresh }]))
    expect(api.refreshes()).toBe(1)
  })

  it('stays signed in after one failed refresh when the account has no saved list', async () => {
    const old = seedStart({ cache: false })
    const api = serveApi()
    api.answerNextRefreshes(() => new TypeError('Network request failed'))
    let refreshesAtSignIn = 0
    const unsubscribe = useAuthStore.subscribe((state, previous) => {
      if (state.isAuthenticated && !previous.isAuthenticated) refreshesAtSignIn = api.refreshes()
    })

    await startApp()
    unsubscribe()

    expect(refreshesAtSignIn).toBe(1)
    expect(posthogSdk.identify).toHaveBeenCalledExactlyOnceWith('user-1')
    await vi.waitFor(() => expect(useAuthStore.getState().profileHydrating).toBe(false))
    expect(api.sent).toEqual([{ path: API.profile.get, bearer: old }])
    expect(api.refreshes()).toBe(2)
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', user: { userId: 'user-1' } })
  })

  it('waits for the refresh as before, and stays signed in, when the device cannot list the saved data', async () => {
    seedStart()
    const api = serveApi()
    vi.spyOn(Storage, 'getAllKeys').mockRejectedValueOnce(new Error('database is locked'))
    const start = startApp()
    await vi.waitFor(() => expect(api.refreshes()).toBe(1))
    expect(useAuthStore.getState().sessionPhase).toBe('establishing')

    api.settleAll(api.rotated)
    await start

    expect(queryClient.getQueryData(TODAY)).toEqual(savedList('user-1'))
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
  })

  it.each([
    ['has no refresh token', () => { seedStart({ refreshToken: false }) }],
    ['names no account', () => { seedStart(); secureStoreEntries.set('auth_token', 'header.@@not-base64@@.sig') }],
  ])('never shows saved data when the stored session %s and the API refuses it', async (_name, seed) => {
    seed()
    const api = serveApi()
    api.answerNextRefreshes(() => new Response(null, { status: 401 }))
    const signedIn = vi.fn()
    const unsubscribe = useAuthStore.subscribe((state) => { if (state.isAuthenticated) signedIn() })

    await startApp()
    unsubscribe()

    expect(signedIn).not.toHaveBeenCalled()
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', isLoading: false, user: null })
    expect(secureStoreEntries.has('auth_token')).toBe(false)
  })
})

describe('a start that needs no refresh', () => {
  it('sends the good token at once and refreshes nothing', async () => {
    const token = seedStart({ secondsLeft: 600 })
    const api = serveApi()
    const widget = trackWidget()

    await startApp()

    expect(queryClient.getQueryData(TODAY)).toEqual(savedList('user-1'))
    expect(posthogSdk.identify).toHaveBeenCalledExactlyOnceWith('user-1')
    expect(widget.saved).toEqual([token])
    await vi.waitFor(() => expect(api.sent).toEqual([{ path: API.profile.get, bearer: token }]))
    expect(api.refreshes()).toBe(0)
  })

  it('stays signed out and sends nothing without a token', async () => {
    saveCache('user-1')
    const api = serveApi()

    await startApp()

    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', isLoading: false, user: null })
    expect(queryClient.getQueryData(TODAY)).toBeUndefined()
    expect(api.refreshes()).toBe(0)
    expect(api.sent).toEqual([])
  })
})
