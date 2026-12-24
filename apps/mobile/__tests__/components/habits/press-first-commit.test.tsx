import React, { Profiler } from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { I18nextProvider } from 'react-i18next'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import { DEFAULT_CONFIG } from '@orbit/shared/types/config'
import { installHabitHookHarness, makeHabit, makeHabitPage, PINNED_TEST_TIME } from '@/__tests__/support/habit-hook-harness'
import { DIAL_REACH } from '@orbit/shared/utils'
import { testI18n } from '@/__tests__/support/i18n'
import { HabitList } from '@/components/habit-list'
import { DestinationTabBar } from '@/components/navigation/destination-tab-bar'
import { useOpenHabit } from '@/hooks/use-open-habit'

vi.unmock('react-i18next')
vi.unmock('@/components/ui/sheet')
vi.mock('@lodev09/react-native-true-sheet', () => ({
  TrueSheet: class extends React.Component<{ children?: React.ReactNode }> {
    present = () => Promise.resolve()
    dismiss = () => Promise.resolve()
    render() { return <>{this.props.children}</> }
  },
}))
vi.mock('expo', async (importOriginal) => ({ ...await importOriginal<typeof import('expo')>(), isRunningInExpoGo: () => true }))
vi.mock('expo-device', () => ({ isDevice: true }))
const router = vi.hoisted(() => ({ push: vi.fn(), navigate: vi.fn(), setParams: vi.fn() }))
vi.mock('expo-router', () => ({ useRouter: () => router, useIsFocused: () => true }))

const harness = installHabitHookHarness()
const today = PINNED_TEST_TIME.toISOString().slice(0, 10)
const ids = Array.from({ length: 30 }, (_, index) => `habit-${index}`)
const commits = { screen: 0, tabBar: 0 }
let tree: ReactTestRenderer | undefined

afterEach(async () => {
  await act(() => tree?.unmount())
  tree = undefined
  for (const spy of Object.values(router)) spy.mockClear()
})

function Screen() {
  const openHabit = useOpenHabit()
  return <>
    <HabitList view="today" filters={{ dateFrom: today, dateTo: today, includeOverdue: true }} showCompleted onCreatePress={() => {}} onDetailHabit={(habit) => openHabit(habit.id, today, true)} />
    <Profiler id="tab-bar" onRender={() => { commits.tabBar += 1 }}><DestinationTabBar pathname="/" /></Profiler>
  </>
}

async function mountToday() {
  const profile = createMockProfile({ timeZone: 'UTC' })
  harness.queryClient.setQueryData(profileKeys.detail(), profile)
  harness.setRoute(`GET ${API.profile.get}`, () => Response.json(profile))
  harness.setRoute(`GET ${API.config.get}`, () => Response.json(DEFAULT_CONFIG))
  harness.setRoute(`GET ${API.habits.count}`, () => Response.json({ count: ids.length }))
  harness.setRoute(`GET ${API.habits.list}`, () => Response.json(makeHabitPage(ids.map((id, position) => makeHabit({ id, title: id, position, dueDate: today })))))
  await act(() => {
    tree = create(<I18nextProvider i18n={testI18n}><QueryClientProvider client={harness.queryClient}>
      <Profiler id="screen" onRender={() => { commits.screen += 1 }}><Screen /></Profiler>
    </QueryClientProvider></I18nextProvider>)
  })
  // WHY: on a loaded machine one screen render passes the 1 s default of vi.waitFor https://vitest.dev/api/vi.html#vi-waitfor
  await vi.waitFor(async () => {
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
    layoutDial()
    expect(dialHabits()).toHaveLength(DIAL_REACH + 1)
  }, { timeout: 10_000 })
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 300)))
  commits.screen = 0
  commits.tabBar = 0
}

const layoutDial = () => {
  const dial = tree!.root.findAll((node: ReactTestInstance) => node.props.testID === 'day-dial')[0]
  if (dial) void act(() => { (dial.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { width: 390, height: 700, x: 0, y: 0 } } }) })
}
const dialHabits = () => [...new Set(tree!.root.findAll((node: ReactTestInstance) => String(node.props.testID).startsWith('dial-habit-')).map((node: ReactTestInstance) => String(node.props.testID)))]
const tab = (testID: string) => tree!.root.findAll((node: ReactTestInstance) => node.props.testID === testID)[0]!
const press = (node: ReactTestInstance) => { void act(() => { (node.props.onPress as () => void)() }) }

describe('the first commit of a press, with 30 habits on Today', () => {
  it('commits nothing when a tab opens another screen', async () => {
    await mountToday()

    press(tab('tab-calendario-inactive'))

    expect(router.navigate).toHaveBeenCalledExactlyOnceWith('/calendar')
    expect(commits).toEqual({ screen: 0, tabBar: 0 })
  })

  it('commits once and leaves the tab bar alone when Hoje is pressed on Today', async () => {
    await mountToday()

    press(tab('tab-hoje-current'))

    expect(router.setParams).toHaveBeenCalledExactlyOnceWith({ date: undefined })
    expect(commits).toEqual({ screen: 1, tabBar: 0 })
  })

  it('commits nothing when the front habit of the dial opens its detail', async () => {
    await mountToday()

    press(tree!.root.findAll((node: ReactTestInstance) => node.props.testID === 'dial-habit-habit-0' && typeof node.props.onPress === 'function')[0]!)

    expect(router.push).toHaveBeenCalledExactlyOnceWith({ pathname: '/habits/[id]', params: { id: 'habit-0', date: today, from: 'today' } })
    expect(commits).toEqual({ screen: 0, tabBar: 0 })
  })
})
