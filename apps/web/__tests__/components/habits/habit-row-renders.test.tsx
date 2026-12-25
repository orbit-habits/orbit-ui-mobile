import { act, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockHabitScheduleChild, createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { formatAPIDate } from '@orbit/shared/utils'
import { apiCalls, clickRowCheck, renderHabitList, server, settle, startHabitListApi, stopHabitListApi } from '@/__tests__/support/habit-list-api'
import { HabitRow } from '@/components/habits/habit-row'
import { useUIStore } from '@/stores/ui-store'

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

let watched: 'Moon' | 'HabitRow' = 'Moon'
const rowRenders: string[] = []
const seenOutputs = new WeakSet<object>()

commits.read = function read(fiber) {
  const output = (watched === 'HabitRow' ? fiber.elementType === HabitRow : (fiber.elementType as { name?: string } | null)?.name === 'Moon') ? fiber.child?.memoizedProps : undefined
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

async function renderToday(view: 'today' | 'all') {
  watched = view === 'today' ? 'Moon' : 'HabitRow'
  useUIStore.setState({ activeView: view })
  const rendered = await renderHabitList({ view, showCompleted: true })
  if (view === 'today') await waitFor(() => expect(rendered.container.querySelector('[data-habit-id="habit-3"]')).toBeInTheDocument())
  else await waitFor(() => expect(rendered.container.querySelectorAll('[data-habit-id]').length).toBeGreaterThanOrEqual(19))
  await waitForRowMotion()
  await settle(rendered.client)
  rowRenders.length = 0
  return rendered
}

async function waitForRowMotion() {
  await act(() => new Promise((resolve) => setTimeout(resolve, 600)))
}

const statusOf = (container: HTMLElement, id: string) =>
  container.querySelector(`[data-habit-id="${id}"] [data-habit-check], [data-habit-id="${id}"] [data-habit-row-control="check"]`)!.getAttribute(view() === 'today' ? 'aria-pressed' : 'data-status')
const view = () => (watched === 'Moon' ? 'today' : 'all')
const logged = (status: string | null) => (view() === 'today' ? status === 'true' : status === 'done')

function expectRendered(shown: 'today' | 'all', changed: string[]) {
  if (shown === 'all') {
    expect(new Set(rowRenders)).toEqual(new Set(changed))
    expect(rowRenders.length).toBeLessThanOrEqual(changed.length + 1)
    return
  }
  for (const id of changed) expect(rowRenders).toContain(id)
  const counts = rowRenders.reduce((all, id) => all.set(id, (all.get(id) ?? 0) + 1), new Map<string, number>())
  expect(Math.max(...counts.values())).toBeLessThanOrEqual(4)
}

describe.each(['today', 'all'] as const)('the parts that one log renders on %s with 20 habits', (shown) => {
  it('reads the list once and renders only the logged habit', async () => {
    const { container, client } = await renderToday(shown)
    const reads = apiCalls('GET', API.habits.list).length

    await clickRowCheck('habit-3')
    await waitFor(() => expect(apiCalls('POST', API.habits.log('habit-3'))).toHaveLength(1))
    await waitForRowMotion()
    await settle(client)

    expect(logged(statusOf(container, 'habit-3'))).toBe(true)
    expect(apiCalls('GET', API.habits.list)).toHaveLength(reads)
    expectRendered(shown, ['habit-3'])
  })

  it('renders only the logged habit when the server rejects its log', async () => {
    server.handleWrite = () => Response.json({ error: 'Rejected' }, { status: 400 })
    const { container, client } = await renderToday(shown)
    const before = statusOf(container, 'habit-3')

    await clickRowCheck('habit-3')
    await waitFor(() => expect(apiCalls('POST', API.habits.log('habit-3'))).toHaveLength(1))
    await waitForRowMotion()
    await settle(client)

    expect(statusOf(container, 'habit-3')).toBe(before)
    expectRendered(shown, ['habit-3'])
  })
})

it('renders the parent and the sub-habit that one log changes on All, and reads the list once', async () => {
  const { container, client } = await renderToday('all')
  const reads = apiCalls('GET', API.habits.list).length

  await clickRowCheck('child')
  await waitFor(() => expect(apiCalls('POST', API.habits.log('child'))).toHaveLength(1))
  await waitForRowMotion()
  await settle(client)

  expect(logged(statusOf(container, 'child'))).toBe(true)
  expect(apiCalls('GET', API.habits.list)).toHaveLength(reads)
  expect(new Set(rowRenders)).toEqual(new Set(['child', 'parent']))
  expect(rowRenders.length).toBeLessThanOrEqual(4)
})
