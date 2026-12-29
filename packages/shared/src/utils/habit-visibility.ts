import type { NormalizedHabit } from '../types/habit'
import { formatAPIDate } from './dates'
import { sortNormalizedHabits } from './habit-normalization'
import { hasHabitScheduleOnDate } from './habits'
import { isHabitLoggedOnDate, isHabitSkippedOnDate } from './all-done'

export type HabitVisibilityView = 'today' | 'all' | 'general'

export function isHabitDoneForRange(
  habit: Pick<NormalizedHabit, 'isCompleted' | 'isLoggedInRange'>,
): boolean {
  return habit.isCompleted || habit.isLoggedInRange
}

type ReturnHabit = Pick<NormalizedHabit, 'isCompleted' | 'isLoggedInRange' | 'isBadHabit' | 'hasSubHabits' | 'checklistItems'>

/** The habit that a person who comes back sees: the first open one that one press finishes, or else the first open one. */
export function pickReturnHabit<T extends ReturnHabit>(habits: readonly T[]): { habit: T; onePress: boolean } | null {
  const open = habits.filter((habit) => !isHabitDoneForRange(habit) && !habit.isBadHabit)
  const quick = open.find((habit) => !habit.hasSubHabits && habit.checklistItems.length === 0)
  const habit = quick ?? open[0]
  return habit ? { habit, onePress: quick !== undefined } : null
}

export interface HabitVisibilityOptions {
  habitsById: Map<string, NormalizedHabit>
  childrenByParent: Map<string, string[]>
  selectedDate: string
  searchQuery: string
  searchMatchesComplete?: boolean
  showCompleted: boolean
  recentlyCompletedIds: Set<string>
  recentlyCompletedDates?: ReadonlyMap<string, ReadonlySet<string>>
}

export interface HabitVisibilityHelpers {
  isDueOnSelectedDate: (habit: NormalizedHabit) => boolean
  isRelevantToday: (habit: NormalizedHabit) => boolean
  hasVisibleContent: (habit: NormalizedHabit) => boolean
  hasSearchMatch: (habit: NormalizedHabit) => boolean
  getVisibleChildren: (parentId: string, view: HabitVisibilityView) => NormalizedHabit[]
}

/** A selection on Today lists only the habits that are still open on that day: a habit that is logged or skipped has no log and no skip left. All and General keep every habit, for a move or a delete. */
export function showsCompletedHabits(view: HabitVisibilityView, showCompleted: boolean, isSelectMode: boolean): boolean {
  return showCompleted && !(isSelectMode && view === 'today')
}

/** DESIGN.md, Information architecture: `See today` shows the done habits of the finished day on Today, and All and General keep the choice of `Show completed`. */
export function showsCompletedOnView(view: HabitVisibilityView, showCompleted: boolean, daySeen: boolean): boolean {
  return showCompleted || (daySeen && view === 'today')
}

/** After an action on the selection: true when a listed habit is not part of it, so the selection stays open for the next action. */
export function selectionHasMore(listedIds: Iterable<string>, selectedIds: ReadonlySet<string>): boolean {
  for (const id of listedIds) if (!selectedIds.has(id)) return true
  return false
}

/** True when the day has a habit that a selection on Today can list. */
export function hasOpenHabitOnDate(habitsById: Map<string, NormalizedHabit>, childrenByParent: Map<string, string[]>, selectedDate: string): boolean {
  const visibility = createHabitVisibilityHelpers({ habitsById, childrenByParent, selectedDate, searchQuery: '', showCompleted: false, recentlyCompletedIds: NO_RECENT_IDS })
  for (const habit of habitsById.values()) if (!habit.parentId && visibility.hasVisibleContent(habit)) return true
  return false
}

const NO_RECENT_IDS: Set<string> = new Set()

export function filterHabitViewRoots(
  habits: NormalizedHabit[],
  view: HabitVisibilityView,
  showCompleted: boolean,
  recentlyCompletedIds: ReadonlySet<string>,
  visibility: HabitVisibilityHelpers,
): NormalizedHabit[] {
  if (view === 'all') return habits.filter((habit) => isHabitVisibleInAllView(habit, showCompleted) && visibility.hasSearchMatch(habit))
  if (view === 'general') return habits.filter((habit) => habit.isGeneral && visibility.hasSearchMatch(habit) &&
    (showCompleted || !habit.isCompleted || recentlyCompletedIds.has(habit.id)))
  return habits.filter((habit) => visibility.hasSearchMatch(habit) && visibility.hasVisibleContent(habit))
}

/** A completed non-recurring (one-time) habit: it is done and has no future
 *  occurrence, so it drops out of the All view and out of destination pickers. */
export function isCompletedOneTimeHabit(
  habit: Pick<NormalizedHabit, 'isCompleted' | 'frequencyUnit'>,
): boolean {
  return habit.isCompleted && habit.frequencyUnit === null
}

export function isHabitVisibleInAllView(
  habit: Pick<NormalizedHabit, 'frequencyUnit' | 'isCompleted' | 'isGeneral'>,
  showCompleted: boolean,
): boolean {
  if (habit.isGeneral) return false
  if (showCompleted) return true
  return !isCompletedOneTimeHabit(habit)
}

/** Whether a habit may be offered as a move/link destination. A completed
 *  one-time habit is hidden unless a descendant is still active, so a finished
 *  project that still holds open children stays selectable and disappears only
 *  once its whole subtree is done. */
export function isHabitSelectableAsMoveTarget(
  habit: NormalizedHabit,
  getChildren: (habitId: string) => NormalizedHabit[],
): boolean {
  if (!isCompletedOneTimeHabit(habit)) return true
  return getChildren(habit.id).some((child) =>
    isHabitSelectableAsMoveTarget(child, getChildren),
  )
}

function normalizeMoveTargetSearch(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

/** Filters a flat, pre-order move-target list by a title query: keeps the root
 *  row plus any row that matches or has a matching descendant, so a match keeps
 *  its ancestor chain visible for context and a matching parent collapses to
 *  itself. Diacritic- and case-insensitive. */
export function filterMoveTargetsBySearch<
  T extends { id: string | null; label: string; depth: number },
>(rows: T[], query: string): T[] {
  const normalizedQuery = normalizeMoveTargetSearch(query)
  if (!normalizedQuery) return rows

  const matches = rows.map(
    (row) =>
      row.id !== null &&
      normalizeMoveTargetSearch(row.label).includes(normalizedQuery),
  )

  return rows.filter((row, index) => {
    if (row.id === null) return true
    if (matches[index]) return true
    for (let next = index + 1; next < rows.length; next++) {
      if (rows[next]!.depth <= row.depth) break
      if (matches[next]) return true
    }
    return false
  })
}

function isChildVisibleInAllView(
  habit: Pick<NormalizedHabit, 'frequencyUnit' | 'isCompleted' | 'isGeneral'>,
  showCompleted: boolean,
): boolean {
  if (habit.isGeneral) return false
  if (showCompleted) return true
  return !habit.isCompleted || habit.frequencyUnit !== null
}

/** Reads the sub-habits of one answer of the server. Before the answer it gives none. */
export function childrenReader(data: { habitsById: Map<string, NormalizedHabit>; childrenByParent: Map<string, string[]> } | undefined): (parentId: string) => NormalizedHabit[] {
  return (parentId) => data ? getChildrenFromIndex(parentId, data.habitsById, data.childrenByParent) : []
}

export function getChildrenFromIndex(
  parentId: string,
  habitsById: Map<string, NormalizedHabit>,
  childrenByParent: Map<string, string[]>,
): NormalizedHabit[] {
  const ids = childrenByParent.get(parentId)
  if (!ids) return []
  return ids
    .map((id) => habitsById.get(id))
    .filter((habit): habit is NormalizedHabit => habit !== undefined)
    .sort(sortNormalizedHabits)
}

export function createHabitVisibilityHelpers({
  habitsById,
  childrenByParent,
  selectedDate,
  searchQuery,
  searchMatchesComplete,
  showCompleted,
  recentlyCompletedIds,
}: HabitVisibilityOptions): HabitVisibilityHelpers {
  const selectedDateStr = selectedDate || formatAPIDate(new Date())

  const isDueOnSelectedDate = (habit: NormalizedHabit): boolean => {
    return hasHabitScheduleOnDate(habit, selectedDateStr)
  }

  const isRelevantToday = (habit: NormalizedHabit): boolean => {
    if (habit.isGeneral) return true
    if (isDueOnSelectedDate(habit)) return true
    const children = getChildrenFromIndex(habit.id, habitsById, childrenByParent)
    return children.some((child) => isRelevantToday(child))
  }

  const hasVisibleContent = (habit: NormalizedHabit): boolean => {
    if (recentlyCompletedIds.has(habit.id)) return true
    const loggedOnSelectedDate = isHabitLoggedOnDate(habit, selectedDateStr)
    if (isHabitSkippedOnDate(habit, selectedDateStr)) {
      const children = getChildrenFromIndex(habit.id, habitsById, childrenByParent)
      return children.some((child) => hasVisibleContent(child))
    }
    if (showCompleted && (loggedOnSelectedDate || (habit.isGeneral && habit.isCompleted))) {
      return true
    }
    const hasOpenOwnContent = habit.isGeneral || isDueOnSelectedDate(habit) || habit.isOverdue
    if (!habit.isCompleted && !loggedOnSelectedDate && hasOpenOwnContent) {
      return true
    }
    const children = getChildrenFromIndex(habit.id, habitsById, childrenByParent)
    return children.some((child) => hasVisibleContent(child))
  }

  const hasSearchMatch = (habit: NormalizedHabit): boolean => {
    if (!searchQuery.trim()) return true
    if (searchMatchesComplete || habit.searchMatches?.length) return Boolean(habit.searchMatches?.length)
    const children = getChildrenFromIndex(habit.id, habitsById, childrenByParent)
    return children.some((child) => hasSearchMatch(child))
  }

  const getVisibleChildren = (
    parentId: string,
    view: HabitVisibilityView,
  ): NormalizedHabit[] => {
    let children = getChildrenFromIndex(parentId, habitsById, childrenByParent)

    if (searchQuery.trim()) {
      children = children.filter((child) => hasSearchMatch(child))
    }

    if (view === 'all') {
      return children.filter((child) => isChildVisibleInAllView(child, showCompleted))
    }

    if (view === 'general') {
      return showCompleted
        ? children
        : children.filter(
            (child) => !child.isCompleted || recentlyCompletedIds.has(child.id),
          )
    }

    return children.filter((child) => hasVisibleContent(child))
  }

  return {
    isDueOnSelectedDate,
    isRelevantToday,
    hasVisibleContent,
    hasSearchMatch,
    getVisibleChildren,
  }
}
