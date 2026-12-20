import { useAuthStore } from '@/stores/auth-store'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => (await import('@/__tests__/support/server-api')).signedInCookies('account-a') }))
import { renderHook, waitFor, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import React from 'react'
import { useCalendars, useSetSelectedCalendars } from '@/hooks/use-calendars'
import { API } from '@orbit/shared/api'
import { calendarKeys, profileKeys } from '@orbit/shared/query'
import type { UserCalendar } from '@orbit/shared/types/calendar'
import { stubUpstream, type UpstreamRequest } from '@/__tests__/support/server-api'

let requests: UpstreamRequest[]
let respond: () => Response | Promise<Response>

function createWrapper(queryClient?: QueryClient) {
  const client =
    queryClient ??
    new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })

  function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client }, children)
  }

  return { Wrapper, client }
}

function buildCalendar(overrides: Partial<UserCalendar> = {}): UserCalendar {
  return {
    id: 'cal-1',
    name: 'Personal',
    accessRole: 'owner',
    primary: true,
    backgroundColor: '#C4530F',
    isSynced: true,
    ...overrides,
  }
}

function holdResponse() {
  let release!: (response: Response) => void
  const response = new Promise<Response>((resolve) => { release = resolve })
  respond = () => response
  return release
}

beforeEach(() => {
  respond = () => new Response(null, { status: 204 })
  requests = stubUpstream(() => respond())
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useCalendars', () => {
  it('loads and parses the calendars from the action', async () => {
    const calendars = [buildCalendar(), buildCalendar({ id: 'cal-2', name: 'Work', primary: false })]
    respond = () => Response.json(calendars)

    const { Wrapper } = createWrapper()
    const { result } = renderHook(() => useCalendars(), { wrapper: Wrapper })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(result.current.data).toEqual(calendars)
    expect(requests).toEqual([{ method: 'GET', path: API.calendar.calendars, body: null }])
  })

  it('does not fetch while disabled', () => {
    const { Wrapper, client } = createWrapper()
    renderHook(() => useCalendars({ enabled: false }), { wrapper: Wrapper })

    expect(client.getQueryState(calendarKeys.calendars())).toMatchObject({ fetchStatus: 'idle', dataUpdateCount: 0 })
  })

  it('returns an empty list instead of an error when Google is not connected', async () => {
    respond = () => Response.json({ error: 'Google Calendar connection expired. Please reconnect.' }, { status: 400 })

    const { Wrapper } = createWrapper()
    const { result } = renderHook(() => useCalendars(), { wrapper: Wrapper })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(result.current.data).toEqual([])
    expect(result.current.isError).toBe(false)
  })

  it('still surfaces unrelated failures as errors', async () => {
    respond = () => Response.json({ error: 'network exploded' }, { status: 500 })

    const { Wrapper } = createWrapper()
    const { result } = renderHook(() => useCalendars(), { wrapper: Wrapper })

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error?.message).toBe('network exploded')
  })
})

describe('useSetSelectedCalendars', () => {
  it('sends the ids of every synced calendar after applying the toggle', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    client.setQueryData<UserCalendar[]>(calendarKeys.calendars(), [
      buildCalendar({ id: 'cal-1', isSynced: true }),
      buildCalendar({ id: 'cal-2', isSynced: false }),
    ])

    const { Wrapper } = createWrapper(client)
    const { result } = renderHook(() => useSetSelectedCalendars(), { wrapper: Wrapper })

    await act(async () => {
      await result.current.mutateAsync({ id: 'cal-2', isSynced: true })
    })

    expect(requests).toEqual([{ method: 'PUT', path: API.calendar.selectedCalendars, body: { calendarIds: ['cal-1', 'cal-2'] } }])
  })

  it('optimistically flips isSynced for the toggled calendar', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    client.setQueryData<UserCalendar[]>(calendarKeys.calendars(), [
      buildCalendar({ id: 'cal-1', isSynced: true }),
    ])

    const release = holdResponse()

    const { Wrapper } = createWrapper(client)
    const { result } = renderHook(() => useSetSelectedCalendars(), { wrapper: Wrapper })

    act(() => {
      result.current.mutate({ id: 'cal-1', isSynced: false })
    })

    await waitFor(() => {
      const cached = client.getQueryData<UserCalendar[]>(calendarKeys.calendars())
      expect(cached?.[0]?.isSynced).toBe(false)
    })

    await waitFor(() => expect(requests).toHaveLength(1))
    await act(async () => {
      release(new Response(null, { status: 204 }))
    })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
  })

  it('rolls back the optimistic update when the request fails', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    client.setQueryData<UserCalendar[]>(calendarKeys.calendars(), [
      buildCalendar({ id: 'cal-1', isSynced: true }),
    ])

    respond = () => Response.json({ error: 'boom' }, { status: 500 })

    const { Wrapper } = createWrapper(client)
    const { result } = renderHook(() => useSetSelectedCalendars(), { wrapper: Wrapper })

    await act(async () => {
      await expect(result.current.mutateAsync({ id: 'cal-1', isSynced: false })).rejects.toThrow('boom')
    })

    await waitFor(() => {
      const cached = client.getQueryData<UserCalendar[]>(calendarKeys.calendars())
      expect(cached?.[0]?.isSynced).toBe(true)
    })
  })

  it('invalidates every calendar query after a successful toggle', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    client.setQueryData<UserCalendar[]>(calendarKeys.calendars(), [
      buildCalendar({ id: 'cal-1', isSynced: true }),
    ])
    client.setQueryData(calendarKeys.all, {})
    client.setQueryData(calendarKeys.syncSuggestions(), [])
    client.setQueryData(profileKeys.detail(), {})
    let reads = 0
    new QueryObserver(client, { queryKey: calendarKeys.syncSuggestions(), queryFn: () => { reads += 1; return new Promise<never>(() => {}) }, staleTime: Infinity }).subscribe(() => {})

    const { Wrapper } = createWrapper(client)
    const { result } = renderHook(() => useSetSelectedCalendars(), { wrapper: Wrapper })

    await act(async () => {
      await result.current.mutateAsync({ id: 'cal-1', isSynced: false })
    })

    const invalidated = client.getQueryCache().getAll().filter((query) => query.state.isInvalidated).map((query) => query.queryKey)
    expect(invalidated).toEqual([calendarKeys.calendars(), calendarKeys.all, calendarKeys.syncSuggestions()])
    expect(reads).toBe(1)
  })
})
