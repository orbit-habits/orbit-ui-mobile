import { describe, expect, it } from 'vitest'
import { createMockHabit, createMockHabitScheduleItem } from './factories'
import { getAllDoneOnDate, isHabitSkippedOnDate } from '../utils/all-done'
import { makeMonthlyChildDaySchedule } from '../test-support/habit-detail-fixtures'
import { normalizeHabitQueryData } from '../utils/habit-normalization'
import { buildOptimisticSkipPatch, optimisticSkipMarker } from '../utils/habit-optimistic'

const date = '2025-03-10'

describe('getAllDoneOnDate', () => {
  it('recognizes the day query skip flag without a scheduled date or instance', () => {
    const { habitsById } = normalizeHabitQueryData([makeMonthlyChildDaySchedule()])
    expect(isHabitSkippedOnDate(habitsById.get('child-1')!, '2026-11-01')).toBe(true)
    expect(isHabitSkippedOnDate(habitsById.get('child-2')!, '2026-11-01')).toBe(false)
  })
  it.each([false, true])('counts one flexible log with completed flag %s before the weekly target', (isCompleted) => {
    const habit = createMockHabit({ id: 'flexible', isFlexible: true, frequencyUnit: 'Week', flexibleTarget: 2,
      flexibleCompleted: 1, isCompleted, isLoggedInRange: true, scheduledDates: [date] })
    expect(getAllDoneOnDate(new Map([[habit.id, habit]]), new Map(), date))
      .toEqual({ allDone: true, count: 1 })
  })

  it('counts a flexible log without weekly progress totals', () => {
    const habit = createMockHabit({ isFlexible: true, isLoggedInRange: true, scheduledDates: [date] })
    expect(getAllDoneOnDate(new Map([[habit.id, habit]]), new Map(), date))
      .toEqual({ allDone: true, count: 1 })
  })

  it.each([0, 1, 2])('keeps an unlogged flexible habit open with weekly progress %s', (flexibleCompleted) => {
    const habit = createMockHabit({ isFlexible: true, frequencyUnit: 'Week', flexibleTarget: 2,
      flexibleCompleted, scheduledDates: [date] })
    expect(getAllDoneOnDate(new Map([[habit.id, habit]]), new Map(), date))
      .toEqual({ allDone: false, count: 0 })
  })

  it('keeps the day open when another due habit remains unlogged', () => {
    const logged = createMockHabit({ id: 'flexible', isFlexible: true, flexibleTarget: 2,
      flexibleCompleted: 1, isLoggedInRange: true, scheduledDates: [date] })
    const open = createMockHabit({ id: 'open', scheduledDates: [date] })
    expect(getAllDoneOnDate(new Map([logged, open].map((habit) => [habit.id, habit])), new Map(), date))
      .toEqual({ allDone: false, count: 1 })
  })

  it('waits for a pending flexible skip and excludes a confirmed skip from the log count', () => {
    const logged = createMockHabit({ id: 'logged', isLoggedInRange: true, scheduledDates: [date] })
    const skipped = createMockHabit({ id: 'skipped', isFlexible: true, flexibleTarget: 0,
      flexibleCompleted: 0, scheduledDates: [date] })
    const pendingSkip = { ...skipped, [optimisticSkipMarker]: date }
    const habits = new Map([logged, pendingSkip].map((habit) => [habit.id, habit]))
    expect(getAllDoneOnDate(habits, new Map(), date)).toEqual({ allDone: false, count: 1 })
    habits.set(skipped.id, skipped)
    expect(getAllDoneOnDate(habits, new Map(), date)).toEqual({ allDone: true, count: 1 })
  })

  it('keeps the day open while a flexible skip with unmet weekly progress is pending', () => {
    const logged = createMockHabit({ id: 'logged', isLoggedInRange: true, scheduledDates: [date] })
    const flexible = createMockHabit({ id: 'flexible', isFlexible: true, frequencyUnit: 'Week', flexibleTarget: 2,
      flexibleCompleted: 0, scheduledDates: [date] })
    const patch = buildOptimisticSkipPatch(createMockHabitScheduleItem({ id: 'flexible', isFlexible: true,
      frequencyUnit: 'Week', flexibleTarget: 2, flexibleCompleted: 0 }), date)
    const habits = new Map([logged, { ...flexible, ...patch }].map((habit) => [habit.id, habit]))
    expect(getAllDoneOnDate(habits, new Map(), date)).toEqual({ allDone: false, count: 1 })
  })

  it('resolves a skipped occurrence without counting it as a positive log', () => {
    const logged = createMockHabit({ id: 'logged', scheduledDates: [date], isLoggedInRange: true })
    const skipped = createMockHabit({ id: 'skipped', scheduledDates: [date],
      instances: [{ date, status: 'Completed', logId: 'skip-log' }] })
    const habits = new Map([logged, skipped].map((habit) => [habit.id, habit]))
    expect(getAllDoneOnDate(habits, new Map(), date)).toEqual({ allDone: true, count: 1 })
  })
  it('counts a recurring habit logged in the date range', () => {
    const habit = createMockHabit({ id: 'recurring', isCompleted: false, isLoggedInRange: true, scheduledDates: [date] })
    expect(getAllDoneOnDate(new Map([[habit.id, habit]]), new Map(), date)).toEqual({ allDone: true, count: 1 })
  })

  it('counts a due habit marked completed when its range flag is absent', () => {
    const habit = createMockHabit({ id: 'completed', isCompleted: true, isLoggedInRange: false, scheduledDates: [date] })
    expect(getAllDoneOnDate(new Map([[habit.id, habit]]), new Map(), date)).toEqual({ allDone: true, count: 1 })
  })

  it('ignores general and bad habits', () => {
    const logged = createMockHabit({ id: 'logged', scheduledDates: [date], isLoggedInRange: true })
    const general = createMockHabit({ id: 'general', isGeneral: true, scheduledDates: [date] })
    const bad = createMockHabit({ id: 'bad', isBadHabit: true, scheduledDates: [date] })
    const habits = [logged, general, bad]
    expect(getAllDoneOnDate(new Map(habits.map((habit) => [habit.id, habit])), new Map(), date))
      .toEqual({ allDone: true, count: 1 })
  })

  it('judges a parent that is not due through its due children', () => {
    const parent = createMockHabit({ id: 'parent', scheduledDates: ['2025-03-11'] })
    const first = createMockHabit({ id: 'first', parentId: 'parent', scheduledDates: [date], isLoggedInRange: true })
    const second = createMockHabit({ id: 'second', parentId: 'parent', scheduledDates: [date], isLoggedInRange: true })
    const habits = new Map([parent, first, second].map((habit) => [habit.id, habit]))
    const children = new Map([['parent', ['first', 'second']]])
    expect(getAllDoneOnDate(habits, children, date)).toEqual({ allDone: true, count: 0 })
    habits.set('second', { ...second, isLoggedInRange: false })
    expect(getAllDoneOnDate(habits, children, date)).toEqual({ allDone: false, count: 0 })
  })

  it('counts a logged habit with sub-habits once, as the Today header does', () => {
    const habits = new Map([
      createMockHabit({ id: 'alpha', scheduledDates: [date], isLoggedInRange: true }),
      createMockHabit({ id: 'bravo', scheduledDates: [date], isLoggedInRange: true }),
      createMockHabit({ id: 'charlie', scheduledDates: [date], isLoggedInRange: true }),
      createMockHabit({ id: 'one', parentId: 'charlie', scheduledDates: [date], isLoggedInRange: true }),
      createMockHabit({ id: 'two', parentId: 'charlie', scheduledDates: [date], isLoggedInRange: true }),
    ].map((habit) => [habit.id, habit]))
    expect(getAllDoneOnDate(habits, new Map([['charlie', ['one', 'two']]]), date)).toEqual({ allDone: true, count: 3 })
  })

  it('ends the day on a confirmed skip without counting the skip as done', () => {
    const logged = createMockHabit({ id: 'logged', scheduledDates: [date], isLoggedInRange: true })
    const skipped = { ...createMockHabit({ id: 'skipped', scheduledDates: [date] }), [optimisticSkipMarker]: date }
    const habits = new Map([logged, skipped].map((habit) => [habit.id, habit]))
    expect(getAllDoneOnDate(habits, new Map(), date, new Set(['skipped']))).toEqual({ allDone: true, count: 1 })
    const onlySkip = new Map([[skipped.id, skipped]])
    expect(getAllDoneOnDate(onlySkip, new Map(), date, new Set(['skipped']))).toEqual({ allDone: true, count: 0 })
  })

  it('does not finish a day without a completed due item', () => {
    const habit = createMockHabit({ id: 'future', scheduledDates: ['2025-03-11'] })
    expect(getAllDoneOnDate(new Map([[habit.id, habit]]), new Map(), date))
      .toEqual({ allDone: false, count: 0 })
  })
})
