import reminderWire from '@orbit/shared/test-support/fixtures/habit-reminder-wire.json'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { useCalendarData, useCalendarRange } from '@/hooks/use-calendar-data'
import { habitKeys } from '@orbit/shared/query'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { emptyCalendarMonth } from '../../e2e/layout/calendar-month-fixture'

const mockFetch = vi.fn()
vi.mock('@/lib/throttle-fetch', () => ({
  fetchWithThrottle: (...args: unknown[]) => mockFetch(...args),
}))

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client: queryClient }, children)
  }
}

describe('useCalendarData', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('fetches calendar data and builds dayMap', async () => {
    const response = {
      ok: true,
      json: () =>
        Promise.resolve({
          habits: [
            {
              id: 'h-1',
              title: 'Exercise',
              isBadHabit: false,
              dueTime: '09:00',
              frequencyUnit: 'Day',
              frequencyQuantity: 1,
              scheduledDates: ['2025-01-15', '2025-01-16'],
              instances: [],
              linkedGoals: [],
              isCompleted: false,
              isGeneral: false,
              isFlexible: false,
              days: [],
              dueDate: '2025-01-15',
              dueEndTime: null,
              endDate: null,
              position: 0,
              checklistItems: [],
              createdAtUtc: '2025-01-01T00:00:00Z',
              isOverdue: false,
              reminderEnabled: false,
              reminderTimes: [],
              scheduledReminders: [],
              slipAlertEnabled: false,
              tags: [],
              children: [],
              hasSubHabits: false,
              description: null,
              flexibleTarget: null,
              flexibleCompleted: null,
            },
          ],
          logs: {
            'h-1': [{ id: 'log-1', date: '2025-01-15', value: 1, createdAtUtc: '2025-01-15T10:00:00Z' }],
          },
        }),
    }
    let settleResponse!: () => void
    mockFetch.mockReturnValueOnce(new Promise((resolve) => {
      settleResponse = () => resolve(response)
    }))

    const currentMonth = new Date(2025, 0, 1)
    const { result } = renderHook(() => useCalendarData(currentMonth), {
      wrapper: createWrapper(),
    })

    expect(mockFetch).toHaveBeenCalledExactlyOnceWith(
      '/api/habits/calendar-month?dateFrom=2025-01-01&dateTo=2025-01-31',
    )
    expect(result.current.isLoading).toBe(true)
    expect(result.current.isFetching).toBe(true)
    expect(result.current.dayMap.size).toBe(0)

    await act(async () => { settleResponse() })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.isFetching).toBe(false)
    expect(result.current.error).toBeNull()

    expect(result.current.dayMap.size).toBeGreaterThan(0)

    const jan15 = result.current.dayMap.get('2025-01-15')
    expect(jan15).toBeDefined()
    expect(jan15![0]!.status).toBe('completed')
    expect(jan15![0]!.habitId).toBe('h-1')
    expect(jan15![0]!.title).toBe('Exercise')
  })

  it('keeps only the requested month in the dayMap', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          habits: [
            {
              id: 'h-1',
              title: 'Exercise',
              isBadHabit: false,
              dueTime: null,
              frequencyUnit: 'Week',
              frequencyQuantity: 1,
              scheduledDates: ['2025-01-03'],
              linkedGoals: [],
              instances: [
                { date: '2024-12-27', status: 'Overdue', logId: null },
                { date: '2025-01-03', status: 'Overdue', logId: null },
              ],
              isCompleted: false,
              isGeneral: false,
              isFlexible: false,
              days: [],
              dueDate: '2024-12-27',
              dueEndTime: null,
              endDate: null,
              position: 0,
              checklistItems: [],
              createdAtUtc: '2024-12-01T00:00:00Z',
              isOverdue: true,
              reminderEnabled: false,
              reminderTimes: [],
              scheduledReminders: [],
              slipAlertEnabled: false,
              tags: [],
              children: [],
              hasSubHabits: false,
              description: null,
              flexibleTarget: null,
              flexibleCompleted: null,
            },
          ],
          logs: { 'h-1': [] },
        }),
    })

    const { result } = renderHook(() => useCalendarData(new Date(2025, 0, 1)), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isLoading).toBe(false))

    expect([...result.current.dayMap.keys()]).toEqual(['2025-01-03'])
  })

  it('returns empty dayMap when no data', async () => {
    mockFetch.mockResolvedValue(new Response(JSON.stringify(emptyCalendarMonth)))

    const currentMonth = new Date(2025, 0, 1)
    const { result } = renderHook(() => useCalendarData(currentMonth), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.dayMap.size).toBe(0)
  })

  it('reports a malformed calendar response as a query error without throwing during render', async () => {
    mockFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({}) })
    const { result } = renderHook(() => useCalendarData(new Date(2025, 0, 1)), { wrapper: createWrapper() })
    await waitFor(() => expect(result.current.error).not.toBeNull())
    expect(result.current.dayMap.size).toBe(0)
  })

  it('handles fetch error', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.resolve({ error: 'Internal server error' }),
    })

    const currentMonth = new Date(2025, 0, 1)
    const { result } = renderHook(() => useCalendarData(currentMonth), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.error).toBeTruthy())
    expect(result.current.error).toContain('Internal server error')
  })

  it('marks unlogged past dates as missed', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          habits: [
            {
              id: 'h-1',
              title: 'Read',
              isBadHabit: false,
              dueTime: null,
              frequencyUnit: 'Day',
              frequencyQuantity: 1,
              scheduledDates: ['2020-06-15'],
              instances: [],
              linkedGoals: [],
              isCompleted: false,
              isGeneral: false,
              isFlexible: false,
              days: [],
              dueDate: '2020-06-15',
              dueEndTime: null,
              endDate: null,
              position: 0,
              checklistItems: [],
              createdAtUtc: '2020-01-01T00:00:00Z',
              isOverdue: false,
              reminderEnabled: false,
              reminderTimes: [],
              scheduledReminders: [],
              slipAlertEnabled: false,
              tags: [],
              children: [],
              hasSubHabits: false,
              description: null,
              flexibleTarget: null,
              flexibleCompleted: null,
            },
          ],
          logs: {},
        }),
    })

    const currentMonth = new Date(2020, 5, 1)
    const { result } = renderHook(() => useCalendarData(currentMonth), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isLoading).toBe(false))

    const jun15 = result.current.dayMap.get('2020-06-15')
    expect(jun15).toBeDefined()
    expect(jun15![0]!.status).toBe('missed')
  })

  it('detects one-time habits (no frequencyUnit)', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          habits: [
            {
              id: 'h-one',
              title: 'One-time task',
              isBadHabit: false,
              dueTime: null,
              frequencyUnit: null,
              frequencyQuantity: null,
              scheduledDates: ['2020-03-10'],
              instances: [],
              linkedGoals: [],
              isCompleted: false,
              isGeneral: false,
              isFlexible: false,
              days: [],
              dueDate: '2020-03-10',
              dueEndTime: null,
              endDate: null,
              position: 0,
              checklistItems: [],
              createdAtUtc: '2020-01-01T00:00:00Z',
              isOverdue: false,
              reminderEnabled: false,
              reminderTimes: [],
              scheduledReminders: [],
              slipAlertEnabled: false,
              tags: [],
              children: [],
              hasSubHabits: false,
              description: null,
              flexibleTarget: null,
              flexibleCompleted: null,
            },
          ],
          logs: {},
        }),
    })

    const currentMonth = new Date(2020, 2, 1)
    const { result } = renderHook(() => useCalendarData(currentMonth), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isLoading).toBe(false))

    const entry = result.current.dayMap.get('2020-03-10')
    expect(entry).toBeDefined()
    expect(entry![0]!.isOneTime).toBe(true)
  })
})
