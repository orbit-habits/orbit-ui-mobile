import React from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import type { ViewStyle } from 'react-native'
import { TrueSheet } from '@lodev09/react-native-true-sheet'
import { I18nextProvider } from 'react-i18next'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import { motionDurations } from '@orbit/shared/theme'
import { DEFAULT_CONFIG } from '@orbit/shared/types/config'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import { createGate, installHabitHookHarness, makeHabit, makeHabitPage, makeLogResponse, PINNED_TEST_TIME } from '@/__tests__/support/habit-hook-harness'
import { testI18n } from '@/__tests__/support/i18n'
import { HabitList } from '@/components/habit-list'
import { HabitCheck } from '@/components/habits/habit-check'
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
    makeHabit({ id, title: id, position, dueDate: today, isCompleted: logged.has(id), isLoggedInRange: logged.has(id) })))))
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
  const habitOf = (check: ReactTestInstance) => {
    let node = check
    while (!node.props.habit) node = node.parent!
    return (node.props.habit as { id: string }).id
  }
  const checkOf = (id: string) => tree!.root.findAllByType(HabitCheck).find((check) => habitOf(check) === id)!
  await settle(() => expect(tree!.root.findAllByType(HabitCheck)).toHaveLength(ids.length))
  const press = (id: string) => {
    let node = checkOf(id).parent!
    while (typeof node.props.onPress !== 'function') node = node.parent!
    void act(() => { (node.props.onPress as () => void)() })
  }
  const pressLabel = async (role: string, matches: (node: ReactTestInstance) => boolean) => {
    const target = tree!.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityRole === role && matches(node))[0]!
    await act(() => { (target.props.onPress as () => void)() })
  }
  const pressSkip = async (id: string) => {
    const row = checkOf(id).parent!
    let node = row
    while (node.props.testID !== 'habit-row-exit') node = node.parent!
    const more = node.findAll((child) => String(child.type) === 'Pressable' && child.props.accessibilityLabel === testI18n.t('habits.actions.more'))[0]!
    await act(() => { (more.props.onPress as () => void)() })
    await pressLabel('menuitem', (item) => item.findAll((child) => child.props.children === testI18n.t('habits.actions.skip')).length > 0)
  }
  const closeSheet = () => act(() => { (tree!.root.findAll((node) => node.type === TrueSheet)[0]!.props.onDidDismiss as () => void)() })
  const shown = () => ids.filter((id) => tree!.root.findAll((node) => String(node.type) === 'AnimatedView' && node.props.testID === 'habit-row-exit')
    .some((row) => row.findAll((node) => node.type === HabitCheck).some((check) => habitOf(check) === id) &&
      (row.props.style as ViewStyle | undefined)?.opacity !== 0))
  const pressItem = (label: string) => pressLabel('menuitem', (item) => item.findAll((child) => child.props.children === label).length > 0)
  return { press, pressSkip, pressItem, closeSheet, shown, checks: () => ids.map((id) => checkOf(id).props.status as string) }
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
    expect(loggedInListData()).toEqual([])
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
    expect(loggedInListData()).toEqual([])

    await settle(() => expect(sentLogs()).toEqual([API.habits.log('a'), API.habits.log('b')]))
    expect(list.checks()).toEqual(['done', 'done'])
  })

  it('empties the check and shows the error toast when the request fails', async () => {
    const list = await mountList(['a'], () => Response.json({ error: 'No' }, { status: 400 }))

    list.press('a')
    expect(list.checks()).toEqual(['done'])
    expect(loggedInListData()).toEqual([])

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
    .map((id) => makeHabit({ id, title: id, position: ids.indexOf(id), dueDate: today })))))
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
  it('hides the row before the menu closes and before the request leaves, and keeps it hidden while the answer is held', async () => {
    const gate = createGate()
    const list = await mountSkipList(['a'], () => gate.promise.then(() => new Response(null, { status: 204 })))

    await list.pressSkip('a')
    expect(list.shown()).toEqual([])
    expect(dueInListData()).toEqual(['a'])
    expect(sentSkips()).toEqual([])

    await list.closeSheet()
    await settle(() => expect(sentSkips()).toEqual([API.habits.skip('a')]))
    expect(list.shown()).toEqual([])
    await act(async () => { gate.release(); await Promise.resolve() })
  })

  it('keeps both rows skipped after two fast presses', async () => {
    const list = await mountSkipList(['a', 'b', 'c'], () => new Response(null, { status: 204 }))
    // WHY: a loaded machine puts the first write inside the second press, so the clock stands still for both https://vitest.dev/api/vi.html#vi-usefaketimers
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'requestAnimationFrame'], now: PINNED_TEST_TIME })

    await list.pressSkip('a')
    await list.closeSheet()
    await list.pressSkip('b')
    await list.closeSheet()
    expect(list.shown()).toEqual(['c'])

    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    vi.useFakeTimers({ toFake: ['Date'], now: PINNED_TEST_TIME })
    await settle(() => expect(sentSkips()).toEqual([API.habits.skip('a'), API.habits.skip('b')]))
    expect(list.shown()).toEqual(['c'])
  })

  it('shows the row again and sends no skip when the sheet closes with no skip select', async () => {
    const list = await mountSkipList(['a', 'b'], () => new Response(null, { status: 204 }))
    // WHY: a skip write starts after a frame or 100 ms, so a fake clock passes that and the row exit with no real wait https://vitest.dev/api/vi.html#vi-usefaketimers
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'requestAnimationFrame'], now: PINNED_TEST_TIME })

    await list.pressSkip('a')
    expect(list.shown()).toEqual(['b'])

    await list.pressItem(testI18n.t('common.select'))
    await list.closeSheet()
    await act(async () => { await vi.advanceTimersByTimeAsync(100 + motionDurations.fast) })
    vi.useFakeTimers({ toFake: ['Date'], now: PINNED_TEST_TIME })
    await settle(() => expect(list.shown()).toEqual(['a', 'b']))
    expect(sentSkips()).toEqual([])
    expect(dueInListData()).toEqual(['a', 'b'])
  })

  it('shows the row again with the error toast when the request fails', async () => {
    const list = await mountSkipList(['a'], () => Response.json({ error: 'No' }, { status: 400 }))

    await list.pressSkip('a')
    expect(list.shown()).toEqual([])

    await list.closeSheet()
    await settle(() => expect(useAppToastStore.getState().currentToast?.presentation).toBe('error'))
    await settle(() => expect(list.shown()).toEqual(['a']))
    expect(sentSkips()).toEqual([API.habits.skip('a')])
  })
})
