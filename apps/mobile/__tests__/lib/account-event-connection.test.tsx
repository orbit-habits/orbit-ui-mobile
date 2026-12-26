import { API_BASE } from '@/lib/api-base'
import React from 'react'
import { captureError } from '@/lib/sentry'
import { afterEach, expect, it, vi } from 'vitest'
import TestRenderer, { act } from 'react-test-renderer'
import { focusManager, QueryObserver } from '@tanstack/react-query'
import { calendarKeys, checklistTemplateKeys, gamificationKeys, goalKeys, habitKeys, notificationKeys, profileKeys, tagKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { AccountEventConnection } from '@/lib/account-event-connection'
import { getAccountEventOrigin, setAccountEventOrigin } from '@/lib/account-event-origin'
import { QUERY_CACHE_VERSION, queryClient, restoreQueryCache, setQueryCacheScope } from '@/lib/query-client'

const readyFrame = 'event: ready\ndata: {"connectionId":"mobile"}\n\n'

const appStartedAt = vi.hoisted(() => {
  Object.assign(performance, { rnStartupTiming: { startTime: 0 } })
  return performance.timeOrigin
})

const mocks = vi.hoisted(() => ({
  invalidateQueries: vi.fn(),
  expoFetch: vi.fn(),
  getToken: vi.fn(() => Promise.resolve('token')),
  refreshSession: vi.fn(),
  appStateListeners: new Set<(state: string) => void>(),
  onAppState: (state: string) => { for (const listener of mocks.appStateListeners) listener(state) },
  getItem: vi.fn(),
  queryClient: null as null | typeof queryClient,
}))

vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...await importOriginal<typeof import('@tanstack/react-query')>(),
  useQueryClient: () => mocks.queryClient ?? {
    invalidateQueries: mocks.invalidateQueries,
    isMutating: () => 0,
    getQueryCache: () => ({ findAll: () => [] }),
  },
}))
vi.mock('expo-sqlite/kv-store', () => ({
  default: { getItem: mocks.getItem, setItem: vi.fn(), removeItem: vi.fn() },
}))
vi.mock('@react-native-community/netinfo', () => ({ default: { addEventListener: vi.fn(() => () => {}) } }))
vi.mock('react-native', () => ({ AppState: {
  currentState: 'active',
  addEventListener: (_type: string, listener: (state: string) => void) => {
    mocks.appStateListeners.add(listener)
    return { remove: () => { mocks.appStateListeners.delete(listener) } }
  },
} }))
vi.mock('expo/fetch', () => ({ fetch: mocks.expoFetch }))
vi.mock('@/lib/secure-store', () => ({ getToken: mocks.getToken }))
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: (select: (state: { isAuthenticated: boolean }) => boolean) => select({ isAuthenticated: true }),
  refreshSession: mocks.refreshSession,
}))

afterEach(() => {
  mocks.expoFetch.mockReset()
  mocks.invalidateQueries.mockReset()
  setAccountEventOrigin(null)
  queryClient.clear()
  focusManager.setFocused(undefined)
  mocks.queryClient = null
  mocks.getItem.mockReset()
})

it('refreshes a restored Today query on its first cursorless stream', async () => {
  mocks.queryClient = queryClient
  await setQueryCacheScope('account-1')
  const queryKey = ['habits', 'list', { date: 'today' }]
  mocks.getItem.mockResolvedValue(JSON.stringify({
    version: QUERY_CACHE_VERSION,
    entries: [{ queryKey, state: { data: ['before remote change'], dataUpdatedAt: Date.now() - 1000 } }],
  }))
  await restoreQueryCache()

  const fetchHabits = vi.fn(() => Promise.resolve(['after remote change']))
  const observer = new QueryObserver(queryClient, { queryKey, queryFn: fetchHabits, staleTime: 300_000 })
  const unsubscribe = observer.subscribe(() => {})
  expect(observer.getCurrentResult().data).toEqual(['before remote change'])
  expect(fetchHabits).not.toHaveBeenCalled()

  mocks.expoFetch.mockResolvedValue(idleStream())
  let view!: ReturnType<typeof TestRenderer.create>
  await act(async () => { view = TestRenderer.create(React.createElement(AccountEventConnection)); await Promise.resolve() })
  expect(mocks.expoFetch).toHaveBeenCalledTimes(1)
  await vi.waitFor(() => expect(fetchHabits).toHaveBeenCalledTimes(1))
  expect(observer.getCurrentResult().data).toEqual(['after remote change'])
  await act(() => { (view as unknown as { unmount: () => void }).unmount() })
  unsubscribe()
})

it('refreshes a query fetched while the first stream open failed', async () => {
  mocks.queryClient = queryClient
  mocks.expoFetch
    .mockRejectedValueOnce(new Error('stream unavailable'))
    .mockResolvedValueOnce(idleStream())
  vi.useFakeTimers()
  let view!: ReturnType<typeof TestRenderer.create>
  const queryKey = ['habits', 'list', { date: 'today' }]
  const fetchHabits = vi.fn(() => Promise.resolve(['after connection']))
  let unsubscribe = () => {}
  try {
    await act(async () => { view = TestRenderer.create(React.createElement(AccountEventConnection)); await Promise.resolve() })
    expect(mocks.expoFetch).toHaveBeenCalledTimes(1)
    queryClient.setQueryData(queryKey, ['while disconnected'], { updatedAt: Date.now() - 1 })
    const observer = new QueryObserver(queryClient, { queryKey, queryFn: fetchHabits, staleTime: Infinity })
    unsubscribe = observer.subscribe(() => {})
    expect(fetchHabits).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(mocks.expoFetch).toHaveBeenCalledTimes(2)
    expect(fetchHabits).toHaveBeenCalledTimes(1)
    expect(observer.getCurrentResult().data).toEqual(['after connection'])
  } finally {
    await act(() => { (view as unknown as { unmount: () => void }).unmount() })
    unsubscribe()
    vi.useRealTimers()
  }
})

it('uses the bearer stream while active and closes it in background', async () => {
  const id = '123e4567-e89b-42d3-a456-426614174000'
  const ownChange = `event: changes\ndata: ${JSON.stringify({
    v: 1, origin: 'mobile', changes: [{ kind: 'habitLog', op: 'create', ids: [id] }],
  })}\n\n`
  const stream = `event: ready\ndata: {"connectionId":"mobile"}\n\n${ownChange}event: changes\ndata: ${JSON.stringify({
    v: 1, origin: 'other', changes: [{ kind: 'habitLog', op: 'create', ids: [id] }],
  })}\n\n`
  let open = true
  mocks.expoFetch.mockImplementation((_url: string, init: RequestInit) => Promise.resolve({
    ok: true,
    status: 200,
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(stream))
        init.signal?.addEventListener('abort', () => { if (open) controller.close() }, { once: true })
      },
      cancel() { open = false },
    }),
  }))
  let view!: ReturnType<typeof TestRenderer.create>
  await act(async () => {
    view = TestRenderer.create(React.createElement(AccountEventConnection))
    await Promise.resolve()
  })
  expect(mocks.expoFetch).toHaveBeenCalledWith(
    expect.stringMatching(/\/api\/events\?since=\d+$/),
    expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer token' }) }),
  )
  await vi.waitFor(() => expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['habits'] }))
  await vi.waitFor(() => expect(mocks.invalidateQueries).toHaveBeenCalledTimes(3))
  expect(getAccountEventOrigin()).toBe('mobile')
  await act(async () => {
    mocks.onAppState('background')
    await Promise.resolve()
  })
  expect(getAccountEventOrigin()).toBeNull()
  await act(() => { (view as unknown as { unmount: () => void }).unmount() })
})

it('replays changes missed while the app was backgrounded', async () => {
  mocks.expoFetch.mockImplementation((_url: string, _init: RequestInit) => Promise.resolve({
    ok: true, status: 200,
    body: new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new TextEncoder().encode('id: epoch.5\nevent: changes\ndata: {"v":1,"changes":[]}\n\n')) },
    }),
  }))
  let view!: ReturnType<typeof TestRenderer.create>
  await act(async () => { view = TestRenderer.create(React.createElement(AccountEventConnection)); await Promise.resolve() })
  await act(async () => { mocks.onAppState('background'); await Promise.resolve() })
  await act(async () => { mocks.onAppState('active'); await Promise.resolve() })
  expect(mocks.expoFetch).toHaveBeenCalledTimes(2)
  expect(mocks.expoFetch.mock.calls[1]?.[1]).toMatchObject({ headers: expect.objectContaining({ 'Last-Event-ID': 'epoch.5' }) })
  await act(() => { (view as unknown as { unmount: () => void }).unmount() })
})

it('refreshes each account query once after returning without a replay cursor', async () => {
  mocks.queryClient = queryClient
  let openSecondStream!: (response: ReturnType<typeof idleStream>) => void
  mocks.expoFetch
    .mockResolvedValueOnce(idleStream())
    .mockReturnValueOnce(new Promise((resolve) => { openSecondStream = resolve }))
  vi.useFakeTimers()
  let view!: ReturnType<typeof TestRenderer.create>
  let queries: ReturnType<typeof observeAccountQueries> = []
  try {
    await act(async () => { view = TestRenderer.create(React.createElement(AccountEventConnection)); await vi.advanceTimersByTimeAsync(0) })
    queries = observeAccountQueries()
    await act(async () => { mocks.onAppState('background'); await vi.advanceTimersByTimeAsync(0) })
    await act(async () => { mocks.onAppState('active'); await vi.advanceTimersByTimeAsync(0) })
    expect(mocks.expoFetch).toHaveBeenCalledTimes(2)
    await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0))
    const beforeOpen = refreshCounts(queries)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
      openSecondStream(idleStream())
      await vi.advanceTimersByTimeAsync(0)
    })
    await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0))
    expect({ beforeOpen, afterOpen: refreshCounts(queries) }).toEqual({ beforeOpen: [0, 0, 0], afterOpen: [1, 1, 1] })
    expect(mocks.expoFetch.mock.calls[1]?.[1]?.headers).not.toHaveProperty('Last-Event-ID')
  } finally {
    await act(() => { (view as unknown as { unmount: () => void }).unmount() })
    stopObserving(queries)
    vi.useRealTimers()
  }
})

it.each([false, true])('refreshes stale account queries after the return open, cursor: %s', async (cursor) => {
  mocks.queryClient = queryClient
  queryClient.mount()
  let openSecondStream!: (response: ReturnType<typeof idleStream>) => void
  mocks.expoFetch
    .mockResolvedValueOnce(cursorStream(cursor))
    .mockReturnValueOnce(new Promise<ReturnType<typeof idleStream>>((resolve) => { openSecondStream = resolve }))
  vi.useFakeTimers()
  let view!: ReturnType<typeof TestRenderer.create>
  let queries: ReturnType<typeof observeAccountQueries> = []
  let calendar: ReturnType<typeof observeAccountQueries> = []
  try {
    await act(async () => { view = TestRenderer.create(React.createElement(AccountEventConnection)); await vi.advanceTimersByTimeAsync(0) })
    queries = observeStaleQueries(accountQueryKeys())
    calendar = observeStaleQueries([calendarKeys.autoSyncState()])
    await act(async () => { mocks.onAppState('background'); await vi.advanceTimersByTimeAsync(0) })
    await act(async () => { mocks.onAppState('active'); await vi.advanceTimersByTimeAsync(0) })
    expect(mocks.expoFetch).toHaveBeenCalledTimes(2)
    const beforeOpen = refreshCounts(queries)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
      openSecondStream(idleStream())
      await vi.advanceTimersByTimeAsync(0)
    })
    expect({ beforeOpen, afterOpen: refreshCounts(queries) }).toEqual({
      beforeOpen: Array(7).fill(0), afterOpen: cursor ? [1, 0, 0, 0, 0, 0, 0] : Array(7).fill(1),
    })
    expect(refreshCounts(calendar)).toEqual([1])
  } finally {
    await act(() => { (view as unknown as { unmount: () => void }).unmount() })
    stopObserving(queries)
    stopObserving(calendar)
    queryClient.unmount()
    vi.useRealTimers()
  }
})

it.each([false, true])('refreshes exhausted AI usage after midnight only after the return stream opens, cursor: %s', async (cursor) => {
  mocks.queryClient = queryClient
  queryClient.mount()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-01-01T02:55:00Z'))
  let openSecondStream!: (response: ReturnType<typeof idleStream>) => void
  mocks.expoFetch
    .mockResolvedValueOnce(cursorStream(cursor))
    .mockReturnValueOnce(new Promise<ReturnType<typeof idleStream>>((resolve) => { openSecondStream = resolve }))
    .mockResolvedValueOnce(idleStream())
  let view!: ReturnType<typeof TestRenderer.create>
  let unsubscribe = () => {}
  let habits: ReturnType<typeof observeAccountQueries> = []
  try {
    await act(async () => { view = TestRenderer.create(React.createElement(AccountEventConnection)); await vi.advanceTimersByTimeAsync(0) })
    const profile = createMockProfile()
    const exhausted = { ...profile, aiMessagesUsed: profile.aiMessagesLimit }
    queryClient.setQueryData(profileKeys.detail(), exhausted)
    const fetchProfile = vi.fn(() => Promise.resolve(createMockProfile({ aiMessagesUsed: 0 })))
    const observer = new QueryObserver(queryClient, { queryKey: profileKeys.detail(), queryFn: fetchProfile })
    unsubscribe = observer.subscribe(() => {})
    habits = observeStaleQueries([habitKeys.count()])
    expect(observer.getCurrentResult().data?.aiMessagesUsed).toBe(exhausted.aiMessagesLimit)
    await act(async () => { mocks.onAppState('background'); await vi.advanceTimersByTimeAsync(600_000) })
    await act(async () => { mocks.onAppState('active'); await vi.advanceTimersByTimeAsync(0) })
    expect(mocks.expoFetch).toHaveBeenCalledTimes(2)
    expect(fetchProfile).not.toHaveBeenCalled()
    expect(refreshCounts(habits)).toEqual([0])
    await act(async () => { openSecondStream(idleStream()); await vi.advanceTimersByTimeAsync(0) })
    expect(fetchProfile).toHaveBeenCalledTimes(1)
    expect(observer.getCurrentResult().data?.aiMessagesUsed).toBe(0)
    expect(refreshCounts(habits)).toEqual([cursor ? 0 : 1])
    expect(mocks.expoFetch.mock.calls[1]?.[1]?.headers?.['Last-Event-ID']).toBe(cursor ? 'epoch.5' : undefined)
    await act(async () => { mocks.onAppState('background'); await vi.advanceTimersByTimeAsync(60_000) })
    await act(async () => { mocks.onAppState('active'); await vi.advanceTimersByTimeAsync(0) })
    expect(mocks.expoFetch).toHaveBeenCalledTimes(3)
    expect(fetchProfile).toHaveBeenCalledTimes(cursor ? 1 : 2)
  } finally {
    await act(() => { (view as unknown as { unmount: () => void }).unmount() })
    unsubscribe()
    stopObserving(habits)
    queryClient.unmount()
    vi.useRealTimers()
  }
})

it('refreshes once when a return with a replay cursor cannot reopen', async () => {
  mocks.queryClient = queryClient
  queryClient.mount()
  let failSecondOpen!: (error: Error) => void
  mocks.expoFetch
    .mockResolvedValueOnce(cursorStream(true))
    .mockReturnValueOnce(new Promise<ReturnType<typeof idleStream>>((_resolve, reject) => { failSecondOpen = reject }))
    .mockRejectedValue(new Error('stream unavailable'))
  vi.useFakeTimers()
  let view!: ReturnType<typeof TestRenderer.create>
  let queries: ReturnType<typeof observeAccountQueries> = []
  try {
    await act(async () => { view = TestRenderer.create(React.createElement(AccountEventConnection)); await vi.advanceTimersByTimeAsync(0) })
    queries = observeAccountQueries()
    await act(async () => { mocks.onAppState('background'); await vi.advanceTimersByTimeAsync(0) })
    await act(async () => { mocks.onAppState('active'); await vi.advanceTimersByTimeAsync(0) })
    expect(mocks.expoFetch).toHaveBeenCalledTimes(2)
    expect(refreshCounts(queries)).toEqual([0, 0, 0])
    expect(mocks.expoFetch.mock.calls[1]?.[1]).toMatchObject({ headers: expect.objectContaining({ 'Last-Event-ID': 'epoch.5' }) })
    await act(async () => { failSecondOpen(new Error('stream unavailable')); await vi.advanceTimersByTimeAsync(0) })
    expect(refreshCounts(queries)).toEqual([1, 1, 1])
    await act(async () => { await vi.advanceTimersByTimeAsync(6000) })
    expect(mocks.expoFetch).toHaveBeenCalledTimes(4)
    expect(refreshCounts(queries)).toEqual([1, 1, 1])
  } finally {
    await act(() => { (view as unknown as { unmount: () => void }).unmount() })
    stopObserving(queries)
    queryClient.unmount()
    vi.useRealTimers()
  }
})

it('refreshes once when the first open after a return fails and again when the stream opens', async () => {
  mocks.queryClient = queryClient
  let failSecondOpen!: (error: Error) => void
  mocks.expoFetch
    .mockResolvedValueOnce(idleStream())
    .mockReturnValueOnce(new Promise((_resolve, reject) => { failSecondOpen = reject }))
    .mockResolvedValueOnce(idleStream())
  vi.useFakeTimers()
  let view!: ReturnType<typeof TestRenderer.create>
  let queries: ReturnType<typeof observeAccountQueries> = []
  try {
    await act(async () => { view = TestRenderer.create(React.createElement(AccountEventConnection)); await vi.advanceTimersByTimeAsync(0) })
    queries = observeAccountQueries()
    await act(async () => { mocks.onAppState('background'); await vi.advanceTimersByTimeAsync(0) })
    await act(async () => { mocks.onAppState('active'); await vi.advanceTimersByTimeAsync(0) })
    expect(mocks.expoFetch).toHaveBeenCalledTimes(2)
    await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0))
    const beforeFailure = refreshCounts(queries)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
      failSecondOpen(new Error('stream unavailable'))
      await vi.advanceTimersByTimeAsync(0)
    })
    await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0))
    const afterFailure = refreshCounts(queries)
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(mocks.expoFetch).toHaveBeenCalledTimes(3)
    await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0))
    expect({ beforeFailure, afterFailure, afterOpen: refreshCounts(queries) }).toEqual({
      beforeFailure: [0, 0, 0], afterFailure: [1, 1, 1], afterOpen: [2, 2, 2],
    })
  } finally {
    await act(() => { (view as unknown as { unmount: () => void }).unmount() })
    stopObserving(queries)
    vi.useRealTimers()
  }
})

it('refreshes a query still fetching at a failed open after a return once that fetch settles', async () => {
  mocks.queryClient = queryClient
  let failSecondOpen!: (error: Error) => void
  mocks.expoFetch
    .mockResolvedValueOnce(idleStream())
    .mockReturnValueOnce(new Promise((_resolve, reject) => { failSecondOpen = reject }))
    .mockRejectedValue(new Error('stream unavailable'))
  vi.useFakeTimers()
  let view!: ReturnType<typeof TestRenderer.create>
  let idleQueries: ReturnType<typeof observeAccountQueries> = []
  let inFlightQuery: ReturnType<typeof observeInFlightQuery> | null = null
  try {
    await act(async () => { view = TestRenderer.create(React.createElement(AccountEventConnection)); await vi.advanceTimersByTimeAsync(0) })
    idleQueries = observeAccountQueries([habitKeys.count()])
    inFlightQuery = observeInFlightQuery(profileKeys.detail())
    await act(async () => { mocks.onAppState('background'); await vi.advanceTimersByTimeAsync(0) })
    await act(async () => { mocks.onAppState('active'); await vi.advanceTimersByTimeAsync(0) })
    expect(mocks.expoFetch).toHaveBeenCalledTimes(2)
    await act(async () => {
      failSecondOpen(new Error('stream unavailable'))
      await vi.advanceTimersByTimeAsync(0)
    })
    await vi.waitFor(() => expect(refreshCounts(idleQueries)).toEqual([1]))
    expect(inFlightQuery.queryFn).toHaveBeenCalledTimes(1)
    const { observer, settle } = inFlightQuery
    await act(async () => { settle('before the change'); await vi.advanceTimersByTimeAsync(0) })
    await vi.waitFor(() => expect(observer.getCurrentResult().data).toBe('after return'))
    await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0))
    expect({ idle: refreshCounts(idleQueries), inFlight: inFlightQuery.queryFn.mock.calls.length })
      .toEqual({ idle: [1], inFlight: 2 })
    expect(mocks.expoFetch).toHaveBeenCalledTimes(2)
  } finally {
    await act(() => { (view as unknown as { unmount: () => void }).unmount() })
    stopObserving(idleQueries)
    inFlightQuery?.unsubscribe()
    vi.useRealTimers()
  }
})

it('refreshes each account query once after a cursorless stream closes and reopens', async () => {
  mocks.queryClient = queryClient
  let closeFirstStream!: () => void
  let openSecondStream!: (response: ReturnType<typeof idleStream>) => void
  mocks.expoFetch
    .mockResolvedValueOnce({
      ok: true, status: 200,
      body: new ReadableStream<Uint8Array>({ start(controller) {
        controller.enqueue(new TextEncoder().encode(readyFrame))
        closeFirstStream = () => controller.close()
      } }),
    })
    .mockReturnValueOnce(new Promise((resolve) => { openSecondStream = resolve }))
  vi.useFakeTimers()
  let view!: ReturnType<typeof TestRenderer.create>
  let queries: ReturnType<typeof observeAccountQueries> = []
  try {
    await act(async () => { view = TestRenderer.create(React.createElement(AccountEventConnection)); await vi.advanceTimersByTimeAsync(0) })
    queries = observeAccountQueries()
    await act(async () => { closeFirstStream(); await vi.advanceTimersByTimeAsync(1000) })
    expect(mocks.expoFetch).toHaveBeenCalledTimes(2)
    await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0))
    const beforeOpen = refreshCounts(queries)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
      openSecondStream(idleStream())
      await vi.advanceTimersByTimeAsync(0)
    })
    await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0))
    expect({ beforeOpen, afterOpen: refreshCounts(queries) }).toEqual({ beforeOpen: [0, 0, 0], afterOpen: [1, 1, 1] })
  } finally {
    await act(() => { (view as unknown as { unmount: () => void }).unmount() })
    stopObserving(queries)
    vi.useRealTimers()
  }
})

function idleStream() {
  return { ok: true, status: 200, body: new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new TextEncoder().encode(readyFrame)) },
  }) }
}

function observeAccountQueries(
  queryKeys: readonly (readonly unknown[])[] = [profileKeys.detail(), habitKeys.list({ date: 'today' }), habitKeys.count()],
) {
  return queryKeys.map((queryKey) => {
    queryClient.setQueryData(queryKey, 'before return', { updatedAt: Date.now() - 60_000 })
    const queryFn = vi.fn(() => Promise.resolve('after return'))
    const unsubscribe = new QueryObserver(queryClient, { queryKey, queryFn, staleTime: Infinity }).subscribe(() => {})
    return { queryFn, unsubscribe }
  })
}

function observeInFlightQuery(queryKey: readonly unknown[]) {
  queryClient.setQueryData(queryKey, 'before return', { updatedAt: Date.now() - 60_000 })
  let settle!: (data: string) => void
  const queryFn = vi.fn()
    .mockReturnValueOnce(new Promise<string>((resolve) => { settle = resolve }))
    .mockResolvedValue('after return')
  const observer = new QueryObserver(queryClient, { queryKey, queryFn, staleTime: Infinity })
  const unsubscribe = observer.subscribe(() => {})
  void observer.refetch()
  return { queryFn, observer, unsubscribe, settle: (data: string) => settle(data) }
}

function refreshCounts(queries: ReturnType<typeof observeAccountQueries>) {
  return queries.map(({ queryFn }) => queryFn.mock.calls.length)
}

function stopObserving(queries: ReturnType<typeof observeAccountQueries>) {
  for (const { unsubscribe } of queries) unsubscribe()
}

function accountQueryKeys() {
  return [profileKeys.detail(), habitKeys.count(), goalKeys.list({}), tagKeys.list({}),
    checklistTemplateKeys.lists(), gamificationKeys.profile(), notificationKeys.lists()]
}

function observeStaleQueries(queryKeys: readonly (readonly unknown[])[]) {
  return queryKeys.map((queryKey) => {
    queryClient.setQueryData(queryKey, 'before return', { updatedAt: Date.now() - 600_000 })
    const queryFn = vi.fn(() => Promise.resolve('after return'))
    const unsubscribe = new QueryObserver(queryClient, { queryKey, queryFn, refetchOnMount: false }).subscribe(() => {})
    return { queryFn, unsubscribe }
  })
}

function cursorStream(cursor: boolean) {
  return { ok: true, status: 200, body: new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(readyFrame + (cursor ? 'id: epoch.5\nevent: changes\ndata: {"v":1,"changes":[]}\n\n' : '')))
    },
  }) }
}

it.each([401, 429, 500])('handles event stream status %i at the native connection boundary', async (status) => {
  const capture = vi.mocked(captureError)
  capture.mockClear()
  mocks.refreshSession.mockResolvedValue({ status: 'unauthorized' })
  mocks.expoFetch.mockResolvedValue(new Response(null, { status, headers: { 'Retry-After': '60' } }))
  vi.useFakeTimers()
  let tree!: TestRenderer.ReactTestRenderer
  try {
    await act(() => { tree = TestRenderer.create(<AccountEventConnection />); return Promise.resolve() })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(mocks.expoFetch).toHaveBeenCalledOnce()
    expect(capture).toHaveBeenCalledTimes(status === 500 ? 1 : 0)
    await act(async () => { await vi.advanceTimersByTimeAsync(59_999) })
    expect(mocks.expoFetch).toHaveBeenCalledOnce()
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(mocks.expoFetch).toHaveBeenCalledTimes(status === 401 ? 1 : 2)
    expect(capture).toHaveBeenCalledTimes(status === 500 ? 1 : 0)
  } finally {
    await act(() => tree.update(<></>))
    vi.useRealTimers()
  }
})


it.each(['interrupted read', 'malformed event'])('reconnects after a native account stream %s at the Sentry boundary', async (failure) => {
  vi.useFakeTimers()
  vi.mocked(captureError).mockClear()
  let interrupt!: () => void
  mocks.expoFetch.mockResolvedValueOnce({ ok: true, status: 200, body: new ReadableStream<Uint8Array>({ start(stream) {
    stream.enqueue(new TextEncoder().encode('id: epoch.1\nevent: changes\ndata: {"v":1,"changes":[]}\n\n'))
    interrupt = () => {
      if (failure === 'interrupted read') stream.error(new Error('connection reset'))
      else stream.enqueue(new TextEncoder().encode('id: invalid.1\nevent: changes\ndata: {\n\n'))
    }
  } }) }).mockResolvedValueOnce(idleStream())
  let tree!: TestRenderer.ReactTestRenderer
  try {
    await act(async () => { tree = TestRenderer.create(<AccountEventConnection />); await vi.advanceTimersByTimeAsync(0) })
    await act(async () => { interrupt(); await vi.advanceTimersByTimeAsync(2000) })
    expect(mocks.expoFetch).toHaveBeenCalledTimes(2)
    expect(mocks.expoFetch).toHaveBeenLastCalledWith(`${API_BASE}/api/events`,
      expect.objectContaining({ headers: { Authorization: 'Bearer token', 'Last-Event-ID': 'epoch.1' } }))
    expect(captureError).toHaveBeenCalledTimes(failure === 'interrupted read' ? 0 : 1)
    if (failure === 'malformed event') expect(captureError).toHaveBeenCalledWith(expect.any(SyntaxError))
  } finally {
    await act(() => tree.update(<></>))
    vi.useRealTimers()
  }
})

it('cancels a pending native stream read on background and unmount without reporting', async () => {
  vi.useFakeTimers()
  vi.mocked(captureError).mockClear()
  const cancel = vi.fn()
  mocks.expoFetch.mockImplementation(() => Promise.resolve({ ok: true, status: 200,
    body: new ReadableStream<Uint8Array>({ start(stream) {
      stream.enqueue(new TextEncoder().encode('event: ready\ndata: {"connectionId":"mobile"}\n\n'))
    }, cancel }),
  }))
  let tree!: TestRenderer.ReactTestRenderer
  try {
    await act(async () => { tree = TestRenderer.create(<AccountEventConnection />); await vi.advanceTimersByTimeAsync(0) })
    expect(getAccountEventOrigin()).toBe('mobile')
    const signal = mocks.expoFetch.mock.calls[0]?.[1]?.signal as AbortSignal
    await act(async () => { mocks.onAppState('background'); await vi.advanceTimersByTimeAsync(30_000) })
    expect(signal.aborted).toBe(true)
    expect(cancel).toHaveBeenCalledOnce()
    expect(getAccountEventOrigin()).toBeNull()
    expect(mocks.expoFetch).toHaveBeenCalledOnce()
    await act(async () => { mocks.onAppState('active'); await vi.advanceTimersByTimeAsync(0) })
    expect(mocks.expoFetch).toHaveBeenCalledTimes(2)
    await act(async () => { tree.update(<></>); await vi.advanceTimersByTimeAsync(30_000) })
    expect(cancel).toHaveBeenCalledTimes(2)
    expect(mocks.expoFetch).toHaveBeenCalledTimes(2)
    expect(captureError).not.toHaveBeenCalled()
  } finally {
    await act(() => tree.update(<></>))
    vi.useRealTimers()
  }
})

it.each([
  new TypeError('Network request failed'),
  new Error('fetch failed: java.net.UnknownHostException: Unable to resolve host "example.invalid": No address associated with hostname'),
])('retries an offline native stream without reporting $message', async (error) => {
  vi.useFakeTimers()
  vi.mocked(captureError).mockClear()
  mocks.expoFetch.mockRejectedValueOnce(error).mockResolvedValueOnce(idleStream())
  let tree!: TestRenderer.ReactTestRenderer
  try {
    await act(async () => { tree = TestRenderer.create(<AccountEventConnection />); await vi.advanceTimersByTimeAsync(0) })
    expect(captureError).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(mocks.expoFetch).toHaveBeenCalledTimes(2)
    expect(captureError).not.toHaveBeenCalled()
  } finally {
    await act(() => tree.unmount())
    vi.useRealTimers()
  }
})

it.each([
  { name: 'reads restored data once more and its own reads never when the server replays', replayed: true, change: false, reads: [1, 0, 0] },
  { name: 'reads the data of a replayed change again', replayed: true, change: true, reads: [1, 0, 1] },
  { name: 'reads everything again when the server promises nothing', replayed: false, change: false, reads: [1, 1, 1] },
])('$name', async ({ replayed, change, reads }) => {
  mocks.queryClient = queryClient
  vi.useFakeTimers()
  const restored = observeReadAt(goalKeys.list({}), appStartedAt - 1)
  const own = observeReadAt(habitKeys.count(), Date.now() - 1)
  const changed = observeReadAt(notificationKeys.lists(), Date.now() - 1)
  mocks.expoFetch.mockResolvedValue(replayStream(replayed, change))
  let view!: TestRenderer.ReactTestRenderer
  try {
    await act(async () => { view = TestRenderer.create(<AccountEventConnection />); await vi.advanceTimersByTimeAsync(20) })
    expect(refreshCounts([restored, own, changed])).toEqual(reads)
    expect(sentAges()).toHaveLength(1)
    expect(sentAges()[0]).toBeGreaterThan(0)
    expect(sentAges()[0]).toBeLessThanOrEqual(Math.ceil(Date.now() - appStartedAt))
  } finally {
    await act(() => view.unmount())
    stopObserving([restored, own, changed])
    vi.useRealTimers()
  }
})

it('covers the same start again when the app comes back without an event id', async () => {
  mocks.queryClient = queryClient
  vi.useFakeTimers()
  mocks.expoFetch.mockImplementation(() => Promise.resolve(replayStream(true, false)))
  let view!: TestRenderer.ReactTestRenderer
  let own: ReturnType<typeof observeReadAt> | null = null
  try {
    await act(async () => { view = TestRenderer.create(<AccountEventConnection />); await vi.advanceTimersByTimeAsync(0) })
    own = observeReadAt(habitKeys.count(), Date.now() - 1)
    await act(async () => { mocks.onAppState('background'); await vi.advanceTimersByTimeAsync(1000) })
    await act(async () => { mocks.onAppState('active'); await vi.advanceTimersByTimeAsync(0) })
    const [first = 0, second] = sentAges()
    expect(second).toBe(first + 1000)
    expect(own.queryFn).not.toHaveBeenCalled()
  } finally {
    await act(() => view.unmount())
    own?.unsubscribe()
    vi.useRealTimers()
  }
})

function sentAges() {
  return mocks.expoFetch.mock.calls.map(([url]) => Number(new URL(url as string).searchParams.get('since')))
}

function observeReadAt(queryKey: readonly unknown[], updatedAt: number) {
  queryClient.setQueryData(queryKey, 'first read', { updatedAt })
  const queryFn = vi.fn(() => Promise.resolve('second read'))
  const unsubscribe = new QueryObserver(queryClient, { queryKey, queryFn, staleTime: Infinity }).subscribe(() => {})
  return { queryFn, unsubscribe }
}

function replayStream(replayed: boolean, change: boolean) {
  const ready = `event: ready\ndata: ${JSON.stringify({ connectionId: 'mobile', ...(replayed ? { replayed } : {}) })}\n\n`
  const changes = [{ kind: 'notification', op: 'create', ids: ['123e4567-e89b-42d3-a456-426614174000'] }]
  const frame = change ? `id: epoch.1\nevent: changes\ndata: ${JSON.stringify({ v: 1, changes })}\n\n` : ''
  return { ok: true, status: 200, body: new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new TextEncoder().encode(ready + frame)) },
  }) }
}
