import { describe, expect, it } from 'vitest'
import { buildHabitViewFilters, type HabitViewFiltersInput } from '../utils/habit-view-filters'

const selection: HabitViewFiltersInput = {
  dateStr: '2026-09-12',
  isTodayDate: true,
  selectedTagIds: [],
  showGeneralOnToday: false,
}

describe('habit view requests', () => {
  it.each(['today', 'all', 'general'] as const)('keeps the same %s request for two different words', (view) => {
    const walk = { ...selection, view, searchQuery: 'walk' }
    const read = { ...selection, view, searchQuery: 'read' }
    expect(buildHabitViewFilters(walk)).toEqual(buildHabitViewFilters(read))
  })

  it('defaults to Hoje with overdue habits and no general habits', () => {
    expect(buildHabitViewFilters(selection)).toEqual({
      dateFrom: '2026-09-12', dateTo: '2026-09-12', includeOverdue: true, includeGeneral: undefined,
    })
  })

  it('keeps tags when browsing a different day', () => {
    expect(buildHabitViewFilters({
      ...selection, view: 'today', isTodayDate: false, showGeneralOnToday: true,
      selectedTagIds: ['health'],
    })).toEqual({
      dateFrom: '2026-09-12', dateTo: '2026-09-12', includeOverdue: false,
      includeGeneral: true, tagIds: ['health'],
    })
  })

  it('requests Todos across every date and retains the selected filters', () => {
    expect(buildHabitViewFilters({
      ...selection, view: 'all', showGeneralOnToday: true,
      selectedTagIds: ['health'],
    })).toEqual({ tagIds: ['health'] })
    expect(buildHabitViewFilters({ ...selection, view: 'all' })).toEqual({})
  })

  it.each([false, true])('requests Geral independently of the Hoje preference (%s)', (showGeneralOnToday) => {
    expect(buildHabitViewFilters({
      ...selection, view: 'general', showGeneralOnToday,
      selectedTagIds: ['learning'],
    })).toEqual({ isGeneral: true, tagIds: ['learning'] })
    expect(buildHabitViewFilters({ ...selection, view: 'general' })).toEqual({ isGeneral: true })
  })
})
