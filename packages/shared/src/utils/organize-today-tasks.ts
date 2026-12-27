import type { ActiveView } from '../stores/ui-store'
import type { NormalizedHabit } from '../types/habit'
import { isHabitSkippedOnDate } from './all-done'

export const MIN_LOOSE_TASKS_TO_ORGANIZE = 5

export function isLooseOpenTodayTask(
  habit: NormalizedHabit,
  today: string,
  recentlyCompletedIds?: ReadonlySet<string>,
): boolean {
  if (habit.parentId !== null) return false
  if (habit.frequencyUnit !== null || habit.isGeneral || habit.isBadHabit) return false
  if (habit.isCompleted || habit.isLoggedInRange) return false
  if (recentlyCompletedIds?.has(habit.id)) return false
  if (isHabitSkippedOnDate(habit, today)) return false
  return Boolean((habit.dueDate && habit.dueDate <= today) || habit.isOverdue)
}

export function countLooseOpenTodayTasks(
  habits: Iterable<NormalizedHabit>,
  today: string,
  recentlyCompletedIds?: ReadonlySet<string>,
): number {
  let count = 0
  for (const habit of habits) {
    if (isLooseOpenTodayTask(habit, today, recentlyCompletedIds)) count += 1
  }
  return count
}

export interface OrganizeTodayTasksVisibilityInput {
  activeView: ActiveView
  dateStr: string
  today: string
  isSelectMode: boolean
  isFiltering: boolean
  inDrill: boolean
  hasFetched: boolean
  showLoadError: boolean
  habits?: Iterable<NormalizedHabit>
  habitsById?: ReadonlyMap<string, NormalizedHabit>
  recentlyCompletedIds?: ReadonlySet<string>
}

export function shouldShowOrganizeTodayTasks({
  activeView,
  dateStr,
  today,
  isSelectMode,
  isFiltering,
  inDrill,
  hasFetched,
  showLoadError,
  habits,
  habitsById,
  recentlyCompletedIds,
}: OrganizeTodayTasksVisibilityInput): boolean {
  if (activeView !== 'today') return false
  if (!today || dateStr !== today) return false
  if (isSelectMode || isFiltering || inDrill || !hasFetched || showLoadError) return false
  const items = habits ?? habitsById?.values()
  if (!items) return false
  return countLooseOpenTodayTasks(items, today, recentlyCompletedIds) >= MIN_LOOSE_TASKS_TO_ORGANIZE
}
