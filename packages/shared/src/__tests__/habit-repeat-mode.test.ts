import { describe, expect, it } from 'vitest'
import en from '../i18n/en.json'
import { createMockHabit } from './factories'
import { buildHabitKidMeta, habitRepeatMode } from '../utils'

describe('the way of the repeat step that a schedule belongs to', () => {
  const daily = { days: [], flexible: false, quantity: 1, unit: 'Day' } as const
  it.each([
    ['a daily repeat', daily, 'days'],
    ['chosen days every two weeks', { ...daily, days: ['Monday'] }, 'days'],
    ['a repeat with no unit yet', { ...daily, unit: null }, 'days'],
    ['a daily repeat that the person counts', { ...daily, every: true }, 'unit'],
    ['every three days', { ...daily, quantity: 3 }, 'unit'],
    ['every month', { ...daily, unit: 'Month' }, 'unit'],
    ['three times a week', { ...daily, flexible: true, unit: 'Week', quantity: 3 }, 'times'],
  ] as const)('reads %s', (_, schedule, way) => {
    expect(habitRepeatMode(schedule)).toBe(way)
  })
})

describe('the small line of a sub-habit', () => {
  const t = (key: string, values?: Record<string, unknown>) => {
    const text = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], en) as string
    return text.replaceAll(/\{(\w+)\}/g, (_, name: string) => String(values?.[name]))
  }
  it('states its hours, its checklist and its next date', () => {
    const habit = createMockHabit({ dueTime: '08:00', dueEndTime: '08:30', checklistItems: [{ text: 'a', isChecked: true }, { text: 'b', isChecked: false }] })
    const line = buildHabitKidMeta(habit, ['In 2 days', null], t, (time) => time)
    expect(line).toMatch(/^08:00 - 08:30 · Checklist .*1.*2.* · In 2 days$/)
  })
  it('is empty when the sub-habit has nothing to state', () => {
    expect(buildHabitKidMeta(createMockHabit({ dueTime: null, checklistItems: [] }), [null, ''], t, (time) => time)).toBe('')
  })
})
