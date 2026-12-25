import { fetchMock, holdAsyncStorageRemove, holdSecureStoreWrite, installAuthSessionHarness, queryCacheEntries, secureStoreEntries, widgetState } from '@/__tests__/support/auth-session-harness'
import Storage from 'expo-sqlite/kv-store'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockHabitScheduleItem, createMockProfile } from '@orbit/shared/__tests__/factories'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import { apiClient } from '@/lib/api-client'
import { QUERY_CACHE_VERSION, queryClient, restoreQueryCache } from '@/lib/query-client'
import { SAVED_START_REFRESH_WAIT_MS, useAuthStore } from '@/stores/auth-store'

installAuthSessionHarness()

const FULL_WAIT_MS = 10_000
const TRANSPORT_CEILING_MS = 60_000
const CACHE_KEY = '@orbit/query-cache:user-1'
const TODAY = habitKeys.list({ dateFrom: '2026-09-12', dateTo: '2026-09-12', includeOverdue: true, completeDay: true })
const savedList = [createMockHabitScheduleItem({ id: 'saved-habit' })]

function jwt(secondsLeft: number, serial: string): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
  return `${encode({ alg: 'none' })}.${encode({ exp: Math.floor(Date.now() / 1000) + secondsLeft, sub: 'user-1', email: 'user-1@example.com' })}.${serial}`
}

function serveApi() {
  const fresh = jwt(900, 'fresh')
  const bearers: (string | null)[] = []
  const refreshTokens: unknown[] = []
  let answerRefresh!: (response: Response) => void
  fetchMock.mockImplementation((input: unknown, init: RequestInit = {}) => {
    if (String(input).endsWith(API.auth.refresh)) {
      refreshTokens.push((JSON.parse(init.body as string) as { refreshToken: string }).refreshToken)
      return new Promise<Response>((resolve, reject) => {
        answerRefresh = resolve
        init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      })
    }
    const bearer = new Headers(init.headers).get('Authorization')?.replace('Bearer ', '') ?? null
    bearers.push(bearer)
    if (bearer !== fresh) return Promise.resolve(Response.json({ error: 'Unauthorized' }, { status: 401 }))
    return Promise.resolve(Response.json(createMockProfile({ email: 'user-1@example.com' })))
  })
  return {
    fresh, bearers, refreshTokens,
    accept: () => answerRefresh(Response.json({ token: fresh, refreshToken: 'refresh-2' })),
    refuse: () => answerRefresh(new Response(null, { status: 401 })),
  }
}

function start(): { done: () => boolean } {
  let done = false
  void (async () => {
    await useAuthStore.getState().initialize()
    if (useAuthStore.getState().isAuthenticated) await restoreQueryCache()
    done = true
  })()
  return { done: () => done }
}

const saveContent = () => queryCacheEntries.set(CACHE_KEY, JSON.stringify({ version: QUERY_CACHE_VERSION, entries: [
  { queryKey: profileKeys.detail(), state: { data: createMockProfile({ email: 'user-1@example.com' }), dataUpdatedAt: Date.now() } },
  { queryKey: TODAY, state: { data: savedList, dataUpdatedAt: Date.now() } },
] }))

describe('a start with an old access token on a connection that hangs', () => {
  let old: string

  beforeEach(() => {
    vi.useFakeTimers()
    old = jwt(-60, 'old')
    secureStoreEntries.set('auth_token', old)
    secureStoreEntries.set('refresh_token', 'refresh-1')
  })

  afterEach(async () => {
    await vi.advanceTimersByTimeAsync(TRANSPORT_CEILING_MS)
  })

  it('shows the saved list after the short wait, and the late answer still renews the session one time', async () => {
    saveContent()
    const api = serveApi()
    const app = start()
    await vi.advanceTimersByTimeAsync(SAVED_START_REFRESH_WAIT_MS - 1)
    expect(app.done()).toBe(false)

    await vi.advanceTimersByTimeAsync(1)

    expect(app.done()).toBe(true)
    expect(queryClient.getQueryData(TODAY)).toEqual(savedList)
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-in', isLoading: false, user: { userId: 'user-1' } })
    const change = apiClient(API.habits.log('saved-habit'), { method: 'POST' })
    await vi.advanceTimersByTimeAsync(3_000)
    api.accept()
    await vi.advanceTimersByTimeAsync(0)
    await change

    expect(api.refreshTokens).toEqual(['refresh-1'])
    expect(api.bearers.at(-1)).toBe(api.fresh)
    expect(secureStoreEntries.get('auth_token')).toBe(api.fresh)
    expect(secureStoreEntries.get('refresh_token')).toBe('refresh-2')
    expect(useAuthStore.getState().expiresAt).toBeGreaterThan(Date.now())
  })

  it('waits for the answer when it comes inside the short wait', async () => {
    saveContent()
    const api = serveApi()
    const app = start()
    await vi.advanceTimersByTimeAsync(500)
    expect(app.done()).toBe(false)

    api.accept()
    await vi.advanceTimersByTimeAsync(0)

    expect(app.done()).toBe(true)
    expect(api.bearers).toEqual([api.fresh])
  })

  it.each([
    ['the account has no saved content', () => undefined],
    ['the device cannot list its saved content', () => { saveContent(); vi.spyOn(Storage, 'getAllKeys').mockRejectedValueOnce(new Error('locked')) }],
    ['only another account has saved content', () => { queryCacheEntries.set('@orbit/query-cache:user-2', '{}') }],
  ])('keeps the full wait when %s', async (_name, arrange) => {
    arrange()
    serveApi()
    const app = start()

    await vi.advanceTimersByTimeAsync(FULL_WAIT_MS - 1)
    expect(app.done()).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(app.done()).toBe(true)
  })

  it('keeps the full wait when the app comes back to the front', async () => {
    saveContent()
    serveApi()
    useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true, user: { userId: 'user-1', email: 'user-1@example.com', name: 'user-1' } })
    let done = false
    void useAuthStore.getState().checkAuth().then(() => { done = true })

    await vi.advanceTimersByTimeAsync(FULL_WAIT_MS - 1)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toBe(true)
  })

  it('keeps the new token when the answer is saved at the end of the short wait', async () => {
    saveContent()
    const api = serveApi()
    const write = holdSecureStoreWrite('refresh_token')
    const app = start()
    await vi.advanceTimersByTimeAsync(SAVED_START_REFRESH_WAIT_MS - 1)
    api.accept()
    await write.entered
    await vi.advanceTimersByTimeAsync(1)
    write.release()
    await vi.advanceTimersByTimeAsync(0)

    expect(app.done()).toBe(true)
    expect(widgetState.token).toBe(api.fresh)
    expect(useAuthStore.getState().expiresAt).toBeGreaterThan(Date.now())
  })

  it.each([
    ['the list is read', () => {
      const saved = queryCacheEntries.get(CACHE_KEY)!
      let release!: () => void
      const entered = new Promise<void>((enter) => {
        vi.spyOn(Storage, 'getItem').mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(saved); enter() }))
      })
      return { entered, release: () => release() }
    }],
    ['the old copy of the list is deleted', () => holdAsyncStorageRemove(CACHE_KEY)],
  ])('signs out and never brings the saved list back when the refusal comes while %s', async (_name, hold) => {
    saveContent()
    const api = serveApi()
    const step = hold()
    const app = start()
    await vi.advanceTimersByTimeAsync(SAVED_START_REFRESH_WAIT_MS)
    await step.entered

    api.refuse()
    await vi.advanceTimersByTimeAsync(0)
    step.release()
    await vi.advanceTimersByTimeAsync(0)

    expect(app.done()).toBe(true)
    expect(useAuthStore.getState()).toMatchObject({ sessionPhase: 'signed-out', user: null })
    expect(queryClient.getQueryData(TODAY)).toBeUndefined()
    expect(queryCacheEntries.has(CACHE_KEY)).toBe(false)
    expect(secureStoreEntries.has('refresh_token')).toBe(false)
  })
})
