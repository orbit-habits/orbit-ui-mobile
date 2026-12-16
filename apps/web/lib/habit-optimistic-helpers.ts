import type {
  HabitScheduleItem,
  ChecklistItem,
} from '@orbit/shared/types/habit'

export { optimisticPatchHabit } from '@orbit/shared/utils'

/** Optimistically update checklist items for a habit in a list */
export function optimisticUpdateChecklist(
  items: HabitScheduleItem[],
  habitId: string,
  newItems: ChecklistItem[],
): HabitScheduleItem[] {
  return items.map((item) => {
    if (item.id === habitId) return { ...item, checklistItems: newItems }
    if (item.children.some((c) => c.id === habitId)) {
      return {
        ...item,
        children: item.children.map((c) =>
          c.id === habitId ? { ...c, checklistItems: newItems } : c,
        ),
      }
    }
    return item
  })
}

