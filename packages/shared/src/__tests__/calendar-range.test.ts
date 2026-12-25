import { describe, it, expect } from 'vitest'
import { differenceInCalendarDays } from 'date-fns'
import {
  buildCalendarRangeModel,
  calendarRangeDayKey,
  MAX_RANGE_DAYS,
  resolveCalendarRangeEnd,
} from '../utils/calendar-range'
import { formatAPIDate, parseAPIDate } from '../utils/dates'
import type { CalendarDayEntry } from '../types/calendar'

function entry(status: CalendarDayEntry['status'], habitId = 'habit'): CalendarDayEntry {
  return { habitId, title: 'Habit', status, isBadHabit: false, dueTime: null, isOneTime: false }
}

describe('buildCalendarRangeModel', () => {
  it('builds fourteen read-only day models and derives all three figures from them', () => {
    expect(MAX_RANGE_DAYS).toBe(14)

    const dayMap = new Map<string, CalendarDayEntry[]>([
      ['2026-06-01', [entry('completed')]],
      ['2026-06-02', [entry('completed')]],
      ['2026-06-03', [entry('completed'), entry('completed', 'second'), entry('missed', 'missed')]],
    ])

    const model = buildCalendarRangeModel(
      parseAPIDate('2026-06-14'),
      dayMap,
      1,
      '2026-06-14',
    )

    expect(model.startKey).toBe('2026-06-01')
    expect(model.endKey).toBe('2026-06-14')
    expect(model.days).toHaveLength(14)
    expect(model.leadingEmptyDays).toBe(0)
    expect(model.stats).toEqual({ totalLogs: 4, missed: 1, bestStreak: 3, hasEntries: true })
  })

  it('uses today explicitly and excludes later days from the figures', () => {
    const dayMap = new Map<string, CalendarDayEntry[]>([
      ['2026-06-15', [entry('completed')]],
    ])

    const model = buildCalendarRangeModel(
      parseAPIDate('2026-06-20'),
      dayMap,
      0,
      '2026-06-14',
    )

    expect(model.leadingEmptyDays).toBe(0)
    expect(model.stats).toEqual({ totalLogs: 0, missed: 0, bestStreak: 0, hasEntries: false })
  })

  it('pages by one complete fourteen-day span', () => {
    expect(formatAPIDate(resolveCalendarRangeEnd(parseAPIDate('2026-06-14'), -1))).toBe('2026-05-31')
    expect(formatAPIDate(resolveCalendarRangeEnd(parseAPIDate('2026-06-14'), 1))).toBe('2026-06-28')
  })
})

describe('calendarRangeDayKey', () => {
  const days = (keys: string[], today?: string) => ({ days: keys.map((dateStr) => ({ dateStr, isToday: dateStr === today })) }) as Parameters<typeof calendarRangeDayKey>[0]

  it('keeps the chosen day while the period has it, then falls to today, then to the first day', () => {
    expect(calendarRangeDayKey(days(['2026-06-01', '2026-06-02'], '2026-06-02'), '2026-06-01')).toBe('2026-06-01')
    expect(calendarRangeDayKey(days(['2026-06-01', '2026-06-02'], '2026-06-02'), '2026-05-01')).toBe('2026-06-02')
    expect(calendarRangeDayKey(days(['2026-05-01', '2026-05-02']), '2026-06-01')).toBe('2026-05-01')
    expect(calendarRangeDayKey(days([]), null)).toBe('')
  })
})
