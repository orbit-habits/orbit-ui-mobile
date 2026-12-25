import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockConfigResponse, createMockProfile } from '@orbit/shared/__tests__/factories'
import { makeHabit, makeHabitPage } from '@/__tests__/support/habit-hook-harness'
import { stubApiFetch } from '@/__tests__/support/api-fetch'
import TodayScreen from '@/app/(tabs)/index'
import { RootScrollProvider } from '@/components/shell/root-scroll-context'
import { PushNotificationsProvider } from '@/hooks/use-push-notifications'
import { useUIStore } from '@/stores/ui-store'
import { useAuthStore } from '@/stores/auth-store'
import { setAccountId } from '@/lib/account-scope'

const { act, create } = require('react-test-renderer') as typeof import('react-test-renderer')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('expo-crypto', () => ({ randomUUID: () => '33333333-3333-4333-8333-333333333333' }))
vi.mock('expo-device', () => ({ isDevice: true }))
vi.mock('expo', async (importOriginal) => ({ ...await importOriginal<typeof import('expo')>(), isRunningInExpoGo: () => true }))

const signedOut = useAuthStore.getState()
let tree: ReactTestRenderer
afterEach(async () => {
  await act(() => tree.unmount())
  useAuthStore.setState(signedOut, true)
  setAccountId(null)
  useUIStore.setState({ activeView: 'today', isSelectMode: false, selectedHabitIds: new Set() })
  vi.unstubAllGlobals()
})


const MARKS = ['page-skeleton-day', 'page-skeleton-list', 'habit-view-switch', 'today-date-row-loading', 'today-date-row', 'list-filter-loading', 'list-filter', 'day-dial', 'habit-list']

function partsOnScreen() {
  const seen: string[] = []
  const walk = (node: ReturnType<ReactTestRenderer['toJSON']>) => {
    for (const item of [node].flat()) {
      if (!item || typeof item === 'string') continue
      const id = String(item.props.testID)
      if (MARKS.includes(id)) seen.push(id)
      for (const child of item.children ?? []) if (typeof child !== 'string') walk(child)
    }
  }
  walk(tree.toJSON())
  return seen
}

async function open(view: 'today' | 'all' | 'general', { profile = true, habits = true } = {}) {
  const never = new Promise<Response>(() => {})
  const today = new Date().toISOString().slice(0, 10)
  const habit = makeHabit({ id: 'walk', title: 'Walk', dueDate: today, scheduledDates: [today], isGeneral: view === 'general' })
  useAuthStore.setState({ isAuthenticated: true })
  setAccountId('today-views')
  useUIStore.setState({ activeView: view })
  stubApiFetch((request) => {
    if (request.path === API.profile.get) return profile ? Response.json(createMockProfile({ hasProAccess: true, timeZone: 'UTC' })) : never
    if (request.path === API.config.get) return Response.json(createMockConfigResponse())
    if (request.path === API.habits.list) return habits ? Response.json(makeHabitPage([habit])) : never
    if (request.path === API.habits.count) return Response.json({ count: 1 })
    return Response.json([])
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(() => {
    tree = create(<QueryClientProvider client={client}><PushNotificationsProvider><RootScrollProvider><TodayScreen /></RootScrollProvider></PushNotificationsProvider></QueryClientProvider>)
  })
}

describe('the shape of each view while it loads', () => {
  it.each(['profile', 'habits'] as const)('shows the date and the filter field over the day on Today while the %s load', async (late) => {
    await open('today', { [late]: false })
    await vi.waitFor(() => expect(partsOnScreen()).toEqual(['page-skeleton-day', 'habit-view-switch', 'today-date-row-loading', 'list-filter-loading']))
  })

  it.each((['all', 'general'] as const).flatMap((view) => (['profile', 'habits'] as const).map((late) => ({ view, late }))))('shows the filter field over rows on $view while the $late load', async ({ view, late }) => {
    await open(view, { [late]: false })
    await vi.waitFor(() => expect(partsOnScreen()).toEqual(['page-skeleton-list', 'habit-view-switch', 'list-filter-loading']))
  })
})

describe('the top of Today', () => {
  it('stands the date right under the views and the filter field under the date', async () => {
    await open('today')
    await vi.waitFor(() => expect(partsOnScreen().slice(0, 3)).toEqual(['habit-view-switch', 'today-date-row', 'list-filter']), { timeout: 3000 })
  })

  it('gives the smart search and the filter field two names', async () => {
    await open('today')
    await vi.waitFor(() => expect(partsOnScreen()).toContain('today-date-row'), { timeout: 3000 })
    const named = (name: string) => tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === name).map((node) => String(node.type))
    expect(named('nav.search')).toEqual(['Pressable'])
    expect(named('habits.search.title')).toEqual(['TextInput'])
  })

  it('keeps the filter field above Orbit in a selection, with no date', async () => {
    await open('today')
    await vi.waitFor(() => expect(partsOnScreen()).toContain('today-date-row'), { timeout: 3000 })
    await act(() => { useUIStore.setState({ isSelectMode: true }) })
    expect(partsOnScreen()).not.toContain('today-date-row')
    const order = tree.root.findAll((node) => node.props.testID === 'list-filter' || (node.type as { name?: string }).name === 'SelectSky').map((node) => node.props.testID === 'list-filter' ? 'field' : 'orbit')
    expect([...new Set(order)]).toEqual(['field', 'orbit'])
  })
})
