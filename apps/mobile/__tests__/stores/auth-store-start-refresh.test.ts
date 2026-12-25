import { fetchMock, holdSecureStoreWrite, installAuthSessionHarness, navigation, posthogSdk, queryCacheEntries, secureStoreEntries, streamFetch } from '@/__tests__/support/auth-session-harness'
import React from 'react'
import Storage from 'expo-sqlite/kv-store'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as SecureStore from 'expo-secure-store'
import { API } from '@orbit/shared/api'
import { createMockHabitScheduleItem, createMockProfile } from '@orbit/shared/__tests__/factories'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import { RootStackScreens } from '@/components/navigation/root-stack-screens'
import { openAccountEventStream } from '@/lib/account-event-stream'
import { getAccountId } from '@/lib/account-scope'
import { apiClient } from '@/lib/api-client'
import { getAccountIdFromToken } from '@/lib/jwt-session'
import { openChatStream } from '@/lib/chat-stream'
import { saveHeldChanges } from '@/lib/held-changes'
import { flushQueuedMutations, getReplayState } from '@/lib/offline-mutations'
import * as offlineQueue from '@/lib/offline-queue'
import { __setOrbitWidgetModuleForTests, syncWidgetData } from '@/lib/orbit-widget'
import { persistQueryCache, QUERY_CACHE_VERSION, queryClient, restoreQueryCache } from '@/lib/query-client'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { isStepUpVerified, markStepUpVerified } from '@/lib/step-up-storage'
import { useAuthStore } from '@/stores/auth-store'

const TestRenderer = require('react-test-renderer')

installAuthSessionHarness()
let endOpenRefreshes = () => {}
afterEach(async () => {
  endOpenRefreshes()
  await finishBackgroundHydration()
})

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

type Write = { path: string; account: string; body: unknown }

function serveApi({ phoneClockAheadMs = 0 } = {}) {
  const sent: SentRequest[] = []
  const writes: Write[] = []
  const gates = new Map<string, Promise<void>>()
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
    if (expiry * 1000 <= Date.now() - phoneClockAheadMs) return Promise.resolve(Response.json({ error: 'Unauthorized' }, { status: 401 }))
    if (path === API.profile.get) return Promise.resolve(Response.json(createMockProfile({ email: 'user-1@example.com' })))
    const gate = gates.get(path) ?? Promise.resolve()
    gates.delete(path)
    return gate.then(() => {
      if (path.startsWith('/api/habits') && (init.method ?? 'GET') !== 'GET') {
        writes.push({ path, account: getAccountIdFromToken(bearer!)!, body: typeof init.body === 'string' ? JSON.parse(init.body) as unknown : null })
      }
      return new Response(null, { status: path === API.events.stream ? 200 : 204 })
    })
  }
  fetchMock.mockImplementation(answer)
  streamFetch.mockImplementation(answer)
  const settleAll = (result: () => Response | Error) => { for (const settle of pending.splice(0)) settle(result()) }
  endOpenRefreshes = () => {
    onRefresh = unavailable
    settleAll(unavailable)
  }
  const holdNextAnswer = (path: string) => {
    let release!: () => void
    let fail!: () => void
    gates.set(path, new Promise((resolve, reject) => {
      release = resolve
      fail = () => reject(new TypeError('Network request failed'))
    }))
    return { release, fail }
  }
  return {
    sent, writes, fresh, holdNextAnswer,
    refreshes: () => refreshes,
    rotated: () => Response.json({ token: fresh, refreshToken: 'refresh-2' }),
    settleAll,
    answerNextRefreshes: (result: () => Response | Error) => { onRefresh = result },
  }
}

async function startApp(): Promise<void> {
  await useAuthStore.getState().initialize()
  if (useAuthStore.getState().isAuthenticated) await restoreQueryCache()
}

async function finishBackgroundHydration(): Promise<void> {
  await vi.waitFor(() => expect(useAuthStore.getState().profileHydrating).toBe(false), { timeout: 5_000 })
}

async function expectStarted(start: Promise<void>): Promise<void> {
  let started = false
  void start.then(() => { started = true })
  await vi.waitFor(() => expect(started).toBe(true), { timeout: 5_000 })
}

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

const userOf = (userId: string) => ({ userId, email: `${userId}@example.com`, name: userId })

function queueInTheLastRun(...rows: Parameters<typeof offlineQueue.enqueue>[0][]): void {
  useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true, user: userOf('user-1') })
  for (const row of rows) offlineQueue.enqueue(row)
  useAuthStore.setState({ sessionPhase: 'signed-out', isAuthenticated: false, user: null })
}

function queueOfflineWork(id: string): void {
  queueInTheLastRun({ id, timestamp: Date.now(), type: 'deleteHabit', endpoint: API.habits.delete(id), method: 'DELETE', payload: null })
}

const checklistPath = (habitId: string) => API.habits.checklist(habitId)
const checklistOf = (...done: string[]) => ({ checklistItems: ['water', 'bread'].map((text) => ({ text, isChecked: done.includes(text) })) })
const checklistChange = (habitId: string, ...done: string[]) => ({
  type: 'updateChecklist' as const, scope: 'habits' as const, endpoint: checklistPath(habitId), method: 'PUT' as const,
  payload: checklistOf(...done), entityType: 'habit' as const, targetEntityId: habitId,
})
const logChange = () => ({
  type: 'logHabit' as const, scope: 'habits' as const, endpoint: API.habits.log('habit-1'), method: 'POST' as const,
  payload: { date: '2026-09-12' }, entityType: 'habit' as const, targetEntityId: 'habit-1',
  dedupeKey: 'habit-toggle:habit-1:2026-09-12', intent: 'log' as const,
})
const createChange = () => ({
  type: 'createHabit' as const, scope: 'habits' as const, endpoint: API.habits.create, method: 'POST' as const,
  payload: { title: 'Walk' }, entityType: 'habit' as const, clientEntityId: 'offline-habit-1',
})
const refused = () => new Response(null, { status: 401 })
const unavailable = () => new Response(null, { status: 503 })

function trackQueueCounts(): { seen: number[]; stop: () => void } {
  const seen: number[] = []
  return { seen, stop: offlineQueue.subscribeQueueCount((count) => { seen.push(count) }) }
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
    await vi.advanceTimersByTimeAsync(9_999)
    expect(api.sent).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(new Set(api.sent.map((request) => request.bearer))).toEqual(new Set([old]))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await waiting).toMatchObject({ name: 'AuthRefreshNetworkError' })
    await flush
    expect(offlineQueue.getAll()).toMatchObject([{ id: 'queued-offline', retries: 0 }])
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', user: { userId: 'user-1' } })
    expect(queryClient.getQueryData(TODAY)).toEqual(savedList('user-1'))
    expect(secureStoreEntries.get('auth_token')).toBe(old)
    expect(api.refreshes()).toBe(1)
    expect(api.writes).toEqual([])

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

describe('a change during the refresh of the start', () => {
  it.each([
    ['sends it one time after the same account signs in', 'user-1', [{ path: API.habits.log('habit-1'), account: 'user-1', body: { date: '2026-09-12' } }]],
    ['never gives it to another account', 'user-2', []],
  ])('keeps the change when the refresh is refused, and %s', async (_name, nextAccount, writes) => {
    seedStart()
    const api = serveApi()
    await expectStarted(startApp())
    const [change] = await sendUntilHeld(1, () => [performQueuedApiMutation(logChange())] as const)

    api.settleAll(refused)

    expect(await change).toMatchObject({ queued: true })
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', user: null })
    expect(api.sent).toEqual([])
    await useAuthStore.getState().login(jwt(900, nextAccount), 'refresh-3', userOf(nextAccount))
    await flushQueuedMutations()
    expect(api.writes).toEqual(writes)
    expect(offlineQueue.count()).toBe(0)
  })

  it('gives a change that can never replay the 401 of the refused refresh', async () => {
    seedStart()
    const api = serveApi()
    await expectStarted(startApp())
    const [change] = await sendUntilHeld(1, () => [performQueuedApiMutation({
      type: 'bulkMoveHabitParent', scope: 'habits', endpoint: '/api/habits/bulk/parent', method: 'PUT', payload: { habitIds: ['habit-1'], parentId: 'habit-2' },
    }).catch((error: unknown) => error)] as const)

    api.settleAll(refused)

    expect(await change).toMatchObject({ status: 401 })
    await useAuthStore.getState().login(jwt(900), 'refresh-3', userOf('user-1'))
    expect(offlineQueue.count()).toBe(0)
  })

  it('sends the change after the older change of the same habit, and no notice counts it as waiting', async () => {
    seedStart()
    queueInTheLastRun(
      { id: 'offline-1', timestamp: 1, ...checklistChange('gym', 'water') },
      { id: 'offline-2', timestamp: 2, ...checklistChange('shop', 'water') },
    )
    const api = serveApi()
    await expectStarted(startApp())
    const counts = trackQueueCounts()
    const [flush, change] = await sendUntilHeld(2, () => [
      flushQueuedMutations(), performQueuedApiMutation(checklistChange('shop', 'water', 'bread')),
    ] as const)

    api.settleAll(api.rotated)

    await flush
    expect(await change).toBeUndefined()
    counts.stop()
    expect(api.writes.map(({ path, body }) => ({ path, body }))).toEqual([
      { path: checklistPath('gym'), body: checklistOf('water') },
      { path: checklistPath('shop'), body: checklistOf('water') },
      { path: checklistPath('shop'), body: checklistOf('water', 'bread') },
    ])
    expect(Math.max(...counts.seen)).toBe(2)
    expect(offlineQueue.count()).toBe(0)
  })

  it('keeps the order of two changes of one habit when the API is slow with the first', async () => {
    seedStart()
    const api = serveApi()
    await expectStarted(startApp())
    const counts = trackQueueCounts()
    const first = api.holdNextAnswer(checklistPath('shop'))
    const [changes] = await sendUntilHeld(2, () => [Promise.all([
      performQueuedApiMutation(checklistChange('shop', 'water')), performQueuedApiMutation(checklistChange('shop', 'water', 'bread')),
    ])] as const)

    api.settleAll(api.rotated)
    await vi.waitFor(() => expect(api.sent.some((request) => request.path === checklistPath('shop'))).toBe(true))
    await new Promise((resolve) => { setTimeout(resolve, 20) })
    first.release()
    await changes
    counts.stop()

    expect(api.writes.map((write) => write.body)).toEqual([checklistOf('water'), checklistOf('water', 'bread')])
    expect(new Set(counts.seen)).toEqual(new Set([0]))
  })

  it('goes on without a queued result when one refresh fails and the next works', async () => {
    seedStart()
    const api = serveApi()
    await expectStarted(startApp())
    const counts = trackQueueCounts()
    const [change] = await sendUntilHeld(1, () => [performQueuedApiMutation(logChange())] as const)

    api.settleAll(unavailable)
    api.answerNextRefreshes(api.rotated)

    expect(await change).toBeUndefined()
    counts.stop()
    expect(api.writes).toHaveLength(1)
    expect(new Set(counts.seen)).toEqual(new Set([0]))
  })

  it('sends the change one time when the app goes to the background and the queue takes it', async () => {
    seedStart()
    const api = serveApi()
    await expectStarted(startApp())
    const [change] = await sendUntilHeld(1, () => [performQueuedApiMutation(logChange())] as const)

    await saveHeldChanges()
    expect(offlineQueue.getAll()).toMatchObject([{ type: 'logHabit', status: 'pending', retries: 0 }])
    const flush = flushQueuedMutations()
    api.settleAll(api.rotated)

    expect(await change).toMatchObject({ queued: true })
    await flush
    expect(api.writes).toHaveLength(1)
    expect(offlineQueue.count()).toBe(0)
  })

  it('queues the change after 10 s of a slow refresh, and the good refresh ends the backoff of the replay', async () => {
    seedStart()
    const api = serveApi()
    vi.useFakeTimers()
    void startApp()
    await vi.advanceTimersByTimeAsync(0)
    const change = performQueuedApiMutation(logChange())
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await change).toMatchObject({ queued: true })
    expect(offlineQueue.count()).toBe(1)
    void flushQueuedMutations()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(getReplayState()).toBe('waiting-on-backoff')

    api.settleAll(api.rotated)
    await vi.advanceTimersByTimeAsync(0)

    expect(api.writes).toHaveLength(1)
    expect(offlineQueue.count()).toBe(0)
    expect(getReplayState()).toBe('idle')
  })

  it('never gives the change to the next account after a sign out during a hanging refresh', async () => {
    seedStart()
    const api = serveApi()
    vi.useFakeTimers()
    void startApp()
    await vi.advanceTimersByTimeAsync(0)
    const change = performQueuedApiMutation(createChange()).catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(100)
    await Promise.all([useAuthStore.getState().logout(), vi.advanceTimersByTimeAsync(1_000)])
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await change).toMatchObject({ message: 'Mutation owner changed' })

    await Promise.all([useAuthStore.getState().login(jwt(900, 'user-2'), 'refresh-of-2', userOf('user-2')), vi.advanceTimersByTimeAsync(0)])
    await Promise.all([flushQueuedMutations(), vi.advanceTimersByTimeAsync(0)])
    expect(offlineQueue.count()).toBe(0)
    expect(api.writes).toEqual([])
  })

  it('sends the stored token after a network failure of the refresh, because the phone clock can be wrong', async () => {
    const stored = seedStart()
    const api = serveApi({ phoneClockAheadMs: 3_600_000 })
    await expectStarted(startApp())
    const [request] = await sendUntilHeld(1, () => [apiClient('/api/habits')] as const)
    expect(api.sent).toEqual([])

    api.settleAll(unavailable)

    await expect(request).resolves.toBeUndefined()
    expect(api.sent).toContainEqual({ path: '/api/habits', bearer: stored })
    expect(api.refreshes()).toBe(1)
  })

  it('waits one time for a hanging refresh, and a later request goes out at once', async () => {
    const stored = seedStart()
    const api = serveApi({ phoneClockAheadMs: 3_600_000 })
    vi.useFakeTimers()
    void startApp()
    await vi.advanceTimersByTimeAsync(10_000)

    const [answer] = await Promise.all([apiClient('/api/habits').then(() => 'answered'), vi.advanceTimersByTimeAsync(0)])

    expect(answer).toBe('answered')
    expect(api.sent).toContainEqual({ path: '/api/habits', bearer: stored })
    expect(api.refreshes()).toBe(1)
  })

  it('sends nothing for a request whose session ends while it waits', async () => {
    seedStart()
    const api = serveApi()
    vi.useFakeTimers()
    void startApp()
    await vi.advanceTimersByTimeAsync(0)
    const request = apiClient('/api/habits').catch((error: unknown) => error)
    await Promise.all([useAuthStore.getState().logout(), vi.advanceTimersByTimeAsync(1_000)])
    await vi.advanceTimersByTimeAsync(10_000)

    expect(await request).toBeInstanceOf(Error)
    expect(api.sent.filter((sent) => sent.path === '/api/habits')).toEqual([])
  })

  it('saves the new refresh token before the new access token', async () => {
    const old = seedStart()
    const api = serveApi()
    await expectStarted(startApp())
    const write = holdSecureStoreWrite('auth_token')

    api.settleAll(api.rotated)
    await write.entered

    expect(secureStoreEntries.get('auth_token')).toBe(old)
    expect(secureStoreEntries.get('refresh_token')).toBe('refresh-2')
    write.release()
    await vi.waitFor(() => expect(secureStoreEntries.get('auth_token')).toBe(api.fresh))
  })
})

describe('a change with a good token', () => {
  it('goes behind the older change of the same habit while the replay still runs', async () => {
    seedStart({ secondsLeft: 900 })
    queueInTheLastRun(
      { id: 'offline-1', timestamp: 1, ...checklistChange('gym', 'water') },
      { id: 'offline-2', timestamp: 2, ...checklistChange('shop', 'water') },
    )
    const api = serveApi()
    await startApp()
    const gym = api.holdNextAnswer(checklistPath('gym'))
    const flush = flushQueuedMutations()
    await vi.waitFor(() => expect(api.sent.some((request) => request.path === checklistPath('gym'))).toBe(true))
    const change = performQueuedApiMutation(checklistChange('shop', 'water', 'bread'))
    await new Promise((resolve) => { setTimeout(resolve, 20) })
    gym.release()
    await Promise.all([flush, change])

    expect(api.writes.filter((write) => write.path === checklistPath('shop')).map((write) => write.body))
      .toEqual([checklistOf('water'), checklistOf('water', 'bread')])
    expect(offlineQueue.count()).toBe(0)
  })

  it('never goes to the next account when its request fails after a sign out', async () => {
    seedStart({ secondsLeft: 900 })
    const api = serveApi()
    await startApp()
    const create = api.holdNextAnswer(API.habits.create)
    const change = performQueuedApiMutation(createChange()).catch((error: unknown) => error)
    await vi.waitFor(() => expect(api.sent.some((request) => request.path === API.habits.create)).toBe(true))
    await useAuthStore.getState().logout()

    create.fail()

    expect(await change).toMatchObject({ message: 'Mutation owner changed' })
    await useAuthStore.getState().login(jwt(900, 'user-2'), 'refresh-of-2', userOf('user-2'))
    await flushQueuedMutations()
    expect(offlineQueue.count()).toBe(0)
    expect(api.writes).toEqual([])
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
