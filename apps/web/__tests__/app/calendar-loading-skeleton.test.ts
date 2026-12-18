import { describe, expect, it } from 'vitest'
import { CALENDAR_MONTH_GRID_GEOMETRY } from '@orbit/shared/utils/calendar-month-state'
import { CALENDAR_SKELETON_ROWS } from '@/app/(app)/calendar/_components/calendar-loading-skeleton'

describe('Calendário loading skeleton', () => {
  it('draws as many week rows as the tallest month of the real grid', () => {
    expect(CALENDAR_SKELETON_ROWS).toBe(CALENDAR_MONTH_GRID_GEOMETRY.maximumRows)
  })
})
