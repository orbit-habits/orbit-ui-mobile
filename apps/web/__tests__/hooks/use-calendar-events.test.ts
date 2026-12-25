import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { ZodError } from 'zod'
import { createMockCalendarSyncEvent } from '@orbit/shared/__tests__/factories'
import { filterCalendarSyncEventsByDate, isCalendarSyncConnectionActive } from '@orbit/shared/utils'
import { createQueryClient } from '@/lib/query-client'
import { useCalendarEvents } from '@/hooks/use-calendar-events'
import { useCalendarAutoSyncState } from '@/hooks/use-calendar-auto-sync'
import { CalendarSyncBoundary } from '@/components/calendar/calendar-sync-boundary'
import { API } from '@orbit/shared/api'
import { calendarKeys } from '@orbit/shared/query'
import type { CalendarAutoSyncState } from '@orbit/shared/types/calendar'
import { advanceAccountGeneration } from '@/lib/session-epoch'

const mockFetch = vi.fn()
const connectedState: CalendarAutoSyncState = {
  enabled: true,
  status: 'Idle',
  lastSyncedAt: '2026-09-12T09:12:00Z',
  hasGoogleConnection: true,
}
let answerAutoSyncState: () => Promise<Response>
vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
  input === API.calendar.autoSyncState ? answerAutoSyncState() : mockFetch(input, init))

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}))

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client: queryClient }, children)
  }
}

describe('useCalendarEvents', () => {
  beforeEach(() => {
    mockFetch.mockReset()
    answerAutoSyncState = async () => Response.json(connectedState)
  })

  it('asks for no events when the account has no Google connection', async () => {
    answerAutoSyncState = async () => Response.json({ ...connectedState, hasGoogleConnection: false })
    const { result } = renderHook(() => useCalendarEvents({ timeZone: 'UTC' }), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.data).toEqual({ status: 'not-connected' }))
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('still asks for events when the connection state cannot be read', async () => {
    answerAutoSyncState = async () => new Response(null, { status: 500 })
    mockFetch.mockResolvedValue(Response.json([]))
    const { result } = renderHook(() => useCalendarEvents({ timeZone: 'UTC' }), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.data).toEqual({ status: 'connected', events: [] }))
  })

  it('keeps calendar events pending through Retry-After and recovers', async () => {
    vi.useFakeTimers()
    const client = createQueryClient()
    const events = [createMockCalendarSyncEvent()]
    mockFetch.mockResolvedValueOnce(Response.json(null, { status: 429, headers: { 'Retry-After': '60' } }))
      .mockResolvedValue(Response.json(events))
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client }, children)
    const { result, unmount } = renderHook(() => useCalendarEvents({ timeZone: 'UTC' }), { wrapper })
    try {
      await act(async () => { await vi.advanceTimersByTimeAsync(59_999) })
      expect(result.current.isPending).toBe(true)
      expect(result.current.isError).toBe(false)
      expect(mockFetch).toHaveBeenCalledOnce()
      await act(async () => { await vi.advanceTimersByTimeAsync(2) })
      expect(result.current.data).toEqual({ status: 'connected', events })
      expect(result.current.isError).toBe(false)
    } finally {
      unmount()
      client.clear()
      vi.useRealTimers()
    }
  })

  it('returns the connected event list on a successful fetch', async () => {
    const events = [
      createMockCalendarSyncEvent({ id: 'imported', isImported: true, importedHabitId: '4a16a8be-cd9b-4baf-bcaf-ec0ce6d59dfa' }),
      createMockCalendarSyncEvent({ id: 'available', isImported: false }),
    ]
    mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve(events) })
    const { result } = renderHook(() => useCalendarEvents({ timeZone: 'UTC' }), { wrapper: createWrapper() })
    expect(result.current.isFetching).toBe(true)
    await act(async () => { await result.current.refetch({ cancelRefetch: false, throwOnError: true }) })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toEqual({ status: 'connected', events })
    expect(mockFetch.mock.calls[0]?.[0]).toBe(`${API.calendar.events}?includeImported=true`)
  })

  it.each([{}, [{ id: 1 }], null])('exposes a schema error for malformed events %j', async (body) => {
    mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve(body) })
    const { result } = renderHook(() => useCalendarEvents({ timeZone: 'UTC' }), { wrapper: createWrapper() })
    expect(result.current.isFetching).toBe(true)
    await act(async () => {
      await expect(result.current.refetch({ cancelRefetch: false, throwOnError: true })).rejects.toBeInstanceOf(ZodError)
    })
    await waitFor(() => expect(result.current.fetchStatus).toBe('idle'))
    expect(result.current.isError).toBe(true)
    expect(result.current.error).toBeInstanceOf(ZodError)
    expect(result.current.data).toBeUndefined()
  })

  it('returns an empty connected list when no events are available', async () => {
    mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve([]) })
    const { result } = renderHook(() => useCalendarEvents({ timeZone: 'UTC' }), { wrapper: createWrapper() })
    expect(result.current.isFetching).toBe(true)
    await act(async () => { await result.current.refetch({ cancelRefetch: false, throwOnError: true }) })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toEqual({ status: 'connected', events: [] })
  })

  it('maps a not-connected backend message to the not-connected status', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 400,
      json: () => Promise.resolve({ error: 'Calendar not connected' }),
    })
    const { result } = renderHook(() => useCalendarEvents({ timeZone: 'UTC' }), { wrapper: createWrapper() })
    expect(result.current.isFetching).toBe(true)
    await act(async () => { await result.current.refetch({ cancelRefetch: false, throwOnError: true }) })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toEqual({ status: 'not-connected' })
  })

  it.each(['CALENDAR_NOT_CONNECTED', 'CALENDAR_RECONNECT_REQUIRED'])(
    'does not let a pending connected state restore a revoked grant after %s',
    async (errorCode) => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    queryClient.setQueryData(calendarKeys.autoSyncState(), connectedState)
    let resolveEvents!: (response: unknown) => void
    let resolveAutoSyncState!: () => void
    mockFetch.mockImplementation((input: RequestInfo | URL) => {
      if (input === `${API.calendar.events}?includeImported=true`) {
        return new Promise((resolve) => {
          resolveEvents = resolve
        })
      }
      throw new Error('Unexpected fetch route')
    })
    answerAutoSyncState = () => new Promise((resolve) => {
      resolveAutoSyncState = () => resolve(Response.json(connectedState))
    })

    function CalendarSyncHarness() {
      useCalendarEvents({ timeZone: 'UTC' })
      const { data: autoSyncState } = useCalendarAutoSyncState()
      return React.createElement(CalendarSyncBoundary, {
        render: ({ tool, rows, notes }) => React.createElement(React.Fragment, null, tool, rows, notes),
      hasProAccess: true,
        isConnected: isCalendarSyncConnectionActive(autoSyncState?.hasGoogleConnection ?? false, autoSyncState?.status ?? 'Idle'),
        locale: 'en',
        autoSyncState,
        onAutoSyncChange: async () => {},
        onSyncNow: async () => {},
      })
    }

    const Wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children)
    render(React.createElement(CalendarSyncHarness), { wrapper: Wrapper })

    await waitFor(() => expect(mockFetch).toHaveBeenCalledOnce())
    const stateRefresh = queryClient.refetchQueries({ queryKey: calendarKeys.autoSyncState() })
    await waitFor(() => expect(resolveAutoSyncState).toBeTypeOf('function'))

    resolveEvents({
      ok: false,
      status: 400,
      json: () => Promise.resolve({
        error: 'Google Calendar connection expired. Please reconnect.',
        errorCode,
      }),
    })

    await waitFor(() => {
      expect(queryClient.getQueryData([
        ...calendarKeys.all,
        'manual-fetch',
        'UTC',
      ])).toEqual({ status: 'not-connected' })
    })

    resolveAutoSyncState()
    await stateRefresh
    await waitFor(() => expect(queryClient.isFetching({
      queryKey: calendarKeys.autoSyncState(),
    })).toBe(0))

    expect(queryClient.getQueryData(calendarKeys.autoSyncState()))
      .not.toMatchObject({ hasGoogleConnection: true })
    expect(screen.queryByRole('switch', { name: 'calendar.autoSync.automaticImport' }))
      .not.toBeInTheDocument()
    },
  )

  it('throws other backend errors so the query surfaces them', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.resolve({ message: 'Boom' }),
    })
    const { result } = renderHook(() => useCalendarEvents({ timeZone: 'UTC' }), { wrapper: createWrapper() })
    expect(result.current.isFetching).toBe(true)
    await act(async () => { await expect(result.current.refetch({ cancelRefetch: false, throwOnError: true })).rejects.toThrow() })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error?.message).toBe('Boom')
  })

  it('falls back to a status message when the error body cannot be parsed', async () => {
    mockFetch.mockResolvedValue(new Response('Unavailable', { status: 503 }))
    const { result } = renderHook(() => useCalendarEvents({ timeZone: 'UTC' }), { wrapper: createWrapper() })
    expect(result.current.isFetching).toBe(true)
    await act(async () => { await expect(result.current.refetch({ cancelRefetch: false, throwOnError: true })).rejects.toThrow() })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error?.message).toBe('Failed with status 503')
  })

  it('does not fetch while disabled', () => {
    const { result } = renderHook(() => useCalendarEvents({ enabled: false, timeZone: 'UTC' }), {
      wrapper: createWrapper(),
    })
    expect(result.current.fetchStatus).toBe('idle')
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('does not serve an old timezone projection after the account timezone changes', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve([{
          id: 'meeting',
          title: 'Meeting',
          description: null,
          startDate: '2026-09-13',
          startTime: '00:30',
          endTime: '01:00',
          isRecurring: false,
          recurrenceRule: null,
          reminders: [],
        }]),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve([{
          id: 'meeting',
          title: 'Meeting',
          description: null,
          startDate: '2026-09-12',
          startTime: '17:30',
          endTime: '18:00',
          isRecurring: false,
          recurrenceRule: null,
          reminders: [],
        }]),
      })

    const { result, rerender } = renderHook(
      ({ timeZone }) => useCalendarEvents({ timeZone }),
      { initialProps: { timeZone: 'UTC' as string | null }, wrapper: createWrapper() },
    )
    expect(result.current.isFetching).toBe(true)
    await act(async () => { await result.current.refetch({ cancelRefetch: false, throwOnError: true }) })
    await waitFor(() => expect(result.current.data?.status).toBe('connected'))
    expect(filterCalendarSyncEventsByDate(result.current.data?.status === 'connected' ? result.current.data.events : [], '2026-09-13')).toHaveLength(1)

    rerender({ timeZone: 'America/Los_Angeles' })

    expect(result.current.isFetching).toBe(true)
    await act(async () => { await result.current.refetch({ cancelRefetch: false, throwOnError: true }) })
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2))
    await waitFor(() => {
      expect(filterCalendarSyncEventsByDate(result.current.data?.status === 'connected' ? result.current.data.events : [], '2026-09-12')).toHaveLength(1)
    })
  })
})

describe('CalendarSyncBoundary account replacement', () => {
  it('lets the next account toggle while the previous toggle is pending', async () => {
    let finishA!: () => void
    const accountARequest = new Promise<void>((resolve) => { finishA = resolve })
    const accountBRequest = new Promise<void>(() => {})
    const onAutoSyncChange = vi.fn()
      .mockReturnValueOnce(accountARequest)
      .mockReturnValueOnce(accountBRequest)
    const autoSyncState: CalendarAutoSyncState = {
      enabled: false,
      status: 'Idle',
      lastSyncedAt: null,
      hasGoogleConnection: true,
    }
    render(React.createElement(CalendarSyncBoundary, {
        render: ({ tool, rows, notes }) => React.createElement(React.Fragment, null, tool, rows, notes),
      hasProAccess: true,
      locale: 'en',
      isConnected: isCalendarSyncConnectionActive(autoSyncState.hasGoogleConnection, autoSyncState.status),
      autoSyncState,
      onAutoSyncChange,
      onSyncNow: async () => {},
    }))

    fireEvent.click(screen.getByRole('switch', { name: 'calendar.autoSync.automaticImport' }))
    act(() => advanceAccountGeneration())
    fireEvent.click(screen.getByRole('switch', { name: 'calendar.autoSync.automaticImport' }))
    expect(onAutoSyncChange).toHaveBeenCalledTimes(2)
    await act(async () => { finishA(); await accountARequest })
    fireEvent.click(screen.getByRole('switch', { name: 'calendar.autoSync.automaticImport' }))

    expect(onAutoSyncChange).toHaveBeenCalledTimes(2)
  })
})
