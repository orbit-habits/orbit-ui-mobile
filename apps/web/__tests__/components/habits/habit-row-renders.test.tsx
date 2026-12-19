import { act, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockHabitScheduleChild, createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { formatAPIDate } from '@orbit/shared/utils'
import { apiCalls, clickRowCheck, renderHabitList, server, settle, startHabitListApi, stopHabitListApi } from '@/__tests__/support/habit-list-api'
import { HabitRow } from '@/components/habits/habit-row'

interface Fiber {
  elementType: unknown
  memoizedProps: { habit: { id: string } }
  child: Fiber | null
  sibling: Fiber | null
}

// WHY: react-dom reads this hook when it loads and hands it each committed tree. A HabitRow that rendered has a child with new props. https://github.com/aidenybai/bippy
const commits = vi.hoisted(() => {
  const listener = { read: (() => {}) as (fiber: Fiber) => void }
  Reflect.set(globalThis, '__REACT_DEVTOOLS_GLOBAL_HOOK__', {
    supportsFiber: true,
    inject: () => 1,
    onCommitFiberRoot: (_renderer: number, root: { current: Fiber }) => listener.read(root.current),
    onCommitFiberUnmount: () => {},
  })
  return listener
})

const rowRenders: string[] = []
const seenOutputs = new WeakSet<object>()

commits.read = function read(fiber) {
  const output = fiber.elementType === HabitRow ? fiber.child?.memoizedProps : undefined
  if (output && !seenOutputs.has(output)) {
    seenOutputs.add(output)
    rowRenders.push(fiber.memoizedProps.habit.id)
  }
  if (fiber.child) read(fiber.child)
  if (fiber.sibling) read(fiber.sibling)
}

beforeEach(() => {
  startHabitListApi()
  const today = formatAPIDate(new Date())
  const schedule = { dueDate: today, scheduledDates: [today] }
  server.habits = Array.from({ length: 18 }, (_, index) => createMockHabitScheduleItem({
    id: `habit-${index}`, title: `Habit ${index}`, position: index, ...schedule,
  }))
  server.habits.push(createMockHabitScheduleItem({
    id: 'parent', title: 'Parent', position: 18, hasSubHabits: true, ...schedule,
    children: [createMockHabitScheduleChild({ id: 'child', title: 'Child', ...schedule })],
  }))
})

afterEach(stopHabitListApi)

async function renderToday() {
  const view = await renderHabitList({ showCompleted: true })
  await waitFor(() => expect(view.container.querySelectorAll('[data-testid="habit-row"]')).toHaveLength(20))
  await waitForRowMotion()
  await settle(view.client)
  rowRenders.length = 0
  return view
}

async function waitForRowMotion() {
  await act(() => new Promise((resolve) => setTimeout(resolve, 600)))
}

const statusOf = (container: HTMLElement, id: string) =>
  container.querySelector(`[data-habit-id="${id}"] [data-habit-check]`)!.getAttribute('data-status')

describe('the habit rows that one log renders on Hoje with 20 habits', () => {
  it.each([
    { logged: 'habit-3', changed: ['habit-3'] },
    { logged: 'child', changed: ['child', 'parent'] },
  ])('renders only $changed for a log of $logged', async ({ logged, changed }) => {
    const { container, client } = await renderToday()
    const reads = apiCalls('GET', API.habits.list).length

    await clickRowCheck(logged)
    await waitFor(() => expect(apiCalls('POST', API.habits.log(logged))).toHaveLength(1))
    await waitForRowMotion()
    await settle(client)

    expect(statusOf(container, logged)).toBe('done')
    expect(apiCalls('GET', API.habits.list)).toHaveLength(reads)
    expect(new Set(rowRenders)).toEqual(new Set(changed))
    expect(rowRenders.length).toBeLessThanOrEqual(3)
  })

  it('renders only the tapped row when the server rejects its log', async () => {
    server.handleWrite = () => Response.json({ error: 'Rejected' }, { status: 400 })
    const { container, client } = await renderToday()
    const before = statusOf(container, 'habit-3')

    await clickRowCheck('habit-3')
    await waitFor(() => expect(apiCalls('POST', API.habits.log('habit-3'))).toHaveLength(1))
    await waitForRowMotion()
    await settle(client)

    expect(statusOf(container, 'habit-3')).toBe(before)
    expect(new Set(rowRenders)).toEqual(new Set(['habit-3']))
  })
})
