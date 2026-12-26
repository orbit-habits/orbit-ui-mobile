import { requests, server, settle, startHabitListApi, stopHabitListApi, unexpectedRequests, apiCalls } from '@/__tests__/support/habit-list-api'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared'
import { createMockCalendarSyncEvent } from '@orbit/shared/__tests__/factories'
import { CalendarImportContent } from '@/components/calendar-sync/calendar-import-content'
import { advanceAccountGeneration } from '@/lib/session-epoch'

function ImportScreen() {
  return <CalendarImportContent reviewMode={false} initialEventId={null} onClose={() => {}} onGoToHabits={() => {}} />
}

const events = Array.from({ length: 101 }, (_, index) => createMockCalendarSyncEvent({
  id: `event-${index}`, title: `Event ${index}`, startDate: '2025-06-01', startTime: '08:00', endTime: '09:00',
}))

beforeEach(() => {
  startHabitListApi()
  server.handleRead = (req) => {
    if (req.path === API.calendar.events) return Response.json(events)
    if (req.path === API.calendar.autoSyncState) return Response.json({ enabled: false, status: 'Idle', lastSyncedAt: null, hasGoogleConnection: true })
    if (req.path === API.calendar.autoSyncSuggestions || req.path === API.calendar.calendars) return Response.json([])
    return undefined
  }
  server.handleWrite = (req) => req.path === API.habits.bulk
    ? Response.json({ results: (req.body as { habits: { title: string }[] }).habits.map((habit, index) => ({ index, status: 'Success', habitId: `id-${habit.title}`, title: habit.title, error: null, field: null })) })
    : undefined
})
afterEach(async () => {
  await stopHabitListApi()
  expect(unexpectedRequests).toEqual([])
})

describe('calendar import of more than 100 events', () => {
  it('sends two bulk create requests of 100 and 1 habits and shows one result', async () => {
    const client = new QueryClient()
    render(<QueryClientProvider client={client}><ImportScreen /></QueryClientProvider>)
    fireEvent.click(await screen.findByText(/^calendar\.importButton/))
    await waitFor(() => expect(screen.getByText('calendar.doneTitle')).toBeInTheDocument())
    await settle(client)
    expect(apiCalls('POST', API.habits.bulk).map((req) => (req.body as { habits: unknown[] }).habits.length)).toEqual([100, 1])
    expect(requests.filter((req) => req.method === 'POST')).toHaveLength(2)
  })

  it('sends no event of the first account after another account signs in', async () => {
    const create = server.handleWrite!
    server.handleWrite = (req) => { act(() => advanceAccountGeneration()); return create(req) }
    const client = new QueryClient()
    render(<QueryClientProvider client={client}><ImportScreen /></QueryClientProvider>)
    fireEvent.click(await screen.findByText(/^calendar\.importButton/))
    await waitFor(() => expect(apiCalls('POST', API.habits.bulk)).toHaveLength(1))
    await settle(client)
    expect(apiCalls('POST', API.habits.bulk).map((req) => (req.body as { habits: unknown[] }).habits.length)).toEqual([100])
    expect(screen.queryByText('calendar.doneTitle')).not.toBeInTheDocument()
  })
})
