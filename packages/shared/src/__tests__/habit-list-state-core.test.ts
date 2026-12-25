import { afterEach,expect,it,vi } from 'vitest'
import { createHabitProgressReader,createUseHabitRecentCompletions } from '../hooks/habit-list-state-core'
import { createHookStateHarness } from '../test-support/hook-state'
import { createMockHabit } from './factories'

afterEach(() => vi.useRealTimers())



it('counts nested child progress once per ancestor', () => {
  const parent = createMockHabit({ id: 'parent' })
  const child = createMockHabit({ id: 'child', parentId: parent.id, isCompleted: true })
  const grandchild = createMockHabit({ id: 'grandchild', parentId: child.id })
  const habits = [parent, child, grandchild]
  const progress = createHabitProgressReader(id => habits.filter(habit => habit.parentId === id), { isDueOnSelectedDate: () => true }, 'today')
  expect(progress(parent.id)).toEqual({ done: 1, total: 2 })
  expect(progress(child.id)).toEqual({ done: 0, total: 1 })
  expect(progress(grandchild.id)).toEqual({ done: 0, total: 0 })
})

it('counts only the habits that a row asks for, so a list of 1000 costs the same as a list of 10', () => {
  const askedOf = (count: number) => {
    const habits = Array.from({ length: count }, (_, index) => [createMockHabit({ id: `p-${index}` }), createMockHabit({ id: `c-${index}`, parentId: `p-${index}` })]).flat()
    const isDueOnSelectedDate = vi.fn(() => true)
    const progress = createHabitProgressReader(id => habits.filter(habit => habit.parentId === id), { isDueOnSelectedDate }, 'today')
    for (const id of ['p-0', 'p-1', 'p-0']) expect(progress(id)).toEqual({ done: 0, total: 1 })
    return isDueOnSelectedDate.mock.calls.length
  }
  expect(askedOf(10)).toBe(2)
  expect(askedOf(1000)).toBe(2)
})

it('expires recent completions per date and releases its timers on unmount', () => {
  vi.useFakeTimers()
  const state = createHookStateHarness()
  let cleanup: (() => void) | undefined
  let dates = new Map<string, Set<string>>()
  const useRecent = createUseHabitRecentCompletions({
    useRef: value => { const [ref] = state.useState(() => ({ current: value })); return ref },
    useEffect: effect => { cleanup = effect() ?? undefined }, useCallback: callback => callback,
  }, 150)
  const recent = state.render(() => useRecent({ selectedDateStr: '2026-09-16', setRecentlyCompletedDates: update => { dates = typeof update === 'function' ? update(dates) : update } }))
  recent.markRecentlyCompleted('habit')
  recent.markRecentlyCompleted('habit', '2026-09-15')
  expect(dates.get('habit')?.has('2026-09-16')).toBe(true)
  recent.clearRecentlyCompleted('habit', '2026-09-15')
  expect(dates.get('habit')?.has('2026-09-15')).toBe(false)
  vi.advanceTimersByTime(150)
  expect(dates.size).toBe(0)
  recent.markRecentlyCompleted('habit')
  recent.resetRecentlyCompleted()
  expect(dates.size).toBe(0)
  expect(vi.getTimerCount()).toBe(0)
  recent.markRecentlyCompleted('habit')
  cleanup?.()
  expect(vi.getTimerCount()).toBe(0)
})

it('marks 30 habits of a bulk log with one change of the list and ends their marks with one more', () => {
  vi.useFakeTimers()
  const state = createHookStateHarness()
  let changes = 0
  let dates = new Map<string, Set<string>>()
  const useRecent = createUseHabitRecentCompletions({
    useRef: value => { const [ref] = state.useState(() => ({ current: value })); return ref },
    useEffect: () => undefined, useCallback: callback => callback,
  }, 150)
  const recent = state.render(() => useRecent({ selectedDateStr: '2026-09-16', setRecentlyCompletedDates: update => { changes += 1; dates = typeof update === 'function' ? update(dates) : update } }))
  const habitIds = Array.from({ length: 30 }, (_, index) => `habit-${index}`)
  recent.markRecentlyCompleted(habitIds)
  expect(changes).toBe(1)
  expect(dates.size).toBe(30)

  vi.advanceTimersByTime(100)
  recent.markRecentlyCompleted('habit-7')
  changes = 0
  vi.advanceTimersByTime(50)
  expect(changes).toBe(1)
  expect([...dates.keys()]).toEqual(['habit-7'])
  vi.advanceTimersByTime(100)
  expect(dates.size).toBe(0)
})
