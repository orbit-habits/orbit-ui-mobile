import { expect, it } from 'vitest'
import { makeHabitScheduleItem } from '../test-support/habit-detail-fixtures'
import type { CalendarMonthResponse } from '../types/habit'
import { calendarDayMapOf } from '../utils/habits'

const september = { from: '2026-09-01', to: '2026-09-30' }
const month = (): CalendarMonthResponse => ({ habits: [makeHabitScheduleItem({ id: 'walk', title: 'Walk', children: [], instances: [], scheduledDates: ['2026-09-10', '2026-09-20'] })], logs: { walk: [] } })

it('builds the days of one answer one time for each range and each today', () => {
  const answer = month()
  const first = calendarDayMapOf(answer, september, '2026-09-15')

  expect([...first.keys()]).toEqual(['2026-09-10', '2026-09-20'])
  expect(calendarDayMapOf(answer, { ...september }, '2026-09-15')).toBe(first)
  expect([...calendarDayMapOf(answer, { from: '2026-09-15', to: '2026-09-21' }, '2026-09-15').keys()]).toEqual(['2026-09-20'])
})

it('builds the days again for a new today and for a new answer', () => {
  const answer = month()
  const statusOn = (dayMap: ReturnType<typeof calendarDayMapOf>, day: string) => dayMap.get(day)?.[0]?.status

  expect(statusOn(calendarDayMapOf(answer, september, '2026-09-10'), '2026-09-10')).toBe('upcoming')
  expect(statusOn(calendarDayMapOf(answer, september, '2026-09-11'), '2026-09-10')).toBe('missed')
  expect(calendarDayMapOf(month(), september, '2026-09-10')).not.toBe(calendarDayMapOf(answer, september, '2026-09-10'))
})
