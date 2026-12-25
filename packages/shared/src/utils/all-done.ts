import type { HabitScheduleItem, NormalizedHabit } from '../types/habit'
import { buildChildrenIndex, normalizeHabits } from './habit-normalization'
import { hasHabitScheduleOnDate } from './habits'
import { optimisticSkipMarker } from './habit-optimistic'

function isPendingSkipOnDate(habit: NormalizedHabit, date: string): boolean {
  return (habit as NormalizedHabit & { [optimisticSkipMarker]?: string })[optimisticSkipMarker] === date
}

export function isHabitLoggedOnDate(habit: NormalizedHabit, date: string): boolean {
  void date
  return habit.isLoggedInRange
}

export function isHabitSkippedOnDate(habit: NormalizedHabit, date: string): boolean {
  if (isPendingSkipOnDate(habit, date)) return true
  if (habit.isLoggedInRange) return false
  if (habit.isSkippedOnDate != null) return habit.isSkippedOnDate
  if (habit.isFlexible) return habit.flexibleTarget === 0 && habit.flexibleCompleted === 0
  return habit.instances.some((instance) => instance.date === date && instance.status === 'Completed')
}

function countDay(
  habitsById: Map<string, NormalizedHabit>,
  childrenByParent: Map<string, string[]>,
  date: string,
  confirmedSkippedIds: ReadonlySet<string> = new Set(),
): { count: number; openCount: number } {
  let count = 0
  let openCount = 0
  const visit = (habit: NormalizedHabit): void => {
    const confirmedSkip = confirmedSkippedIds.has(habit.id)
    const pendingSkip = isPendingSkipOnDate(habit, date)
    if (!habit.isGeneral && !habit.isBadHabit &&
      (hasHabitScheduleOnDate(habit, date) || habit.isOverdue || pendingSkip || confirmedSkip)) {
      const logged = isHabitLoggedOnDate(habit, date)
      const skipped = isHabitSkippedOnDate(habit, date)
      const completed = habit.isCompleted || logged
      const done = confirmedSkip || (!skipped && !pendingSkip && completed)
      if (!done && (!skipped || pendingSkip)) openCount++
      if (done) count++
    }
    for (const childId of childrenByParent.get(habit.id) ?? []) {
      const child = habitsById.get(childId)
      if (child) visit(child)
    }
  }
  for (const habit of habitsById.values()) {
    if (habit.parentId === null) visit(habit)
  }
  return { count, openCount }
}

export function getAllDoneOnDate(...day: Parameters<typeof countDay>): { allDone: boolean; count: number } {
  const { count, openCount } = countDay(...day)
  return { allDone: openCount === 0 && count > 0, count }
}

/** Whether a day still has an open habit. It reads one habit with its sub-habits at a time and stops at the first open one, so a log in a large account does not read the whole day. */
export function hasOpenHabitOnDate(items: readonly HabitScheduleItem[], date: string): boolean {
  return items.some((item) => {
    const habitsById = normalizeHabits([item])
    return countDay(habitsById, buildChildrenIndex(habitsById), date).openCount > 0
  })
}
