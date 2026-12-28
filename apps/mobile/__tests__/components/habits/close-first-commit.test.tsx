import React, { Profiler } from 'react'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { newHabitDetailClient, server, settle, startHabitDetailApi, stopHabitDetailApi } from '@/__tests__/support/habit-detail-api'
import { PushNotificationsProvider } from '@/hooks/use-push-notifications'
import { HabitList } from '@/components/habit-list'
import { DIAL_REACH } from '@orbit/shared/utils'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'
import { HabitDetailScreen } from '@/components/habits/habit-detail-screen'
import { DestinationTabBar } from '@/components/navigation/destination-tab-bar'
import HabitCreateRoute from '@/app/habits/new'

interface Fiber { elementType: { name?: string } | null; child: Fiber | null; sibling: Fiber | null; memoizedProps: unknown }
const { renders, TestRenderer } = vi.hoisted(() => {
  const counts: Record<string, number> = {}
  const seen = new WeakSet<object>()
  const watched = ['HabitDetailContent', 'CreateHabitModal']
  function read(fiber: Fiber) {
    const name = fiber.elementType?.name ?? ''
    const output = watched.includes(name) ? fiber.child?.memoizedProps as object : undefined
    if (output && !seen.has(output)) { seen.add(output); counts[name] = (counts[name] ?? 0) + 1 }
    for (const linked of [fiber.child, fiber.sibling]) if (linked) read(linked)
  }
  // WHY: React reads this hook only at load, and the test setup loaded react-test-renderer first. https://github.com/aidenybai/bippy
  Reflect.set(globalThis, '__REACT_DEVTOOLS_GLOBAL_HOOK__', { supportsFiber: true, inject: () => 1, onCommitFiberUnmount: () => {}, onCommitFiberRoot: (_id: number, root: { current: Fiber }) => read(root.current) })
  for (const key of Object.keys(require.cache)) if (key.includes('react-test-renderer')) delete require.cache[key]
  return { renders: { counts, reset: () => { for (const name in counts) delete counts[name] } }, TestRenderer: require('react-test-renderer') as typeof import('react-test-renderer') }
})
const { act, create } = TestRenderer
const router = vi.hoisted(() => ({ push: vi.fn(), navigate: vi.fn(), replace: vi.fn(), back: vi.fn(), canGoBack: vi.fn(() => true), setParams: vi.fn() }))
vi.mock('expo-router', () => ({
  useRouter: () => router,
  useIsFocused: () => true,
  useFocusEffect: () => {},
  useLocalSearchParams: () => ({ from: '/' }),
  useRootNavigationState: () => undefined,
}))

const today = '2026-09-12'
const commits = { list: 0, tabBar: 0 }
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

// WHY: the Today list and the tab bar stay mounted under a pushed screen, so each is a sibling of the real screen. https://docs.expo.dev/router/advanced/stack/
async function mountPushed(screen: React.ReactElement, pushed: 'HabitDetailContent' | 'CreateHabitModal') {
  const client = newHabitDetailClient()
  await act(async () => {
    tree = create(<QueryClientProvider client={client}>
      <Profiler id="list" onRender={() => { commits.list += 1 }}>
        <HabitList view="today" filters={{ dateFrom: today, dateTo: today, includeOverdue: true }} showCompleted onCreatePress={() => {}} onDetailHabit={() => {}} />
      </Profiler>
      <Profiler id="tab-bar" onRender={() => { commits.tabBar += 1 }}><DestinationTabBar pathname="/" /></Profiler>
      <PushNotificationsProvider>{screen}</PushNotificationsProvider>
    </QueryClientProvider>)
    await Promise.resolve()
  })
  await vi.waitFor(async () => {
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
    const dial = tree!.root.findAll((node) => node.props.testID === 'day-dial' && typeof node.props.onLayout === 'function')[0]
    if (dial) await act(() => { (dial.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { width: 360, height: 640 } } }) })
    expect(new Set(tree!.root.findAll((node) => typeof node.props.testID === 'string' && node.props.testID.startsWith('dial-habit-')).map((node) => node.props.testID as string)).size).toBe(DIAL_REACH + 1)
    expect(back()).toBeDefined()
  })
  await settle(client)
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 300)))
  expect(renders.counts).toHaveProperty(pushed)
  Object.assign(commits, { list: 0, tabBar: 0 })
  renders.reset()
}

const BACK_LABELS = ['common.backToToday', 'habits.flow.close']
const back = () => tree!.root.findAll((node: ReactTestInstance) => BACK_LABELS.includes(node.props.accessibilityLabel as string) && typeof node.props.onPress === 'function')[0]!
const press = (node: ReactTestInstance) => { void act(() => { (node.props.onPress as () => void)() }) }

describe('the first commit of the close control, with 30 habits on Today under the pushed screen', () => {
  it('renders the detail screen at most once and renders no list or tab bar', async () => {
    await mountPushed(<HabitDetailScreen habitId={server.detail.id} date={today} />, 'HabitDetailContent')

    press(back())

    expect(router.back).toHaveBeenCalledOnce()
    expect(renders.counts.HabitDetailContent ?? 0).toBeLessThanOrEqual(1)
    expect(commits.list).toBe(0)
    expect(commits.tabBar).toBe(0)
  })

  it('builds no form of a new habit while the list and the habit page open', async () => {
    await mountPushed(<HabitDetailScreen habitId={server.detail.id} date={today} />, 'HabitDetailContent')

    expect(tree!.root.findAllByType(CreateHabitModal)).toHaveLength(0)
  })

  it('renders the create screen at most once and renders no list or tab bar', async () => {
    await mountPushed(<HabitCreateRoute />, 'CreateHabitModal')

    press(back())

    expect(router.back).toHaveBeenCalledOnce()
    expect(renders.counts.CreateHabitModal ?? 0).toBeLessThanOrEqual(1)
    expect(commits.list).toBe(0)
    expect(commits.tabBar).toBe(0)
  })
})
