import React, { Profiler } from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { newHabitDetailClient, server, settle, startHabitDetailApi, stopHabitDetailApi } from '@/__tests__/support/habit-detail-api'
import { HabitList } from '@/components/habit-list'
import { HabitCheck } from '@/components/habits/habit-check'
import { HabitDetailScreen } from '@/components/habits/habit-detail-screen'
import { DestinationTabBar } from '@/components/navigation/destination-tab-bar'
import HabitCreateRoute from '@/app/habits/new'

const router = vi.hoisted(() => ({ push: vi.fn(), navigate: vi.fn(), replace: vi.fn(), back: vi.fn(), canGoBack: vi.fn(() => true), setParams: vi.fn() }))
vi.mock('expo-router', () => ({
  useRouter: () => router,
  useIsFocused: () => true,
  useFocusEffect: () => {},
  useLocalSearchParams: () => ({ from: '/' }),
}))
vi.mock('expo-router/react-navigation', () => ({ usePreventRemove: () => {} }))

const today = '2026-09-12'
const commits = { screen: 0, list: 0, tabBar: 0 }
let tree: ReactTestRenderer | undefined

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  await startHabitDetailApi(`${today}T09:00:00.000Z`)
  server.dated = Array.from({ length: 30 }, (_, position) => makeHabitScheduleItem({ id: position === 1 ? server.detail.id : `habit-${position + 10}`, title: `habit-${position}`, position, dueDate: today, scheduledDates: [today] }))
  const answer = globalThis.fetch
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
    new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url).pathname === API.habits.count
      ? Promise.resolve(Response.json({ count: 30 }))
      : answer(input, init))
})
afterEach(async () => {
  await act(() => tree?.unmount())
  tree = undefined
  for (const spy of Object.values(router)) spy.mockClear()
  await stopHabitDetailApi()
})

// WHY: the leave effect of the create screen ends in a nested pass that takes 0.01 ms and renders no component. The press itself is the one update commit. https://react.dev/reference/react/Profiler
// WHY: the Today list and the tab bar stay mounted under a pushed screen, so each is a sibling of the real screen. https://docs.expo.dev/router/advanced/stack/
async function mountPushed(screen: React.ReactElement) {
  const client = newHabitDetailClient()
  await act(async () => {
    tree = create(<QueryClientProvider client={client}>
      <Profiler id="list" onRender={() => { commits.list += 1 }}>
        <HabitList view="today" filters={{ dateFrom: today, dateTo: today, includeOverdue: true }} showCompleted onCreatePress={() => {}} onDetailHabit={() => {}} />
      </Profiler>
      <Profiler id="tab-bar" onRender={() => { commits.tabBar += 1 }}><DestinationTabBar pathname="/" /></Profiler>
      <Profiler id="screen" onRender={(_id, phase) => { if (phase === 'update') commits.screen += 1 }}>{screen}</Profiler>
    </QueryClientProvider>)
    await Promise.resolve()
  })
  await vi.waitFor(async () => {
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
    expect(tree!.root.findAllByType(HabitList)[0]!.findAllByType(HabitCheck)).toHaveLength(30)
    expect(back()).toBeDefined()
  })
  await settle(client)
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 300)))
  Object.assign(commits, { screen: 0, list: 0, tabBar: 0 })
}

const back = () => tree!.root.findAll((node: ReactTestInstance) => node.props.testID === 'nav-header-back-control' && typeof node.props.onPress === 'function')[0]!
const press = (node: ReactTestInstance) => { void act(() => { (node.props.onPress as () => void)() }) }

describe('the first commit of the close control, with 30 habits on Today under the pushed screen', () => {
  it('commits the detail screen at most once and renders no list or tab bar', async () => {
    await mountPushed(<HabitDetailScreen habitId={server.detail.id} date={today} fromToday />)

    press(back())

    expect(router.back).toHaveBeenCalledOnce()
    expect(commits.screen).toBeLessThanOrEqual(1)
    expect(commits.list).toBe(0)
    expect(commits.tabBar).toBe(0)
  })

  it('commits the create screen at most once and renders no list or tab bar', async () => {
    await mountPushed(<HabitCreateRoute />)

    press(back())

    expect(router.back).toHaveBeenCalledOnce()
    expect(commits.screen).toBeLessThanOrEqual(1)
    expect(commits.list).toBe(0)
    expect(commits.tabBar).toBe(0)
  })
})
