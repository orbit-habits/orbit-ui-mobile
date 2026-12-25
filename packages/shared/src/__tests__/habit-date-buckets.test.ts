import { describe, expect, it } from 'vitest'
import { asNextOccurrence, buildHabitDateBuckets, createAllViewNextDateReader, formatHabitDateBucketLabel } from '../utils/habit-list-progress'
import { createMockHabit } from './factories'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'

const TODAY = '2026-09-12'

describe('Todos date groups', () => {
  it('puts oldest overdue habits first, then undated habits and chronological date groups', () => {
    const habits = [
      createMockHabit({ id: 'later-overdue', dueDate: '2026-09-11', isOverdue: true }),
      createMockHabit({ id: 'future', dueDate: '2026-09-14' }),
      createMockHabit({ id: 'undated', dueDate: '', scheduledDates: [] }),
      createMockHabit({ id: 'today-first', dueDate: TODAY }),
      createMockHabit({ id: 'older-overdue', dueDate: '2026-09-10', isOverdue: true }),
      createMockHabit({ id: 'finished-past', dueDate: '2026-09-09', isCompleted: true, isOverdue: true }),
      createMockHabit({ id: 'tomorrow', dueDate: '2026-09-13' }),
      createMockHabit({ id: 'undated-second', dueDate: '', scheduledDates: [] }),
    ]
    expect(buildHabitDateBuckets(habits, TODAY).map((bucket) => ({
      key: bucket.key, isOverdue: bucket.isOverdue, ids: bucket.habits.map((habit) => habit.id),
    }))).toEqual([
      { key: '__overdue__', isOverdue: true, ids: ['older-overdue', 'later-overdue'] },
      { key: '', isOverdue: false, ids: ['undated', 'undated-second'] },
      { key: TODAY, isOverdue: false, ids: ['today-first', 'finished-past'] },
      { key: '2026-09-13', isOverdue: false, ids: ['tomorrow'] },
      { key: '2026-09-14', isOverdue: false, ids: ['future'] },
    ])
    expect(habits.map((habit) => habit.id)).toEqual([
      'later-overdue', 'future', 'undated', 'today-first', 'older-overdue', 'finished-past', 'tomorrow', 'undated-second',
    ])
  })

  it('keeps a habit that is done today under today, though its next due date is tomorrow', () => {
    const habits = [
      createMockHabit({ id: 'done-today', dueDate: '2026-09-13', isLoggedInRange: true }),
      createMockHabit({ id: 'open-today', dueDate: TODAY }),
      createMockHabit({ id: 'open-tomorrow', dueDate: '2026-09-13' }),
    ]
    expect(buildHabitDateBuckets(habits, TODAY).map((bucket) => ({ key: bucket.key, ids: bucket.habits.map((habit) => habit.id) }))).toEqual([
      { key: TODAY, ids: ['done-today', 'open-today'] },
      { key: '2026-09-13', ids: ['open-tomorrow'] },
    ])
  })

  it('with Show completed off, moves a repeating habit done today to its next date, and keeps a just logged one in place', () => {
    const habits = [
      createMockHabit({ id: 'done-today', dueDate: '2026-09-13', isLoggedInRange: true }),
      createMockHabit({ id: 'done-optimistic', dueDate: '2026-09-13', isLoggedInRange: true, isCompleted: true }),
      createMockHabit({ id: 'just-logged', dueDate: '2026-09-13', isLoggedInRange: true }),
      createMockHabit({ id: 'open-today', dueDate: TODAY }),
    ]
    const waits = createAllViewNextDateReader('all', false, new Set(['just-logged']), TODAY)
    expect(buildHabitDateBuckets(habits, TODAY, waits).map((bucket) => ({ key: bucket.key, ids: bucket.habits.map((habit) => habit.id) }))).toEqual([
      { key: TODAY, ids: ['just-logged', 'open-today'] },
      { key: '2026-09-13', ids: ['done-today', 'done-optimistic'] },
    ])
  })

  it('names only the repeating habits that are done today and have a later next date', () => {
    const waits = createAllViewNextDateReader('all', false, new Set(), TODAY)
    const doneToday = { dueDate: '2026-09-13', isLoggedInRange: true }
    expect([
      createMockHabit({ ...doneToday }),
      createMockHabit({ ...doneToday, frequencyUnit: null, isCompleted: true }),
      createMockHabit({ ...doneToday, isBadHabit: true }),
      createMockHabit({ ...doneToday, endDate: TODAY }),
      createMockHabit({ ...doneToday, dueDate: TODAY }),
      createMockHabit({ dueDate: '2026-09-13' }),
    ].map(waits)).toEqual([true, false, false, false, false, false])
    expect(createAllViewNextDateReader('all', true, new Set(), TODAY)(createMockHabit(doneToday))).toBe(false)
    expect(createAllViewNextDateReader('today', false, new Set(), TODAY)(createMockHabit(doneToday))).toBe(false)
    expect(createAllViewNextDateReader('general', false, new Set(), TODAY)(createMockHabit(doneToday))).toBe(false)
  })

  it('shows the next occurrence of a waiting habit as open', () => {
    const next = asNextOccurrence(createMockHabit({ dueDate: '2026-09-13', isLoggedInRange: true, isCompleted: true }))
    expect({ isLoggedInRange: next.isLoggedInRange, isCompleted: next.isCompleted, dueDate: next.dueDate }).toEqual({ isLoggedInRange: false, isCompleted: false, dueDate: '2026-09-13' })
  })

  it.each([
    { locale: 'en', messages: en, futureLabel: 'Monday, Sep 14, 2026' },
    { locale: 'pt-BR', messages: ptBR, futureLabel: 'segunda-feira, 14 de set. de 2026' },
  ])('labels overdue, undated, today, tomorrow and later groups in $locale', ({ locale, messages, futureLabel }) => {
    const labels: Record<string, string> = {
      'habits.overdue': messages.habits.overdue,
      'common.unknown': messages.common.unknown,
      'dates.today': messages.dates.today,
      'dates.tomorrow': messages.dates.tomorrow,
    }
    const translate = (key: string) => labels[key]!
    expect(['__overdue__', '', TODAY, '2026-09-13', '2026-09-14'].map((key) => formatHabitDateBucketLabel(key, TODAY, locale, translate))).toEqual([
      messages.habits.overdue, messages.common.unknown, messages.dates.today, messages.dates.tomorrow, futureLabel,
    ])
  })

  it('recognizes tomorrow across a year boundary', () => {
    expect(formatHabitDateBucketLabel('2027-01-01', '2026-12-31', 'en', (key) => key)).toBe('dates.tomorrow')
  })
})
