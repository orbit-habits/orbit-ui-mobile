import { Profiler } from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import { HabitCheck } from '@/components/kit/habit-check'
import { TodayDial } from '@/components/today/today-dial'

const checks = vi.hoisted(() => ({ renders: 0 }))
vi.mock('@/components/kit/habit-check', async (original) => {
  const actual = await original<typeof import('@/components/kit/habit-check')>()
  const { createElement } = await import('react')
  const Counted = (props: Parameters<typeof actual.HabitCheck>[0]) => { checks.renders += 1; return createElement(actual.HabitCheck, props) }
  return { ...actual, HabitCheck: Counted }
})

const TODAY = '2026-09-12'
let page: ReactTestRenderer | undefined
let commits = 0
afterEach(() => { void act(() => page?.unmount()); page = undefined })

function openDay(size: number) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC', hasCompletedOnboardingChecklist: true }))
  const roots = Array.from({ length: size }, (_, index) => createMockHabit({ id: `h-${index}`, title: `Habit ${index}`, position: index, dueDate: TODAY, scheduledDates: [TODAY] }))
  const progress = vi.fn(() => ({ done: 0, total: 0 }))
  const handlers = { current: { toggle: vi.fn(async () => {}), skip: vi.fn(async () => {}), detail: vi.fn() } }
  const none = new Set<string>()
  void act(() => {
    page = create(<QueryClientProvider client={client}><Profiler id="dial" onRender={() => { commits += 1 }}>
      <TodayDial roots={roots} getVisibleChildren={() => []} getChildrenProgress={progress} openIds={none} onToggleOpen={vi.fn()} recentlyCompletedIds={none} handlers={handlers as never} onReorder={vi.fn()} canReorder={() => true} selectedDateStr={TODAY} todayStr={TODAY} />
    </Profiler></QueryClientProvider>)
  })
  const dial = page!.root.findAll((node: ReactTestInstance) => node.props.testID === 'day-dial')[0]!
  void act(() => { (dial.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { width: 390, height: 700, x: 0, y: 0 } } }) })
  progress.mockClear()
  checks.renders = 0
  commits = 0
  return { progress, handlers }
}

const moon = (id: string) => page!.root.findAll((node) => node.props.testID === `dial-habit-${id}` && typeof node.props.onPress === 'function')[0]!
const cost = (asks: number) => ({ asks, commits, checks: checks.renders })

function costOf(size: number, press: () => void) {
  const { progress } = openDay(size)
  void act(press)
  const seen = cost(progress.mock.calls.length)
  void act(() => page?.unmount())
  page = undefined
  return seen
}

describe('what one press on the phone wheel renders', () => {
  it.each([
    ['a turn', () => { (moon('h-1').props.onPress as () => void)() }],
    ['a check', () => { (page!.root.findAllByType(HabitCheck).find((node) => node.props.front)!.props.onPress as () => void)() }],
  ])('%s costs the same with 40 and with 1,000 habits, and draws at most 19 of them', (_name, press) => {
    const short = costOf(40, press)
    const long = costOf(1000, press)
    expect(long).toEqual(short)
    expect(long.commits).toBeGreaterThan(0)
    expect(long.checks).toBeLessThanOrEqual(19 * long.commits)
  })
})
