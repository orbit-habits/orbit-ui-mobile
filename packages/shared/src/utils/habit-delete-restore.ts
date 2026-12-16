import type { HabitScheduleChild, HabitScheduleItem } from '../types/habit'
import { withChildren } from './habit-optimistic'

function restoreDeletedChildren(
  current: HabitScheduleChild[],
  snapshot: HabitScheduleChild[],
  failedIds: ReadonlySet<string>,
): HabitScheduleChild[] {
  const currentById = new Map(current.map((child) => [child.id, child]))
  const snapshotIds = new Set(snapshot.map((child) => child.id))
  const restored = snapshot.flatMap((snapshotChild) => {
    if (failedIds.has(snapshotChild.id)) return [snapshotChild]
    const currentChild = currentById.get(snapshotChild.id)
    if (!currentChild) return []
    return [withChildren(
      currentChild,
      restoreDeletedChildren(currentChild.children, snapshotChild.children, failedIds),
    )]
  })

  return [...restored, ...current.filter((child) => !snapshotIds.has(child.id))]
}

/** Restore only failed optimistic deletions from the pre-mutation tree. */
export function restoreDeletedHabits(
  current: HabitScheduleItem[],
  snapshot: HabitScheduleItem[],
  failedIds: ReadonlySet<string>,
): HabitScheduleItem[] {
  const currentById = new Map(current.map((habit) => [habit.id, habit]))
  const snapshotIds = new Set(snapshot.map((habit) => habit.id))
  const restored = snapshot.flatMap((snapshotHabit) => {
    if (failedIds.has(snapshotHabit.id)) return [snapshotHabit]
    const currentHabit = currentById.get(snapshotHabit.id)
    if (!currentHabit) return []
    return [withChildren(
      currentHabit,
      restoreDeletedChildren(currentHabit.children, snapshotHabit.children, failedIds),
    )]
  })

  return [...restored, ...current.filter((habit) => !snapshotIds.has(habit.id))]
}
