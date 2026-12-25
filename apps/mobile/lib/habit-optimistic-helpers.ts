import type {
  ChecklistItem,
  HabitScheduleChild,
  HabitScheduleItem,
} from '@orbit/shared/types/habit'
import { mapKeepingSame, optimisticPatchHabit, withChildren } from '@orbit/shared/utils'

export { optimisticPatchHabit }

export { optimisticRemoveHabits } from '@orbit/shared/utils'

export { optimisticSetDatedCompletion } from '@orbit/shared/utils'

/** Optimistically update checklist items for a habit in a list */
export function optimisticUpdateChecklist(
  items: HabitScheduleItem[],
  habitId: string,
  newItems: ChecklistItem[],
): HabitScheduleItem[] {
  return optimisticPatchHabit(items, habitId, { checklistItems: newItems })
}

/** Insert a new top-level habit into the cached list */
export function optimisticInsertHabit(
  items: HabitScheduleItem[],
  habit: HabitScheduleItem,
): HabitScheduleItem[] {
  return [...items, habit]
}

function insertChildHabit(
  children: HabitScheduleChild[],
  parentId: string,
  newChild: HabitScheduleChild,
): HabitScheduleChild[] {
  return children.map((child) => {
    if (child.id === parentId) {
      return withChildren(child, [...child.children, newChild])
    }

    return withChildren(child, insertChildHabit(child.children, parentId, newChild))
  })
}

/** Insert a new child habit into a cached parent's children array */
export function optimisticInsertSubHabit(
  items: HabitScheduleItem[],
  parentId: string,
  habit: HabitScheduleChild,
): HabitScheduleItem[] {
  return items.map((item) => {
    if (item.id === parentId) {
      return withChildren(item, [...item.children, habit])
    }

    return withChildren(item, insertChildHabit(item.children, parentId, habit))
  })
}

function reorderHabits<T extends HabitScheduleItem | HabitScheduleChild>(habits: T[], positions: ReadonlyMap<string, number>): T[] {
  return mapKeepingSame(habits, (habit) => {
    const position = positions.get(habit.id) ?? habit.position
    const moved = position === habit.position ? habit : { ...habit, position }
    return withChildren(moved, reorderHabits(moved.children, positions))
  })
}

/** Optimistically apply position updates from a reorder request */
export function optimisticReorderHabits(
  items: HabitScheduleItem[],
  positions: { habitId: string; position: number }[],
): HabitScheduleItem[] {
  return reorderHabits(items, new Map(positions.map((item) => [item.habitId, item.position])))
}
