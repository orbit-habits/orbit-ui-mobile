import { eachDayOfInterval } from 'date-fns'
import { buildCalendarRangeBounds } from '../hooks/calendar-screen-state-core'
import { formatAPIDate, parseAPIDate } from '../utils/dates'
import { calendarRangeDayMap } from '../hooks/calendar-data-core'
import { expect, it } from 'vitest'
import { makeHabitScheduleItem } from '../test-support/habit-detail-fixtures'
import type { CalendarMonthResponse } from '../types/habit'
import { buildCalendarDayMap, calendarDayMapOf } from '../utils/habits'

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

it.each([
  ['week', '2026-12-30'], ['range', '2027-01-06'], ['agenda', '2026-12-29'],
] as const)('combines the months of a %s across New Year like a single answer', (view, today) => {
  const { queryBounds: { lo, hi } } = buildCalendarRangeBounds(today, null, 1, 0, 0, view)
  const range = { from: formatAPIDate(lo), to: formatAPIDate(hi) }
  const answer = (from: string, to: string, logged: string[]): CalendarMonthResponse => {
    const scheduledDates = eachDayOfInterval({ start: parseAPIDate(from), end: parseAPIDate(to) }).map(date => formatAPIDate(date))
    return {
      habits: ['Walk', 'Read'].map(id => makeHabitScheduleItem({ id, title: id, children: [], instances: [], scheduledDates })),
      logs: { Walk: logged.map(date => ({ id: date, date, value: 1, createdAtUtc: date + 'T12:00:00Z' })) },
    }
  }
  const december = answer('2026-12-01', '2026-12-31', ['2026-12-31'])
  const january = answer('2026-12-28', '2027-01-31', ['2027-01-01'])
  const direct = answer(range.from, range.to, ['2026-12-31', '2027-01-01'])
  expect(calendarRangeDayMap(december, january, range, today)).toEqual(buildCalendarDayMap(direct, range, parseAPIDate(today)))
})
