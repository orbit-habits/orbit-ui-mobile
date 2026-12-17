import { useMemo } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClientProvider, skipToken, useQuery } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { habitKeys, tagKeys } from '@orbit/shared/query'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import { createGate, installHabitHookHarness, makeHabit, makeLogResponse } from '@/__tests__/support/habit-hook-harness'
import { HabitCheck } from '@/components/habits/habit-check'
import { HabitRow } from '@/components/habits/habit-row'
import { useLogHabit } from '@/hooks/use-habits'
import { useAppToastStore } from '@/stores/app-toast-store'

vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (value: string) => value }) }))
vi.mock('@/lib/haptics', () => ({ triggerHaptic: vi.fn(() => Promise.resolve()) }))

const harness = installHabitHookHarness()

function Row({ id }: Readonly<{ id: string }>) {
  const log = useLogHabit()
  const { data } = useQuery<HabitScheduleItem[]>({ queryKey: habitKeys.list({}), queryFn: skipToken })
  const item = data!.find((entry) => entry.id === id)!
  const habit = useMemo(() => createMockHabit({ id, title: id, isCompleted: item.isCompleted, isLoggedInRange: item.isLoggedInRange }), [id, item])
  return <HabitRow habit={habit} fillsCheckAtPress
    actions={{ onLog: () => log.mutateAsync({ habitId: id, intent: 'log' }).catch(() => undefined) }} />
}

async function mountRows(ids: string[]) {
  harness.queryClient.setQueryData(habitKeys.list({}), ids.map((id) => makeHabit({ id })))
  harness.queryClient.setQueryData(tagKeys.lists(), [])
  let tree!: ReactTestRenderer
  await act(async () => {
    tree = create(<QueryClientProvider client={harness.queryClient}>{ids.map((id) => <Row key={id} id={id} />)}</QueryClientProvider>)
    await Promise.resolve()
  })
  const checks = () => tree.root.findAllByType(HabitCheck).map((check) => check.props.status as string)
  const press = (index: number) => {
    const check = tree.root.findAllByType(HabitCheck)[index]!
    let node = check.parent!
    while (typeof node.props.onPress !== 'function') node = node.parent!
    void act(() => { (node.props.onPress as () => void)() })
  }
  return { checks, press, unmount: () => act(() => tree.unmount()) }
}

const sent = () => harness.requests.filter((request) => request.method === 'POST').map((request) => request.path)
const settle = (assertion: () => void) => vi.waitFor(async () => {
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
  assertion()
})

describe('the first frame of a press on the check', () => {
  it('fills the check before the request leaves and keeps it while the answer is held', async () => {
    const gate = createGate()
    harness.setRoute(`POST ${API.habits.log('a')}`, () => gate.promise.then(() => Response.json(makeLogResponse('log-a'))))
    const rows = await mountRows(['a'])

    rows.press(0)
    expect(rows.checks()).toEqual(['done'])
    expect(sent()).toEqual([])

    await settle(() => expect(sent()).toEqual([API.habits.log('a')]))
    expect(rows.checks()).toEqual(['done'])
    await act(async () => { gate.release(); await Promise.resolve() })
    await rows.unmount()
  })

  it('logs both habits of two fast presses', async () => {
    for (const id of ['a', 'b']) harness.setRoute(`POST ${API.habits.log(id)}`, () => Response.json(makeLogResponse(`log-${id}`)))
    const rows = await mountRows(['a', 'b'])

    rows.press(0)
    rows.press(1)
    expect(rows.checks()).toEqual(['done', 'done'])

    await settle(() => expect(sent().sort((left, right) => left.localeCompare(right))).toEqual([API.habits.log('a'), API.habits.log('b')]))
    expect(rows.checks()).toEqual(['done', 'done'])
    await rows.unmount()
  })

  it('empties the check and shows the error when the request fails', async () => {
    harness.setRoute(`POST ${API.habits.log('a')}`, () => Response.json({ error: 'No' }, { status: 400 }))
    const rows = await mountRows(['a'])

    rows.press(0)
    expect(rows.checks()).toEqual(['done'])

    await settle(() => expect(rows.checks()).toEqual(['empty']))
    expect(useAppToastStore.getState().currentToast).not.toBeNull()
    await rows.unmount()
  })

  it('empties the check again when the press writes nothing', async () => {
    let tree!: ReactTestRenderer
    const habit = createMockHabit({ id: 'a', isCompleted: false, isLoggedInRange: false })
    await act(() => { tree = create(<HabitRow habit={habit} fillsCheckAtPress actions={{ onLog: () => Promise.resolve() }} />) })
    let node = tree.root.findAllByType(HabitCheck)[0]!.parent!
    while (typeof node.props.onPress !== 'function') node = node.parent!

    await act(() => { (node.props.onPress as () => void)() })
    expect(tree.root.findAllByType(HabitCheck)[0]!.props.status).toBe('done')

    await settle(() => expect(tree.root.findAllByType(HabitCheck)[0]!.props.status).toBe('empty'))
    await act(() => tree.unmount())
  })
})
