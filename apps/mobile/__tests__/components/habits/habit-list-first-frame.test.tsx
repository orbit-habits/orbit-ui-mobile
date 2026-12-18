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
import { HabitCheck } from '@/components/habits/habit-check'
import { useAppToastStore } from '@/stores/app-toast-store'

vi.unmock('react-i18next')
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
const settle = (assertion: () => void) => vi.waitFor(async () => {
  await nextTask()
  assertion()
})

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
  return { press, checks: () => ids.map((id) => checkOf(id).props.status as string) }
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
