import type {
  HabitScheduleItem,
  ChecklistItem,
} from '@orbit/shared/types/habit'
import { optimisticPatchHabit } from '@orbit/shared/utils'

export { optimisticPatchHabit }

/** Optimistically update checklist items for a habit in a list */
export function optimisticUpdateChecklist(
  items: HabitScheduleItem[],
  habitId: string,
  newItems: ChecklistItem[],
): HabitScheduleItem[] {
  return optimisticPatchHabit(items, habitId, { checklistItems: newItems })
}
