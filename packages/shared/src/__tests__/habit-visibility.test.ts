import { describe, expect, it } from 'vitest'
import { createMockHabit } from './factories'
import {
  createHabitVisibilityHelpers,
  filterMoveTargetsBySearch,
  getChildrenFromIndex,
  hasOpenHabitOnDate,
  isCompletedOneTimeHabit,
  isHabitSelectableAsMoveTarget,
  isHabitVisibleInAllView,
  pickReturnHabit,
  selectionHasMore,
  showsCompletedHabits,
  showsCompletedOnView,
} from '../utils/habit-visibility'
import type { NormalizedHabit } from '../types/habit'

function buildHabitMap(habits: NormalizedHabit[]): Map<string, NormalizedHabit> {
  return new Map(habits.map((habit) => [habit.id, habit]))
}

function childrenGetter(
  habits: NormalizedHabit[],
): (habitId: string) => NormalizedHabit[] {
  return (habitId) => habits.filter((habit) => habit.parentId === habitId)
}

describe('habit-visibility', () => {
  it('sorts children by position and createdAt fallback', () => {
    const parent = createMockHabit({ id: 'parent' })
    const a = createMockHabit({
      id: 'a',
      parentId: 'parent',
      position: null,
      createdAtUtc: '2025-01-01T00:00:00Z',
    })
    const b = createMockHabit({
      id: 'b',
      parentId: 'parent',
      position: 2,
      createdAtUtc: '2025-01-03T00:00:00Z',
    })
    const c = createMockHabit({
      id: 'c',
      parentId: 'parent',
      position: 1,
      createdAtUtc: '2025-01-02T00:00:00Z',
    })

    const result = getChildrenFromIndex(
      'parent',
      buildHabitMap([parent, a, b, c]),
      new Map([['parent', ['a', 'b', 'c']]]),
    )

    expect(result.map((habit) => habit.id)).toEqual(['c', 'b', 'a'])
  })

  it('includes descendants for search and today visibility checks', () => {
    const today = '2025-03-10'
    const parent = createMockHabit({
      id: 'parent',
      instances: [],
      isCompleted: true,
      searchMatches: null,
    })
    const child = createMockHabit({
      id: 'child',
      parentId: 'parent',
      instances: [{ date: today, status: 'Pending', logId: null }],
      isCompleted: false,
      searchMatches: [{ field: 'title', value: 'child' }],
    })

    const helpers = createHabitVisibilityHelpers({
      habitsById: buildHabitMap([parent, child]),
      childrenByParent: new Map([['parent', ['child']]]),
      selectedDate: today,
      searchQuery: 'chi',
      showCompleted: false,
      recentlyCompletedIds: new Set(),
    })

    expect(helpers.isRelevantToday(parent)).toBe(true)
    expect(helpers.hasSearchMatch(parent)).toBe(true)
    expect(helpers.getVisibleChildren('parent', 'today').map((habit) => habit.id)).toEqual([
      'child',
    ])
  })

  it('surfaces overdue one-time habits on the today view', () => {
    const today = '2026-04-09'
    const overdue = createMockHabit({
      id: 'overdue',
      isOverdue: true,
      isCompleted: false,
      frequencyUnit: null,
      instances: [],
      scheduledDates: [],
    })
    const helpers = createHabitVisibilityHelpers({
      habitsById: buildHabitMap([overdue]),
      childrenByParent: new Map(),
      selectedDate: today,
      searchQuery: '',
      showCompleted: false,
      recentlyCompletedIds: new Set(),
    })

    expect(helpers.hasVisibleContent(overdue)).toBe(true)
  })

  it('surfaces parents whose children are overdue on the today view', () => {
    const today = '2026-04-09'
    const parent = createMockHabit({
      id: 'parent',
      isOverdue: false,
      isCompleted: false,
      instances: [],
      scheduledDates: [],
    })
    const child = createMockHabit({
      id: 'child',
      parentId: 'parent',
      isOverdue: true,
      isCompleted: false,
      frequencyUnit: null,
      instances: [],
      scheduledDates: [],
    })

    const helpers = createHabitVisibilityHelpers({
      habitsById: buildHabitMap([parent, child]),
      childrenByParent: new Map([['parent', ['child']]]),
      selectedDate: today,
      searchQuery: '',
      showCompleted: false,
      recentlyCompletedIds: new Set(),
    })

    expect(helpers.hasVisibleContent(parent)).toBe(true)
  })

  it('does not surface recurring habits that are merely missed (not overdue)', () => {
    const today = '2026-04-09'
    const missed = createMockHabit({
      id: 'missed',
      isOverdue: false,
      isCompleted: false,
      frequencyUnit: 'Day',
      instances: [],
      scheduledDates: [],
    })
    const helpers = createHabitVisibilityHelpers({
      habitsById: buildHabitMap([missed]),
      childrenByParent: new Map(),
      selectedDate: today,
      searchQuery: '',
      showCompleted: false,
      recentlyCompletedIds: new Set(),
    })

    expect(helpers.hasVisibleContent(missed)).toBe(false)
  })

  it('hides logged recurring habits in today view until showCompleted is on', () => {
    const today = '2026-04-09'
    const logged = createMockHabit({
      id: 'logged',
      isCompleted: false,
      isLoggedInRange: true,
      frequencyUnit: 'Day',
      instances: [{ date: today, status: 'Completed', logId: 'log-1' }],
      scheduledDates: [],
    })

    const hidden = createHabitVisibilityHelpers({
      habitsById: buildHabitMap([logged]),
      childrenByParent: new Map(),
      selectedDate: today,
      searchQuery: '',
      showCompleted: false,
      recentlyCompletedIds: new Set(),
    })
    const visible = createHabitVisibilityHelpers({
      habitsById: buildHabitMap([logged]),
      childrenByParent: new Map(),
      selectedDate: today,
      searchQuery: '',
      showCompleted: true,
      recentlyCompletedIds: new Set(),
    })

    expect(hidden.hasVisibleContent(logged)).toBe(false)
    expect(visible.hasVisibleContent(logged)).toBe(true)
    expect(isHabitVisibleInAllView(logged, false)).toBe(true)
  })

  it('does not treat lifetime completion as completion on the selected date', () => {
    const completedOnAnotherDate = createMockHabit({
      id: 'completed-on-another-date',
      frequencyUnit: null,
      isCompleted: true,
      isLoggedInRange: false,
      instances: [],
      scheduledDates: [],
    })
    const helpers = createHabitVisibilityHelpers({
      habitsById: buildHabitMap([completedOnAnotherDate]),
      childrenByParent: new Map(),
      selectedDate: '2026-09-15',
      searchQuery: '',
      showCompleted: true,
      recentlyCompletedIds: new Set(),
    })

    expect(helpers.hasVisibleContent(completedOnAnotherDate)).toBe(false)
  })

  it('shows a completed top-level general habit only when completed items are enabled', () => {
    const completedGeneral = createMockHabit({
      id: 'completed-general',
      isGeneral: true,
      isCompleted: true,
      isLoggedInRange: false,
      instances: [],
      scheduledDates: [],
    })
    const options = {
      habitsById: buildHabitMap([completedGeneral]),
      childrenByParent: new Map<string, string[]>(),
      selectedDate: '2026-09-15',
      searchQuery: '',
      recentlyCompletedIds: new Set<string>(),
    }

    expect(
      createHabitVisibilityHelpers({ ...options, showCompleted: false })
        .hasVisibleContent(completedGeneral),
    ).toBe(false)
    expect(
      createHabitVisibilityHelpers({ ...options, showCompleted: true })
        .hasVisibleContent(completedGeneral),
    ).toBe(true)
  })

  it('shows a completed general descendant only when completed items are enabled', () => {
    const parent = createMockHabit({
      id: 'parent',
      isCompleted: false,
      instances: [],
      scheduledDates: [],
    })
    const completedGeneral = createMockHabit({
      id: 'completed-general',
      parentId: 'parent',
      isGeneral: true,
      isCompleted: true,
      isLoggedInRange: false,
      instances: [],
      scheduledDates: [],
    })
    const options = {
      habitsById: buildHabitMap([parent, completedGeneral]),
      childrenByParent: new Map([['parent', ['completed-general']]]),
      selectedDate: '2026-09-15',
      searchQuery: '',
      recentlyCompletedIds: new Set<string>(),
    }

    const hidden = createHabitVisibilityHelpers({ ...options, showCompleted: false })
    const visible = createHabitVisibilityHelpers({ ...options, showCompleted: true })

    expect(hidden.hasVisibleContent(parent)).toBe(false)
    expect(hidden.getVisibleChildren('parent', 'today')).toEqual([])
    expect(visible.hasVisibleContent(parent)).toBe(true)
    expect(visible.getVisibleChildren('parent', 'today')).toEqual([completedGeneral])
  })

  it('keeps a parent reachable when a child was completed on the selected date', () => {
    const parent = createMockHabit({
      id: 'parent',
      isCompleted: false,
      instances: [],
      scheduledDates: [],
    })
    const completedToday = createMockHabit({
      id: 'completed-today',
      parentId: 'parent',
      frequencyUnit: null,
      isCompleted: true,
      isLoggedInRange: true,
      instances: [],
      scheduledDates: [],
    })
    const completedEarlier = createMockHabit({
      id: 'completed-earlier',
      parentId: 'parent',
      frequencyUnit: null,
      isCompleted: true,
      isLoggedInRange: false,
      instances: [],
      scheduledDates: [],
    })
    const helpers = createHabitVisibilityHelpers({
      habitsById: buildHabitMap([parent, completedToday, completedEarlier]),
      childrenByParent: new Map([
        ['parent', ['completed-today', 'completed-earlier']],
      ]),
      selectedDate: '2026-09-15',
      searchQuery: '',
      showCompleted: true,
      recentlyCompletedIds: new Set(),
    })

    expect(helpers.hasVisibleContent(parent)).toBe(true)
    expect(
      helpers.getVisibleChildren('parent', 'today').map((habit) => habit.id),
    ).toEqual(['completed-today'])
  })

  it('applies completion visibility to children in the general view', () => {
    const parent = createMockHabit({ id: 'parent' })
    const active = createMockHabit({
      id: 'active',
      parentId: 'parent',
      isGeneral: true,
      isCompleted: false,
    })
    const completed = createMockHabit({
      id: 'completed',
      parentId: 'parent',
      isGeneral: true,
      isCompleted: true,
    })
    const recentlyCompleted = createMockHabit({
      id: 'recently-completed',
      parentId: 'parent',
      isGeneral: true,
      isCompleted: true,
    })
    const options = {
      habitsById: buildHabitMap([parent, active, completed, recentlyCompleted]),
      childrenByParent: new Map([
        ['parent', ['active', 'completed', 'recently-completed']],
      ]),
      selectedDate: '2026-09-15',
      searchQuery: '',
      recentlyCompletedIds: new Set(['recently-completed']),
    }

    expect(
      createHabitVisibilityHelpers({ ...options, showCompleted: false })
        .getVisibleChildren('parent', 'general')
        .map((habit) => habit.id),
    ).toEqual(['active', 'recently-completed'])
    expect(
      createHabitVisibilityHelpers({ ...options, showCompleted: true })
        .getVisibleChildren('parent', 'general')
        .map((habit) => habit.id),
    ).toEqual(['active', 'completed', 'recently-completed'])
  })

  it('hides completed one-time and general children in all view when showCompleted is off', () => {
    const completedOneTime = createMockHabit({
      id: 'completed-one-time',
      parentId: 'parent',
      isCompleted: true,
      frequencyUnit: null,
    })
    const completedRecurring = createMockHabit({
      id: 'completed-recurring',
      parentId: 'parent',
      isCompleted: true,
      frequencyUnit: 'Day',
    })
    const general = createMockHabit({
      id: 'general',
      parentId: 'parent',
      isGeneral: true,
      isCompleted: false,
      frequencyUnit: null,
    })
    const open = createMockHabit({
      id: 'open',
      parentId: 'parent',
      isCompleted: false,
      instances: [{ date: '2025-01-01', status: 'Pending', logId: null }],
    })

    const habitsById = buildHabitMap([
      createMockHabit({ id: 'parent' }),
      completedOneTime,
      completedRecurring,
      general,
      open,
    ])
    const childrenByParent = new Map([[
      'parent',
      ['completed-one-time', 'completed-recurring', 'general', 'open'],
    ]])

    const withoutCompletedOneTime = createHabitVisibilityHelpers({
      habitsById,
      childrenByParent,
      selectedDate: '2025-01-01',
      searchQuery: '',
      showCompleted: false,
      recentlyCompletedIds: new Set(),
    })

    expect(
      withoutCompletedOneTime.getVisibleChildren('parent', 'all').map((habit) => habit.id),
    ).toEqual(['completed-recurring', 'open'])

    const withCompletedOneTime = createHabitVisibilityHelpers({
      habitsById,
      childrenByParent,
      selectedDate: '2025-01-01',
      searchQuery: '',
      showCompleted: true,
      recentlyCompletedIds: new Set(),
    })

    expect(
      withCompletedOneTime.getVisibleChildren('parent', 'all').map((habit) => habit.id),
    ).toEqual(['completed-one-time', 'completed-recurring', 'open'])
  })

  it('identifies completed one-time habits', () => {
    expect(
      isCompletedOneTimeHabit(createMockHabit({ isCompleted: true, frequencyUnit: null })),
    ).toBe(true)
    expect(
      isCompletedOneTimeHabit(createMockHabit({ isCompleted: true, frequencyUnit: 'Day' })),
    ).toBe(false)
    expect(
      isCompletedOneTimeHabit(createMockHabit({ isCompleted: false, frequencyUnit: null })),
    ).toBe(false)
  })

  describe('isHabitSelectableAsMoveTarget', () => {
    it('offers active habits and hides finished one-time habits', () => {
      const active = createMockHabit({ id: 'active' })
      const done = createMockHabit({
        id: 'done',
        isCompleted: true,
        frequencyUnit: null,
      })
      const getChildren = childrenGetter([active, done])

      expect(isHabitSelectableAsMoveTarget(active, getChildren)).toBe(true)
      expect(isHabitSelectableAsMoveTarget(done, getChildren)).toBe(false)
    })

    it('keeps a finished container that still holds an active descendant', () => {
      const container = createMockHabit({
        id: 'container',
        isCompleted: true,
        frequencyUnit: null,
      })
      const activeChild = createMockHabit({ id: 'child', parentId: 'container' })
      const getChildren = childrenGetter([container, activeChild])

      expect(isHabitSelectableAsMoveTarget(container, getChildren)).toBe(true)
    })

    it('keeps a finished container when the active descendant is deep', () => {
      const container = createMockHabit({
        id: 'container',
        isCompleted: true,
        frequencyUnit: null,
      })
      const doneChild = createMockHabit({
        id: 'child',
        parentId: 'container',
        isCompleted: true,
        frequencyUnit: null,
      })
      const activeGrandchild = createMockHabit({ id: 'grandchild', parentId: 'child' })
      const getChildren = childrenGetter([container, doneChild, activeGrandchild])

      expect(isHabitSelectableAsMoveTarget(container, getChildren)).toBe(true)
    })

    it('drops a finished container once its whole subtree is done', () => {
      const container = createMockHabit({
        id: 'container',
        isCompleted: true,
        frequencyUnit: null,
      })
      const doneChild = createMockHabit({
        id: 'child',
        parentId: 'container',
        isCompleted: true,
        frequencyUnit: null,
      })
      const getChildren = childrenGetter([container, doneChild])

      expect(isHabitSelectableAsMoveTarget(container, getChildren)).toBe(false)
    })
  })

  describe('filterMoveTargetsBySearch', () => {
    const rows = [
      { id: null, label: 'root', depth: 0 },
      { id: 'health', label: 'Saúde', depth: 0 },
      { id: 'run', label: 'Correr', depth: 1 },
      { id: 'work', label: 'Trabalho', depth: 0 },
    ]

    it('returns every row for an empty query', () => {
      expect(filterMoveTargetsBySearch(rows, '  ')).toEqual(rows)
    })

    it('keeps the ancestor chain of a matching descendant', () => {
      const result = filterMoveTargetsBySearch(rows, 'correr').map((row) => row.id)
      expect(result).toEqual([null, 'health', 'run'])
    })

    it('collapses a matching parent to itself, dropping non-matching children', () => {
      const result = filterMoveTargetsBySearch(rows, 'saude').map((row) => row.id)
      expect(result).toEqual([null, 'health'])
    })

    it('always keeps the root row even with no matches', () => {
      const result = filterMoveTargetsBySearch(rows, 'zzz').map((row) => row.id)
      expect(result).toEqual([null])
    })
  })

  it('applies all-view top-level visibility rules', () => {
    expect(isHabitVisibleInAllView(createMockHabit({ isGeneral: true }), true)).toBe(false)
    expect(isHabitVisibleInAllView(createMockHabit({ isCompleted: true, frequencyUnit: null }), false)).toBe(false)
    expect(isHabitVisibleInAllView(createMockHabit({ isCompleted: true, frequencyUnit: 'Day' }), false)).toBe(true)
    expect(isHabitVisibleInAllView(createMockHabit({ isCompleted: true, frequencyUnit: null }), true)).toBe(true)
  })

  it('treats optimistic habits with scheduledDates as visible on the selected date', () => {
    const today = '2025-03-10'
    const optimisticHabit = createMockHabit({
      id: 'optimistic',
      instances: [],
      scheduledDates: [today],
      dueDate: today,
      isCompleted: false,
      isOverdue: false,
    })

    const helpers = createHabitVisibilityHelpers({
      habitsById: buildHabitMap([optimisticHabit]),
      childrenByParent: new Map(),
      selectedDate: today,
      searchQuery: '',
      showCompleted: false,
      recentlyCompletedIds: new Set(),
    })

    expect(helpers.isDueOnSelectedDate(optimisticHabit)).toBe(true)
    expect(helpers.hasVisibleContent(optimisticHabit)).toBe(true)
  })

  it('falls back to dueDate when optimistic sub-habits have no schedule instances yet', () => {
    const today = '2025-03-10'
    const optimisticChild = createMockHabit({
      id: 'child',
      parentId: 'parent',
      instances: [],
      scheduledDates: [],
      dueDate: today,
      isCompleted: false,
      isOverdue: false,
    })
    const parent = createMockHabit({
      id: 'parent',
      instances: [],
      scheduledDates: [],
      isCompleted: false,
      isOverdue: false,
    })

    const helpers = createHabitVisibilityHelpers({
      habitsById: buildHabitMap([parent, optimisticChild]),
      childrenByParent: new Map([['parent', ['child']]]),
      selectedDate: today,
      searchQuery: '',
      showCompleted: false,
      recentlyCompletedIds: new Set(),
    })

    expect(helpers.isRelevantToday(parent)).toBe(true)
    expect(helpers.getVisibleChildren('parent', 'today').map((habit) => habit.id)).toEqual([
      'child',
    ])
  })
  it('hides a habit skipped today unless a sub-habit still has something due', () => {
    const today = '2026-04-09'
    const skippedInstance = [{ date: today, status: 'Completed' as const, logId: null }]
    const skippedParent = createMockHabit({ id: 'skipped', instances: skippedInstance, scheduledDates: [today] })
    const parentWithOpenChild = createMockHabit({ id: 'parent', instances: skippedInstance, scheduledDates: [today] })
    const openChild = createMockHabit({
      id: 'child',
      parentId: 'parent',
      instances: [{ date: today, status: 'Pending', logId: null }],
      scheduledDates: [today],
    })
    const helpers = createHabitVisibilityHelpers({
      habitsById: buildHabitMap([skippedParent, parentWithOpenChild, openChild]),
      childrenByParent: new Map([['parent', ['child']]]),
      selectedDate: today,
      searchQuery: '',
      showCompleted: true,
      recentlyCompletedIds: new Set(),
    })

    expect(helpers.hasVisibleContent(skippedParent)).toBe(false)
    expect(helpers.hasVisibleContent(parentWithOpenChild)).toBe(true)
  })

  it('shows a person who comes back a habit that one press finishes, before a group, a list or a habit to avoid', () => {
    const done = createMockHabit({ id: 'done', isLoggedInRange: true })
    const group = createMockHabit({ id: 'group', hasSubHabits: true })
    const list = createMockHabit({ id: 'list', checklistItems: [{ text: 'Bag', isChecked: false }] })
    const avoid = createMockHabit({ id: 'avoid', isBadHabit: true })
    const quick = createMockHabit({ id: 'quick' })
    expect(pickReturnHabit([done, group, list, avoid, quick])).toEqual({ habit: quick, onePress: true })
    expect(pickReturnHabit([done, avoid, group, list])).toEqual({ habit: group, onePress: false })
    expect(pickReturnHabit([done, avoid])).toBeNull()
  })
})

describe('See today and Show completed', () => {
  it('shows the done habits of a seen day on Today only, and the choice of Show completed on every view', () => {
    expect(showsCompletedOnView('today', false, true)).toBe(true)
    expect(showsCompletedOnView('all', false, true)).toBe(false)
    expect(showsCompletedOnView('general', false, true)).toBe(false)
    expect(showsCompletedOnView('all', true, false)).toBe(true)
    expect(showsCompletedOnView('today', false, false)).toBe(false)
  })
})

describe('a selection on the habit list', () => {
  it('lists only the open habits on Today, and every habit on All and General', () => {
    expect(showsCompletedHabits('today', true, false)).toBe(true)
    expect(showsCompletedHabits('today', true, true)).toBe(false)
    expect(showsCompletedHabits('all', true, true)).toBe(true)
    expect(showsCompletedHabits('general', true, true)).toBe(true)
    expect(showsCompletedHabits('all', false, true)).toBe(false)
  })

  it('stays open after an action while a listed habit is not part of it', () => {
    expect(selectionHasMore(['a', 'b', 'c'], new Set(['a', 'b']))).toBe(true)
    expect(selectionHasMore(['a', 'b'], new Set(['a', 'b']))).toBe(false)
    expect(selectionHasMore([], new Set())).toBe(false)
    expect(selectionHasMore(new Map([['a', 1]]).keys(), new Set())).toBe(true)
  })

  it('has something to list on Today only while a habit of the day is open', () => {
    const day = '2025-01-01'
    const open = createMockHabit({ id: 'open', dueDate: day })
    const logged = createMockHabit({ id: 'logged', dueDate: day, isCompleted: true, isLoggedInRange: true })
    const noChildren = new Map<string, string[]>()
    expect(hasOpenHabitOnDate(buildHabitMap([open, logged]), noChildren, day)).toBe(true)
    expect(hasOpenHabitOnDate(buildHabitMap([logged]), noChildren, day)).toBe(false)
    expect(hasOpenHabitOnDate(new Map(), noChildren, day)).toBe(false)
    const parent = createMockHabit({ id: 'parent', dueDate: day, isCompleted: true, isLoggedInRange: true })
    const child = createMockHabit({ id: 'child', parentId: 'parent', dueDate: day })
    expect(hasOpenHabitOnDate(buildHabitMap([parent, child]), new Map([['parent', ['child']]]), day)).toBe(true)
  })
})
