import { describe, expect, it } from 'vitest'
import type { NormalizedHabit } from '../types/habit'
import { buildDialFacts } from '../utils'
import { createMockHabit } from './factories'

const TODAY = '2025-01-10'
const t = (key: string, values?: Record<string, unknown>) => (values ? `${key}(${Object.values(values).join('/')})` : key)
const build = (habit: Partial<NormalizedHabit>, context: Partial<Parameters<typeof buildDialFacts>[1]> = {}) =>
  buildDialFacts(createMockHabit({ title: 'Walk', dueDate: TODAY, description: null, dueTime: null, checklistItems: [], ...habit }), {
    done: false, hasChildren: false, selectedDate: TODAY, today: TODAY, locale: 'en', displayTime: (time) => `at ${time}`, t, ...context,
  })
const kinds = (...args: Parameters<typeof build>) => build(...args).facts.map((fact) => fact.kind)
const textOf = (kind: string, ...args: Parameters<typeof build>) => build(...args).facts.find((fact) => fact.kind === kind)?.text
const items = (...checked: boolean[]) => checked.map((isChecked, place) => ({ text: `step ${place}`, isChecked }))

describe('buildDialFacts', () => {
  it('says nothing for a habit with no fact, and speaks its name', () => {
    expect(build({})).toEqual({ facts: [], spoken: 'Walk' })
  })

  it('puts the facts in the order of their weight, with the text of the person last', () => {
    expect(kinds({ isOverdue: true, dueTime: '08:00', checklistItems: items(true, false), description: 'Round the park' })).toEqual(['late', 'time', 'checklist', 'description'])
  })

  it.each([
    ['one line', 'Round the park', 'Round the park'],
    ['many lines', 'Round\n\nthe   park', 'Round the park'],
    ['marks of markdown', '**Round** the [park](https://park.test)', 'Round the park'],
  ])('shows a description of %s as one plain line', (_, description, line) => {
    expect(textOf('description', { description })).toBe(line)
  })

  it.each([null, '', '   \n '])('shows no description for %j', (description) => {
    expect(kinds({ description })).toEqual([])
  })

  it('reads only the start of a very long description', () => {
    expect(textOf('description', { description: 'a'.repeat(5000) })!.length).toBeLessThan(300)
  })

  it.each([[[false, false], '0/2'], [[true, false, true], '2/3'], [[true], '1/1']])('counts the checklist %j as %s and speaks it in words', (checked, count) => {
    const { facts, spoken } = build({ checklistItems: items(...checked) })
    expect(facts).toEqual([{ kind: 'checklist', text: count, spoken: `habits.form.checklist, habits.rowProgress(${count})` }])
    expect(spoken).toBe(`Walk, habits.form.checklist, habits.rowProgress(${count})`)
  })

  it('drops the late word as soon as the check is pressed', () => {
    expect(kinds({ isOverdue: true })).toEqual(['late'])
    expect(kinds({ isOverdue: true }, { done: true })).toEqual([])
  })

  describe('a habit to avoid', () => {
    it.each([0, 1, 12])('shows %i clean days while it has no slip', (cleanDays) => {
      expect(build({ isBadHabit: true, cleanDays }).facts).toEqual([{ kind: 'clean', text: `today.dial.cleanDays(${cleanDays})` }])
    })
    it('shows no clean days when the API sends none', () => {
      expect(kinds({ isBadHabit: true, cleanDays: null })).toEqual([])
    })
    it('shows the slip in place of the clean days at the press, before the API answers', () => {
      expect(kinds({ isBadHabit: true, cleanDays: 12 }, { done: true })).toEqual(['slip'])
    })
    it('shows the slip and the next date after the API answers', () => {
      expect(build({ isBadHabit: true, cleanDays: 0, isLoggedInRange: true, dueDate: '2025-01-11' }, { done: true }).facts.map((fact) => fact.text)).toEqual(['habits.statusDot.bad', 'habits.schedule.dueTomorrow'])
    })
    it('shows no stale clean days when a slip is undone and the API did not answer yet', () => {
      expect(kinds({ isBadHabit: true, cleanDays: 0, isLoggedInRange: true })).toEqual([])
    })
    it('shows no next date on another day than today', () => {
      expect(kinds({ isBadHabit: true, dueDate: '2025-01-11' }, { selectedDate: '2025-01-09' })).toEqual([])
    })
  })

  it('shows the next date of a parent that is logged', () => {
    expect(kinds({ hasSubHabits: true, isLoggedInRange: true, dueDate: '2025-01-11' }, { done: true, hasChildren: true })).toEqual(['next'])
  })

  it('only speaks the next date of any other habit, as its row does', () => {
    const { facts, spoken } = build({ isLoggedInRange: true, dueDate: '2025-01-11' }, { done: true })
    expect(facts).toEqual([])
    expect(spoken).toBe('Walk, habits.schedule.dueTomorrow')
  })

  it('never calls a good habit a slip', () => {
    expect(kinds({ isBadHabit: false, isLoggedInRange: true }, { done: true })).toEqual([])
  })

  it('speaks the sub-habits right after the name', () => {
    expect(build({ dueTime: '08:00' }, { hasChildren: true, partsLabel: '1 of 3' }).spoken).toBe('Walk, 1 of 3, at 08:00')
  })
})
