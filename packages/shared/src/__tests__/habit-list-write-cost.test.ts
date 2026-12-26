import { describe, expect, it, vi } from 'vitest'
import { hashKey, QueryClient } from '@tanstack/query-core'
import { createMockHabitScheduleChild, createMockHabitScheduleItem } from './factories'
import { buildSuccessfulLogPatch, createHabitQueryNormalizer, optimisticPatchEach, optimisticPatchHabit } from '../utils'
import { applyCachedHabitSkips, habitKeys, habitListQueryOptions } from '../query'
import { settleBulkSkippedHabits } from '../query/skip-completion'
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

describe('the cost of one action on many habits', () => {
  function watch(items: HabitScheduleItem[]) {
    const reads = { count: 0 }
    const watched = items.map((item) => new Proxy(item, { get: (target, key, receiver) => { if (key === 'children') reads.count++; return Reflect.get(target, key, receiver) as unknown } }))
    return { reads, watched }
  }
  const chosen = (count: number) => Array.from({ length: count }, (_, index) => `h-${999 - index}`)
  const day = '2026-12-25'

  it('logs 20 habits with the walks of one habit', () => {
    const readsFor = (count: number) => {
      const { reads, watched } = watch(listOf(1000))
      const next = optimisticPatchEach(watched, chosen(count), buildSuccessfulLogPatch)
      expect(next.filter((item) => item.isCompleted).map((item) => item.id)).toEqual(chosen(count).reverse())
      expect(next[0]).toBe(watched[0])
      return reads.count
    }
    expect(readsFor(20)).toBeLessThan(readsFor(1) * 1.2)
  })

  it('patches a parent and its sub-habit in the same walk', () => {
    const child = createMockHabitScheduleChild({ id: 'child' })
    const next = optimisticPatchEach([createMockHabitScheduleItem({ id: 'parent', hasSubHabits: true, children: [child] })], ['parent', 'child'], buildSuccessfulLogPatch)
    expect([next[0]!.isCompleted, next[0]!.children[0]!.isCompleted]).toEqual([true, true])
  })

  it('shows and settles 20 skips with one write of the list each, and a later event of another query reads no habit', () => {
    const client = new QueryClient()
    const key = habitKeys.list({ dateFrom: day, dateTo: day })
    const { reads, watched } = watch(listOf(1000).map((item) => ({ ...item, dueDate: day, scheduledDates: [day] })))
    client.setQueryData(key, watched)
    let writes = 0
    client.getQueryCache().subscribe((event) => { if (event.type === 'updated' && event.action.type === 'success' && event.query.queryKey === client.getQueryCache().find({ queryKey: key })!.queryKey) writes++ })
    const skips = chosen(20).map((habitId) => ({ habitId, date: day }))
    applyCachedHabitSkips(client, skips)
    expect(writes).toBe(1)
    expect(client.getQueryData<HabitScheduleItem[]>(key)!.filter((item) => !item.scheduledDates.includes(day))).toHaveLength(20)
    expect(settleBulkSkippedHabits(client, skips, [[key, watched]], new Set(), day)).toEqual(skips)
    expect(writes).toBe(2)
    reads.count = 0
    client.setQueryData(['profile'], { name: 'Ana' })
    expect(reads.count).toBe(0)
    client.clear()
  })
})

it.each([false, true])('gives 20 refused skips back with two writes of the list at most, in their old order, after a new answer took them away=%s', (removed) => {
  const client = new QueryClient()
  const day = '2026-12-25'
  const key = habitKeys.list({ dateFrom: day, dateTo: day })
  const child = createMockHabitScheduleChild({ id: 'child', dueDate: day, scheduledDates: [day] })
  const items = listOf(200).map((item) => ({ ...item, dueDate: day, scheduledDates: [day], ...(item.id === 'h-7' ? { hasSubHabits: true, children: [child] } : {}) }))
  client.setQueryData(key, items)
  const skips = ['child', ...Array.from({ length: 20 }, (_, index) => `h-${199 - index * 8}`)].map((habitId) => ({ habitId, date: day }))
  const refused = new Set(skips.map(({ habitId }) => habitId))
  applyCachedHabitSkips(client, skips)
  if (removed) client.setQueryData(key, items.filter((item) => !refused.has(item.id)))
  let writes = 0
  client.getQueryCache().subscribe((event) => { if (event.type === 'updated' && event.action.type === 'success' && event.query.queryHash === hashKey(key)) writes++ })
  expect(settleBulkSkippedHabits(client, skips, [[key, items]], refused, day)).toEqual([])
  const settled = client.getQueryData<HabitScheduleItem[]>(key)!
  expect(settled.map((item) => item.id)).toEqual(items.map((item) => item.id))
  expect(settled.every((item) => item.scheduledDates.includes(day))).toBe(true)
  expect(settled[7]!.children[0]!.scheduledDates).toEqual([day])
  expect(writes).toBeLessThanOrEqual(2)
  client.clear()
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
