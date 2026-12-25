import * as Sentry from '@sentry/nextjs'
import { expectApiVersion2Requests } from '@/__tests__/support/api-version'
import { useVersionGateStore } from '@/stores/version-gate-store'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { act, render, waitFor } from '@testing-library/react'
import { focusManager, QueryClient, QueryObserver } from '@tanstack/react-query'
import { calendarKeys, checklistTemplateKeys, gamificationKeys, goalKeys, habitKeys, notificationKeys, profileKeys, tagKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { createQueryClient } from '@/lib/query-client'
import { useAuthStore } from '@/stores/auth-store'
import { buildSessionRefreshHeaders } from '@/lib/session-refresh'
import { API } from '@orbit/shared/api'
import { AccountEventConnection } from '@/lib/account-event-connection'
import { getAccountEventOrigin, setAccountEventOrigin } from '@/lib/account-event-origin'

vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }))

const readyFrame = 'event: ready\ndata: {"connectionId":"current"}\n\n'

const invalidateQueries = vi.fn()
const queryClientState = vi.hoisted(() => ({ current: null as QueryClient | null }))
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...await importOriginal<typeof import('@tanstack/react-query')>(),
  useQueryClient: () =>
  queryClientState.current ?? {
    invalidateQueries,
    getQueryCache: () => ({ findAll: () => [] }),
    isMutating: () => 0,
  },
}))

beforeEach(() => {
  useAuthStore.setState({ isAuthenticated: true, sessionRefreshFailed: false })
})

afterEach(() => {
  document.cookie = 'i18n_locale=;max-age=0;path=/'
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  setAccountEventOrigin(null)
  invalidateQueries.mockClear()
  queryClientState.current?.unmount()
  queryClientState.current?.clear()
  focusManager.setFocused(undefined)
  queryClientState.current = null
})

it('records an upgrade refusal from the account event ticket', async () => {
  useVersionGateStore.setState(useVersionGateStore.getInitialState())
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 426 })))
  const view = render(<AccountEventConnection />)
  await waitFor(() => expect(useVersionGateStore.getState().upgradeRequired).toBe(true))
  view.unmount()
})

it('refreshes a query fetched while the first ticket request failed', async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClientState.current = client
  const fetchMock = vi.fn()
    .mockRejectedValueOnce(new Error('ticket unavailable'))
    .mockResolvedValueOnce(new Response(JSON.stringify({ ticket: 'ticket', apiBase: 'https://api.example.test' })))
    .mockResolvedValueOnce(idleStream())
  vi.stubGlobal('fetch', fetchMock)
  const view = render(<AccountEventConnection />)
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
  const queryKey = ['habits', 'list', { date: 'today' }]
  client.setQueryData(queryKey, 'while disconnected', { updatedAt: Date.now() - 1 })
  const fetchHabits = vi.fn(async () => 'after connection')
  const observer = new QueryObserver(client, { queryKey, queryFn: fetchHabits, staleTime: Infinity })
  const unsubscribe = observer.subscribe(() => {})
  expect(fetchHabits).not.toHaveBeenCalled()
  await waitFor(() => expect(fetchHabits).toHaveBeenCalledTimes(1), { timeout: 4000 })
  expect(observer.getCurrentResult().data).toBe('after connection')
  expect((fetchMock.mock.calls[2]?.[0] as URL).origin).toBe('https://api.example.test')
  expect(new Headers(fetchMock.mock.calls[2]?.[1]?.headers).has('Last-Event-ID')).toBe(false)
  unsubscribe()
  view.unmount()
})

it.each(['en', 'pt-BR'])('requests replay in selected %s after a closed stream and handles a server resync', async (language) => {
  document.cookie = `i18n_locale=${language};path=/`
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const ticket = new Response(JSON.stringify({ ticket: 'ticket', apiBase: 'https://api.example.test' }))
  const firstEvent = 'event: ready\ndata: {"connectionId":"first"}\n\nid: epoch.1\nevent: changes\ndata: {"v":1,"changes":[]}\n\n'
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(ticket)
    .mockResolvedValueOnce(new Response(firstEvent))
    .mockResolvedValueOnce(new Response(JSON.stringify({ ticket: 'new-ticket', apiBase: 'https://api.example.test' })))
    .mockImplementationOnce(async (_url: URL, init: RequestInit) => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('event: ready\ndata: {"connectionId":"second"}\n\nevent: resync\ndata: {"v":1,"changes":[]}\n\n'))
        init.signal?.addEventListener('abort', () => controller.close(), { once: true })
      },
    })))
  vi.stubGlobal('fetch', fetchMock)

  const view = render(<AccountEventConnection />)
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4), { timeout: 3000 })
  expect(new Headers(fetchMock.mock.calls[3]?.[1]?.headers).get('Last-Event-ID')).toBe('epoch.1')
  expectApiVersion2Requests(fetchMock.mock.calls)
  for (const [, init] of fetchMock.mock.calls) expect(new Headers((init as RequestInit).headers).get('Accept-Language')).toBe(language)
  await waitFor(() => expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['habits'] }))
  view.unmount()
})

it('opens a visible direct stream, skips its own change, and invalidates another device change', async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const id = '123e4567-e89b-42d3-a456-426614174000'
  const change = (origin: string) => `event: changes\ndata: ${JSON.stringify({
    v: 1, origin, changes: [{ kind: 'habitLog', op: 'create', ids: [id] }],
  })}\n\n`
  const stream = `event: ready\ndata: {"connectionId":"current"}\n\n${change('current')}${change('other')}`
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ ticket: 'ticket', apiBase: 'https://api.example.test' })))
    .mockImplementationOnce(async (_url: URL, init: RequestInit) => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(stream))
        init.signal?.addEventListener('abort', () => controller.close(), { once: true })
      },
    }), { headers: { 'content-type': 'text/event-stream' } }))
  vi.stubGlobal('fetch', fetchMock)

  const view = render(<AccountEventConnection />)
  await waitFor(() => expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['habits'] }))
  expect(invalidateQueries).toHaveBeenCalledTimes(3)
  expect(getAccountEventOrigin()).toBe('current')
  expect(fetchMock).toHaveBeenCalledWith(
    expect.objectContaining({ href: expect.stringContaining('/api/events?ticket=ticket') }),
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  )
  expect((fetchMock.mock.calls[1]?.[0] as URL).origin).toBe('https://api.example.test')
  view.unmount()
  expect(getAccountEventOrigin()).toBeNull()
})

it('replays changes missed while the page was hidden', async () => {
  let visibility: DocumentVisibilityState = 'visible'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ ticket: 'first', apiBase: 'https://api.example.test' })))
    .mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new TextEncoder().encode('id: epoch.5\nevent: changes\ndata: {"v":1,"changes":[]}\n\n')) },
    })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ ticket: 'second', apiBase: 'https://api.example.test' })))
    .mockResolvedValueOnce(idleStream())
  vi.stubGlobal('fetch', fetchMock)
  const view = render(<AccountEventConnection />)
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  visibility = 'hidden'
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
  visibility = 'visible'
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4))
  expect(new Headers(fetchMock.mock.calls[3]?.[1]?.headers).get('Last-Event-ID')).toBe('epoch.5')
  view.unmount()
})

it('refreshes each account query once after returning without a replay cursor', async () => {
  const setVisibility = stubVisibility()
  const client = useRealQueryClient()
  let openSecondStream!: (response: Response) => void
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(ticketResponse('first'))
    .mockResolvedValueOnce(idleStream())
    .mockResolvedValueOnce(ticketResponse('second'))
    .mockReturnValueOnce(new Promise<Response>((resolve) => { openSecondStream = resolve }))
  vi.stubGlobal('fetch', fetchMock)
  const view = render(<AccountEventConnection />)
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  await settle()
  const queries = observeAccountQueries(client)
  setVisibility('hidden')
  setVisibility('visible')
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4))
  await waitFor(() => expect(client.isFetching()).toBe(0))
  const beforeOpen = refreshCounts(queries)
  await settle(2)
  openSecondStream(idleStream())
  await settle()
  await waitFor(() => expect(client.isFetching()).toBe(0))
  expect({ beforeOpen, afterOpen: refreshCounts(queries) }).toEqual({ beforeOpen: [0, 0, 0], afterOpen: [1, 1, 1] })
  expect(new Headers(fetchMock.mock.calls[3]?.[1]?.headers).has('Last-Event-ID')).toBe(false)
  stopObserving(queries)
  view.unmount()
})

it.each([false, true])('refreshes stale account queries after the return open, cursor: %s', async (cursor) => {
  const setVisibility = stubVisibility()
  const client = createQueryClient()
  queryClientState.current = client
  client.mount()
  let openSecondStream!: (response: Response) => void
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(ticketResponse('first'))
    .mockResolvedValueOnce(cursorStream(cursor))
    .mockResolvedValueOnce(ticketResponse('second'))
    .mockReturnValueOnce(new Promise<Response>((resolve) => { openSecondStream = resolve }))
  vi.stubGlobal('fetch', fetchMock)
  const view = render(<AccountEventConnection />)
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  await settle()
  const queries = observeStaleQueries(client, accountQueryKeys())
  const calendar = observeStaleQueries(client, [calendarKeys.autoSyncState()])
  try {
    setVisibility('hidden')
    setVisibility('visible')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4))
    await settle()
    const beforeOpen = refreshCounts(queries)
    await settle(2)
    openSecondStream(idleStream())
    await settle()
    expect({ beforeOpen, afterOpen: refreshCounts(queries) }).toEqual({
      beforeOpen: Array(7).fill(0), afterOpen: cursor ? [1, 0, 0, 0, 0, 0, 0] : Array(7).fill(1),
    })
    expect(refreshCounts(calendar)).toEqual([1])
  } finally {
    stopObserving(queries)
    stopObserving(calendar)
    view.unmount()
  }
})

it.each([false, true])('refreshes exhausted AI usage after midnight only after the return stream opens, cursor: %s', async (cursor) => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-01-01T02:55:00Z'))
  const setVisibility = stubVisibility()
  const client = createQueryClient()
  queryClientState.current = client
  client.mount()
  let openSecondStream!: (response: Response) => void
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(ticketResponse('first'))
    .mockResolvedValueOnce(cursorStream(cursor))
    .mockResolvedValueOnce(ticketResponse('second'))
    .mockReturnValueOnce(new Promise<Response>((resolve) => { openSecondStream = resolve }))
    .mockResolvedValueOnce(ticketResponse('third'))
    .mockResolvedValueOnce(idleStream())
  vi.stubGlobal('fetch', fetchMock)
  const view = render(<AccountEventConnection />)
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  await settle()
  const profile = createMockProfile()
  const exhausted = { ...profile, aiMessagesUsed: profile.aiMessagesLimit }
  client.setQueryData(profileKeys.detail(), exhausted)
  const fetchProfile = vi.fn(async () => createMockProfile({ aiMessagesUsed: 0 }))
  const observer = new QueryObserver(client, { queryKey: profileKeys.detail(), queryFn: fetchProfile })
  const unsubscribe = observer.subscribe(() => {})
  const habits = observeStaleQueries(client, [habitKeys.count()])
  try {
    expect(observer.getCurrentResult().data?.aiMessagesUsed).toBe(exhausted.aiMessagesLimit)
    setVisibility('hidden')
    vi.setSystemTime(new Date('2026-01-01T03:05:00Z'))
    setVisibility('visible')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4))
    await settle()
    expect(fetchProfile).not.toHaveBeenCalled()
    expect(refreshCounts(habits)).toEqual([0])
    openSecondStream(idleStream())
    await settle()
    expect(fetchProfile).toHaveBeenCalledTimes(1)
    expect(observer.getCurrentResult().data?.aiMessagesUsed).toBe(0)
    expect(refreshCounts(habits)).toEqual([cursor ? 0 : 1])
    expect(new Headers(fetchMock.mock.calls[3]?.[1]?.headers).get('Last-Event-ID')).toBe(cursor ? 'epoch.5' : null)
    setVisibility('hidden')
    vi.setSystemTime(new Date('2026-01-01T03:06:00Z'))
    setVisibility('visible')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(6))
    await settle()
    expect(fetchProfile).toHaveBeenCalledTimes(cursor ? 1 : 2)
  } finally {
    unsubscribe()
    stopObserving(habits)
    view.unmount()
    vi.useRealTimers()
  }
})

it('refreshes once when a return with a replay cursor cannot reopen', async () => {
  const setVisibility = stubVisibility()
  const client = createQueryClient()
  queryClientState.current = client
  client.mount()
  let failSecondOpen!: (error: Error) => void
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(ticketResponse('first'))
    .mockResolvedValueOnce(cursorStream(true))
    .mockResolvedValueOnce(ticketResponse('second'))
    .mockReturnValueOnce(new Promise<Response>((_resolve, reject) => { failSecondOpen = reject }))
    .mockRejectedValue(new Error('stream unavailable'))
  vi.stubGlobal('fetch', fetchMock)
  const view = render(<AccountEventConnection />)
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  await settle()
  const queries = observeAccountQueries(client)
  try {
    setVisibility('hidden')
    setVisibility('visible')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4))
    expect(refreshCounts(queries)).toEqual([0, 0, 0])
    expect(new Headers(fetchMock.mock.calls[3]?.[1]?.headers).get('Last-Event-ID')).toBe('epoch.5')
    failSecondOpen(new Error('stream unavailable'))
    await waitFor(() => expect(refreshCounts(queries)).toEqual([1, 1, 1]))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5), { timeout: 4000 })
    await settle()
    expect(refreshCounts(queries)).toEqual([1, 1, 1])
  } finally {
    stopObserving(queries)
    view.unmount()
  }
})

it('refreshes once when the first open after a return fails and again when the stream opens', async () => {
  const setVisibility = stubVisibility()
  const client = useRealQueryClient()
  let failSecondTicket!: (error: Error) => void
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(ticketResponse('first'))
    .mockResolvedValueOnce(idleStream())
    .mockReturnValueOnce(new Promise<Response>((_resolve, reject) => { failSecondTicket = reject }))
    .mockResolvedValueOnce(ticketResponse('third'))
    .mockResolvedValueOnce(idleStream())
  vi.stubGlobal('fetch', fetchMock)
  const view = render(<AccountEventConnection />)
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  await settle()
  const queries = observeAccountQueries(client)
  setVisibility('hidden')
  setVisibility('visible')
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
  await waitFor(() => expect(client.isFetching()).toBe(0))
  const beforeFailure = refreshCounts(queries)
  failSecondTicket(new Error('ticket unavailable'))
  await settle()
  await waitFor(() => expect(client.isFetching()).toBe(0))
  const afterFailure = refreshCounts(queries)
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5), { timeout: 4000 })
  await settle()
  await waitFor(() => expect(client.isFetching()).toBe(0))
  expect({ beforeFailure, afterFailure, afterOpen: refreshCounts(queries) }).toEqual({
    beforeFailure: [0, 0, 0], afterFailure: [1, 1, 1], afterOpen: [2, 2, 2],
  })
  stopObserving(queries)
  view.unmount()
})

it('refreshes a query still fetching at a failed open after a return once that fetch settles', async () => {
  const setVisibility = stubVisibility()
  const client = useRealQueryClient()
  let failSecondTicket!: (error: Error) => void
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(ticketResponse('first'))
    .mockResolvedValueOnce(idleStream())
    .mockReturnValueOnce(new Promise<Response>((_resolve, reject) => { failSecondTicket = reject }))
    .mockRejectedValue(new Error('ticket unavailable'))
  vi.stubGlobal('fetch', fetchMock)
  const view = render(<AccountEventConnection />)
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  await settle()
  const idleQueries = observeAccountQueries(client, [habitKeys.count()])
  const inFlightQuery = observeInFlightQuery(client, profileKeys.detail())
  setVisibility('hidden')
  setVisibility('visible')
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
  failSecondTicket(new Error('ticket unavailable'))
  await waitFor(() => expect(refreshCounts(idleQueries)).toEqual([1]))
  expect(inFlightQuery.queryFn).toHaveBeenCalledTimes(1)
  inFlightQuery.settle('before the change')
  await waitFor(() => expect(inFlightQuery.observer.getCurrentResult().data).toBe('after return'))
  await waitFor(() => expect(client.isFetching()).toBe(0))
  expect({ idle: refreshCounts(idleQueries), inFlight: inFlightQuery.queryFn.mock.calls.length })
    .toEqual({ idle: [1], inFlight: 2 })
  inFlightQuery.unsubscribe()
  stopObserving(idleQueries)
  view.unmount()
})

it('refreshes each account query once after a cursorless stream closes and reopens', async () => {
  stubVisibility()
  const client = useRealQueryClient()
  let closeFirstStream!: () => void
  let openSecondStream!: (response: Response) => void
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(ticketResponse('first'))
    .mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(readyFrame))
        closeFirstStream = () => controller.close()
      },
    })))
    .mockResolvedValueOnce(ticketResponse('second'))
    .mockReturnValueOnce(new Promise<Response>((resolve) => { openSecondStream = resolve }))
  vi.stubGlobal('fetch', fetchMock)
  const view = render(<AccountEventConnection />)
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  await settle()
  const queries = observeAccountQueries(client)
  closeFirstStream()
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4), { timeout: 3000 })
  await waitFor(() => expect(client.isFetching()).toBe(0))
  const beforeOpen = refreshCounts(queries)
  await settle(2)
  openSecondStream(idleStream())
  await settle()
  await waitFor(() => expect(client.isFetching()).toBe(0))
  expect({ beforeOpen, afterOpen: refreshCounts(queries) }).toEqual({ beforeOpen: [0, 0, 0], afterOpen: [1, 1, 1] })
  stopObserving(queries)
  view.unmount()
})

function ticketResponse(ticket: string) {
  return new Response(JSON.stringify({ ticket, apiBase: 'https://api.example.test' }))
}

function idleStream() {
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new TextEncoder().encode(readyFrame)) },
  }))
}

function settle(milliseconds = 0) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

function stubVisibility() {
  let visibility: DocumentVisibilityState = 'visible'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
  return (next: DocumentVisibilityState) => {
    visibility = next
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
  }
}

function useRealQueryClient() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClientState.current = client
  return client
}

function observeAccountQueries(
  client: QueryClient,
  queryKeys: readonly (readonly unknown[])[] = [profileKeys.detail(), habitKeys.list({ date: 'today' }), habitKeys.count()],
) {
  return queryKeys.map((queryKey) => {
    client.setQueryData(queryKey, 'before return', { updatedAt: Date.now() - 60_000 })
    const queryFn = vi.fn(async () => 'after return')
    const unsubscribe = new QueryObserver(client, { queryKey, queryFn, staleTime: Infinity }).subscribe(() => {})
    return { queryFn, unsubscribe }
  })
}

function observeInFlightQuery(client: QueryClient, queryKey: readonly unknown[]) {
  client.setQueryData(queryKey, 'before return', { updatedAt: Date.now() - 60_000 })
  let settle!: (data: string) => void
  const queryFn = vi.fn()
    .mockReturnValueOnce(new Promise<string>((resolve) => { settle = resolve }))
    .mockResolvedValue('after return')
  const observer = new QueryObserver(client, { queryKey, queryFn, staleTime: Infinity })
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

function observeStaleQueries(client: QueryClient, queryKeys: readonly (readonly unknown[])[]) {
  return queryKeys.map((queryKey) => {
    client.setQueryData(queryKey, 'before return', { updatedAt: Date.now() - 600_000 })
    const queryFn = vi.fn(async () => 'after return')
    const unsubscribe = new QueryObserver(client, { queryKey, queryFn, refetchOnMount: false }).subscribe(() => {})
    return { queryFn, unsubscribe }
  })
}

function cursorStream(cursor: boolean) {
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(readyFrame + (cursor ? 'id: epoch.5\nevent: changes\ndata: {"v":1,"changes":[]}\n\n' : '')))
    },
  }))
}

it('stops requesting event tickets after a confirmed refresh rejection', async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const fetchMock = vi.fn((url: string) => Promise.resolve(url === API.events.ticket
    ? Response.json({ error: 'Unauthorized' }, { status: 401, headers: buildSessionRefreshHeaders(true) })
    : Response.json({ expiresAt: null, refreshFailed: true }, { status: 401 })))
  vi.stubGlobal('fetch', fetchMock)
  vi.useFakeTimers()
  const view = render(<AccountEventConnection />)
  try {
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    for (const delay of [2000, 4000, 8000, 16000, 30000]) {
      await act(async () => { await vi.advanceTimersByTimeAsync(delay) })
    }
    expect(fetchMock.mock.calls.filter(([url]) => url === API.events.ticket)).toHaveLength(1)
    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: false, sessionRefreshFailed: true })
  } finally {
    view.unmount()
    vi.useRealTimers()
  }
})

it('reopens a visible authenticated stream after a transient ticket refusal recovers', async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const capture = vi.mocked(Sentry.captureException)
  capture.mockClear()
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ ticket: 'recovered-ticket', apiBase: 'https://api.example.test' }))
    .mockResolvedValueOnce(idleStream())
  vi.stubGlobal('fetch', fetchMock)
  vi.useFakeTimers()
  const view = render(<AccountEventConnection />)
  try {
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    await act(async () => { await vi.advanceTimersByTimeAsync(1999) })
    expect(fetchMock).toHaveBeenCalledOnce()
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(fetchMock.mock.calls[1]?.[0]).toBe(API.events.ticket)
    expect(String(fetchMock.mock.calls[2]?.[0])).toMatch(/^https:\/\/api\.example\.test\/api\/events\?ticket=recovered-ticket&since=\d+$/)
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(capture).not.toHaveBeenCalled()
  } finally {
    view.unmount()
    vi.useRealTimers()
  }
})

it.each([401, 429, 500])('handles event ticket status %i at the connection boundary', async (status) => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const capture = vi.mocked(Sentry.captureException)
  capture.mockClear()
  const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status, headers: { 'Retry-After': '60' } }))
  vi.stubGlobal('fetch', fetchMock)
  vi.useFakeTimers()
  const view = render(<AccountEventConnection />)
  try {
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(capture).toHaveBeenCalledTimes(status === 500 ? 1 : 0)
    await act(async () => { await vi.advanceTimersByTimeAsync(59_999) })
    expect(fetchMock).toHaveBeenCalledOnce()
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(capture).toHaveBeenCalledTimes(status === 500 ? 1 : 0)
  } finally {
    view.unmount()
    vi.useRealTimers()
  }
})


it.each(['interrupted read', 'malformed event'])('reconnects after an account stream %s at the Sentry boundary', async (failure) => {
  vi.useFakeTimers()
  vi.mocked(Sentry.captureException).mockClear()
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  let interrupt!: () => void
  const body = new ReadableStream<Uint8Array>({ start(stream) {
    stream.enqueue(new TextEncoder().encode('id: epoch.1\nevent: changes\ndata: {"v":1,"changes":[]}\n\n'))
    interrupt = () => {
      if (failure === 'interrupted read') stream.error(new TypeError('network error'))
      else stream.enqueue(new TextEncoder().encode('id: invalid.1\nevent: changes\ndata: {\n\n'))
    }
  } })
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ ticket: 'ticket', apiBase: 'https://api.example.test' }))
    .mockResolvedValueOnce(new Response(body))
    .mockResolvedValueOnce(Response.json({ ticket: 'ticket', apiBase: 'https://api.example.test' }))
    .mockResolvedValueOnce(idleStream())
  vi.stubGlobal('fetch', fetchMock)
  const view = render(<AccountEventConnection />)
  try {
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    await act(async () => { interrupt(); await vi.advanceTimersByTimeAsync(2000) })
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(new Headers(fetchMock.mock.calls[3]?.[1]?.headers).get('Last-Event-ID')).toBe('epoch.1')
    expect(Sentry.captureException).toHaveBeenCalledTimes(failure === 'interrupted read' ? 0 : 1)
    if (failure === 'malformed event') expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(SyntaxError))
  } finally {
    view.unmount()
    vi.useRealTimers()
  }
})

it('closes the stream when an unloading page turns hidden and reopens when it shows again, without a Sentry error', async () => {
  vi.useFakeTimers()
  vi.mocked(Sentry.captureException).mockClear()
  const setVisibility = stubVisibility()
  let interrupt!: () => void
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ ticket: 'ticket', apiBase: 'https://api.example.test' }))
    .mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({ start(stream) {
      stream.enqueue(new TextEncoder().encode('event: ready\ndata: {"connectionId":"current"}\n\n'))
      interrupt = () => stream.error(new TypeError('network error'))
    } })))
    .mockResolvedValueOnce(Response.json({ ticket: 'ticket', apiBase: 'https://api.example.test' }))
    .mockResolvedValueOnce(idleStream())
  vi.stubGlobal('fetch', fetchMock)
  const view = render(<AccountEventConnection />)
  try {
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    const signal = fetchMock.mock.calls[1]?.[1]?.signal as AbortSignal
    expect(getAccountEventOrigin()).toBe('current')
    await act(async () => { setVisibility('hidden'); interrupt(); await vi.advanceTimersByTimeAsync(30_000) })
    expect(signal.aborted).toBe(true)
    expect(getAccountEventOrigin()).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(Sentry.captureException).not.toHaveBeenCalled()
    await act(async () => { setVisibility('visible'); await vi.advanceTimersByTimeAsync(0) })
    expect(fetchMock).toHaveBeenCalledTimes(4)
    view.unmount()
    await act(async () => { setVisibility('visible'); await vi.advanceTimersByTimeAsync(30_000) })
    expect(fetchMock).toHaveBeenCalledTimes(4)
  } finally {
    view.unmount()
    vi.useRealTimers()
  }
})


it('aborts a pending ticket on pagehide and reconnects when the page is restored', async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  vi.mocked(Sentry.captureException).mockClear()
  let requestSignal: AbortSignal | null | undefined
  const fetchMock = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
    requestSignal = init?.signal
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new TypeError('Failed to fetch')), { once: true })
    })
  })
  vi.stubGlobal('fetch', fetchMock)
  const view = render(<AccountEventConnection />)
  try {
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
    act(() => { window.dispatchEvent(new Event('pagehide')) })
    expect(requestSignal?.aborted).toBe(true)
    await act(async () => { await Promise.resolve() })
    expect(Sentry.captureException).not.toHaveBeenCalled()
    act(() => { window.dispatchEvent(new Event('pageshow')) })
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  } finally { view.unmount() }
})

it.each(['Failed to fetch', 'Load failed', 'Network request failed'])('retries an offline browser stream without reporting %s', async (message) => {
  vi.useFakeTimers()
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  vi.mocked(Sentry.captureException).mockClear()
  const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError(message)).mockImplementation(() => new Promise(() => {}))
  vi.stubGlobal('fetch', fetchMock)
  const view = render(<AccountEventConnection />)
  try {
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(Sentry.captureException).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(Sentry.captureException).not.toHaveBeenCalled()
  } finally {
    view.unmount()
    vi.useRealTimers()
  }
})

it.each([
  { name: 'reads restored data once more and its own reads never when the server replays', replayed: true, change: false, reads: [1, 0, 0] },
  { name: 'reads the data of a replayed change again', replayed: true, change: true, reads: [1, 0, 1] },
  { name: 'reads everything again when the server promises nothing', replayed: false, change: false, reads: [1, 1, 1] },
])('$name', async ({ replayed, change, reads }) => {
  stubVisibility()
  const client = useRealQueryClient()
  const restored = observeReadAt(client, goalKeys.list({}), performance.timeOrigin - 1000)
  const own = observeReadAt(client, habitKeys.count(), Date.now() - 1)
  const changed = observeReadAt(client, notificationKeys.lists(), Date.now() - 1)
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(ticketResponse('first'))
    .mockResolvedValueOnce(replayStream(replayed, change))
  vi.stubGlobal('fetch', fetchMock)
  const view = render(<AccountEventConnection />)
  try {
    await waitFor(() => expect(restored.queryFn).toHaveBeenCalledTimes(1))
    await settle(20)
    expect(refreshCounts([restored, own, changed])).toEqual(reads)
    const age = Number((fetchMock.mock.calls[1]?.[0] as URL).searchParams.get('since'))
    expect(age).toBeGreaterThan(0)
    expect(age).toBeLessThanOrEqual(Math.ceil(Date.now() - performance.timeOrigin))
  } finally {
    stopObserving([restored, own, changed])
    view.unmount()
  }
})

it('covers the same start again when the tab comes back without an event id', async () => {
  const setVisibility = stubVisibility()
  const client = useRealQueryClient()
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(ticketResponse('first'))
    .mockResolvedValueOnce(replayStream(true, false))
    .mockResolvedValueOnce(ticketResponse('second'))
    .mockResolvedValueOnce(replayStream(true, false))
  vi.stubGlobal('fetch', fetchMock)
  const view = render(<AccountEventConnection />)
  await waitFor(() => expect(getAccountEventOrigin()).toBe('current'))
  const own = observeReadAt(client, habitKeys.count(), Date.now() - 1)
  try {
    setVisibility('hidden')
    expect(getAccountEventOrigin()).toBeNull()
    await settle(5)
    setVisibility('visible')
    await waitFor(() => expect(getAccountEventOrigin()).toBe('current'))
    await settle(20)
    const [first, second] = [1, 3].map((call) => Number((fetchMock.mock.calls[call]?.[0] as URL).searchParams.get('since')))
    expect(second).toBeGreaterThan(first ?? Infinity)
    expect(own.queryFn).not.toHaveBeenCalled()
  } finally {
    own.unsubscribe()
    view.unmount()
  }
})

function observeReadAt(client: QueryClient, queryKey: readonly unknown[], updatedAt: number) {
  client.setQueryData(queryKey, 'first read', { updatedAt })
  const queryFn = vi.fn(async () => 'second read')
  const unsubscribe = new QueryObserver(client, { queryKey, queryFn, staleTime: Infinity }).subscribe(() => {})
  return { queryFn, unsubscribe }
}

function replayStream(replayed: boolean, change: boolean) {
  const ready = `event: ready\ndata: ${JSON.stringify({ connectionId: 'current', ...(replayed ? { replayed } : {}) })}\n\n`
  const changes = [{ kind: 'notification', op: 'create', ids: ['123e4567-e89b-42d3-a456-426614174000'] }]
  const frame = change ? `id: epoch.1\nevent: changes\ndata: ${JSON.stringify({ v: 1, changes })}\n\n` : ''
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new TextEncoder().encode(ready + frame)) },
  }))
}
