import { describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/query-core'
import { createMockHabitScheduleItem } from './factories'
import { createHabitQueryNormalizer, optimisticPatchHabit } from '../utils'
import { habitListQueryOptions } from '../query'
import { buildCalendarDayMap } from '../utils/habits'
import { getAccountDateTime } from '../utils/dates'
import type { HabitScheduleItem } from '../types/habit'

const listOf = (count: number) => Array.from({ length: count }, (_, index) => createMockHabitScheduleItem({ id: `h-${index}`, title: `Habit ${index}`, position: index }))
const adapters = { readPage: vi.fn(), getAccountGeneration: () => 0 }

describe('the cost of one write in a long habit list', () => {
  it('gives a new object to the habit that changed only', () => {
    const items = listOf(1000)
    const next = optimisticPatchHabit(items, 'h-500', { isCompleted: true })
    expect(next.filter((item, index) => item !== items[index]).map((item) => item.id)).toEqual(['h-500'])
    expect(optimisticPatchHabit(items, 'missing', { isCompleted: true })).toBe(items)
  })

  it('normalizes the habit that changed only, and gives the finished result to the next screen', () => {
    const items = listOf(1000)
    const normalize = createHabitQueryNormalizer()
    const before = normalize(items)
    const next = optimisticPatchHabit(items, 'h-500', { isCompleted: true })
    const after = normalize(next)
    expect([...after.habitsById].filter(([id, habit]) => before.habitsById.get(id) !== habit).map(([id]) => id)).toEqual(['h-500'])
    expect(createHabitQueryNormalizer()(next)).toBe(after)
  })

  it('reads no field of a habit that kept its object when the list is written', () => {
    const items = listOf(1000)
    let reads = 0
    const watched = items.map((item) => new Proxy(item, { ownKeys: (target) => { reads++; return Reflect.ownKeys(target) } }))
    const share = habitListQueryOptions({}, {}, new QueryClient(), adapters).structuralSharing as (previous: HabitScheduleItem[], next: HabitScheduleItem[]) => HabitScheduleItem[]
    const next = [...watched]
    next[500] = { ...items[500]!, isCompleted: true }
    reads = 0
    const shared = share(watched, next)
    expect(shared[0]).toBe(watched[0])
    expect(shared[500]!.isCompleted).toBe(true)
    expect(reads).toBeLessThan(5)
  })

  it('keeps each habit that a new answer of the server repeats', () => {
    const items = listOf(20)
    const share = habitListQueryOptions({}, {}, new QueryClient(), adapters).structuralSharing as (previous: HabitScheduleItem[], next: HabitScheduleItem[]) => HabitScheduleItem[]
    expect(share(items, structuredClone(items))).toBe(items)
    const answer = structuredClone(items).slice(1)
    answer[3]!.title = 'New'
    expect(share(items, answer).filter((item) => !items.includes(item)).map((item) => item.title)).toEqual(['New'])
  })
})

it('makes one clock for a time zone, for each date that it reads', () => {
  let made = 0
  const Native = Intl.DateTimeFormat
  class Counted extends Native {
    constructor(...options: ConstructorParameters<typeof Native>) { super(...options); made++ }
  }
  vi.stubGlobal('Intl', { ...Intl, DateTimeFormat: Counted })
  try {
    for (let day = 1; day <= 20; day++) getAccountDateTime(new Date(Date.UTC(2026, 0, day)), 'Pacific/Chatham')
    expect(made).toBe(1)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('gives each open day its status, before and after today', () => {
  const habit = createMockHabitScheduleItem({ id: 'a', scheduledDates: ['2026-01-01', '2026-01-02', '2026-01-03'], instances: [] })
  const map = buildCalendarDayMap({ habits: [habit], logs: {} }, { from: '2026-01-01', to: '2026-01-31' }, new Date(2026, 0, 2, 12))
  expect([...map.values()].map(([entry]) => entry!.status)).toEqual(['missed', 'upcoming', 'upcoming'])
})
