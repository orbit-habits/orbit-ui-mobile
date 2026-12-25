import { beforeEach, describe, expect, it, vi } from 'vitest'
import { calendarKeys, queryRetryDelay, shouldRetryQuery } from '@orbit/shared/query'
import { createApiClientError } from '@orbit/shared/utils'
import { QueryClient, QueryObserver, type QueryObserverOptions } from '@tanstack/query-core'
import { ZodError } from 'zod'
import { createMockCalendarSyncEvent } from '@orbit/shared/__tests__/factories'

import {
  useCalendarEvents,
  type CalendarEventsResult,
} from '@/hooks/use-calendar-events'

const mocks = vi.hoisted(() => ({
  useQuery: vi.fn(),
  fetchQuery: vi.fn(() => Promise.resolve({ hasGoogleConnection: true })),
  useQueryClient: vi.fn(() => ({
    fetchQuery: mocks.fetchQuery,
    cancelQueries: vi.fn(async () => {}),
    getQueryData: vi.fn(),
    setQueryData: vi.fn(),
  })),
  apiClient: vi.fn(),
}))

vi.mock('@tanstack/react-query', () => ({
  useQuery: mocks.useQuery,
  useQueryClient: mocks.useQueryClient,
}))

vi.mock('@/lib/api-client', () => ({
  apiClient: mocks.apiClient,
}))

function useCapturedQueryFn(): () => Promise<CalendarEventsResult> {
  let captured: (() => Promise<CalendarEventsResult>) | null = null
  mocks.useQuery.mockImplementation(
    (config: { queryFn: () => Promise<CalendarEventsResult> }) => {
      captured = config.queryFn
      return { data: undefined }
    },
  )
  useCalendarEvents({ timeZone: 'UTC' })
  return captured!
}

describe('mobile useCalendarEvents', () => {
  beforeEach(() => {
    mocks.useQuery.mockReset()
    mocks.apiClient.mockReset()
  })

  it('separates cached event projections by account timezone', () => {
    mocks.useQuery.mockReturnValue({ data: undefined })
    useCalendarEvents({ timeZone: 'UTC' })
    useCalendarEvents({ timeZone: 'America/Los_Angeles' })

    expect(mocks.useQuery).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        queryKey: [...calendarKeys.all, 'manual-fetch', 'UTC'],
        retry: expect.any(Function),
      }),
    )
    expect(mocks.useQuery).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        queryKey: [...calendarKeys.all, 'manual-fetch', 'America/Los_Angeles'],
      }),
    )
  })

  it('returns a connected result with the fetched events', async () => {
    const queryFn = useCapturedQueryFn()
    const events = [
      createMockCalendarSyncEvent({ id: 'a', isImported: true, importedHabitId: '4a16a8be-cd9b-4baf-bcaf-ec0ce6d59dfa' }),
      createMockCalendarSyncEvent({ id: 'b', isImported: false }),
    ]
    mocks.apiClient.mockResolvedValue(events)

    const result = await queryFn()

    expect(result).toEqual({
      status: 'connected',
      events,
    })
    expect(mocks.apiClient).toHaveBeenCalledWith('/api/calendar/events?includeImported=true')
  })

  it.each([{}, [{ id: 1 }], null])('exposes a schema error for malformed events %j', async (body) => {
    const queryFn = useCapturedQueryFn()
    mocks.apiClient.mockResolvedValue(body)
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
    const observer = new QueryObserver(queryClient, {
      queryKey: [...calendarKeys.all, 'manual-fetch', 'UTC'],
      queryFn,
    })
    const result = await observer.refetch()

    expect(result.isError).toBe(true)
    expect(result.error).toBeInstanceOf(ZodError)
    expect(result.data).toBeUndefined()
    queryClient.clear()
  })

  it('asks for no events when the account has no Google connection', async () => {
    const queryFn = useCapturedQueryFn()
    mocks.fetchQuery.mockResolvedValueOnce({ hasGoogleConnection: false })

    expect(await queryFn()).toEqual({ status: 'not-connected' })
    expect(mocks.apiClient).not.toHaveBeenCalled()
  })

  it('shows the error after one wait when the connection read and the events meet a rate limit', async () => {
    vi.useFakeTimers()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: shouldRetryQuery, retryDelay: queryRetryDelay } } })
    mocks.useQueryClient.mockReturnValueOnce(queryClient as never)
    let options: QueryObserverOptions | undefined
    mocks.useQuery.mockImplementation((config: QueryObserverOptions) => { options = config; return { data: undefined } })
    mocks.apiClient.mockRejectedValue(createApiClientError(429, null, 'Unavailable'))
    useCalendarEvents({ timeZone: 'UTC' })
    const observer = new QueryObserver(queryClient, options!)
    const stop = observer.subscribe(() => undefined)
    try {
      await vi.advanceTimersByTimeAsync(124_999)
      expect(observer.getCurrentResult().isLoading).toBe(true)
      await vi.advanceTimersByTimeAsync(1_000)
      expect(observer.getCurrentResult().error).toMatchObject({ status: 429 })
      await vi.advanceTimersByTimeAsync(600_000)
      expect(mocks.apiClient).toHaveBeenCalledTimes(7)
    } finally {
      stop()
      queryClient.clear()
      vi.useRealTimers()
    }
  })

  it('returns an empty connected list when no events are available', async () => {
    const queryFn = useCapturedQueryFn()
    mocks.apiClient.mockResolvedValue([])

    const result = await queryFn()

    expect(result).toEqual({ status: 'connected', events: [] })
  })

  it('maps a not-connected error to the not-connected status', async () => {
    const queryFn = useCapturedQueryFn()
    mocks.apiClient.mockRejectedValue(new Error('Google Calendar is not connected'))

    const result = await queryFn()

    expect(result).toEqual({ status: 'not-connected' })
  })

  it('maps an Unauthorized error to the not-connected status', async () => {
    const queryFn = useCapturedQueryFn()
    mocks.apiClient.mockRejectedValue(new Error('Unauthorized'))

    const result = await queryFn()

    expect(result).toEqual({ status: 'not-connected' })
  })

  it('rethrows unrelated network errors so the query surfaces them', async () => {
    const queryFn = useCapturedQueryFn()
    mocks.apiClient.mockRejectedValue(new Error('Internal server error'))

    await expect(queryFn()).rejects.toThrow('Internal server error')
  })
})
