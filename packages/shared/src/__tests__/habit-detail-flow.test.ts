import { describe, expect, it, vi } from 'vitest'
import type { HabitLog } from '../types/calendar'
import { habitDetailSchema, normalizedHabitSchema, updateHabitRequestSchema, type HabitMetrics, type UpdateHabitRequest } from '../types/habit'
import { normalizeHabitDetailForDrill } from '../utils/drill-navigation'
import {
  appendHabitDetailChild, buildHabitDetailUpdateRequest, buildHabitDetailChildDateModel, buildHabitHistoryMonth, buildHabitRing, habitRecentTurns, canNavigateHabitHistoryBack, canNavigateHabitHistoryForward, buildHabitDetailReminderRows, isHabitDetailCompletionDisabled, hasAuthoritativeHabitRelationshipState, isHabitHistoryMonthLoaded, isHabitSlipping, mergeHabitDetailWithScopedHabit, removeHabitDetailChild, resolveHabitDetailDone, shouldShowHabitMetrics,
} from '../utils/habit-detail-flow'
import { createMockHabit } from './factories'
import {
  makeHabitDetail,
  makeEnrichedHabitDetail,
  makeHabitScheduleItem,
  makeMonthlyChildDaySchedule,
  makeTaggedNestedHabitScheduleItem,
  makeHabitDetailScopedParent,
  makeLoggedGeneralHabitDetailChild,
} from '../test-support/habit-detail-fixtures'
import { normalizeHabitQueryData } from '../utils/habit-normalization'
import { addDays } from 'date-fns'
import { formatAPIDate, parseAPIDate } from '../utils/dates'

const recurring = {
  createdAtUtc: '2026-01-01T12:00:00Z',
  days: ['Monday', 'Wednesday', 'Friday'],
  dueDate: '2026-08-28',
  scheduledStartDate: '2026-01-02',
  endDate: null,
  frequencyQuantity: 1,
  frequencyUnit: 'Day',
  isBadHabit: false,
  isGeneral: false,
  isFlexible: false,
}
const today = new Date(2026, 7, 28)

describe('nullable detail temporal writes', () => {

  it.each(['dueTime', 'dueEndTime'] as const)('resolves current and explicit %s values before serialization', (field) => {
    const detail = { ...makeHabitDetail(), dueTime: '08:00', dueEndTime: '09:00:00' }
    const habit = mergeHabitDetailWithScopedHabit(detail, undefined, detail.dueDate)
    for (const value of [undefined, null, '', '00:00', '00:00:00', '12:34', '12:34:56', 'invalid']) {
      const request = buildHabitDetailUpdateRequest(habit, { [field]: value })
      expect(request[field]).toBe(value === undefined ? habit[field] : value === '' ? null : value)
      const other = field === 'dueTime' ? 'dueEndTime' : 'dueTime'
      expect(request[other]).toBe(habit[other])
    }
    expect(buildHabitDetailUpdateRequest(habit, {})[field]).toBe(habit[field])
    expect(buildHabitDetailUpdateRequest(habit, { [field]: habit[field] })[field]).toBe(habit[field])
  })

  it.each([null, '2026-12-31'])('preserves nullable end date %s and its explicit removal intent', (endDate) => {
    const detail = { ...makeHabitDetail(), endDate }
    const habit = mergeHabitDetailWithScopedHabit(detail, undefined, detail.dueDate)
    const rename = buildHabitDetailUpdateRequest(habit, { title: 'Read daily' })
    expect(rename.endDate).toBe(endDate)
    expect(rename).not.toHaveProperty('clearEndDate')
    const clear = buildHabitDetailUpdateRequest(habit, { endDate: null })
    expect(clear.endDate).toBeNull()
    if (endDate) expect(clear.clearEndDate).toBe(true)
    else expect(clear).not.toHaveProperty('clearEndDate')
  })

})

const log = (date: string, createdAtUtc = `${date}T12:00:00Z`): HabitLog => ({
  id: date,
  date,
  value: 1,
  createdAtUtc,
})

describe('habit detail flow model', () => {
  it('accepts a one-time detail with nullable frequency and no weekdays', () => {
    const schedule = {
      frequencyUnit: null,
      frequencyQuantity: null,
      schedule: 'OneTime',
      dueDate: '2026-10-26',
      startDate: '2026-10-20',
      days: [],
    }
    const detail = habitDetailSchema.parse({ ...makeEnrichedHabitDetail(), ...schedule })

    expect(detail).toMatchObject(schedule)
    expect(mergeHabitDetailWithScopedHabit(detail, undefined, schedule.startDate))
      .toMatchObject({ ...schedule, title: detail.title })
  })

  it('appends and removes children in a mounted detail tree', () => {
    const parent = { ...createMockHabit({ id: 'parent-1', isGeneral: true }), children: [] }
    const withChild = appendHabitDetailChild(parent, 'offline-child-1', {
      title: 'Warmup',
      dueDate: '',
      checklistItems: [{ text: 'Shoes', isChecked: false }],
    })

    expect(withChild.children[0]).toMatchObject({
      id: 'offline-child-1',
      title: 'Warmup',
      dueDate: parent.dueDate,
      isGeneral: true,
      position: 0,
    })
    expect(removeHabitDetailChild(withChild, 'offline-child-1').children).toEqual([])
  })

  it('shows the days of the month of a new monthly sub-habit at once', () => {
    const parent = { ...createMockHabit({ id: 'parent-1' }), children: [] }
    const withChild = appendHabitDetailChild(parent, 'child-1', { title: 'Rent', dueDate: '', frequencyUnit: 'Month', frequencyQuantity: 1, monthDays: [5, 20] })
    expect(withChild.children[0]?.monthDays).toEqual([5, 20])
  })

  it('removes a nested child without dropping its ancestors', () => {
    const nested = { ...createMockHabit({ id: 'nested-1' }), children: [] }
    const child = { ...createMockHabit({ id: 'child-1' }), children: [nested] }
    const parent = { ...createMockHabit({ id: 'parent-1' }), children: [child] }

    expect(removeHabitDetailChild(parent, 'nested-1').children[0]?.children).toEqual([])
  })

  it('omits unowned fields from inline updates and includes explicit values', () => {
    const habit = createMockHabit({
      slipAlertEnabled: true,
      linkedGoals: [{ id: 'goal-1', title: 'Read more' }],
    })

    const rename = buildHabitDetailUpdateRequest(habit, { title: 'Read daily' })
    expect(rename).not.toHaveProperty('slipAlertEnabled')
    expect(rename).not.toHaveProperty('goalIds')

    expect(buildHabitDetailUpdateRequest(habit, { slipAlertEnabled: false }))
      .toMatchObject({ slipAlertEnabled: false })
    expect(buildHabitDetailUpdateRequest(habit, { goalIds: [] }))
      .toMatchObject({ goalIds: [] })
  })

  it('builds schedule, reminder, and text field updates without dropping habit data', () => {
    const habit = createMockHabit({
      description: 'Old description',
      dueTime: '08:00',
      reminderEnabled: true,
      reminderTimes: [15],
    })
    const scheduledReminders = [{ time: '20:30', when: 'same_day' as const }]
    const request = buildHabitDetailUpdateRequest(habit, {
      description: 'New description',
      dueTime: '09:15',
      endDate: '2026-12-31',
      frequencyUnit: 'Day',
      frequencyQuantity: 2,
      days: ['Tuesday', 'Thursday'],
      reminderEnabled: true,
      reminderTimes: [30],
      scheduledReminders,
    })

    expect(request).toMatchObject({
      title: habit.title,
      description: 'New description',
      dueTime: '09:15',
      endDate: '2026-12-31',
      frequencyUnit: 'Day',
      frequencyQuantity: 2,
      days: ['Tuesday', 'Thursday'],
      reminderEnabled: true,
      reminderTimes: [30],
      scheduledReminders,
    })
  })

  it('uses the explicit API signal when an inline edit clears the end date', () => {
    const habit = createMockHabit({ endDate: '2026-12-31' })

    expect(buildHabitDetailUpdateRequest(habit, { endDate: null })).toMatchObject({
      endDate: null,
      clearEndDate: true,
    })
  })

  it('lists reminder clocks and offsets in the order in which they ring', () => {
    const habit = createMockHabit({ dueTime: '09:00', reminderEnabled: true, reminderTimes: [0, 30], scheduledReminders: [{ when: 'same_day', time: '08:00' }, { when: 'day_before', time: '20:00' }] })
    const translate = (key: string) => key
    expect(buildHabitDetailReminderRows(habit, translate)).toEqual([
      { key: 'day_before:20:00', time: '20:00', label: 'habits.detail.reminderDayBefore' },
      { key: 'same_day:08:00', time: '08:00', label: 'habits.detail.reminderSameDay' },
      { key: 'offset:30', time: '08:30', label: 'habits.form.reminder30min' },
      { key: 'offset:0', time: '09:00', label: 'habits.detail.reminderHabitTime' },
    ])
    expect(buildHabitDetailReminderRows({ ...habit, reminderEnabled: false }, translate)).toEqual([])
    expect(buildHabitDetailReminderRows({ ...habit, dueTime: null }, translate)).toHaveLength(2)
    expect(buildHabitDetailReminderRows({ ...habit, dueTime: '00:10', reminderTimes: [30], scheduledReminders: [] }, translate)[0]?.time).toBe('23:40')
  })

  it('lists the reminders that the create flow saves as relative reminders', () => {
    const habit = createMockHabit({ dueTime: '18:00', reminderEnabled: true, reminderTimes: [], scheduledReminders: [], relativeReminders: [{ minutesBefore: 0, when: null, time: null }, { minutesBefore: 15, when: null, time: null }, { minutesBefore: null, when: 'day_before', time: '20:00' }] })
    expect(buildHabitDetailReminderRows(habit, (key: string) => key)).toEqual([
      { key: 'day_before:20:00', time: '20:00', label: 'habits.detail.reminderDayBefore' },
      { key: 'offset:15', time: '17:45', label: 'habits.form.reminder15min' },
      { key: 'offset:0', time: '18:00', label: 'habits.detail.reminderHabitTime' },
    ])
  })

  it('keeps detail completion inside the selected date boundary', () => {
    const habit = createMockHabit()
    expect(isHabitDetailCompletionDisabled(habit, '2026-08-28', '2026-08-28')).toBe(false)
    expect(isHabitDetailCompletionDisabled(habit, '2026-08-20', '2026-08-28')).toBe(true)
    expect(isHabitDetailCompletionDisabled(habit, '2026-08-29', '2026-08-28')).toBe(true)
    expect(isHabitDetailCompletionDisabled(null, '2026-08-29', '2026-08-28')).toBe(true)
    expect(isHabitDetailCompletionDisabled({ ...habit, frequencyUnit: null, isGeneral: false }, '2026-08-29', '2026-08-28')).toBe(false)
  })

  it('merges scoped relationship and selected-date state into detail data', () => {
    const detail = makeHabitDetail()
    const scoped = makeHabitDetailScopedParent()
    const merged = mergeHabitDetailWithScopedHabit(detail, scoped, '2026-08-28')

    expect(merged).toMatchObject({
      title: detail.title,
      tags: scoped.tags,
      linkedGoals: scoped.linkedGoals,
      instances: scoped.instances,
    })
    expect(mergeHabitDetailWithScopedHabit(detail, undefined, '2026-08-28').title)
      .toBe(detail.title)
  })

  it('keeps authoritative relationships when the selected date has no schedule item', () => {
    const detail = { ...makeHabitDetail(), isBadHabit: true }
    const authoritative = {
      ...makeHabitDetailScopedParent(),
      isBadHabit: true,
      linkedGoals: [{ id: 'goal-1', title: 'Read more' }],
      slipAlertEnabled: true,
      instances: [],
    }

    expect(mergeHabitDetailWithScopedHabit(detail, authoritative, '2026-08-29', undefined)).toMatchObject({
      linkedGoals: authoritative.linkedGoals,
      slipAlertEnabled: true,
      instances: [],
    })
  })

  it('uses the selected-date relationship state for a general habit', () => {
    const detail = { ...makeHabitDetail(), isGeneral: true }
    const scoped = {
      ...makeHabitDetailScopedParent(),
      isGeneral: true,
      linkedGoals: [{ id: 'goal-general', title: 'Stay balanced' }],
      slipAlertEnabled: true,
    }

    expect(mergeHabitDetailWithScopedHabit(detail, undefined, '2026-08-28', scoped)).toMatchObject({
      linkedGoals: scoped.linkedGoals,
      slipAlertEnabled: true,
    })
  })

  it('gates relationship controls by authority in real normalized schedule rows', () => {
    const detail = makeHabitDetail()
    const normalized = normalizeHabitQueryData([makeHabitScheduleItem()])
    const authoritative = normalized.habitsById.get('habit-1')
    const nestedChild = normalized.habitsById.get('child-1')
    const general = normalizeHabitQueryData([makeHabitScheduleItem({ isGeneral: true })])
      .habitsById.get('habit-1')

    expect(hasAuthoritativeHabitRelationshipState(detail, authoritative, undefined)).toBe(true)
    expect(hasAuthoritativeHabitRelationshipState({ ...detail, isGeneral: true }, undefined, general)).toBe(true)
    expect(hasAuthoritativeHabitRelationshipState(detail, nestedChild, nestedChild)).toBe(false)
  })

  it('merges nested list enrichment without granting relationship authority', () => {
    const detail = { ...makeHabitDetail(), id: 'child-1', isBadHabit: true, children: [] }
    const nestedChild = normalizeHabitQueryData([makeTaggedNestedHabitScheduleItem()])
      .habitsById.get('child-1')
    const merged = mergeHabitDetailWithScopedHabit(detail, nestedChild, '2026-08-28', nestedChild)

    expect(merged.tags).toEqual([{ id: 'tag-child', name: 'Nested focus', color: '#123456' }])
    expect(merged.linkedGoals).toEqual([])
    expect(merged.slipAlertEnabled).toBe(false)
    expect(hasAuthoritativeHabitRelationshipState(detail, nestedChild, nestedChild)).toBe(false)
  })

  it('draws the last 30 scheduled days with the newest one at the place of today', () => {
    const ring = buildHabitRing(recurring, [log('2026-08-28')], today, 1)
    expect(ring.points).toHaveLength(30)
    expect(ring.points.at(-1)).toBe('done')
    expect(new Set(ring.points.slice(0, -1))).toEqual(new Set(['open']))
    expect(ring).toMatchObject({ unit: 'scheduledDay', every: 1, count: 30 })
  })

  it('draws one point for each week of a weekly habit and none before its start', () => {
    const weekly = { ...recurring, days: [], frequencyUnit: 'Week', createdAtUtc: '2026-10-30T12:00:00Z', dueDate: '2026-12-25', scheduledStartDate: '2026-10-30' }
    const logs = ['2026-10-30', '2026-11-08', '2026-11-17', '2026-12-09', '2026-12-15'].map((date) => log(date))
    const now = parseAPIDate('2026-12-24')
    const ring = buildHabitRing(weekly, logs, now, 1)
    expect(ring.points.slice(0, 21)).toEqual(Array.from({ length: 21 }, () => 'none'))
    expect(ring.points.slice(21)).toEqual(['done', 'done', 'open', 'done', 'open', 'open', 'done', 'done', 'open'])
    expect(ring).toMatchObject({ unit: 'week', count: 9 })
    expect(habitRecentTurns(ring, weekly, now)).toEqual({ unit: 'week', every: 1, done: 4, total: 8 })
  })

  it('draws an old month only when the logs reach back to it', () => {
    const monthly = { ...recurring, days: [], frequencyUnit: 'Month', dueDate: '2024-01-05', scheduledStartDate: '2024-01-05' }
    expect(buildHabitRing(monthly, [log('2026-08-05')], today, 1).count).toBe(12)
    expect(buildHabitRing(monthly, [log('2026-08-05'), log('2024-06-09')], today, 1).count).toBe(27)
    const avoided = { ...monthly, isBadHabit: true }
    expect(buildHabitRing(avoided, [], today, 1).count).toBe(12)
  })

  it('derives slipping from zero streak, a fallen rate, and three days without logs', () => {
    const metrics: HabitMetrics = {
      currentStreak: 0,
      longestStreak: 12,
      weeklyCompletionRate: 0,
      monthlyCompletionRate: 41,
      totalCompletions: 12,
      lastCompletedDate: '2026-08-20',
    }
    expect(isHabitSlipping(recurring, metrics, [log('2026-08-20')], today, 'UTC', 1)).toBe(true)
    expect(isHabitSlipping(recurring, metrics, [log('2026-08-27')], today, 'UTC', 1)).toBe(false)
  })

  it('states a fact only for a habit that repeats, goes on and has a done turn', () => {
    const daily = { ...recurring, days: [], scheduledStartDate: '2026-08-27' }
    const fact = (habit: typeof daily | typeof recurring, logs: HabitLog[]) => habitRecentTurns(buildHabitRing(habit, logs, today, 1), habit, today)
    expect(fact(daily, [log('2026-08-27')])).toEqual({ unit: 'day', every: 1, done: 1, total: 7 })
    expect(fact(daily, [])).toBeNull()
    expect(fact({ ...daily, endDate: '2026-08-27' } as never, [log('2026-08-27')])).toBeNull()
    expect(fact({ ...daily, frequencyUnit: null, dueDate: '2026-08-27' } as never, [log('2026-08-27')])).toBeNull()
    expect(fact({ ...daily, frequencyUnit: 'Week' }, [log('2026-08-27')])).toEqual({ unit: 'week', every: 1, done: 1, total: 1 })
  })

  it('does not call a weekly habit slipping while its first week is open', () => {
    const metrics: HabitMetrics = { currentStreak: 0, longestStreak: 0, weeklyCompletionRate: 0, monthlyCompletionRate: 0, totalCompletions: 0, lastCompletedDate: null }
    const weekly = { ...recurring, days: [], frequencyUnit: 'Week', createdAtUtc: '2026-08-24T12:00:00Z', dueDate: '2026-08-24', scheduledStartDate: '2026-08-24' }
    expect(isHabitSlipping(weekly, metrics, [], today, 'UTC', 1)).toBe(false)
    expect(isHabitSlipping(weekly, metrics, [], addDays(today, 7), 'UTC', 1)).toBe(true)
  })

  it('marks the due day of a weekly habit as a miss only when its week is over and holds no log', () => {
    const weekly = { ...recurring, days: [], frequencyUnit: 'Week', dueDate: '2026-08-07', scheduledStartDate: '2026-08-07' }
    const days = buildHabitHistoryMonth(weekly, [log('2026-08-09')], today, today, 1)
    const outcome = (date: string) => days.find((day) => day.dateStr === date)?.outcome
    expect([outcome('2026-08-07'), outcome('2026-08-09')]).toEqual(['done-elsewhere', 'full'])
    expect([outcome('2026-08-13'), outcome('2026-08-14')]).toEqual(['not-scheduled', 'none'])
    expect(outcome('2026-08-28')).toBe('open')
    const avoided = buildHabitHistoryMonth({ ...weekly, isBadHabit: true }, [log('2026-08-09')], today, today, 1)
    expect(avoided.filter((day) => !day.outsideMonth && day.outcome === 'none').map((day) => day.dateStr)).toEqual(['2026-08-09'])
    expect(avoided.find((day) => day.dateStr === '2026-08-14')?.outcome).toBe('full')
  })

  it('does not call a newly created habit slipping', () => {
    const metrics: HabitMetrics = {
      currentStreak: 0,
      longestStreak: 0,
      weeklyCompletionRate: 0,
      monthlyCompletionRate: 0,
      totalCompletions: 0,
      lastCompletedDate: null,
    }
    expect(isHabitSlipping({ ...recurring, createdAtUtc: '2026-08-28T12:00:00Z' }, metrics, [], today, 'UTC', 1)).toBe(false)
  })

  it('checks the three day window in the account timezone', () => {
    const accountToday = parseAPIDate('2026-08-31')
    const metrics: HabitMetrics = {
      currentStreak: 0,
      longestStreak: 0,
      weeklyCompletionRate: 0,
      monthlyCompletionRate: 0,
      totalCompletions: 0,
      lastCompletedDate: null,
    }
    const accountYesterday = { ...recurring, createdAtUtc: '2026-08-29T12:00:00Z' }
    const accountWindowStart = { ...recurring, createdAtUtc: '2026-08-28T12:00:00Z' }
    expect(formatAPIDate(new Date(accountYesterday.createdAtUtc))).toBe('2026-08-29')
    expect(isHabitSlipping(accountYesterday, metrics, [], accountToday, 'Pacific/Kiritimati', 1)).toBe(false)
    expect(isHabitSlipping(accountWindowStart, metrics, [], accountToday, 'Pacific/Kiritimati', 1)).toBe(true)
  })

  it('uses recent bad-habit logs as the slipping signal', () => {
    const metrics: HabitMetrics = {
      currentStreak: 0,
      longestStreak: 12,
      weeklyCompletionRate: 0,
      monthlyCompletionRate: 41,
      totalCompletions: 12,
      lastCompletedDate: '2026-08-20',
    }
    const badHabit = { ...recurring, isBadHabit: true }

    expect(isHabitSlipping(badHabit, metrics, [log('2026-08-27')], today, 'UTC', 1)).toBe(true)
    expect(isHabitSlipping(badHabit, metrics, [log('2026-08-20')], today, 'UTC', 1)).toBe(false)
  })

  it('draws month outcomes from real logs and marks future and outside days', () => {
    const days = buildHabitHistoryMonth(recurring, [log('2026-08-28')], today, today, 1)
    expect(days).toHaveLength(42)
    expect(days.find((day) => day.dateStr === '2026-08-28')?.outcome).toBe('full')
    expect(days.some((day) => day.outsideMonth)).toBe(true)
    expect(days.some((day) => day.outcome === 'future')).toBe(true)
  })

  it('shows real logs for unscheduled and general history without inventing misses', () => {
    const general = {
      ...recurring,
      days: [],
      frequencyUnit: null,
      frequencyQuantity: null,
      isGeneral: true,
    }
    const ring = buildHabitRing(general, [log('2026-08-28')], today, 1)
    expect(ring.points.at(-1)).toBe('done')
    expect(ring.points.at(-2)).toBe('none')
  })

  it('preserves non-unit daily and weekly cadence around the due-date anchor', () => {
    const everyOtherDay = {
      ...recurring,
      days: [],
      dueDate: '2026-08-28',
      frequencyUnit: 'Day',
      frequencyQuantity: 2,
    }
    const daily = buildHabitHistoryMonth(everyOtherDay, [], today, today, 1)
    expect(daily.find((day) => day.dateStr === '2026-08-26')?.outcome).toBe('none')
    expect(daily.find((day) => day.dateStr === '2026-08-27')?.outcome).toBe('not-scheduled')

    const everyOtherWeek = {
      ...recurring,
      days: ['Monday'],
      dueDate: '2026-08-24',
      frequencyQuantity: 2,
    }
    const weekly = buildHabitHistoryMonth(everyOtherWeek, [], today, today, 1)
    expect(weekly.find((day) => day.dateStr === '2026-08-24')?.outcome).toBe('none')
    expect(weekly.find((day) => day.dateStr === '2026-08-17')?.outcome).toBe('not-scheduled')
    expect(weekly.find((day) => day.dateStr === '2026-08-10')?.outcome).toBe('none')
  })

  it('preserves non-unit monthly cadence while clamping short months', () => {
    const everyOtherMonth = {
      ...recurring,
      createdAtUtc: '2026-01-31T12:00:00Z',
      days: [],
      dueDate: '2026-01-31',
      scheduledStartDate: '2026-01-31',
      frequencyUnit: 'Month',
      frequencyQuantity: 2,
    }
    const february = buildHabitHistoryMonth(
      everyOtherMonth,
      [],
      new Date(2026, 1, 1),
      new Date(2026, 4, 1),
      1,
    )
    expect(february.find((day) => day.dateStr === '2026-02-28')?.outcome).toBe('not-scheduled')

    const march = buildHabitHistoryMonth(
      everyOtherMonth,
      [],
      new Date(2026, 2, 1),
      new Date(2026, 4, 1),
      1,
    )
    expect(march.find((day) => day.dateStr === '2026-03-31')?.outcome).toBe('none')
    expect(march.find((day) => day.dateStr === '2026-03-30')?.outcome).toBe('not-scheduled')
  })

  it.each([
    [new Date(2026, 1, 1), 0, 28],
    [new Date(2026, 1, 1), 1, 35],
    [new Date(2026, 11, 1), 1, 35],
    [new Date(2026, 7, 1), 1, 42],
  ] as const)('ends the month of %s with its last week and never with an empty one', (month, weekStartsOn, length) => {
    const days = buildHabitHistoryMonth(recurring, [], month, month, weekStartsOn)
    expect(days).toHaveLength(length)
    expect(days.slice(-7).some((day) => !day.outsideMonth)).toBe(true)
  })

  it('preserves non-unit yearly cadence and maps leap-day anchors in common years', () => {
    const everyOtherYear = {
      ...recurring,
      createdAtUtc: '2024-01-01T12:00:00Z',
      days: [],
      dueDate: '2024-02-29',
      scheduledStartDate: '2024-02-29',
      frequencyUnit: 'Year',
      frequencyQuantity: 2,
    }
    const leapYear = buildHabitHistoryMonth(
      everyOtherYear,
      [],
      new Date(2024, 1, 1),
      new Date(2026, 0, 1),
      1,
    )
    expect(leapYear.find((day) => day.dateStr === '2024-02-29')?.outcome).toBe('unavailable')

    const skippedYear = buildHabitHistoryMonth(
      everyOtherYear,
      [],
      new Date(2025, 1, 1),
      new Date(2026, 0, 1),
      1,
    )
    expect(skippedYear.find((day) => day.dateStr === '2025-02-28')?.outcome).toBe('not-scheduled')

    const commonYear = buildHabitHistoryMonth(
      everyOtherYear,
      [],
      new Date(2026, 1, 1),
      new Date(2026, 2, 1),
      1,
    )
    expect(commonYear.find((day) => day.dateStr === '2026-02-28')?.outcome).toBe('open')
    expect(commonYear.find((day) => day.dateStr === '2026-02-27')?.outcome).toBe('not-scheduled')
  })

  it('keeps one-time, flexible, creation, and end schedule bounds distinct', () => {
    const oneTime = buildHabitHistoryMonth(
      {
        ...recurring,
        days: [],
        dueDate: '2026-08-27',
        scheduledStartDate: '2026-08-27',
        frequencyUnit: null,
        frequencyQuantity: null,
      },
      [],
      today,
      today,
      1,
    )
    expect(oneTime.find((day) => day.dateStr === '2026-08-27')?.outcome).toBe('none')
    expect(oneTime.find((day) => day.dateStr === '2026-08-28')?.outcome).toBe('not-scheduled')

    const flexibleHabit = {
      ...recurring,
      days: [],
      dueDate: '2026-08-24',
      scheduledStartDate: '2026-08-24',
      frequencyUnit: 'Week',
      frequencyQuantity: 3,
      flexibleTarget: 3,
      isFlexible: true,
    }
    const satisfiedLogs = [log('2026-08-24'), log('2026-08-25'), log('2026-08-26')]
    const flexible = buildHabitHistoryMonth(flexibleHabit, satisfiedLogs, today, today, 1)
    const flexibleRing = buildHabitRing(flexibleHabit, satisfiedLogs, today, 1)
    expect(flexible.find((day) => day.dateStr === '2026-08-27')?.outcome).toBe('not-scheduled')
    expect(flexibleRing.points.slice(-2)).toEqual(['none', 'done'])

    const unmetLogs = satisfiedLogs.slice(0, 2)
    const unmet = buildHabitHistoryMonth(flexibleHabit, unmetLogs, today, today, 1)
    expect(unmet.find((day) => day.dateStr === '2026-08-27')?.outcome).toBe('open')

    const bounded = buildHabitHistoryMonth(
      {
        ...recurring,
        createdAtUtc: '2026-08-27T12:00:00Z',
        scheduledStartDate: '2026-08-27',
        days: [],
        endDate: '2026-08-27',
        frequencyUnit: 'Day',
      },
      [],
      today,
      today,
      1,
    )
    expect(bounded.find((day) => day.dateStr === '2026-08-26')?.outcome).toBe('not-scheduled')
    expect(bounded.find((day) => day.dateStr === '2026-08-27')?.outcome).toBe('none')
    expect(bounded.find((day) => day.dateStr === '2026-08-28')?.outcome).toBe('not-scheduled')
  })

  it.each([
    {
      frequencyUnit: 'Month',
      logs: [log('2026-08-01'), log('2026-08-15')],
    },
    {
      frequencyUnit: 'Year',
      logs: [log('2026-01-15'), log('2026-07-15')],
    },
  ])('keeps unlogged dates neutral in a satisfied flexible $frequencyUnit window', ({ frequencyUnit, logs }) => {
    const flexible = {
      ...recurring,
      days: [],
      dueDate: '2026-01-01',
      flexibleTarget: null,
      frequencyQuantity: 2,
      frequencyUnit,
      isFlexible: true,
    }
    const history = buildHabitHistoryMonth(flexible, logs, today, today, 1)

    expect(history.find((day) => day.dateStr === '2026-08-27')?.outcome).toBe('not-scheduled')
  })

  it('keeps flexible day targets isolated to their own date', () => {
    const flexibleDaily = {
      ...recurring,
      days: [],
      dueDate: '2026-08-01',
      flexibleTarget: 2,
      frequencyQuantity: 2,
      frequencyUnit: 'Day',
      isFlexible: true,
    }
    const sameDayLogs = [log('2026-08-27', '2026-08-27T08:00:00Z'), {
      ...log('2026-08-27', '2026-08-27T18:00:00Z'),
      id: '2026-08-27-evening',
    }]
    const history = buildHabitHistoryMonth(flexibleDaily, sameDayLogs, today, today, 1)

    expect(history.find((day) => day.dateStr === '2026-08-27')?.outcome).toBe('full')
    expect(history.find((day) => day.dateStr === '2026-08-26')?.outcome).toBe('none')
  })

  it('keeps a flexible week open after a skip', () => {
    const flexibleWeekly = {
      ...recurring,
      days: [],
      dueDate: '2026-08-24',
      scheduledStartDate: '2026-08-24',
      flexibleTarget: 2,
      frequencyQuantity: 2,
      frequencyUnit: 'Week',
      isFlexible: true,
    }
    const skipped = { ...log('2026-08-25'), value: 0 }
    const history = buildHabitHistoryMonth(
      flexibleWeekly,
      [log('2026-08-24'), skipped],
      today,
      today,
      1,
    )

    expect(history.find((day) => day.dateStr === '2026-08-27')?.outcome).toBe('open')
  })

  it('never counts a skip as a log of a flexible week', () => {
    const flexibleWeekly = {
      ...recurring,
      days: [],
      dueDate: '2026-08-24',
      scheduledStartDate: '2026-08-24',
      flexibleTarget: 1,
      frequencyQuantity: 2,
      frequencyUnit: 'Week',
      isFlexible: true,
    }
    const skipped = { ...log('2026-08-25'), value: 0 }
    const history = buildHabitHistoryMonth(flexibleWeekly, [skipped], today, today, 1)

    expect(history.find((day) => day.dateStr === '2026-08-27')?.outcome).toBe('open')
  })

  it('draws no missed day in a flexible week that holds one log', () => {
    const flexibleWeekly = {
      ...recurring,
      days: [],
      dueDate: '2026-08-17',
      scheduledStartDate: '2026-08-17',
      flexibleTarget: 1,
      frequencyQuantity: 2,
      frequencyUnit: 'Week',
      isFlexible: true,
    }
    const selectedWindowSkip = { ...log('2026-08-25'), value: 0 }
    const history = buildHabitHistoryMonth(
      flexibleWeekly,
      [log('2026-08-17'), selectedWindowSkip],
      today,
      today,
      1,
    )

    expect(history.find((day) => day.dateStr === '2026-08-20')?.outcome).toBe('not-scheduled')
  })

  it.each([
    { unit: 'Month', origin: '2026-01-31', dueDate: '2026-02-28', month: '2026-01-01', scheduled: '2026-01-31', rejected: '2026-01-28', today: '2026-02-01' },
    { unit: 'Year', origin: '2024-02-29', dueDate: '2025-02-28', month: '2024-02-01', scheduled: '2024-02-29', rejected: '2024-02-28', today: '2025-01-01' },
  ])('preserves $unit history and strip after the due date advances', (example) => {
    const detail = habitDetailSchema.parse({
      ...makeHabitDetail(),
      createdAtUtc: `${example.month}T12:00:00Z`,
      days: [],
      frequencyUnit: example.unit,
      frequencyQuantity: 1,
      dueDate: example.dueDate,
      scheduledStartDate: example.origin,
    })
    const habit = mergeHabitDetailWithScopedHabit(detail, makeHabitDetailScopedParent(), example.today)
    expect(normalizedHabitSchema.parse(habit)).toMatchObject({
      scheduledStartDate: example.origin,
    })
    const before = { ...habit, dueDate: example.origin }
    const history = (source: typeof habit, logs: HabitLog[] = []) => buildHabitHistoryMonth(
      source, logs, parseAPIDate(example.month), parseAPIDate(example.today), 1,
    )
    expect(history(habit)).toEqual(history(before))
    expect(history(habit).find((day) => day.dateStr === example.scheduled)?.outcome).toBe('none')
    expect(history(habit).find((day) => day.dateStr === example.rejected)?.outcome).toBe('not-scheduled')
    expect(history(habit, [log(example.scheduled)]).find((day) => day.dateStr === example.scheduled)?.outcome).toBe('full')
    const ring = buildHabitRing(habit, [], parseAPIDate(example.today), 1)
    expect(ring).toEqual(buildHabitRing(before, [], parseAPIDate(example.today), 1))
    expect(ring.points.slice(-3)).toEqual(['none', 'open', 'open'])
    const badHabit = { ...habit, isBadHabit: true }
    expect(history(badHabit).find((day) => day.dateStr === example.scheduled)?.outcome).toBe('full')
    expect(history(badHabit, [log(example.scheduled)]).find((day) => day.dateStr === example.scheduled)?.outcome).toBe('none')
  })

  it.each([
    { unit: 'Month', origin: '2026-01-31', dueDate: '2026-05-31', quantity: 2, month: '2026-03-01', scheduled: '2026-03-31', rejected: '2026-03-28', today: '2026-05-01' },
    { unit: 'Month', origin: '2026-01-31', dueDate: '2026-03-31', quantity: 1, month: '2026-02-01', scheduled: '2026-02-28', rejected: '2026-02-27', today: '2026-03-01' },
    { unit: 'Year', origin: '2024-02-29', dueDate: '2026-02-28', quantity: 1, month: '2025-02-01', scheduled: '2025-02-28', rejected: '2025-02-27', today: '2026-01-01' },
    { unit: 'Year', origin: '2024-02-29', dueDate: '2027-02-28', quantity: 3, month: '2027-02-01', scheduled: '2027-02-28', rejected: '2027-02-27', today: '2027-03-01', outcome: 'open' },
    { unit: 'Year', origin: '2024-02-29', dueDate: '2029-02-28', quantity: 1, month: '2028-02-01', scheduled: '2028-02-29', rejected: '2028-02-28', today: '2029-01-01' },
  ])('uses the $unit origin phase and calendar clamp', (example) => {
    const habit = { ...recurring, days: [], createdAtUtc: '2024-01-01T12:00:00Z', frequencyUnit: example.unit,
      frequencyQuantity: example.quantity, dueDate: example.dueDate, scheduledStartDate: example.origin }
    const history = buildHabitHistoryMonth(habit, [], parseAPIDate(example.month), parseAPIDate(example.today), 1)
    expect(history.find((day) => day.dateStr === example.scheduled)?.outcome).toBe('outcome' in example ? example.outcome : 'none')
    expect(history.find((day) => day.dateStr === example.rejected)?.outcome).toBe('not-scheduled')
  })

  it('bounds stable monthly history to its start, cadence and end', () => {
    const habit = { ...recurring, days: [], createdAtUtc: '2026-01-01T12:00:00Z', frequencyUnit: 'Month',
      frequencyQuantity: 2, dueDate: '2026-07-31', scheduledStartDate: '2026-03-31', endDate: '2026-05-31' }
    for (const [month, scheduled] of [['2026-01-01', false], ['2026-03-01', true], ['2026-04-01', false], ['2026-05-01', true], ['2026-07-01', false]] as const) {
      const history = buildHabitHistoryMonth(habit, [], parseAPIDate(month), parseAPIDate('2026-08-01'), 1)
      expect(history.some((day) => !day.outsideMonth && day.outcome === 'none')).toBe(scheduled)
    }
  })

  describe.each([0, 1] as const)('interval weeks with week start %i', (weekStartsOn) => {
    it.each([
      { unit: 'Month', origin: '2026-01-31', dueDate: '2026-06-30', active: '2026-02-28', inactive: '2026-03-31' },
      { unit: 'Week', origin: '2026-01-31', dueDate: '2026-03-14', active: '2026-02-14', inactive: '2026-02-21' },
    ])('filters inactive $unit weeks in history and strip for good and bad habits', (example) => {
      const detail = habitDetailSchema.parse({ ...makeHabitDetail(), days: [],
        createdAtUtc: '2026-01-01T12:00:00Z', frequencyUnit: example.unit,
        frequencyQuantity: 1, intervalWeeks: 2, scheduledStartDate: example.origin,
        dueDate: example.dueDate })
      const habit = mergeHabitDetailWithScopedHabit(detail, makeHabitDetailScopedParent(), example.inactive)
      for (const isBadHabit of [false, true]) {
        const source = { ...habit, isBadHabit }
        const scheduledHistory = isBadHabit ? 'full' : 'open'
                for (const [dateStr, scheduled] of [[example.active, true], [example.inactive, false]] as const) {
          const date = parseAPIDate(dateStr)
          const history = buildHabitHistoryMonth(source, [], date, date, weekStartsOn)
          expect(history.find((day) => day.dateStr === dateStr)?.outcome)
            .toBe(scheduled ? scheduledHistory : 'not-scheduled')
        }
      }
    })

    it('uses calendar week boundaries for a Sunday month-end', () => {
      const habit = { ...makeHabitDetail(), days: [], createdAtUtc: '2026-01-01T12:00:00Z',
        frequencyUnit: 'Month', frequencyQuantity: 1, intervalWeeks: 2,
        scheduledStartDate: '2026-01-31', dueDate: '2026-06-30' }
      const date = parseAPIDate('2026-05-31')
      const history = buildHabitHistoryMonth(habit, [], date, date, weekStartsOn)
      expect(history.find((day) => day.dateStr === '2026-05-31')?.outcome)
        .toBe(weekStartsOn === 0 ? 'open' : 'not-scheduled')
    })
  })

  it.each([{}, { scheduledStartDate: null }])('keeps the legacy fallback without a stable date: %j', (origin) => {
    const habit = habitDetailSchema.parse({ ...makeHabitDetail(), ...origin, createdAtUtc: '2026-01-01T12:00:00Z', days: [], frequencyUnit: 'Month', dueDate: '2026-02-28' })
    const history = buildHabitHistoryMonth(habit, [], parseAPIDate('2026-01-01'), parseAPIDate('2026-02-01'), 1)
    expect(history.filter((day) => day.outcome === 'none')).toHaveLength(0)
    expect(buildHabitRing(habit, [], parseAPIDate('2026-02-01'), 1).count).toBe(0)
  })

  it('draws the moved day that the API sends as its own turn', () => {
    const detail = habitDetailSchema.parse({ ...makeHabitDetail(), createdAtUtc: '2026-11-30T12:00:00Z', days: ['Monday'], frequencyUnit: 'Day',
      frequencyQuantity: 1, intervalWeeks: 2, scheduledStartDate: '2026-11-30', dueDate: '2026-12-28', movedOccurrenceDate: '2026-12-16' })
    const habit = mergeHabitDetailWithScopedHabit(detail, undefined, '2026-12-16')
    const ring = buildHabitRing(habit, [log('2026-11-30'), log('2026-12-16')], parseAPIDate('2026-12-16'), 1)
    expect(ring.points.slice(-3)).toEqual(['done', 'open', 'done'])
  })

  it('accepts nullable origins in the detail contract and rejects malformed origins', () => {
    const detail = { ...makeHabitDetail(), scheduledStartDate: '2026-01-31' }
    expect(habitDetailSchema.parse(detail)).toMatchObject(detail)
    expect(habitDetailSchema.parse({ ...detail, scheduledStartDate: null })).toMatchObject({ scheduledStartDate: null })
    for (const origin of [{ scheduledStartDate: '2026-02-30' }, { scheduledStartDate: '2026-01-31T00:00:00Z' }]) {
      expect(habitDetailSchema.safeParse({ ...detail, ...origin }).success).toBe(false)
    }
  })

  it('clamps monthly anchors and respects creation and end boundaries', () => {
    const monthly = {
      ...recurring,
      createdAtUtc: '2026-01-31T12:00:00Z',
      days: [],
      dueDate: '2026-01-31',
      scheduledStartDate: '2026-01-31',
      endDate: '2026-03-31',
      frequencyUnit: 'Month',
      frequencyQuantity: 1,
    }
    const february = buildHabitHistoryMonth(
      monthly,
      [],
      new Date(2026, 1, 1),
      new Date(2026, 2, 1),
      1,
    )
    expect(february.find((day) => day.dateStr === '2026-02-28')?.outcome).toBe('none')
    expect(february.find((day) => day.dateStr === '2026-02-27')?.outcome).toBe('not-scheduled')

    const april = buildHabitHistoryMonth(monthly, [], new Date(2026, 3, 1), new Date(2026, 3, 30), 1)
    expect(april.find((day) => day.dateStr === '2026-04-30')?.outcome).toBe('not-scheduled')
  })

  it('does not infer monthly history from a due date that has advanced', () => {
    const movedMonthly = {
      ...recurring,
      createdAtUtc: '2026-01-01T12:00:00Z',
      days: [],
      dueDate: '2026-02-28',
      scheduledStartDate: null,
      frequencyUnit: 'Month',
    }
    const january = buildHabitHistoryMonth(
      movedMonthly,
      [log('2026-01-31')],
      new Date(2026, 0, 1),
      new Date(2026, 2, 1),
      1,
    )

    expect(january.find((day) => day.dateStr === '2026-01-31')?.outcome).toBe('full')
    expect(january.find((day) => day.dateStr === '2026-01-28')?.outcome).toBe('done-elsewhere')
    expect(january.filter((day) => day.outcome === 'none')).toHaveLength(0)
  })

  it('does not infer monthly history from an advanced due date without logs', () => {
    const movedMonthly = {
      ...recurring,
      createdAtUtc: '2026-01-01T12:00:00Z',
      days: [],
      dueDate: '2026-02-28',
      scheduledStartDate: null,
      frequencyUnit: 'Month',
    }
    const january = buildHabitHistoryMonth(
      movedMonthly,
      [],
      new Date(2026, 0, 1),
      new Date(2026, 2, 1),
      1,
    )

    expect(january.find((day) => day.dateStr === '2026-01-28')?.outcome).toBe('not-scheduled')
    expect(january.filter((day) => day.outcome === 'none')).toHaveLength(0)
  })

  it('does not invent a common-year occurrence from an advanced leap-day due date', () => {
    const movedYearly = {
      ...recurring,
      createdAtUtc: '2024-01-01T12:00:00Z',
      days: [],
      dueDate: '2025-02-28',
      scheduledStartDate: null,
      frequencyUnit: 'Year',
    }
    const february = buildHabitHistoryMonth(
      movedYearly,
      [log('2024-02-29')],
      new Date(2024, 1, 1),
      new Date(2024, 11, 31),
      1,
    )

    expect(february.find((day) => day.dateStr === '2024-02-29')?.outcome).toBe('full')
    expect(february.find((day) => day.dateStr === '2024-02-28')?.outcome).toBe('done-elsewhere')
    expect(february.filter((day) => day.outcome === 'none')).toHaveLength(0)
  })

  it('does not infer yearly history from an advanced due date without logs', () => {
    const movedYearly = {
      ...recurring,
      createdAtUtc: '2024-01-01T12:00:00Z',
      days: [],
      dueDate: '2025-02-28',
      scheduledStartDate: null,
      frequencyUnit: 'Year',
    }
    const february = buildHabitHistoryMonth(
      movedYearly,
      [],
      new Date(2024, 1, 1),
      new Date(2024, 11, 31),
      1,
    )

    expect(february.find((day) => day.dateStr === '2024-02-28')?.outcome).toBe('not-scheduled')
    expect(february.filter((day) => day.outcome === 'none')).toHaveLength(0)
  })

  it('keeps reconstructing a monthly habit whose due date has not advanced', () => {
    const pendingMonthly = {
      ...recurring,
      createdAtUtc: '2026-01-01T12:00:00Z',
      days: [],
      dueDate: '2026-01-31',
      scheduledStartDate: null,
      frequencyUnit: 'Month',
    }
    const february = buildHabitHistoryMonth(
      pendingMonthly,
      [],
      new Date(2026, 1, 1),
      new Date(2026, 2, 1),
      1,
    )

    expect(february.find((day) => day.dateStr === '2026-02-28')?.outcome).toBe('none')
    expect(february.find((day) => day.dateStr === '2026-02-27')?.outcome).toBe('not-scheduled')
  })

  it('bounds loaded history to the API window and navigation to start and current months', () => {
    expect(isHabitHistoryMonthLoaded(new Date(2025, 6, 1), today)).toBe(false)
    expect(isHabitHistoryMonthLoaded(new Date(2025, 7, 1), today)).toBe(true)
    expect(isHabitHistoryMonthLoaded(new Date(2026, 7, 1), today)).toBe(true)
    expect(canNavigateHabitHistoryBack(new Date(2026, 7, 1), '2026-07-03T12:00:00Z')).toBe(true)
    expect(canNavigateHabitHistoryBack(new Date(2026, 6, 1), '2026-07-03T12:00:00Z')).toBe(false)
    expect(canNavigateHabitHistoryForward(new Date(2026, 6, 1), today)).toBe(true)
    expect(canNavigateHabitHistoryForward(new Date(2026, 7, 1), today)).toBe(false)
  })

  it('derives child completion only from selected-date schedule data', () => {
    const detailChild = createMockHabit({
      id: 'child-1',
      isCompleted: true,
      scheduledDates: [],
      instances: [],
    })
    const historical = buildHabitDetailChildDateModel(
      detailChild,
      createMockHabit({
        id: 'child-1',
        isCompleted: false,
        isLoggedInRange: true,
        scheduledDates: ['2026-08-26'],
        instances: [{ date: '2026-08-26', status: 'Completed', logId: 'log-1' }],
      }),
      '2026-08-26',
      '2026-08-28',
    )
    expect(historical.completed).toBe(true)
    expect(historical.habit.isCompleted).toBe(true)
    expect(historical.canLog).toBe(true)

    const unscoped = buildHabitDetailChildDateModel(
      detailChild,
      undefined,
      '2026-08-27',
      '2026-08-28',
    )
    expect(unscoped.completed).toBe(false)
    expect(unscoped.habit.isCompleted).toBe(false)
    expect(unscoped.canLog).toBe(false)
  })

  it.each([true, false])('makes a present monthly child read-only when not due with skipped=%s', (skipped) => {
    const schedule = makeMonthlyChildDaySchedule()
    schedule.children[0]!.isSkippedOnDate = skipped
    const { habitsById } = normalizeHabitQueryData([schedule])
    const child = habitsById.get('child-1')!
    const model = buildHabitDetailChildDateModel(child, child, '2026-11-01', '2026-11-01')
    expect(model.completed).toBe(false)
    expect(model.canLog).toBe(false)
    expect(model.completionReadOnly).toBe(true)
    expect(model).toMatchObject({ dateStatusKey: skipped ? 'habits.statusDot.skip' : 'calendar.dayCell.notScheduled' })
    const logged = habitsById.get('child-2')!
    expect(buildHabitDetailChildDateModel(logged, logged, '2026-11-01', '2026-11-01').completed).toBe(true)
    const parent = habitsById.get('habit-1')!
    expect(buildHabitDetailChildDateModel(parent, parent, '2026-11-01', '2026-11-01').canLog).toBe(true)
  })

  it('marks only pre-cutoff days unavailable in the overlapping month', () => {
    const daily = {
      ...recurring,
      createdAtUtc: '2025-01-01T12:00:00Z',
      scheduledStartDate: '2025-01-01',
      days: [],
      frequencyUnit: 'Day',
    }
    const overlap = buildHabitHistoryMonth(
      daily,
      [log('2025-08-29')],
      new Date(2025, 7, 1),
      today,
      1,
    )

    expect(overlap.find((day) => day.dateStr === '2025-08-27')?.outcome).toBe('unavailable')
    expect(overlap.find((day) => day.dateStr === '2025-08-28')?.outcome).toBe('none')
    expect(overlap.find((day) => day.dateStr === '2025-08-29')?.outcome).toBe('full')
  })

  it('distinguishes recurring child instances from range completion', () => {
    const detailChild = createMockHabit({
      id: 'recurring-child',
      scheduledDates: ['2026-08-26'],
      instances: [],
    })
    const completedByInstance = buildHabitDetailChildDateModel(
      detailChild,
      createMockHabit({
        ...detailChild,
        isLoggedInRange: false,
        instances: [{ date: '2026-08-26', status: 'Completed', logId: 'log-1' }],
      }),
      '2026-08-26',
      '2026-08-28',
    )
    expect(completedByInstance.completed).toBe(true)

    const completedByRange = buildHabitDetailChildDateModel(
      detailChild,
      createMockHabit({
        ...detailChild,
        isLoggedInRange: true,
        instances: [{ date: '2026-08-25', status: 'Completed', logId: 'log-2' }],
      }),
      '2026-08-26',
      '2026-08-28',
    )
    expect(completedByRange.completed).toBe(true)

    const incomplete = buildHabitDetailChildDateModel(
      detailChild,
      createMockHabit({
        ...detailChild,
        isLoggedInRange: false,
        instances: [{ date: '2026-08-26', status: 'Pending', logId: null }],
      }),
      '2026-08-26',
      '2026-08-28',
    )
    expect(incomplete.completed).toBe(false)
  })

  it('keeps future one-time children editable and recurring children read-only', () => {
    const oneTimeChild = createMockHabit({
      id: 'one-time-child',
      dueDate: '2026-08-29',
      frequencyUnit: null,
      frequencyQuantity: null,
      scheduledDates: ['2026-08-29'],
    })
    const oneTime = buildHabitDetailChildDateModel(
      oneTimeChild,
      oneTimeChild,
      '2026-08-29',
      '2026-08-28',
    )
    expect(oneTime.canLog).toBe(true)
    expect(oneTime.completionReadOnly).toBe(false)

    const recurringChild = createMockHabit({
      id: 'recurring-child',
      dueDate: '2026-08-29',
      scheduledDates: ['2026-08-29'],
    })
    const recurringFuture = buildHabitDetailChildDateModel(
      recurringChild,
      recurringChild,
      '2026-08-29',
      '2026-08-28',
    )
    expect(recurringFuture.canLog).toBe(false)
    expect(recurringFuture.completionReadOnly).toBe(true)

    const recurringHistory = buildHabitDetailChildDateModel(
      recurringChild,
      recurringChild,
      '2026-08-20',
      '2026-08-28',
    )
    expect(recurringHistory.canLog).toBe(false)
    expect(recurringHistory.completionReadOnly).toBe(true)
  })

  it.each(['2026-08-28', '2026-08-26'])(
    'preserves selected-date completion for a general child on %s',
    (dateStr) => {
      const generalChild = createMockHabit({
        id: 'general-child',
        frequencyUnit: null,
        frequencyQuantity: null,
        isGeneral: true,
        scheduledDates: [],
        instances: [],
      })
      const model = buildHabitDetailChildDateModel(
        generalChild,
        createMockHabit({
          ...generalChild,
          isCompleted: true,
          isLoggedInRange: false,
        }),
        dateStr,
        '2026-08-28',
      )

      expect(model.completed).toBe(true)
      expect(model.habit.isCompleted).toBe(true)
      expect(model.canLog).toBe(true)
      expect(model.completionReadOnly).toBe(false)
    },
  )

  it('preserves incomplete general child state', () => {
    const generalChild = createMockHabit({
      id: 'general-child',
      frequencyUnit: null,
      frequencyQuantity: null,
      isGeneral: true,
      isCompleted: false,
      scheduledDates: [],
      instances: [],
    })
    const model = buildHabitDetailChildDateModel(
      generalChild,
      generalChild,
      '2026-08-28',
      '2026-08-28',
    )

    expect(model.completed).toBe(false)
    expect(model.habit.isCompleted).toBe(false)
    expect(model.canLog).toBe(true)
    expect(model.completionReadOnly).toBe(false)
  })
})

describe('detail response enrichment', () => {

  it('keeps child reminder settings and tags from detail ahead of dated list values', () => {
    const detail = makeEnrichedHabitDetail()
    const source = detail.children[0]!
    const child = normalizeHabitDetailForDrill(detail, '2026-08-28').childrenByParent.get(detail.id)![0]!
    const cached = { ...child, tags: [], reminderEnabled: false, reminderTimes: [], scheduledReminders: [], relativeReminders: [], slipAlertEnabled: false }
    expect(buildHabitDetailChildDateModel(child, cached, '2026-08-28', '2026-08-28', source).habit).toMatchObject({
      tags: source.tags, reminderEnabled: true, reminderTimes: [15],
      scheduledReminders: source.scheduledReminders, relativeReminders: source.relativeReminders, slipAlertEnabled: true,
    })
    const cleared = { ...source, tags: [], reminderEnabled: false, reminderTimes: [], scheduledReminders: [], relativeReminders: [], slipAlertEnabled: false }
    expect(buildHabitDetailChildDateModel(child, child, '2026-08-28', '2026-08-28', cleared).habit).toMatchObject({
      tags: [], reminderEnabled: false, reminderTimes: [], scheduledReminders: [], relativeReminders: [], slipAlertEnabled: false,
    })
  })

  it.each([undefined, null])('accepts an older response with enrichment=%s and retains cached controls', (absent) => {
    const detail = habitDetailSchema.parse({ ...makeHabitDetail(), tags: absent, linkedGoals: absent, slipAlertEnabled: absent })
    const cached = { ...makeHabitDetailScopedParent(), linkedGoals: [{ id: 'goal-1', title: 'Read' }], tags: [{ id: 'tag-1', name: 'Focus', color: '#123456' }], slipAlertEnabled: true }
    expect(mergeHabitDetailWithScopedHabit(detail, cached, '2026-08-28')).toMatchObject({ linkedGoals: cached.linkedGoals, tags: cached.tags, slipAlertEnabled: true })
    expect(hasAuthoritativeHabitRelationshipState(detail, cached, undefined)).toBe(true)
    expect(hasAuthoritativeHabitRelationshipState(detail, undefined, undefined)).toBe(false)
    expect(mergeHabitDetailWithScopedHabit(detail, undefined, '2026-08-28')).toMatchObject({ linkedGoals: [], tags: [], slipAlertEnabled: false })
    const child = normalizeHabitDetailForDrill(detail, '2026-08-28').childrenByParent.get(detail.id)![0]!
    expect(buildHabitDetailChildDateModel(child, cached, '2026-08-28', '2026-08-28', detail.children[0]).habit.tags).toEqual(cached.tags)
  })
})

describe('resolveHabitDetailDone', () => {
  const date = '2026-08-28'
  const log = (day: string, value = 1) => ({ id: `log-${day}`, date: day, value, createdAtUtc: `${day}T08:00:00Z` }) as HabitLog
  const doneInList = createMockHabit({ id: 'habit-1', isLoggedInRange: true, scheduledDates: [date], instances: [{ date, status: 'Completed', logId: 'log-1' }] })
  const openInList = createMockHabit({ id: 'habit-1', isLoggedInRange: false, scheduledDates: [date], instances: [] })

  it.each([
    ['the activity holds a check of the date', [log(date)], openInList, { done: true, known: true }],
    ['the activity has no check of the date, whatever the day list says', [log('2026-08-27')], doneInList, { done: false, known: true }],
    ['the activity did not load and the day list holds the habit done', undefined, doneInList, { done: true, known: true }],
    ['the activity did not load and the day list holds the habit open', undefined, openInList, { done: false, known: true }],
    ['a general habit that the day list holds done', undefined, createMockHabit({ id: 'habit-1', isGeneral: true, isCompleted: true }), { done: true, known: true }],
    ['neither read holds the habit', undefined, undefined, { done: false, known: false }],
  ] as const)('%s', (_case, logs, scoped, expected) => {
    expect(resolveHabitDetailDone(logs, scoped, date)).toEqual(expected)
  })
})
