import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { calendarKeys, profileKeys } from '@orbit/shared/query'
import { useCalendarImportData } from '@/components/calendar-sync/use-calendar-import-data'
import { useAuthStore } from '@/stores/auth-store'

const TestRenderer = require('react-test-renderer')

vi.mock('expo-router', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => { React.useEffect(callback, [callback]) },
}))

function Sheet() {
  useCalendarImportData({ start: 'list', reviewMode: false, initialEventId: null })
  return null
}

beforeEach(() => { useAuthStore.setState({ isAuthenticated: true }) })
afterEach(() => { vi.unstubAllGlobals(); useAuthStore.setState({ isAuthenticated: false }) })

it.each([true, false])('reads the calendar at most twice while the import sheet stays open, with a Google connection: %s', async (hasGoogleConnection) => {
  const connection = { enabled: false, status: 'Idle', lastSyncedAt: null, hasGoogleConnection }
  const network = vi.fn((url: string) => Promise.resolve(Response.json(url.includes(API.calendar.autoSyncState) ? connection : [])))
  vi.stubGlobal('fetch', network)
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClient.setQueryData(profileKeys.detail(), { hasProAccess: true, timeZone: 'UTC', weekStartDay: 1, language: 'en' })
  let root: { unmount: () => void } | null = null
  await TestRenderer.act(async () => {
    root = TestRenderer.create(<QueryClientProvider client={queryClient}><Sheet /></QueryClientProvider>)
    await new Promise((resolve) => setTimeout(resolve, 400))
  })
  await TestRenderer.act(async () => { await new Promise((resolve) => setTimeout(resolve, 200)) })
  const reads = network.mock.calls.length
  expect(queryClient.getQueryState([...calendarKeys.all, 'manual-fetch', 'UTC'])?.status).toBe('success')
  expect(reads).toBeGreaterThan(0)
  expect(network.mock.calls.filter(([url]) => url.includes(`${API.calendar.events}?`)).length).toBeLessThanOrEqual(2)
  expect(network.mock.calls.filter(([url]) => url.includes(API.calendar.autoSyncState)).length).toBeLessThanOrEqual(2)
  await TestRenderer.act(async () => { root?.unmount() })
  expect(network.mock.calls.length).toBe(reads)
})
