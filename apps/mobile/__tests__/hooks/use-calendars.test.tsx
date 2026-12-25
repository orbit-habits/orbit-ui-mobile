import React from 'react'
import TestRenderer from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onlineManager, QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { calendarKeys, profileKeys } from '@orbit/shared/query'
import type { UserCalendar } from '@orbit/shared/types/calendar'
import { useCalendars, useSetSelectedCalendars } from '@/hooks/use-calendars'
import { clearAllTokens, setToken } from '@/lib/secure-store'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import '@/stores/auth-store'

const calendar = (id: string, isSynced: boolean): UserCalendar => ({ id, name: id, accessRole: 'owner', primary: false, backgroundColor: null, isSynced })
const before = [calendar('cal-1', true), calendar('cal-2', false)]
const toggled = [calendar('cal-1', true), calendar('cal-2', true)]

let client: QueryClient
let requests: { method: string; path: string; body: unknown }[]
let respond: () => Response | Promise<Response>

async function mount<T>(useHook: () => T) {
  const hook = {} as { current: T }
  function Probe() { hook.current = useHook(); return null }
  await TestRenderer.act(() => { TestRenderer.create(<QueryClientProvider client={client}><Probe /></QueryClientProvider>) })
  return hook
}

async function startToggle() {
  client.setQueryData(calendarKeys.calendars(), before)
  const toggle = await mount(useSetSelectedCalendars)
  let release!: (response: Response) => void
  const response = new Promise<Response>((resolve) => { release = resolve })
  respond = () => response
  let pending!: Promise<void>
  await TestRenderer.act(async () => { pending = toggle.current.mutateAsync({ id: 'cal-2', isSynced: true }); await vi.waitFor(() => expect(requests).toHaveLength(1)) })
  expect(client.getQueryData(calendarKeys.calendars())).toEqual(toggled)
  return { pending, release }
}

describe('mobile calendar picker hooks', () => {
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
    onlineManager.setOnline(true)
    client.clear()
    vi.unstubAllGlobals()
    await clearAllTokens()
  })

  it.each([
    { name: 'the served calendars', response: () => Response.json(before), data: before },
    { name: 'an empty list when Google is not connected', response: () => Response.json({ error: 'Google Calendar connection expired. Please reconnect.' }, { status: 400 }), data: [] },
  ])('useCalendars holds $name', async ({ response, data }) => {
    respond = response
    const query = await mount(() => useCalendars())

    await vi.waitFor(async () => { await TestRenderer.act(async () => {}); expect(query.current.isSuccess).toBe(true) })
    expect(client.getQueryData(calendarKeys.calendars())).toEqual(data)
    expect(requests).toEqual([{ method: 'GET', path: API.calendar.calendars, body: null }])
  })

  it('shows the toggle at once, sends every synced id and reads every calendar query again', async () => {
    client.setQueryData(calendarKeys.all, {})
    client.setQueryData(calendarKeys.syncSuggestions(), [])
    client.setQueryData(profileKeys.detail(), {})
    let reads = 0
    new QueryObserver(client, { queryKey: calendarKeys.syncSuggestions(), queryFn: () => { reads += 1; return new Promise<never>(() => {}) }, staleTime: Infinity }).subscribe(() => {})
    const invalidatedKeys = () => client.getQueryCache().getAll().filter((query) => query.state.isInvalidated).map((query) => query.queryKey)
    const { pending, release } = await startToggle()
    expect(requests).toEqual([{ method: 'PUT', path: API.calendar.selectedCalendars, body: { calendarIds: ['cal-1', 'cal-2'] } }])
    expect(invalidatedKeys()).toEqual([])

    await TestRenderer.act(async () => { release(new Response(null, { status: 204 })); await pending })
    expect(invalidatedKeys()).toEqual([calendarKeys.all, calendarKeys.syncSuggestions(), calendarKeys.calendars()])
    expect(reads).toBe(1)
  })

  it('sends the toggled id after a stale read replaced the cache before the write', async () => {
    onlineManager.setOnline(false)
    client.setQueryData(calendarKeys.calendars(), before)
    const toggle = await mount(useSetSelectedCalendars)
    let pending!: Promise<void>
    await TestRenderer.act(async () => { pending = toggle.current.mutateAsync({ id: 'cal-2', isSynced: true }); await vi.waitFor(() => expect(client.getQueryData(calendarKeys.calendars())).toEqual(toggled)) })
    client.setQueryData(calendarKeys.calendars(), before)

    await TestRenderer.act(async () => { onlineManager.setOnline(true); await client.resumePausedMutations(); await pending })
    expect(requests.map((request) => request.body)).toEqual([{ calendarIds: ['cal-1', 'cal-2'] }])
  })

  it('restores the calendars when the save fails', async () => {
    const { pending, release } = await startToggle()

    await TestRenderer.act(async () => { release(Response.json({ error: 'Save failed' }, { status: 500 })); await expect(pending).rejects.toThrow('Save failed') })
    expect(client.getQueryData(calendarKeys.calendars())).toEqual(before)
  })

  it('writes nothing into the next account when the save of the previous account fails late', async () => {
    const { pending, release } = await startToggle()
    const next = [calendar('cal-9', true)]
    await TestRenderer.act(() => { advanceAccountGeneration(); client.setQueryData(calendarKeys.calendars(), next) })

    await TestRenderer.act(async () => { release(Response.json({ error: 'Save failed' }, { status: 500 })); await expect(pending).rejects.toThrow() })
    expect(client.getQueryData(calendarKeys.calendars())).toEqual(next)
  })
})
