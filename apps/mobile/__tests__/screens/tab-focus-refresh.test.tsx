import React, { type ComponentType } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockProfile, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import CalendarScreen from '@/app/(tabs)/calendar'
import ProfileScreen from '@/app/(tabs)/profile'
import ProgressScreen from '@/app/(tabs)/progress'
import { queryClient } from '@/lib/query-client'
import { useAuthStore } from '@/stores/auth-store'

const TestRenderer = require('react-test-renderer')

const tab = vi.hoisted(() => ({
  focusListeners: new Set<() => void>(),
  router: { push: vi.fn(), replace: vi.fn(), setParams: vi.fn() },
}))

vi.mock('expo-router', async () => {
  const { useEffect } = await import('react')
  return {
    router: tab.router,
    useRouter: () => tab.router,
    useLocalSearchParams: () => ({}),
    useGlobalSearchParams: () => ({}),
    usePathname: () => '/calendar',
    useFocusEffect: (onFocus: () => void) => {
      useEffect(() => {
        tab.focusListeners.add(onFocus)
        onFocus()
        return () => { tab.focusListeners.delete(onFocus) }
      }, [onFocus])
    },
  }
})
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }))
vi.mock('expo-web-browser', () => ({ openBrowserAsync: vi.fn(), openAuthSessionAsync: vi.fn(), maybeCompleteAuthSession: vi.fn() }))

const BODIES: Record<string, () => unknown> = {
  [API.profile.get]: () => createMockProfile({ hasProAccess: true }),
  [API.habits.calendarMonth]: () => ({ habits: [], logs: {} }),
  [API.habits.list]: () => ({ items: [], page: 1, pageSize: 200, totalCount: 0, totalPages: 0 }),
  [API.calendar.events]: () => [],
  [API.calendar.calendars]: () => [],
  [API.calendar.autoSyncState]: () => ({ enabled: false, status: 'Idle', lastSyncedAt: null, hasGoogleConnection: true }),
  [API.notifications.list]: () => ({ items: [], unreadCount: 0 }),
  [API.habits.retrospective]: () => ({
    period: 'month',
    metrics: createMockRetrospectiveMetrics(),
    narrative: { highlights: '', missed: '', trends: '', suggestion: '' },
    fromCache: false,
  }),
}

let requests: URL[] = []
let renderer: import('react-test-renderer').ReactTestRenderer

const settle = () => TestRenderer.act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })

async function focusAgain() {
  TestRenderer.act(() => { tab.focusListeners.forEach((onFocus) => onFocus()) })
  await settle()
}

function requestCounts(endpoints: readonly string[]) {
  return endpoints.map((endpoint) => requests.filter((url) => url.pathname === endpoint).length)
}

function monthReads() {
  return requests.filter((url) => url.pathname === API.habits.calendarMonth).map((url) => url.searchParams.get('dateFrom'))
}

const TABS: [string, ComponentType, string[]][] = [
  ['Calendário', CalendarScreen, [API.profile.get, API.habits.calendarMonth, API.calendar.events]],
  ['Progresso', ProgressScreen, [API.habits.retrospective, API.habits.list]],
  ['Perfil', ProfileScreen, [API.profile.get]],
]

describe.each(TABS)('the mounted %s tab', (_name, Screen, endpoints) => {
  const initialCounts = endpoints.map((endpoint) => endpoint === API.habits.calendarMonth ? 3 : 1)

  beforeEach(async () => {
    requests = []
    vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
      const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
      requests.push(url)
      const body = BODIES[url.pathname]
      return Promise.resolve(body ? Response.json(body()) : Response.json({ error: 'Not stubbed' }, { status: 404 }))
    })
    useAuthStore.setState({ isAuthenticated: true })
    TestRenderer.act(() => {
      renderer = TestRenderer.create(<QueryClientProvider client={queryClient}><Screen /></QueryClientProvider>)
    })
    await vi.waitFor(async () => {
      await settle()
      expect(requestCounts(endpoints)).toEqual(initialCounts)
      expect(queryClient.isFetching()).toBe(0)
      if (Screen === ProfileScreen) {
        expect(renderer.root.findAll((node) => node.props.testID === 'profile-content').length).toBeGreaterThan(0)
        expect(renderer.root.findAll((node) => String(node.type) === 'View' && node.props.testID === 'profile-settings-groups')).toHaveLength(1)
      }
    }, { timeout: 10_000 })
    if (Screen === CalendarScreen) expect(new Set(monthReads()).size).toBe(3)
  })

  afterEach(() => {
    TestRenderer.act(() => { renderer?.unmount() })
    queryClient.clear()
    useAuthStore.setState({ isAuthenticated: false })
    vi.unstubAllGlobals()
  })

  it('reads its stale data once when it gets focus again', async () => {
    await TestRenderer.act(() => queryClient.invalidateQueries({ refetchType: 'none' }))
    expect(requestCounts(endpoints)).toEqual(initialCounts)

    await focusAgain()

    expect(requestCounts(endpoints)).toEqual(initialCounts.map((count) => count + 1))
    if (Screen === CalendarScreen) expect(monthReads().at(-1)).toBe(monthReads()[0])
  })

  it('sends no request for fresh data when it gets focus again', async () => {
    await focusAgain()

    expect(requestCounts(endpoints)).toEqual(initialCounts)
  })
})
