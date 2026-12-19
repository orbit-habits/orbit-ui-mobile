import { describe, expect, it } from 'vitest'
import { makeEnrichedHabitDetail } from '../test-support/habit-detail-fixtures'
import { habitScheduleChildSchema, habitScheduleItemSchema } from '../types/habit'
import { needsHabitDetailListFallback } from '../utils/habit-detail-flow'
import { resolveDetailCleanDays } from '../utils/habit-clean-days'
import { createMockHabit, createMockHabitScheduleItem } from './factories'

describe('clean days of a habit to avoid', () => {
  it('keeps the API count on a schedule item and on a child', () => {
    const item = createMockHabitScheduleItem()
    const child = { ...item, cleanDays: 3, instances: [], children: [] }
    const parsed = habitScheduleItemSchema.parse({ ...item, cleanDays: 10, children: [child] })
    expect([parsed.cleanDays, parsed.children[0]?.cleanDays]).toEqual([10, 3])
    expect(habitScheduleChildSchema.parse({ ...child, cleanDays: null }).cleanDays).toBeNull()
  })

  it('takes the count of today and ends the run at a slip logged today', () => {
    const habit = createMockHabit({ isBadHabit: true, cleanDays: 9 })
    expect(resolveDetailCleanDays(habit, { cleanDays: 10 }, [], '2026-09-12')).toBe(10)
    expect(resolveDetailCleanDays(habit, undefined, [{ date: '2026-09-12', value: 1 }], '2026-09-12')).toBe(0)
    expect(resolveDetailCleanDays(createMockHabit({ cleanDays: 9 }), undefined, [], '2026-09-12')).toBeNull()
  })

  it('asks for the full list only for a habit to avoid absent from today', () => {
    const detail = makeEnrichedHabitDetail()
    expect(needsHabitDetailListFallback(detail, new Map())).toBe(true)
    expect(needsHabitDetailListFallback(detail, new Map([[detail.id, {}]]))).toBe(false)
    expect(needsHabitDetailListFallback(detail)).toBe(false)
  })
})
