import type {
  ChecklistItem,
  HabitScheduleChild,
  HabitScheduleItem,
} from '@orbit/shared/types/habit'
import { withChildren } from '@orbit/shared/utils'

export { optimisticPatchHabit, optimisticRemoveHabits } from '@orbit/shared/utils'

export { optimisticSetDatedCompletion } from '@orbit/shared/utils'

function updateChecklistInChild(
  child: HabitScheduleChild,
  habitId: string,
  newItems: ChecklistItem[],
): HabitScheduleChild {
  if (child.id === habitId) {
    return { ...child, checklistItems: newItems }
  }

  return withChildren(
    child,
    child.children.map((nestedChild) =>
      updateChecklistInChild(nestedChild, habitId, newItems),
    ),
  )
}

/** Optimistically update checklist items for a habit in a list */
export function optimisticUpdateChecklist(
  items: HabitScheduleItem[],
  habitId: string,
  newItems: ChecklistItem[],
): HabitScheduleItem[] {
  return items.map((item) => {
    if (item.id === habitId) return { ...item, checklistItems: newItems }
    return withChildren(
      item,
      item.children.map((child) => updateChecklistInChild(child, habitId, newItems)),
    )
  })
}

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

function reorderChildHabit(
  child: HabitScheduleChild,
  positionMap: Map<string, number>,
): HabitScheduleChild {
  return withChildren(
    {
      ...child,
      position: positionMap.get(child.id) ?? child.position,
    },
    child.children.map((nestedChild) => reorderChildHabit(nestedChild, positionMap)),
  )
}

/** Optimistically apply position updates from a reorder request */
export function optimisticReorderHabits(
  items: HabitScheduleItem[],
  positions: { habitId: string; position: number }[],
): HabitScheduleItem[] {
  const positionMap = new Map(positions.map((item) => [item.habitId, item.position]))

  return items.map((item) =>
    withChildren(
      {
        ...item,
        position: positionMap.get(item.id) ?? item.position,
      },
      item.children.map((child) => reorderChildHabit(child, positionMap)),
    ),
  )
}
