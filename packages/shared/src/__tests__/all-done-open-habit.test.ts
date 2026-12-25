import { expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/query-core'
import { checkTodayAllDoneOrDefer, habitKeys } from '../query'
import type { HabitScheduleItem } from '../types/habit'
import { createMockHabitScheduleItem } from './factories'

const today = '2026-09-10'
const COUNTED = { dateFrom: today, dateTo: today, includeOverdue: true }

function dayOf(count: number, doneBefore: number) {
  let reads = 0
  const items = Array.from({ length: count }, (_, index) => createMockHabitScheduleItem({ id: `h-${index}`, title: `Habit ${index}`, children: [], isGeneral: false, isBadHabit: false, isOverdue: false, isCompleted: index < doneBefore, isLoggedInRange: index < doneBefore, dueDate: today, scheduledDates: [today], instances: [] }))
    .map((item) => new Proxy<HabitScheduleItem>(item, { ownKeys: (target) => { reads++; return Reflect.ownKeys(target) } }))
  const client = new QueryClient()
  client.setQueryData(habitKeys.list({ ...COUNTED, completeDay: true }), items)
  client.setQueryData(habitKeys.listTotalCount(COUNTED), count)
  reads = 0
  const check = vi.fn()
  checkTodayAllDoneOrDefer(client, today, today, false, check)
  return { reads, check }
}

it('stops at the first open habit of the day, so a log costs the same in a large account', () => {
  const long = dayOf(1000, 1)
  expect(long.check).not.toHaveBeenCalled()
  expect(long.reads).toBeLessThan(10)
})

it('still tells that the day is done after the last habit', () => {
  const { check } = dayOf(30, 30)
  expect(check).toHaveBeenCalledOnce()
  expect(check.mock.calls[0]![0]).toHaveProperty('size', 30)
})
