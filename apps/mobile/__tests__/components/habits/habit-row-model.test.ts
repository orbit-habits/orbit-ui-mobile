import { describe, expect, it } from 'vitest'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import {
  buildHabitRowAccessibilityLabel,
  buildHabitRowMetaParts,
  resolveHabitRowDotState,
} from '@/components/habits/habit-row-model'
import type { HabitRowMetaPart } from '@/components/habits/habit-row-content'

const t = (key: string) => key
const displayTime = (time: string) => time

describe('resolveHabitRowDotState', () => {
  it('prioritizes done, then bad, then overdue, otherwise empty', () => {
    expect(resolveHabitRowDotState(true, true, true)).toBe('bad')
    expect(resolveHabitRowDotState(false, true, true)).toBe('bad')
    expect(resolveHabitRowDotState(false, false, true)).toBe('overdue')
    expect(resolveHabitRowDotState(false, false, false)).toBe('empty')
  })
})

describe('buildHabitRowMetaParts', () => {
  const base = {
    hasChildren: false,
    isOverdue: false,
    selectedDateStr: '2025-01-01',
    todayStr: '2025-01-01',
    displayTime,
    t,
    locale: 'en',
  }

  it.each([{}, { isGeneral: true }])('keeps only type on an untimed habit', (overrides) => {
    expect(buildHabitRowMetaParts({ ...base, habit: createMockHabit(overrides) })).toEqual([{ kind: 'type', label: 'habits.form.typeHabit' }])
  })

  it('shows child completion instead of parent timing', () => {
    expect(buildHabitRowMetaParts({ ...base, childProgress: { done: 1, total: 2 },
      habit: createMockHabit({ dueTime: '08:00' }) })).toEqual([{ kind: 'type', label: 'habits.form.typeHabit' }, 'habits.rowProgress'])
  })

  it.each([
    { label: 'overdue', isOverdue: true, isBadHabit: false, isCompleted: false, isLoggedInRange: false,
      states: [{ kind: 'overdue' }] },
    { label: 'completed slip', isOverdue: false, isBadHabit: true, isCompleted: true, isLoggedInRange: false,
      states: [{ kind: 'bad' }] },
    { label: 'recorded slip', isOverdue: true, isBadHabit: true, isCompleted: false, isLoggedInRange: true,
      states: [{ kind: 'overdue' }, { kind: 'bad' }] },
    { label: 'unrecorded bad habit', isOverdue: false, isBadHabit: true, isCompleted: false, isLoggedInRange: false,
      states: [] },
    { label: 'completed overdue habit', isOverdue: true, isBadHabit: false, isCompleted: true, isLoggedInRange: false,
      states: [] },
  ])('preserves parent progress and applicable state words for $label', ({ isOverdue, states, ...flags }) => {
    const habit = createMockHabit({ dueTime: '08:00', dueEndTime: '09:00', hasSubHabits: true, ...flags })
    expect(buildHabitRowMetaParts({ ...base, habit, isOverdue,
      childProgress: { done: 1, total: 2 } })).toEqual([{ kind: 'type', label: 'habits.form.typeHabit' }, 'habits.rowProgress', ...states])
  })

  it('formats a due-time range', () => {
    const parts = buildHabitRowMetaParts({
      ...base,
      habit: createMockHabit({ dueTime: '08:00', dueEndTime: '09:00' }),
    })
    expect(parts).toContain('08:00 - 09:00')
  })

  it('leads with type and derives actual checklist progress', () => {
    const parts = buildHabitRowMetaParts({
      ...base,
      habit: createMockHabit({
        checklistItems: [
          { text: 'A', isChecked: true },
          { text: 'B', isChecked: false },
        ],
      }),
    })
    expect(parts).toEqual([
      { kind: 'type', label: 'habits.form.typeHabit' },
      { kind: 'checklist', done: 1, total: 2, label: 'habits.form.checklist, habits.rowProgress' },
    ])
  })

  it('pushes an overdue token when overdue', () => {
    const parts = buildHabitRowMetaParts({ ...base, isOverdue: true, habit: createMockHabit() })
    expect(parts).toContainEqual({ kind: 'overdue' })
  })

  it('gives the clean-day text of a habit to avoid with no slip', () => {
    const habit = createMockHabit({ isBadHabit: true, cleanDays: 116 })
    expect(buildHabitRowMetaParts({ ...base, habit, t: (key, values) => `${key}:${String(values?.count)}` }))
      .toContain('habits.cleanDays:116')
  })

  it('adds a future hint when the habit is scheduled ahead of today', () => {
    const parts = buildHabitRowMetaParts({
      ...base,
      habit: createMockHabit({ dueDate: '2025-01-05' }),
    })
    expect(parts).toContainEqual({ kind: 'future', label: 'habits.schedule.dueInDays' })
  })

  it('names the next day of a parent with its own words only when the parent is logged', () => {
    const parent = { dueDate: '2025-01-02', hasSubHabits: true }
    const future = (habit: ReturnType<typeof createMockHabit>, hasChildren: boolean) =>
      buildHabitRowMetaParts({ ...base, habit, hasChildren }).find((part) => typeof part !== 'string' && part.kind === 'future')
    expect([future(createMockHabit({ ...parent, isLoggedInRange: true }), true), future(createMockHabit(parent), true), future(createMockHabit({ dueDate: '2025-01-02', isLoggedInRange: true }), false)])
      .toEqual([
        { kind: 'future', label: 'habits.schedule.nextDueTomorrow' },
        { kind: 'future', label: 'habits.schedule.dueTomorrow' },
        { kind: 'future', label: 'habits.schedule.dueTomorrow' },
      ])
  })
})

describe('buildHabitRowAccessibilityLabel', () => {
  it('joins title, type, status and the visible metadata words', () => {
    const label = buildHabitRowAccessibilityLabel({
      title: 'Run',
      dotState: 'done',
      metaParts: [{ kind: 'type', label: 'habits.form.typeHabit' }, '08:00',
        { kind: 'checklist', label: 'habits.form.checklist, 1 of 2', done: 1, total: 2 }],
      t,
    })
    expect(label).toBe('Run, habits.form.typeHabit, habits.statusDot.done, 08:00, habits.form.checklist, 1 of 2')
  })

  it('names overdue once, leaves the next due label to the hint and drops an unavailable status', () => {
    const metaParts: HabitRowMetaPart[] = [{ kind: 'type', label: 'habits.form.typeHabit' }, { kind: 'overdue' },
      { kind: 'future', label: 'habits.schedule.dueTomorrow' }]
    expect({
      overdue: buildHabitRowAccessibilityLabel({ title: 'Run', dotState: 'overdue', metaParts, t }),
      unavailable: buildHabitRowAccessibilityLabel({ title: 'Run', metaParts, t }),
    }).toEqual({
      overdue: 'Run, habits.form.typeHabit, habits.statusDot.overdue',
      unavailable: 'Run, habits.form.typeHabit, habits.overdue',
    })
  })
})
