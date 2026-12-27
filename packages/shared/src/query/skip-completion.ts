import type { QueryClient } from '@tanstack/query-core'
import type { BulkSkipItemRequest } from '../types/habit'
import type { UIStoreState } from '../stores/ui-store'
import { buildChildrenIndex, normalizeHabits } from '../utils/habit-normalization'
import { getAccountDay } from '../utils/dates'
import { clearCachedOptimisticSkips, countHabitListWrites, getTodayHabitList, restoreCachedHabitSkips, waitForHabitListWrites } from './habit-cache'
import { findHabitsInList, type HabitTreeNode } from '../utils/habit-optimistic'
import type { HabitListSnapshots } from './keys'

export function checkCompletionAfterSkip(
  queryClient: QueryClient,
  confirmed: readonly BulkSkipItemRequest[],
  timeZone: string | null | undefined,
  check: UIStoreState['checkAllDoneCelebration'],
  snapshots: HabitListSnapshots,
): void {
  if (countHabitListWrites(queryClient) > 1) {
    void waitForHabitListWrites(queryClient).then(() => checkCompletionAfterSkip(queryClient, confirmed, timeZone, check, snapshots))
    return
  }
  const today = getAccountDay(new Date(), timeZone)
  const skippedIds = new Set(confirmed.filter((item) => !item.date || item.date === today).map((item) => item.habitId))
  if (skippedIds.size === 0) return
  const items = getTodayHabitList(queryClient, today)
  if (!items) return
  const habits = normalizeHabits(items)
  const previous = normalizeHabits(snapshots.flatMap(([, habits]) => habits ?? []))
  for (const id of skippedIds) {
    const skipped = previous.get(id)
    if (skipped && !habits.has(id)) habits.set(id, skipped)
  }
  for (const [id, habit] of habits) {
    if (habit.parentId && !habits.has(habit.parentId)) habits.set(id, { ...habit, parentId: null })
  }
  check(habits, buildChildrenIndex(habits), today, timeZone, skippedIds)
}

export function settleBulkSkippedHabits(
  queryClient: QueryClient,
  items: readonly BulkSkipItemRequest[],
  snapshots: HabitListSnapshots,
  rejectedIds: ReadonlySet<string>,
  occurrenceDate: string,
): BulkSkipItemRequest[] {
  const skips = items.map((item) => ({ ...item, date: item.date ?? occurrenceDate }))
  const rejected = skips.filter(({ habitId }) => rejectedIds.has(habitId))
  const confirmed = skips.filter(({ habitId }) => !rejectedIds.has(habitId))
  const previous = new Map<string, HabitTreeNode>()
  for (const [, habits] of snapshots) {
    const unknown = rejected.flatMap(({ habitId }) => previous.has(habitId) ? [] : [habitId])
    if (habits && unknown.length > 0) for (const [habitId, habit] of findHabitsInList(habits, unknown)) previous.set(habitId, habit)
  }
  restoreCachedHabitSkips(queryClient, snapshots, rejected.map((skip) => ({
    habitId: skip.habitId,
    date: skip.date,
    postponed: previous.get(skip.habitId)?.frequencyUnit === null,
    ...(skip.toDate ? { toDate: skip.toDate } : {}),
  })))
  clearCachedOptimisticSkips(queryClient, confirmed)
  return confirmed
}
