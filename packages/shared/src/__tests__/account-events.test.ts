import { describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryObserver } from '@tanstack/query-core'
import { createAccountEventParser, consumeAccountEventStream } from '../query/account-event-stream'
import {
  accountChangeQueryKeys, applyAccountEvent, invalidateAccountEvent, invalidateAccountQueriesAtFailure, invalidateAccountQueriesBefore,
} from '../query/account-events'
import { goalKeys, habitKeys, notificationKeys, profileKeys } from '../query/keys'
import { createApiClientError } from '../utils/error-utils'

const habitId = '123e4567-e89b-42d3-a456-426614174000'
const appStart = { startedAt: 0, firstReadAt: 0 }
const readyFrame = 'event: ready\ndata: {"connectionId":"own"}\n\n'
const payload = { v: 1 as const, changes: [{ kind: 'habitLog' as const, op: 'create' as const, ids: [habitId], dates: ['2026-09-26'] }], origin: 'own' }

describe('account events', () => {
  it('parses split SSE frames and ignores heartbeats', () => {
    const parser = createAccountEventParser()
    expect(parser.feed(': heartbeat\n\n' + 'event: ready\ndata: {"connectionId":"own"}\r')).toEqual([])
    expect(parser.feed('\n\r\nid: epoch.1\nevent: changes\ndata: ' + JSON.stringify(payload) + '\n\n')).toEqual([
      { type: 'ready', connectionId: 'own', replayed: false, id: null },
      { type: 'changes', payload, id: 'epoch.1' },
    ])
  })

  it('reads a conversation event and drops an event name that it does not know, as the installed apps drop the conversation event', () => {
    const parser = createAccountEventParser()
    const turn = { v: 1, changes: [{ kind: 'conversation', op: 'create', ids: [habitId] }], origin: 'other' }
    expect(parser.feed(`id: epoch.2\nevent: conversation\ndata: ${JSON.stringify(turn)}\n\nid: epoch.3\nevent: later\ndata: ${JSON.stringify(turn)}\n\n`))
      .toEqual([{ type: 'conversation', payload: turn, id: 'epoch.2' }])
    expect(parser.feed('id: epoch.4\nevent: conversation\ndata: {"v":2}\n\n')).toEqual([])
  })

  it('reads the newest turns for a conversation event of another device and reads no account data for it', () => {
    const client = new QueryClient()
    client.setQueryData(habitKeys.list({ date: 'today' }), 'habits')
    client.setQueryData(profileKeys.detail(), 'profile')
    const staleAccountReads = () => client.getQueryCache().findAll().filter(query => query.state.isInvalidated).length
    const sync = vi.fn()
    const conversation = (origin: string) => ({ type: 'conversation' as const, id: 'epoch.5',
      payload: { v: 1 as const, changes: [{ kind: 'conversation', op: 'create', ids: [habitId] }], origin } })
    applyAccountEvent(client, conversation('own'), 'own', sync)
    expect(sync).not.toHaveBeenCalled()
    applyAccountEvent(client, conversation('other'), 'own', sync)
    expect(sync).toHaveBeenCalledTimes(1)
    expect(staleAccountReads(), 'a message of another device reads no account data').toBe(0)
    applyAccountEvent(client, { type: 'ready', connectionId: 'own', replayed: false, id: null }, 'own', sync)
    expect(sync).toHaveBeenCalledTimes(2)
    expect(staleAccountReads()).toBe(0)
    applyAccountEvent(client, { type: 'resync', payload: { v: 1, changes: [] }, id: null }, 'own', sync)
    expect(sync).toHaveBeenCalledTimes(3)
    expect(staleAccountReads()).toBe(2)
    client.clear()
  })

  it('maps notifications and skips events from the same connection', () => {
    expect(accountChangeQueryKeys({ kind: 'notification', op: 'create', ids: [habitId] })).toContainEqual(notificationKeys.all)
    const client = new QueryClient()
    const invalidateQueries = vi.spyOn(client, 'invalidateQueries').mockResolvedValue()
    invalidateAccountEvent(client, { type: 'changes', payload }, 'own')
    expect(invalidateQueries).not.toHaveBeenCalled()
    invalidateAccountEvent(client, { type: 'changes', payload }, 'other')
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: habitKeys.all })
    expect(accountChangeQueryKeys({ kind: 'futureKind', op: 'update', ids: [] })).toContainEqual(habitKeys.all)
  })

  it('applies the saved General list choice before fetching the account again', () => {
    const client = new QueryClient()
    client.setQueryData(profileKeys.detail(), { language: 'en', showGeneralOnToday: true })
    const parser = createAccountEventParser()
    const update = { v: 1, origin: 'other', changes: [{ kind: 'profile', op: 'update', ids: [habitId], showGeneralOnToday: false }] }
    const [event] = parser.feed(`id: epoch.1\nevent: changes\ndata: ${JSON.stringify(update)}\n\n`)

    expect(event?.type).toBe('changes')
    if (event) applyAccountEvent(client, event, 'own', () => {})
    expect(client.getQueryData(profileKeys.detail())).toEqual({ language: 'en', showGeneralOnToday: false })
    expect(client.getQueryState(profileKeys.detail())?.isInvalidated).toBe(true)
    client.clear()
  })

  it('refreshes cached account data from before mount without fetching fresh data again', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const mountedAt = Date.now() - 500
    const oldKey = habitKeys.list({ date: 'today' })
    const freshKey = goalKeys.list({ status: 'active' })
    client.setQueryData(oldKey, 'old', { updatedAt: mountedAt - 1 })
    client.setQueryData(freshKey, 'fresh', { updatedAt: mountedAt + 1 })
    const fetchOld = vi.fn(async () => 'changed')
    const fetchFresh = vi.fn(async () => 'fresh')
    const oldObserver = new QueryObserver(client, { queryKey: oldKey, queryFn: fetchOld, staleTime: Infinity })
    const freshObserver = new QueryObserver(client, { queryKey: freshKey, queryFn: fetchFresh, staleTime: Infinity })
    const stopOld = oldObserver.subscribe(() => {})
    const stopFresh = freshObserver.subscribe(() => {})
    expect(fetchOld).not.toHaveBeenCalled()
    expect(fetchFresh).not.toHaveBeenCalled()

    invalidateAccountQueriesBefore(client, mountedAt)
    await vi.waitFor(() => expect(oldObserver.getCurrentResult().data).toBe('changed'))
    invalidateAccountQueriesBefore(client, mountedAt)
    expect(fetchOld).toHaveBeenCalledTimes(1)
    expect(fetchFresh).not.toHaveBeenCalled()
    stopOld()
    stopFresh()
    client.clear()
  })

  it('refreshes an account query fetching at a failed open once that fetch settles or fails', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(habitKeys.count(), 'before failure', { updatedAt: Date.now() - 1000 })
    const fetchIdle = vi.fn(async () => 'after failure')
    const stopIdle = new QueryObserver(client, { queryKey: habitKeys.count(), queryFn: fetchIdle, staleTime: Infinity }).subscribe(() => {})
    const settling = observeHeldQuery(client, profileKeys.detail())
    const failing = observeHeldQuery(client, goalKeys.list({ status: 'active' }))

    invalidateAccountQueriesAtFailure(client, Date.now(), new AbortController().signal)
    await vi.waitFor(() => expect(fetchIdle).toHaveBeenCalledTimes(1))
    expect([settling.queryFn.mock.calls.length, failing.queryFn.mock.calls.length]).toEqual([1, 1])
    settling.release.resolve('before the change')
    failing.release.reject(new Error('network unavailable'))
    await vi.waitFor(() => expect(settling.observer.getCurrentResult().data).toBe('after failure'))
    await vi.waitFor(() => expect(failing.observer.getCurrentResult().data).toBe('after failure'))
    expect([fetchIdle, settling.queryFn, failing.queryFn].map((queryFn) => queryFn.mock.calls.length)).toEqual([1, 2, 2])
    expect(client.getQueryCache().hasListeners()).toBe(false)
    stopIdle()
    settling.unsubscribe()
    failing.unsubscribe()
    client.clear()
  })

  it('leaves a cancelled fetch to its canceller and a fetch that settles after the connection closed', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const cancelled = observeHeldQuery(client, habitKeys.list({ date: 'today' }))
    const closed = observeHeldQuery(client, goalKeys.list({ status: 'active' }))
    const controller = new AbortController()

    invalidateAccountQueriesAtFailure(client, Date.now(), controller.signal)
    await client.cancelQueries({ queryKey: habitKeys.list({ date: 'today' }) })
    controller.abort()
    expect(client.getQueryCache().hasListeners()).toBe(false)
    closed.release.resolve('before the change')
    await vi.waitFor(() => expect(closed.observer.getCurrentResult().data).toBe('before the change'))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect([cancelled.queryFn.mock.calls.length, closed.queryFn.mock.calls.length]).toEqual([1, 1])
    expect(cancelled.observer.getCurrentResult().data).toBe('before failure')
    cancelled.unsubscribe()
    closed.unsubscribe()
    client.clear()
  })

  it('reconnects with the last event id and recovers on resync', async () => {
    const controller = new AbortController()
    const ids: (string | null)[] = []
    const events: string[] = []
    const encoder = new TextEncoder()
    let attempt = 0
    const open = vi.fn(async (_signal: AbortSignal, lastId: string | null) => {
      ids.push(lastId)
      attempt += 1
      const frame = readyFrame + (attempt === 1
        ? `id: epoch.1\nevent: changes\ndata: ${JSON.stringify(payload)}\n\n`
        : 'event: resync\ndata: {"v":1,"changes":[]}\n\n')
      return { ok: true, body: new ReadableStream<Uint8Array>({
        start(stream) { stream.enqueue(encoder.encode(frame)); stream.close() },
      }) }
    })
    vi.useFakeTimers()
    try {
      const running = consumeAccountEventStream({
        appStart,
        open,
        signal: controller.signal,
        onOpen: () => {},
        onReconnect: () => events.push('reconnect'),
        onEvent: (event) => {
          events.push(event.type)
          if (event.type === 'resync') controller.abort()
        },
      })
      await vi.advanceTimersByTimeAsync(1000)
      await running
      expect(ids).toEqual([null, 'epoch.1'])
      expect(events).toEqual(['ready', 'changes', 'reconnect', 'ready', 'resync'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('refreshes queries fetched during a failed first open when the cursorless stream opens', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const controller = new AbortController()
    const oldKey = habitKeys.list({ date: 'today' })
    const freshKey = goalKeys.list({ status: 'active' })
    client.setQueryData(oldKey, 'before connection', { updatedAt: Date.now() - 1000 })
    client.setQueryData(freshKey, 'already fresh', { updatedAt: Date.now() + 10000 })
    const fetchOld = vi.fn(async () => 'after connection')
    const fetchFresh = vi.fn(async () => 'already fresh')
    const stopOld = new QueryObserver(client, { queryKey: oldKey, queryFn: fetchOld, staleTime: Infinity }).subscribe(() => {})
    const stopFresh = new QueryObserver(client, { queryKey: freshKey, queryFn: fetchFresh, staleTime: Infinity }).subscribe(() => {})
    const open = vi.fn()
      .mockRejectedValueOnce(new Error('ticket unavailable'))
      .mockResolvedValueOnce(closedStream())
    vi.useFakeTimers()
    try {
      const running = consumeAccountEventStream({
        appStart,
        open,
        signal: controller.signal,
        onEvent: () => {},
        onReconnect: () => {},
        onOpen: (openedAt) => {
          invalidateAccountQueriesBefore(client, openedAt)
        },
      })
      await vi.advanceTimersByTimeAsync(2000)
      controller.abort()
      await running
    } finally {
      vi.useRealTimers()
    }
    await vi.waitFor(() => expect(fetchOld).toHaveBeenCalledTimes(1))
    expect(fetchFresh).not.toHaveBeenCalled()
    expect(open).toHaveBeenCalledTimes(2)
    stopOld()
    stopFresh()
    client.clear()
  })

  it('reports only the first failed open of a resumed stream, then refreshes when it opens', async () => {
    const open = vi.fn()
      .mockRejectedValueOnce(new Error('ticket unavailable'))
      .mockResolvedValueOnce({ ok: false, body: null })
      .mockResolvedValueOnce(closedStream())
    const calls = await recordStreamCallbacks(open, { resumed: true }, 6000)
    expect(open).toHaveBeenCalledTimes(3)
    expect(calls).toEqual(['failure', 'open', 'reconnect'])
  })

  it('does not report a failed first open before the stream ever opened', async () => {
    const open = vi.fn()
      .mockRejectedValueOnce(new Error('ticket unavailable'))
      .mockResolvedValueOnce(closedStream())
    const calls = await recordStreamCallbacks(open, {}, 2000)
    expect(open).toHaveBeenCalledTimes(2)
    expect(calls).toEqual(['open', 'reconnect'])
  })

  it('refreshes once for each gap after a cursorless stream closes', async () => {
    const open = vi.fn()
      .mockResolvedValueOnce(closedStream())
      .mockRejectedValueOnce(new Error('ticket unavailable'))
      .mockRejectedValueOnce(new Error('ticket unavailable'))
      .mockResolvedValueOnce(closedStream())
      .mockResolvedValueOnce(closedStream())
    const calls = await recordStreamCallbacks(open, {}, 8500)
    expect(open).toHaveBeenCalledTimes(5)
    expect(calls).toEqual(['open', 'reconnect', 'failure', 'open', 'reconnect', 'open', 'reconnect'])
  })

  it('refreshes a failed reopen with an event id and preserves server replay', async () => {
    const open = vi.fn()
      .mockResolvedValueOnce(closedStream(`id: epoch.1\nevent: changes\ndata: ${JSON.stringify(payload)}\n\n`))
      .mockRejectedValueOnce(new Error('ticket unavailable'))
      .mockResolvedValueOnce(closedStream())
    const calls = await recordStreamCallbacks(open, { resumed: true }, 3000)
    expect(open.mock.calls.map((call) => call[1])).toEqual([null, 'epoch.1', 'epoch.1'])
    expect(calls).toEqual(['open', 'reconnect', 'failure', 'cursor open', 'reconnect'])
  })
})

function observeHeldQuery(client: QueryClient, queryKey: readonly unknown[]) {
  client.setQueryData(queryKey, 'before failure', { updatedAt: Date.now() - 1000 })
  let release!: { resolve: (data: string) => void; reject: (error: Error) => void }
  const queryFn = vi.fn()
    .mockReturnValueOnce(new Promise<string>((resolve, reject) => { release = { resolve, reject } }))
    .mockResolvedValue('after failure')
  const observer = new QueryObserver(client, { queryKey, queryFn, staleTime: Infinity })
  const unsubscribe = observer.subscribe(() => {})
  void observer.refetch()
  return { queryFn, observer, unsubscribe, release }
}

function closedStream(frame = '') {
  return { ok: true, body: new ReadableStream<Uint8Array>({
    start(stream) {
      stream.enqueue(new TextEncoder().encode(readyFrame + frame))
      stream.close()
    },
  }) }
}

async function recordStreamCallbacks(
  open: Parameters<typeof consumeAccountEventStream>[0]['open'],
  options: { resumed?: boolean },
  duration: number,
): Promise<string[]> {
  const controller = new AbortController()
  const calls: string[] = []
  vi.useFakeTimers()
  try {
    const running = consumeAccountEventStream({
      appStart,
      ...options,
      open,
      signal: controller.signal,
      onEvent: () => {},
      onOpen: (_openedAt, hasReplayCursor) => { calls.push(hasReplayCursor ? 'cursor open' : 'open') },
      onFirstFailure: () => { calls.push('failure') },
      onReconnect: () => { calls.push('reconnect') },
    })
    await vi.advanceTimersByTimeAsync(duration)
    controller.abort()
    await running
  } finally {
    vi.useRealTimers()
  }
  return calls
}

it.each([429, 502, 503, 504])('honours a stream %s Retry-After without a 429 failure fan-out', async (status) => {
  vi.useFakeTimers()
  const controller = new AbortController()
  const open = vi.fn().mockResolvedValue(new Response(null, { status, headers: { 'Retry-After': '60' } }))
  const onFirstFailure = vi.fn()
  const onError = vi.fn()
  const running = consumeAccountEventStream({
    appStart, open, resumed: true, signal: controller.signal,
    onEvent: () => {}, onOpen: () => {}, onReconnect: () => {}, onFirstFailure, onError,
  })
  try {
    await vi.advanceTimersByTimeAsync(59_999)
    expect(open).toHaveBeenCalledOnce()
    expect(onFirstFailure).toHaveBeenCalledTimes(status === 429 ? 0 : 1)
    await vi.advanceTimersByTimeAsync(1)
    expect(open).toHaveBeenCalledTimes(2)
    expect(onError).not.toHaveBeenCalled()
  } finally {
    controller.abort()
    await running
    vi.useRealTimers()
  }
})

it('keeps a starting event connection from invalidating pending account reads', async () => {
  vi.useFakeTimers()
  const controller = new AbortController()
  const open = vi.fn().mockRejectedValue(createApiClientError(503, { errorCode: 'UPSTREAM_STARTING' }, 'Unavailable', '5'))
  const onFirstFailure = vi.fn()
  const running = consumeAccountEventStream({
    appStart, open, resumed: true, signal: controller.signal,
    onEvent: () => {}, onOpen: () => {}, onReconnect: () => {}, onFirstFailure,
  })
  try {
    await vi.advanceTimersByTimeAsync(5_000)
    expect(open).toHaveBeenCalledTimes(2)
    expect(onFirstFailure).not.toHaveBeenCalled()
  } finally {
    controller.abort()
    await running
    vi.useRealTimers()
  }
})

it('stops an event connection on a confirmed session rejection without reporting or reconnecting', async () => {
  vi.useFakeTimers()
  const controller = new AbortController()
  const open = vi.fn().mockResolvedValue({ sessionRejected: true })
  const onError = vi.fn()
  const options = { appStart, open, onError, signal: controller.signal, resumed: true,
    onEvent: vi.fn(), onOpen: vi.fn(), onReconnect: vi.fn(), onFirstFailure: vi.fn() }
  const running = consumeAccountEventStream(options)
  try {
    await vi.advanceTimersByTimeAsync(60_000)
    expect(open).toHaveBeenCalledOnce()
    expect(onError).not.toHaveBeenCalled()
    expect(options.onFirstFailure).not.toHaveBeenCalled()
  } finally {
    controller.abort()
    await running
    vi.useRealTimers()
  }
})

it.each(['returned', 'thrown'])('retries an unconfirmed %s unauthorized response without reporting it', async (failure) => {
  vi.useFakeTimers()
  const controller = new AbortController()
  const open = vi.fn()
  if (failure === 'returned') open.mockResolvedValue(new Response(null, { status: 401 }))
  else open.mockRejectedValue(createApiClientError(401, null, 'Unauthorized'))
  const options = { appStart, open, signal: controller.signal, resumed: true,
    onEvent: vi.fn(), onOpen: vi.fn(), onReconnect: vi.fn(), onError: vi.fn(), onFirstFailure: vi.fn() }
  const running = consumeAccountEventStream(options)
  try {
    await vi.advanceTimersByTimeAsync(1999)
    expect(open).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1)
    expect(open).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(3999)
    expect(open).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(open).toHaveBeenCalledTimes(3)
    expect(options.onError).not.toHaveBeenCalled()
    expect(options.onFirstFailure).not.toHaveBeenCalled()
  } finally {
    controller.abort()
    await running
    vi.useRealTimers()
  }
})

it('retries rate limits on the server delay and reports genuine stream failures once per gap', async () => {
  vi.useFakeTimers()
  const controller = new AbortController()
  const failure = new Error('stream unavailable')
  const open = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '60' } }))
    .mockRejectedValue(failure)
  const onError = vi.fn()
  const options = { appStart, open, onError, signal: controller.signal,
    onEvent: vi.fn(), onOpen: vi.fn(), onReconnect: vi.fn() }
  const running = consumeAccountEventStream(options)
  try {
    await vi.advanceTimersByTimeAsync(59_999)
    expect(open).toHaveBeenCalledOnce()
    expect(onError).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(onError).toHaveBeenCalledExactlyOnceWith(failure)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(onError).toHaveBeenCalledOnce()
  } finally {
    controller.abort()
    await running
    vi.useRealTimers()
  }
})

it.each([new TypeError('network error'), new Error('connection reset')])('replays after an interrupted body read without reporting: %s', async (failure) => {
  vi.useFakeTimers()
  const controller = new AbortController()
  let interrupt!: () => void
  const open = vi.fn()
    .mockResolvedValueOnce({ ok: true, body: new ReadableStream<Uint8Array>({ start(stream) {
      stream.enqueue(new TextEncoder().encode(`${readyFrame}id: epoch.1\nevent: changes\ndata: ${JSON.stringify(payload)}\n\n`))
      interrupt = () => stream.error(failure)
    } }) })
    .mockResolvedValueOnce({ ok: true, body: new ReadableStream<Uint8Array>({ start(stream) {
      stream.enqueue(new TextEncoder().encode(readyFrame + 'id: epoch.2\nevent: resync\ndata: {"v":1,"changes":[]}\n\n'))
      controller.signal.addEventListener('abort', () => stream.close(), { once: true })
    } }) })
  const options = { appStart, open, signal: controller.signal, onEvent: vi.fn(), onOpen: vi.fn(), onReconnect: vi.fn(), onError: vi.fn() }
  const running = consumeAccountEventStream(options)
  try {
    await vi.advanceTimersByTimeAsync(0)
    interrupt()
    await vi.advanceTimersByTimeAsync(1999)
    expect(open).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1)
    expect(open).toHaveBeenCalledTimes(2)
    expect(open).toHaveBeenLastCalledWith(controller.signal, 'epoch.1', expect.any(Function))
    expect(options.onEvent.mock.calls.map(([event]) => event.type)).toEqual(['ready', 'changes', 'ready', 'resync'])
    expect(options.onReconnect).toHaveBeenCalledOnce()
    expect(options.onError).not.toHaveBeenCalled()
  } finally {
    controller.abort()
    await running
    vi.useRealTimers()
  }
})

it('cancels a pending body read on unload without reporting or reconnecting', async () => {
  const controller = new AbortController()
  const cancel = vi.fn()
  let close!: () => void
  const body = new ReadableStream<Uint8Array>({ start(stream) {
    stream.enqueue(new TextEncoder().encode(readyFrame))
    close = () => stream.close()
  }, cancel })
  const options = { appStart, signal: controller.signal, open: vi.fn(async () => ({ ok: true, body })),
    onEvent: vi.fn(), onOpen: vi.fn(), onReconnect: vi.fn(), onError: vi.fn() }
  const running = consumeAccountEventStream(options)
  await vi.waitFor(() => expect(options.onOpen).toHaveBeenCalledOnce())
  controller.abort()
  try {
    await vi.waitFor(() => expect(cancel).toHaveBeenCalledOnce())
    await running
    expect(options.onError).not.toHaveBeenCalled()
    expect(options.onReconnect).not.toHaveBeenCalled()
    expect(options.open).toHaveBeenCalledOnce()
  } finally {
    if (!cancel.mock.calls.length) close()
    await running
  }
})

it.each([new Error('event handler failed'), new TypeError('network error')])('reports an event handler exception once per connection gap: %s', async (failure) => {
  vi.useFakeTimers()
  const controller = new AbortController()
  const open = vi.fn().mockResolvedValueOnce(closedStream(`event: changes\ndata: ${JSON.stringify(payload)}\n\n`))
    .mockRejectedValue(failure)
  const options = { appStart, signal: controller.signal, open, onEvent: () => { throw failure },
    onOpen: vi.fn(), onReconnect: vi.fn(), onError: vi.fn() }
  const running = consumeAccountEventStream(options)
  try {
    await vi.advanceTimersByTimeAsync(30_000)
    expect(open.mock.calls.length).toBeGreaterThan(2)
    expect(options.onError).toHaveBeenCalledExactlyOnceWith(failure)
  } finally {
    controller.abort()
    await running
    vi.useRealTimers()
  }
})

it('reports a malformed account event and retries without accepting its cursor', async () => {
  vi.useFakeTimers()
  const controller = new AbortController()
  const failure = new Error('stream unavailable')
  const open = vi.fn().mockResolvedValueOnce(closedStream('id: invalid.1\nevent: changes\ndata: {\n\n'))
    .mockRejectedValue(failure)
  const options = { appStart, signal: controller.signal, open, onEvent: vi.fn(), onOpen: vi.fn(), onReconnect: vi.fn(), onError: vi.fn() }
  const running = consumeAccountEventStream(options)
  try {
    await vi.advanceTimersByTimeAsync(0)
    expect(options.onError).toHaveBeenCalledExactlyOnceWith(expect.any(SyntaxError))
    await vi.advanceTimersByTimeAsync(30_000)
    expect(options.onError).toHaveBeenCalledOnce()
    expect(open).toHaveBeenLastCalledWith(controller.signal, null, expect.any(Function))
    expect(options.onEvent).not.toHaveBeenCalled()
  } finally {
    controller.abort()
    await running
    vi.useRealTimers()
  }
})


it.each([502, 503, 504])('reconnects after a %s stream outage without reporting a handled retry', async (status) => {
  vi.useFakeTimers()
  const controller = new AbortController()
  const onError = vi.fn()
  const onFirstFailure = vi.fn()
  const open = vi.fn().mockResolvedValueOnce(new Response(null, { status }))
    .mockResolvedValueOnce(closedStream())
  const onEvent = vi.fn(() => controller.abort())
  const running = consumeAccountEventStream({ appStart, open, signal: controller.signal, resumed: true,
    onError, onFirstFailure, onEvent, onOpen: vi.fn(), onReconnect: vi.fn() })
  try {
    await vi.advanceTimersByTimeAsync(2000)
    expect(open).toHaveBeenCalledTimes(2)
    expect(onEvent).toHaveBeenCalledOnce()
    expect(onFirstFailure).toHaveBeenCalledOnce()
    expect(onError).not.toHaveBeenCalled()
  } finally {
    controller.abort()
    await running
    vi.useRealTimers()
  }
})

it.each(['Failed to fetch', 'Load failed', 'Network request failed'])('reconnects after the transport rejects with %s', async (message) => {
  vi.useFakeTimers()
  const controller = new AbortController()
  const open = vi.fn().mockRejectedValueOnce(new TypeError(message)).mockResolvedValueOnce(closedStream())
  const onError = vi.fn()
  const running = consumeAccountEventStream({ appStart, open, signal: controller.signal,
    onError, onEvent: vi.fn(), onOpen: vi.fn(), onReconnect: vi.fn() })
  try {
    await vi.advanceTimersByTimeAsync(2000)
    expect(open).toHaveBeenCalledTimes(2)
    expect(onError).not.toHaveBeenCalled()
  } finally {
    controller.abort()
    await running
    vi.useRealTimers()
  }
})

describe('a stream that covers the start of the app', () => {
  const now = 1_000_000
  const start = { startedAt: now - 800, firstReadAt: now - 300 }

  it.each([
    { name: 'reads once when the server replays each change since the start', replayed: true, travel: 100, reads: { restored: 1, own: 0 } },
    { name: 'reads again when the server promises nothing', replayed: false, travel: 100, reads: { restored: 1, own: 1 } },
    { name: 'reads again when the request travelled longer than the time before the first read', replayed: true, travel: 501, reads: { restored: 1, own: 1 } },
  ])('$name', async ({ replayed, travel, reads }) => {
    await withStream({ start, replayed, travel }, async ({ client, ready }) => {
      const restored = observeRead(client, goalKeys.list({}), start.startedAt - 1)
      const own = observeRead(client, habitKeys.count(), start.firstReadAt + 1)
      await ready()
      expect({ restored: restored.mock.calls.length, own: own.mock.calls.length }).toEqual(reads)
    })
  })

  it('reads the data of a replayed change again', async () => {
    const change = `id: epoch.7\nevent: changes\ndata: ${JSON.stringify({ v: 1, changes: [{ kind: 'notification', op: 'create', ids: [habitId] }] })}\n\n`
    await withStream({ start, replayed: true, travel: 100, frames: change }, async ({ client, ready }) => {
      const changed = observeRead(client, notificationKeys.lists(), start.firstReadAt + 1)
      const unchanged = observeRead(client, habitKeys.count(), start.firstReadAt + 1)
      await ready()
      expect([changed.mock.calls.length, unchanged.mock.calls.length]).toEqual([1, 0])
    })
  })

  it('reads a profile past its stale time again, because no change event tells that its AI usage started over', async () => {
    const early = { startedAt: now - 500_000, firstReadAt: now - 499_000 }
    await withStream({ start: early, replayed: true, travel: 100 }, async ({ client, ready }) => {
      const profile = observeRead(client, profileKeys.detail(), early.firstReadAt + 1)
      const habits = observeRead(client, habitKeys.count(), early.firstReadAt + 1)
      await ready()
      expect([profile.mock.calls.length, habits.mock.calls.length]).toEqual([1, 0])
    })
  })

  it('sends the age of the app until an event id replaces it', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    const controller = new AbortController()
    const ages: (number | null)[] = []
    const open = vi.fn(async (_signal: AbortSignal, _lastEventId: string | null, readAge: () => number | null) => {
      await new Promise((resolve) => setTimeout(resolve, 50))
      ages.push(readAge())
      return closedStream(ages.length === 2 ? `id: epoch.1\nevent: changes\ndata: ${JSON.stringify(payload)}\n\n` : '')
    })
    const running = consumeAccountEventStream({ appStart: start, open, signal: controller.signal,
      onEvent: () => {}, onOpen: () => {}, onReconnect: () => {} })
    try {
      await vi.advanceTimersByTimeAsync(2500)
      expect(ages).toEqual([850, 1900, null])
    } finally {
      controller.abort()
      await vi.advanceTimersByTimeAsync(50)
      await running
      vi.useRealTimers()
    }
  })

  it('sends no age when the clock moved back before the start', async () => {
    const controller = new AbortController()
    const ages: (number | null)[] = []
    await consumeAccountEventStream({
      appStart: { startedAt: Date.now() + 60_000, firstReadAt: Date.now() + 60_000 },
      signal: controller.signal,
      open: async (_signal, _lastEventId, readAge) => {
        ages.push(readAge())
        controller.abort()
        return closedStream()
      },
      onEvent: () => {}, onOpen: () => {}, onReconnect: () => {},
    })
    expect(ages).toEqual([null])
  })

  function observeRead(client: QueryClient, queryKey: readonly unknown[], updatedAt: number) {
    client.setQueryData(queryKey, 'first read', { updatedAt })
    const queryFn = vi.fn(async () => 'second read')
    new QueryObserver(client, { queryKey, queryFn, staleTime: Infinity }).subscribe(() => {})
    return queryFn
  }

  async function withStream(
    { start: streamStart, replayed, travel, frames = '' }: { start: typeof start; replayed: boolean; travel: number; frames?: string },
    check: (stream: { client: QueryClient; ready: () => Promise<void> }) => Promise<void>,
  ) {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const controller = new AbortController()
    const stream = { running: Promise.resolve() }
    const ready = async () => {
      stream.running = consumeAccountEventStream({
        appStart: streamStart,
        signal: controller.signal,
        open: async (_signal, _lastEventId, readAge) => {
          readAge()
          await new Promise((resolve) => setTimeout(resolve, travel))
          return { ok: true, body: new ReadableStream<Uint8Array>({
            start(stream) {
              stream.enqueue(new TextEncoder().encode(
                `event: ready\ndata: ${JSON.stringify({ connectionId: 'own', ...(replayed ? { replayed } : {}) })}\n\n${frames}`,
              ))
            },
          }) }
        },
        onOpen: (coveredSince, hasReplayCursor) => invalidateAccountQueriesBefore(client, coveredSince, hasReplayCursor),
        onEvent: (event) => applyAccountEvent(client, event, 'own', () => {}),
        onReconnect: () => {},
      })
      await vi.advanceTimersByTimeAsync(travel + 10)
    }
    try {
      await check({ client, ready })
    } finally {
      controller.abort()
      await stream.running
      client.clear()
      vi.useRealTimers()
    }
  }
})
