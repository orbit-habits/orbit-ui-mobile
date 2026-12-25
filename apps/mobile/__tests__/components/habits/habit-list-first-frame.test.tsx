import React from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { I18nextProvider } from 'react-i18next'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import { DEFAULT_CONFIG } from '@orbit/shared/types/config'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import { createGate, installHabitHookHarness, makeHabit, makeHabitPage, makeLogResponse, PINNED_TEST_TIME } from '@/__tests__/support/habit-hook-harness'
import { testI18n } from '@/__tests__/support/i18n'
import { HabitList } from '@/components/habit-list'
import { HabitCheck } from '@/components/kit/habit-check'
import { useAppToastStore } from '@/stores/app-toast-store'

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
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }), useIsFocused: () => true }))

const harness = installHabitHookHarness()
const today = PINNED_TEST_TIME.toISOString().slice(0, 10)
let tree: ReactTestRenderer | undefined

afterEach(async () => {
  await act(() => tree?.unmount())
  tree = undefined
})

const layoutDial = () => {
  const dial = tree!.root.findAll((node: ReactTestInstance) => node.props.testID === 'day-dial')[0]
  if (dial) void act(() => { (dial.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { width: 390, height: 700, x: 0, y: 0 } } }) })
}
const nextTask = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
// WHY: on a loaded machine one screen render passes the 1 s default of vi.waitFor https://vitest.dev/api/vi.html#vi-waitfor
const settle = (assertion: () => void) => vi.waitFor(async () => {
  await nextTask()
  assertion()
}, { timeout: 10_000 })

async function mountList(ids: string[], answerLog: (id: string) => Response | Promise<Response>) {
  const logged = new Set<string>()
  const profile = createMockProfile({ timeZone: 'UTC' })
  harness.queryClient.setQueryData(profileKeys.detail(), profile)
  harness.setRoute(`GET ${API.profile.get}`, () => Response.json(profile))
  harness.setRoute(`GET ${API.config.get}`, () => Response.json(DEFAULT_CONFIG))
  harness.setRoute(`GET ${API.habits.count}`, () => Response.json({ count: ids.length }))
  harness.setRoute(`GET ${API.habits.list}`, () => Response.json(makeHabitPage(ids.map((id, position) =>
    makeHabit({ id, title: `Habit ${id}`, position, dueDate: today, isCompleted: logged.has(id), isLoggedInRange: logged.has(id) })))))
  for (const id of ids) {
    harness.setRoute(`POST ${API.habits.log(id)}`, async () => {
      const response = await answerLog(id)
      if (response.ok) logged.add(id)
      return response
    })
  }
  await act(() => {
    tree = create(<I18nextProvider i18n={testI18n}><QueryClientProvider client={harness.queryClient}>
      <HabitList view="today" filters={{ dateFrom: today, dateTo: today, includeOverdue: true }} showCompleted onCreatePress={() => {}} />
    </QueryClientProvider></I18nextProvider>)
  })
  const moon = (id: string) => tree!.root.findAll((node) => node.props.testID === `dial-habit-${id}`)[0]
  const dialIds = () => [...new Set(tree!.root.findAll((node) => String(node.props.testID).startsWith('dial-habit-')).map((node) => String(node.props.testID).slice('dial-habit-'.length)))]
  const checkOf = (id: string) => {
    let place = moon(id)!.parent!
    while (place.findAllByType(HabitCheck).length === 0) place = place.parent!
    return place.findAllByType(HabitCheck)[0]!
  }
  await settle(() => { layoutDial(); expect(dialIds()).toHaveLength(ids.length) })
  const press = (id: string) => { void act(() => { (checkOf(id).props.onPress as () => void)() }) }
  const pressSkip = async (id: string) => {
    let root = moon(id)!.parent!
    const named = (node: ReactTestInstance) => node.findAll((child) => typeof child.type === 'string' && child.props.accessibilityLabel === testI18n.t('habits.actions.skip') && typeof child.props.onPress === 'function')
    while (named(root).length === 0) root = root.parent!
    const skip = named(root)[0]!
    await act(() => { (skip.props.onPress as () => void)() })
  }
  const shown = () => ids.filter((id) => dialIds().includes(id))
  return { press, pressSkip, shown, checks: () => ids.map((id) => (checkOf(id).props.checked ? 'done' : 'empty')) }
}

const sentLogs = () => harness.requests.filter((request) => request.method === 'POST').map((request) => request.path).sort((left, right) => left.localeCompare(right))

const loggedInListData = () => harness.queryClient.getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })
  .flatMap(([, habits]) => habits ?? []).filter((habit) => habit.isLoggedInRange).map((habit) => habit.id)

describe('the first frame of a press on a check of the habit list', () => {
  it('fills the check before the log request leaves and keeps it while the answer is held', async () => {
    const gate = createGate()
    const list = await mountList(['a'], (id) => gate.promise.then(() => Response.json(makeLogResponse(`log-${id}`))))

    list.press('a')
    expect(list.checks()).toEqual(['done'])
    expect(loggedInListData()).toEqual(['a'])
    expect(sentLogs()).toEqual([])

    await settle(() => expect(sentLogs()).toEqual([API.habits.log('a')]))
    expect(list.checks()).toEqual(['done'])
    await act(async () => { gate.release(); await Promise.resolve() })
  })

  it('logs both habits of two fast presses', async () => {
    const list = await mountList(['a', 'b'], (id) => Response.json(makeLogResponse(`log-${id}`)))

    list.press('a')
    list.press('b')
    expect(list.checks()).toEqual(['done', 'done'])
    expect(loggedInListData()).toEqual(['a', 'b'])

    await settle(() => expect(sentLogs()).toEqual([API.habits.log('a'), API.habits.log('b')]))
    expect(list.checks()).toEqual(['done', 'done'])
  })

  it('empties the check and shows the error toast when the request fails', async () => {
    const list = await mountList(['a'], () => Response.json({ error: 'No' }, { status: 400 }))

    list.press('a')
    expect(list.checks()).toEqual(['done'])
    expect(loggedInListData()).toEqual(['a'])

    await settle(() => expect(list.checks()).toEqual(['empty']))
    expect(useAppToastStore.getState().currentToast?.presentation).toBe('error')
  })
})

const sentSkips = () => harness.requests.filter((request) => request.method === 'POST').map((request) => request.path).sort((left, right) => left.localeCompare(right))

const dueInListData = () => [...new Set(harness.queryClient.getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })
  .flatMap(([, habits]) => habits ?? []).filter((habit) => habit.scheduledDates.includes(today)).map((habit) => habit.id))]

async function mountSkipList(ids: string[], answerSkip: () => Response | Promise<Response>) {
  const list = await mountList(ids, () => Response.error())
  const skipped = new Set<string>()
  harness.setRoute(`GET ${API.habits.list}`, () => Response.json(makeHabitPage(ids.filter((id) => !skipped.has(id))
    .map((id) => makeHabit({ id, title: `Habit ${id}`, position: ids.indexOf(id), dueDate: today })))))
  for (const id of ids) {
    harness.setRoute(`POST ${API.habits.skip(id)}`, async () => {
      const response = await answerSkip()
      if (response.ok) skipped.add(id)
      return response
    })
  }
  return list
}

describe('the first frame of a press on Skip of the habit list', () => {
  it('hides the habit in the frame of the press, before the cache write, and keeps it hidden while the answer is held', async () => {
    const gate = createGate()
    const list = await mountSkipList(['a'], () => gate.promise.then(() => new Response(null, { status: 204 })))

    await list.pressSkip('a')
    expect(list.shown()).toEqual([])
    expect(dueInListData()).toEqual(['a'])

    await settle(() => expect(sentSkips()).toEqual([API.habits.skip('a')]))
    expect(list.shown()).toEqual([])
    await act(async () => { gate.release(); await Promise.resolve() })
  })

  it('keeps both habits out of the dial after two fast presses', async () => {
    const list = await mountSkipList(['a', 'b', 'c'], () => new Response(null, { status: 204 }))

    await list.pressSkip('a')
    await list.pressSkip('b')
    expect(list.shown()).toEqual(['c'])

    await settle(() => expect(sentSkips()).toEqual([API.habits.skip('a'), API.habits.skip('b')]))
    await settle(() => expect(list.shown()).toEqual(['c']))
  })

  it('shows the row again with the error toast when the request fails', async () => {
    const list = await mountSkipList(['a'], () => Response.json({ error: 'No' }, { status: 400 }))

    await list.pressSkip('a')

    await settle(() => expect(useAppToastStore.getState().currentToast?.presentation).toBe('error'))
    await settle(() => expect(list.shown()).toEqual(['a']))
    expect(sentSkips()).toEqual([API.habits.skip('a')])
  })
})
