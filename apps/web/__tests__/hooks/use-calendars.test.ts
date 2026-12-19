import { useAuthStore } from '@/stores/auth-store'
import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
import { renderHook, waitFor, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import React from 'react'
import { useCalendars, useSetSelectedCalendars } from '@/hooks/use-calendars'
import { calendarKeys, profileKeys } from '@orbit/shared/query'
import type { UserCalendar } from '@orbit/shared/types/calendar'

const getUserCalendars = vi.fn()
const setSelectedCalendars = vi.fn()

vi.mock('@/lib/actions/calendar', () => ({
  getUserCalendars: () => getUserCalendars(),
  setSelectedCalendars: (calendarIds: string[]) => setSelectedCalendars(calendarIds),
}))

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

beforeEach(() => {
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
})

describe('useCalendars', () => {
  beforeEach(() => {
    getUserCalendars.mockReset()
    setSelectedCalendars.mockReset()
  })

  it('loads and parses the calendars from the action', async () => {
    const calendars = [buildCalendar(), buildCalendar({ id: 'cal-2', name: 'Work', primary: false })]
    getUserCalendars.mockResolvedValueOnce(calendars)

    const { Wrapper } = createWrapper()
    const { result } = renderHook(() => useCalendars(), { wrapper: Wrapper })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(result.current.data).toEqual(calendars)
    expect(getUserCalendars).toHaveBeenCalledTimes(1)
  })

  it('does not fetch while disabled', () => {
    const { Wrapper } = createWrapper()
    renderHook(() => useCalendars({ enabled: false }), { wrapper: Wrapper })

    expect(getUserCalendars).not.toHaveBeenCalled()
  })

  it('returns an empty list instead of an error when Google is not connected', async () => {
    getUserCalendars.mockRejectedValueOnce(
      new Error('Google Calendar connection expired. Please reconnect.'),
    )

    const { Wrapper } = createWrapper()
    const { result } = renderHook(() => useCalendars(), { wrapper: Wrapper })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(result.current.data).toEqual([])
    expect(result.current.isError).toBe(false)
  })

  it('still surfaces unrelated failures as errors', async () => {
    getUserCalendars.mockRejectedValueOnce(new Error('network exploded'))

    const { Wrapper } = createWrapper()
    const { result } = renderHook(() => useCalendars(), { wrapper: Wrapper })

    await waitFor(() => expect(result.current.isError).toBe(true))
  })
})

describe('useSetSelectedCalendars', () => {
  beforeEach(() => {
    getUserCalendars.mockReset()
    setSelectedCalendars.mockReset()
  })

  it('sends the ids of every synced calendar after applying the toggle', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    client.setQueryData<UserCalendar[]>(calendarKeys.calendars(), [
      buildCalendar({ id: 'cal-1', isSynced: true }),
      buildCalendar({ id: 'cal-2', isSynced: false }),
    ])

    setSelectedCalendars.mockResolvedValueOnce(undefined)

    const { Wrapper } = createWrapper(client)
    const { result } = renderHook(() => useSetSelectedCalendars(), { wrapper: Wrapper })

    await act(async () => {
      await result.current.mutateAsync({ id: 'cal-2', isSynced: true })
    })

    expect(setSelectedCalendars).toHaveBeenCalledWith(['cal-1', 'cal-2'])
  })

  it('optimistically flips isSynced for the toggled calendar', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    client.setQueryData<UserCalendar[]>(calendarKeys.calendars(), [
      buildCalendar({ id: 'cal-1', isSynced: true }),
    ])

    let resolveRequest: () => void = () => {}
    setSelectedCalendars.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        resolveRequest = resolve
      }),
    )

    const { Wrapper } = createWrapper(client)
    const { result } = renderHook(() => useSetSelectedCalendars(), { wrapper: Wrapper })

    act(() => {
      result.current.mutate({ id: 'cal-1', isSynced: false })
    })

    await waitFor(() => {
      const cached = client.getQueryData<UserCalendar[]>(calendarKeys.calendars())
      expect(cached?.[0]?.isSynced).toBe(false)
    })

    act(() => {
      resolveRequest()
    })
  })

  it('rolls back the optimistic update when the request fails', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    client.setQueryData<UserCalendar[]>(calendarKeys.calendars(), [
      buildCalendar({ id: 'cal-1', isSynced: true }),
    ])

    setSelectedCalendars.mockRejectedValueOnce(new Error('boom'))

    const { Wrapper } = createWrapper(client)
    const { result } = renderHook(() => useSetSelectedCalendars(), { wrapper: Wrapper })

    await act(async () => {
      try {
        await result.current.mutateAsync({ id: 'cal-1', isSynced: false })
      } catch {
        void 0
      }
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
    setSelectedCalendars.mockResolvedValueOnce(undefined)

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
