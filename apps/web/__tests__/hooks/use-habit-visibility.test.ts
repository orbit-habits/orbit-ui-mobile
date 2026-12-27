import { describe, it, expect } from 'vitest'
import { renderHook } from '@testing-library/react'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { useHabitVisibility } from '@/hooks/use-habit-visibility'
import type { NormalizedHabit } from '@orbit/shared/types/habit'

function makeHabit(overrides: Partial<NormalizedHabit> = {}): NormalizedHabit {
  return createMockHabit({
    id: 'h1',
    title: 'Test',
    description: '',
    frequencyUnit: null,
    frequencyQuantity: null,
    dueDate: '2025-01-15',
    dueTime: '',
    dueEndTime: '',
    endDate: '',
    position: 0,
    scheduledDates: [],
    flexibleCompleted: 0,
    linkedGoals: [],
    instances: [{ date: '2025-01-15', status: 'Pending', logId: null }],
    ...overrides,
  })
}

describe('useHabitVisibility', () => {
  const selectedDate = '2025-01-15'

  it('isDueOnSelectedDate returns true when habit has instance on selected date', () => {
    const habit = makeHabit({ instances: [{ date: '2025-01-15', status: 'Pending' as const, logId: null }] })
    const habitsById = new Map([['h1', habit]])

    const { result } = renderHook(() =>
      useHabitVisibility({
        habitsById,
        childrenByParent: new Map(),
        selectedDate,
        searchQuery: '',
        showCompleted: true,
        recentlyCompletedIds: new Set(),
      }),
    )

    expect(result.current.isDueOnSelectedDate(habit)).toBe(true)
  })

  it('isDueOnSelectedDate returns false when habit has no instance on selected date', () => {
    const habit = makeHabit({ instances: [{ date: '2025-01-16', status: 'Pending' as const, logId: null }] })
    const habitsById = new Map([['h1', habit]])

    const { result } = renderHook(() =>
      useHabitVisibility({
        habitsById,
        childrenByParent: new Map(),
        selectedDate,
        searchQuery: '',
        showCompleted: true,
        recentlyCompletedIds: new Set(),
      }),
    )

    expect(result.current.isDueOnSelectedDate(habit)).toBe(false)
  })

  it('hasSearchMatch returns true when habit has search matches', () => {
    const habit = makeHabit({ searchMatches: [{ field: 'title' as const, value: null }] })
    const habitsById = new Map([['h1', habit]])

    const { result } = renderHook(() =>
      useHabitVisibility({
        habitsById,
        childrenByParent: new Map(),
        selectedDate,
        searchQuery: 'test',
        showCompleted: true,
        recentlyCompletedIds: new Set(),
      }),
    )

    expect(result.current.hasSearchMatch(habit)).toBe(true)
  })

  it('hasSearchMatch returns false when habit has no matches', () => {
    const habit = makeHabit({ searchMatches: null })
    const habitsById = new Map([['h1', habit]])

    const { result } = renderHook(() =>
      useHabitVisibility({
        habitsById,
        childrenByParent: new Map(),
        selectedDate,
        searchQuery: 'test',
        showCompleted: true,
        recentlyCompletedIds: new Set(),
      }),
    )

    expect(result.current.hasSearchMatch(habit)).toBe(false)
  })

  it('getVisibleChildren returns all children when showCompleted is true', () => {
    const parent = makeHabit({ id: 'parent' })
    const child1 = makeHabit({ id: 'c1', parentId: 'parent', isCompleted: false, position: 0 })
    const child2 = makeHabit({ id: 'c2', parentId: 'parent', isCompleted: true, position: 1 })

    const habitsById = new Map([
      ['parent', parent],
      ['c1', child1],
      ['c2', child2],
    ])
    const childrenByParent = new Map([['parent', ['c1', 'c2']]])

    const { result } = renderHook(() =>
      useHabitVisibility({
        habitsById,
        childrenByParent,
        selectedDate,
        searchQuery: '',
        showCompleted: true,
        recentlyCompletedIds: new Set(),
      }),
    )

    const children = result.current.getVisibleChildren('parent', 'all')
    expect(children).toHaveLength(2)
  })

  it('getVisibleChildren filters only completed one-time habits in "all" view when showCompleted is false', () => {
    const parent = makeHabit({ id: 'parent' })
    const child1 = makeHabit({ id: 'c1', parentId: 'parent', isCompleted: false, position: 0 })
    const child2 = makeHabit({ id: 'c2', parentId: 'parent', isCompleted: true, frequencyUnit: null, position: 1 })
    const child3 = makeHabit({ id: 'c3', parentId: 'parent', isCompleted: true, frequencyUnit: 'Day', position: 2 })
    const child4 = makeHabit({ id: 'c4', parentId: 'parent', isGeneral: true, position: 3 })

    const habitsById = new Map([
      ['parent', parent],
      ['c1', child1],
      ['c2', child2],
      ['c3', child3],
      ['c4', child4],
    ])
    const childrenByParent = new Map([['parent', ['c1', 'c2', 'c3', 'c4']]])

    const { result } = renderHook(() =>
      useHabitVisibility({
        habitsById,
        childrenByParent,
        selectedDate,
        searchQuery: '',
        showCompleted: false,
        recentlyCompletedIds: new Set(),
      }),
    )

    const children = result.current.getVisibleChildren('parent', 'all')
    expect(children.map((child) => child.id)).toEqual(['c1', 'c3'])
  })

  it('keeps completed one-time habits hidden in all view until showCompleted is true', () => {
    const parent = makeHabit({ id: 'parent' })
    const child = makeHabit({ id: 'c1', parentId: 'parent', isCompleted: true, frequencyUnit: null, position: 0 })

    const habitsById = new Map([
      ['parent', parent],
      ['c1', child],
    ])
    const childrenByParent = new Map([['parent', ['c1']]])

    const hidden = renderHook(() =>
      useHabitVisibility({
        habitsById,
        childrenByParent,
        selectedDate,
        searchQuery: '',
        showCompleted: false,
        recentlyCompletedIds: new Set(['c1']),
      }),
    )

    expect(hidden.result.current.getVisibleChildren('parent', 'all')).toHaveLength(0)

    const visible = renderHook(() =>
      useHabitVisibility({
        habitsById,
        childrenByParent,
        selectedDate,
        searchQuery: '',
        showCompleted: true,
        recentlyCompletedIds: new Set(),
      }),
    )

    expect(visible.result.current.getVisibleChildren('parent', 'all')).toHaveLength(1)
  })

  it('hasVisibleContent returns true for overdue habits', () => {
    const habit = makeHabit({ isOverdue: true, isCompleted: false, instances: [] })
    const habitsById = new Map([['h1', habit]])

    const { result } = renderHook(() =>
      useHabitVisibility({
        habitsById,
        childrenByParent: new Map(),
        selectedDate,
        searchQuery: '',
        showCompleted: false,
        recentlyCompletedIds: new Set(),
      }),
    )

    expect(result.current.hasVisibleContent(habit)).toBe(true)
  })
})
