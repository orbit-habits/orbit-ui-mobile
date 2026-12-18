import { describe, expect, it } from 'vitest'
import { buildCalendarMonthModel, calendarMonthForDay } from '@orbit/shared/utils'
import { calendarWeekRows } from '@/app/(app)/calendar/_components/calendar-loading-skeleton'

describe('calendarWeekRows', () => {
  it.each([0, 1] as const)('counts the rows of the real month grid for every month, weeks starting on %s', (weekStartsOn) => {
    for (const year of [2024, 2025, 2026, 2027]) {
      for (let month = 1; month <= 12; month++) {
        const dayKey = `${year}-${String(month).padStart(2, '0')}-15`
        const { gridDays } = buildCalendarMonthModel(calendarMonthForDay(dayKey), new Map(), weekStartsOn, dayKey)
        expect(calendarWeekRows(dayKey, weekStartsOn), dayKey).toBe(gridDays.length / 7)
      }
    }
  })
})
