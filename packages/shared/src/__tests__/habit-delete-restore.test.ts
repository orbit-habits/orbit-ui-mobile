import { describe, expect, it } from 'vitest'
import { QueryClient } from '@tanstack/query-core'
import { createMockHabitScheduleChild, createMockHabitScheduleItem } from './factories'
import { habitKeys, type HabitListSnapshots } from '../query/keys'
import { removeCachedHabitDetailChild, restoreCachedDeletedHabits } from '../query/habit-cache'
import { restoreDeletedHabits } from '../utils/habit-delete-restore'
import { optimisticRemoveHabits } from '../utils/habit-optimistic'
import type { HabitDetail } from '../types/habit'

const today = '2026-09-12'
const child = (id: string, overrides = {}) => createMockHabitScheduleChild({ id, dueDate: today, scheduledDates: [today], ...overrides })
const parent = (id: string, children = [child(`${id}-a`), child(`${id}-b`)]) =>
  createMockHabitScheduleItem({ id, dueDate: today, scheduledDates: [today], hasSubHabits: true, children })

describe('restoreDeletedHabits', () => {
  it('puts back only the failed top-level habit and drops one that was deleted for good', () => {
    const snapshot = [parent('p1'), parent('p2'), parent('p3')]
    const current = optimisticRemoveHabits(snapshot, ['p1', 'p2'])

    expect(restoreDeletedHabits(current, snapshot, new Set(['p1'])).map((habit) => habit.id)).toEqual(['p1', 'p3'])
  })

  it('keeps a newer write of a sibling sub-habit and restores the failed one in its place', () => {
    const snapshot = [parent('p1')]
    const current = optimisticRemoveHabits(snapshot, ['p1-a'])
    const logged = [{ ...current[0]!, children: [child('p1-b', { isCompleted: true })] }]

    const restored = restoreDeletedHabits(logged, snapshot, new Set(['p1-a']))

    expect(restored[0]?.children.map((row) => [row.id, row.isCompleted])).toEqual([['p1-a', false], ['p1-b', true]])
    expect(restored[0]?.hasSubHabits).toBe(true)
  })

  it('keeps a habit that came into the list after the snapshot', () => {
    const snapshot = [parent('p1')]
    const current = [...optimisticRemoveHabits(snapshot, ['p1']), parent('created')]

    expect(restoreDeletedHabits(current, snapshot, new Set(['p1'])).map((habit) => habit.id)).toEqual(['p1', 'created'])
  })
})

describe('restoreCachedDeletedHabits', () => {
  it('restores the failed habit in each list and corrects the total of a day list', () => {
    const client = new QueryClient()
    const filters = { dateFrom: today, dateTo: today }
    const dayKey = habitKeys.list({ ...filters, completeDay: true })
    const plainKey = habitKeys.list(filters)
    const countKey = habitKeys.listTotalCount(filters)
    const snapshot = [createMockHabitScheduleItem({ id: 'one' }), createMockHabitScheduleItem({ id: 'two' })]
    client.setQueryData(dayKey, snapshot)
    client.setQueryData(plainKey, snapshot)
    client.setQueryData(countKey, 2)
    const previous: HabitListSnapshots = [[dayKey, snapshot], [plainKey, snapshot]] as unknown as HabitListSnapshots
    client.setQueryData(dayKey, optimisticRemoveHabits(snapshot, ['one']))
    client.setQueryData(countKey, 1)
    client.setQueryData(plainKey, optimisticRemoveHabits(snapshot, ['one']))

    restoreCachedDeletedHabits(client, previous, new Set(['one']))

    expect(client.getQueryData<typeof snapshot>(dayKey)?.map((habit) => habit.id)).toEqual(['one', 'two'])
    expect(client.getQueryData<typeof snapshot>(plainKey)?.map((habit) => habit.id)).toEqual(['one', 'two'])
    expect(client.getQueryData(countKey)).toBe(2)
  })

  it('leaves a list that is no longer cached alone', () => {
    const client = new QueryClient()
    const key = habitKeys.list({ dateFrom: today, dateTo: today })

    restoreCachedDeletedHabits(client, [[key, [createMockHabitScheduleItem({ id: 'one' })]]] as unknown as HabitListSnapshots, new Set(['one']))

    expect(client.getQueryData(key)).toBeUndefined()
  })
})

describe('removeCachedHabitDetailChild', () => {
  it('removes the child from each detail tree that holds it and skips the others', () => {
    const client = new QueryClient()
    const holder = { ...parent('p1'), children: [child('p1-a'), child('p1-b')] } as unknown as HabitDetail
    const other = { ...parent('p2'), children: [child('p2-a')] } as unknown as HabitDetail
    client.setQueryData(habitKeys.detail('p1'), holder)
    client.setQueryData(habitKeys.detail('p2'), other)

    const updates = removeCachedHabitDetailChild(client, 'p1-a')

    expect(updates.map((update) => update.queryKey)).toEqual([habitKeys.detail('p1')])
    expect(client.getQueryData<HabitDetail>(habitKeys.detail('p1'))?.children.map((row) => row.id)).toEqual(['p1-b'])
    expect(client.getQueryData(habitKeys.detail('p2'))).toBe(other)
  })
})
