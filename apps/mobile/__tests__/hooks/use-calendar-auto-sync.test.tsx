import React from 'react'
import TestRenderer from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider, QueryObserver, type QueryKey } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { calendarKeys, notificationKeys, profileKeys } from '@orbit/shared/query'
import type { CalendarAutoSyncState, CalendarSyncSuggestion } from '@orbit/shared/types/calendar'
import { useCalendarAutoSyncState, useDismissCalendarSuggestion, useRunCalendarSyncNow, useSetCalendarAutoSync } from '@/hooks/use-calendar-auto-sync'
import { clearAllTokens, setToken } from '@/lib/secure-store'
import '@/stores/auth-store'
import { advanceAccountGeneration } from '@/lib/session-epoch'

const state: CalendarAutoSyncState = { enabled: false, status: 'Idle', lastSyncedAt: null, hasGoogleConnection: true }
const suggestion = (id: string): CalendarSyncSuggestion => ({
  id, googleEventId: `gc-${id}`, discoveredAtUtc: '2025-01-01T00:00:00Z',
  event: { id: `event-${id}`, title: `Event ${id}`, description: null, startDate: '2025-01-01', startTime: null, endTime: null, isRecurring: false, recurrenceRule: null, reminders: [] },
})

const targets = [
  {
    name: 'auto-sync toggle', key: calendarKeys.autoSyncState(), sibling: calendarKeys.syncSuggestions(),
    before: state, optimistic: { ...state, enabled: true }, nextAccount: { ...state, hasGoogleConnection: false },
    path: API.calendar.autoSync, body: { enabled: true },
    useSend: () => { const mutation = useSetCalendarAutoSync(); return () => mutation.mutateAsync({ enabled: true }) },
  },
  {
    name: 'suggestion dismissal', key: calendarKeys.syncSuggestions(), sibling: calendarKeys.autoSyncState(),
    before: [suggestion('s-1'), suggestion('s-2')], optimistic: [suggestion('s-2')], nextAccount: [suggestion('s-1'), suggestion('account-b')],
    path: API.calendar.autoSyncDismissSuggestion('s-1'), body: null,
    useSend: () => { const mutation = useDismissCalendarSuggestion(); return () => mutation.mutateAsync({ id: 's-1' }) },
  },
]

let client: QueryClient
let requests: { method: string; path: string; body: unknown }[]
let respond: () => Response | Promise<Response>

function hold() {
  let release!: (response: Response) => void
  const response = new Promise<Response>((resolve) => { release = resolve })
  respond = () => response
  return release
}

async function mount<T>(useHook: () => T) {
  const hook = {} as { current: T }
  function Probe() { hook.current = useHook(); return null }
  await TestRenderer.act(() => { TestRenderer.create(<QueryClientProvider client={client}><Probe /></QueryClientProvider>) })
  return hook
}

function watch(queryKey: QueryKey) {
  let reads = 0
  new QueryObserver(client, { queryKey, queryFn: () => { reads += 1; return new Promise<never>(() => {}) }, staleTime: Infinity }).subscribe(() => {})
  return () => reads
}

const invalidatedKeys = () => client.getQueryCache().getAll().filter((query) => query.state.isInvalidated).map((query) => query.queryKey)

async function startHeld(target: (typeof targets)[number]) {
  client.setQueryData(target.key, target.before)
  const send = await mount(target.useSend)
  const release = hold()
  let pending!: Promise<void>
  await TestRenderer.act(async () => { pending = send.current(); await vi.waitFor(() => expect(requests).toHaveLength(1)) })
  expect(client.getQueryData(target.key)).toEqual(target.optimistic)
  expect(requests).toEqual([{ method: 'PUT', path: target.path, body: target.body }])
  return { pending, release }
}

const failure = (error: string) => Response.json({ error }, { status: 500 })

function useToggle() {
  const mutation = useSetCalendarAutoSync()
  return { isPending: mutation.isPending, send: (turn: number) => mutation.mutateAsync({ enabled: turn === 0 }) }
}

function useDismissal() {
  const mutation = useDismissCalendarSuggestion()
  return { isPending: mutation.isPending, send: (turn: number) => mutation.mutateAsync({ id: `s-${turn + 1}` }) }
}

describe('mobile calendar auto-sync hooks', () => {
  beforeEach(async () => {
    client = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false } } })
    requests = []
    respond = () => new Response(null, { status: 204 })
    await setToken('access-token')
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      requests.push({ method: init?.method ?? 'GET', path: new URL(url).pathname, body: typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : null })
      return Promise.resolve(respond())
    })
  })
  afterEach(async () => {
    client.clear()
    vi.unstubAllGlobals()
    await clearAllTokens()
  })

  it('loads and parses the auto-sync state from the API', async () => {
    const served = { ...state, enabled: true, lastSyncedAt: '2025-01-01T00:00:00Z' }
    respond = () => Response.json(served)
    const query = await mount(() => useCalendarAutoSyncState())

    await vi.waitFor(async () => { await TestRenderer.act(async () => {}); expect(query.current.data).toEqual(served) })
    expect(client.getQueryData(calendarKeys.autoSyncState())).toEqual(served)
    expect(requests).toEqual([{ method: 'GET', path: API.calendar.autoSyncState, body: null }])
  })

  it.each(targets)('shows the $name at once, then reads only that key again', async (target) => {
    client.setQueryData(target.sibling, [])
    client.setQueryData(profileKeys.detail(), {})
    client.setQueryData(target.key, target.before)
    const reads = watch(target.key)
    const { pending, release } = await startHeld(target)
    expect(invalidatedKeys()).toEqual([])

    await TestRenderer.act(async () => { release(new Response(null, { status: 204 })); await pending })
    expect(invalidatedKeys()).toEqual([target.key])
    expect(reads()).toBe(1)
  })

  it.each(targets)('restores the cache when the $name fails', async (target) => {
    const { pending, release } = await startHeld(target)

    await TestRenderer.act(async () => { release(failure('Request refused')); await expect(pending).rejects.toThrow('Request refused') })
    expect(client.getQueryData(target.key)).toEqual(target.before)
  })

  it.each(targets)('leaves the next account cache alone after a late $name failure', async (target) => {
    const { pending, release } = await startHeld(target)
    advanceAccountGeneration()
    client.setQueryData(target.key, target.nextAccount)

    await TestRenderer.act(async () => { release(failure('Account A failure')); await expect(pending).rejects.toThrow('Account A failure') })
    expect(client.getQueryData(target.key)).toEqual(target.nextAccount)
    expect(invalidatedKeys()).toEqual([])
  })

  it.each(targets)('sends no $name after account replacement interrupts query cancellation', async (target) => {
    let finishCancellation: (() => void) | undefined
    vi.spyOn(client, 'cancelQueries').mockImplementationOnce(() => new Promise<void>((resolve) => { finishCancellation = resolve }))
    const send = await mount(target.useSend)
    let pending!: Promise<void>
    await TestRenderer.act(async () => { pending = send.current(); await vi.waitFor(() => expect(finishCancellation).toBeDefined()) })
    advanceAccountGeneration()
    client.setQueryData(target.key, target.nextAccount)

    await TestRenderer.act(async () => { finishCancellation!(); await pending })
    expect(requests).toEqual([])
    expect(client.getQueryData(target.key)).toEqual(target.nextAccount)
  })

  it('reads every calendar and notification query again after Sync now settles', async () => {
    const reached = [calendarKeys.all, calendarKeys.autoSyncState(), calendarKeys.syncSuggestions(), notificationKeys.all, notificationKeys.lists()]
    for (const key of [...reached, profileKeys.detail()]) client.setQueryData(key, {})
    const reads = [watch(calendarKeys.syncSuggestions()), watch(notificationKeys.lists())]
    respond = () => Response.json({ newSuggestions: 2, reconciledHabits: 1, status: 'Idle' })
    const sync = await mount(() => useRunCalendarSyncNow())

    await TestRenderer.act(async () => { await sync.current.mutateAsync() })
    expect(requests).toEqual([{ method: 'POST', path: API.calendar.autoSyncRun, body: null }])
    expect(invalidatedKeys()).toEqual(reached)
    expect(reads.map((read) => read())).toEqual([1, 1])
  })

  it.each([
    { name: 'toggle', useHook: useToggle, status: 204, outcome: 'sent' },
    { name: 'toggle', useHook: useToggle, status: 500, outcome: 'old failure' },
    { name: 'dismissal', useHook: useDismissal, status: 204, outcome: 'sent' },
  ])('lets the next account send a $name while the previous one is pending, which ends as $outcome', async ({ useHook, status, outcome }) => {
    const settle: ((response: Response) => void)[] = []
    respond = () => new Promise((resolve) => { settle.push(resolve) })
    const hook = await mount(useHook)
    const sends: Promise<string>[] = []
    const send = (turn: number) => TestRenderer.act(async () => {
      sends.push(hook.current.send(turn).then(() => 'sent', (error: Error) => error.message))
      await vi.waitFor(() => expect(requests).toHaveLength(turn + 1))
    })
    const finish = (turn: number, response: Response) => TestRenderer.act(async () => {
      settle[turn]!(response)
      await sends[turn]
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    await send(0)
    await vi.waitFor(() => expect(hook.current.isPending).toBe(true))
    await TestRenderer.act(() => { advanceAccountGeneration() })
    await vi.waitFor(() => expect(hook.current.isPending).toBe(false))
    await send(1)
    await vi.waitFor(() => expect(hook.current.isPending).toBe(true))

    await finish(0, status === 204 ? new Response(null, { status }) : failure('old failure'))
    expect(await sends[0]).toBe(outcome)
    expect(hook.current.isPending).toBe(true)
    await finish(1, new Response(null, { status: 204 }))
    await vi.waitFor(() => expect(hook.current.isPending).toBe(false))
  })

  it('retires a pending manual sync without invalidating the next account cache', async () => {
    const release = hold()
    const sync = await mount(() => useRunCalendarSyncNow())
    let first!: Promise<unknown>
    await TestRenderer.act(async () => { first = sync.current.mutateAsync(); await vi.waitFor(() => expect(requests).toHaveLength(1)) })
    await vi.waitFor(() => expect(sync.current.isPending).toBe(true))
    await TestRenderer.act(() => { advanceAccountGeneration() })
    await vi.waitFor(() => expect(sync.current.isPending).toBe(false))
    for (const key of [calendarKeys.syncSuggestions(), notificationKeys.lists()]) client.setQueryData(key, {})

    await TestRenderer.act(async () => { release(Response.json({ newSuggestions: 1, reconciledHabits: 0, status: 'Idle' })); await first })
    expect(invalidatedKeys()).toEqual([])
  })
})
