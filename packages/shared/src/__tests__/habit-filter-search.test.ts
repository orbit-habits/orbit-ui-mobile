import { describe, expect, it } from 'vitest'
import { createMockHabitScheduleChild, createMockHabitScheduleItem } from './factories'
import { createAppendedGeneralSearchItems } from './habit-view-fixtures'
import { annotateHabitFilterMatches, createHabitTextMatcher } from '../utils/habit-filter-search'
import { normalizeHabitQueryData } from '../utils/habit-normalization'

describe('habit filter text parity with FuzzyMatcherTests.cs', () => {
  it.each([
    ['Daily Exercise', 'EXERCISE', true],
    ['Read a book', 'R', true],
    ['Read a book', 'ea', true],
    ['Read a book', 'eb', false],
    ['Correr o diário', 'corer', true],
    ['Correr o diário', 'diario', true],
    ['Ler poesia', 'lé', false],
    ['Ler poesia', 'ler poezia', true],
    ['Ler poesia', 'poesia ler', true],
    ['Ler poesia', 'ler livro', false],
    ['exercitation', 'excitation', true],
    ['Walk slowly', 'wolk', true],
    ['Walk, slowly', 'wolk', false],
    ['Walk slowly', '   ', false],
  ])('matches %j against %j = %j', (text, term, expected) => {
    expect(createHabitTextMatcher(term)(text)).toBe(expected)
  })
})

describe('local habit match reasons', () => {
  it('finds an open undated General child on Today and reports its name on the parent', () => {
    const input = normalizeHabitQueryData(createAppendedGeneralSearchItems(false))
    const day = annotateHabitFilterMatches(input, 'Needle child', '2026-12-29')!
    expect(day.habitsById.get('general-parent')?.searchMatches).toEqual([{ field: 'child', value: 'Needle child' }])
    expect(day.habitsById.get('general-match')?.searchMatches).toEqual([{ field: 'title', value: null }])
    expect(day.habitsById.get('general-sibling')?.searchMatches).toBeNull()
  })

  it('ignores a completed General child on Today', () => {
    const input = normalizeHabitQueryData(createAppendedGeneralSearchItems(false))
    input.habitsById.get('general-match')!.isCompleted = true
    const day = annotateHabitFilterMatches(input, 'Needle child', '2026-12-29')!
    expect(day.habitsById.get('general-parent')?.searchMatches).toBeNull()
    expect(day.habitsById.get('general-match')?.searchMatches).toBeNull()
  })

  it('reports a matching tag and only relevant open descendants for the requested date', () => {
    const date = '2026-12-29'
    const child = (id: string, options = {}) => createMockHabitScheduleChild({
      id, title: `Poesia ${id}`, scheduledDates: [date], ...options,
    })
    const item = createMockHabitScheduleItem({
      id: 'root', title: 'Read every day',
      tags: [{ id: 'tag', name: 'Poesia', color: 'orange' }],
      children: [
        child('due'),
        child('late', { scheduledDates: [], isOverdue: true }),
        child('unscheduled', { scheduledDates: [], isOverdue: false }),
        child('later', { scheduledDates: ['2026-12-30'] }),
        child('done', { isCompleted: true, children: [child('under-done')] }),
      ],
    })
    const input = normalizeHabitQueryData([item])
    const day = annotateHabitFilterMatches(input, 'poezia', date)!
    const all = annotateHabitFilterMatches(input, 'poezia', undefined)!
    expect(day.topLevelHabits[0]?.searchMatches).toEqual([
      { field: 'tag', value: 'Poesia' },
      { field: 'child', value: 'Poesia due' },
      { field: 'child', value: 'Poesia late' },
    ])
    expect(all.topLevelHabits[0]?.searchMatches).toContainEqual({ field: 'child', value: 'Poesia later' })
    expect(day.habitsById.get('later')).toBe(input.habitsById.get('later'))
    expect(day.habitsById.get('due')?.searchMatches).toEqual([{ field: 'title', value: null }])
    expect(input.topLevelHabits[0]?.searchMatches).toBeNull()
    expect(annotateHabitFilterMatches(input, '', date)).toBe(input)
  })
})
