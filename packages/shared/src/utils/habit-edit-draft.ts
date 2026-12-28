import type { HabitFormData } from '../validation/habit-form'

/** What the edit of a habit keeps in its draft: the form, the open texts of its steps, and the relations. */
export type HabitEditDraftValues = HabitFormData & {
  tagIds: string[]
  goalIds: string[]
  reminderTimes: number[]
  pendingChecklistItem: string
  newTagName: string
}

const sortedIds = (ids: readonly string[]) => [...ids].sort((left, right) => left.localeCompare(right))

/** The values that the edit shows now. The ids are sorted, as the stored ids are. */
export function buildHabitEditDraftValues(form: HabitFormData, open: {
  tagIds: readonly string[]
  goalIds: readonly string[]
  reminderTimes: number[]
  pendingChecklistItem: string
  newTagName: string
}): HabitEditDraftValues {
  return { ...form, ...open, tagIds: sortedIds(open.tagIds), goalIds: sortedIds(open.goalIds) }
}

/** The stored values of the habit: the form right after it filled from the detail, and the relations that the detail holds. */
export function buildStoredHabitEditValues(form: HabitFormData | null, stored: {
  slipAlertEnabled: boolean | undefined
  tagIdsJson: string
  goalIdsJson: string
  reminderTimesJson: string
}): HabitEditDraftValues | null {
  if (!form) return null
  return {
    ...form,
    slipAlertEnabled: stored.slipAlertEnabled ?? form.slipAlertEnabled,
    tagIds: JSON.parse(stored.tagIdsJson) as string[],
    goalIds: JSON.parse(stored.goalIdsJson) as string[],
    reminderTimes: JSON.parse(stored.reminderTimesJson) as number[],
    pendingChecklistItem: '',
    newTagName: '',
  }
}

export interface HabitEditDraftTarget {
  setFormValue: (name: keyof HabitFormData, value: unknown) => void
  touched: { tagIds: boolean; goalIds: boolean; slipAlertEnabled: boolean }
  replaceTags: (ids: string[]) => void
  setGoalIds: (ids: string[]) => void
  setReminderTimes: (times: number[]) => void
  setPendingChecklistItem: (text: string) => void
  setNewTagName: (name: string) => void
}

/** Puts the fields of a draft on the edit. A relation counts as changed only when the draft holds it, so the save sends no other relation. */
export function restoreHabitEditDraft(fields: Partial<HabitEditDraftValues>, target: HabitEditDraftTarget): void {
  const { tagIds, goalIds, reminderTimes, pendingChecklistItem, newTagName, ...form } = fields
  for (const [name, value] of Object.entries(form)) {
    if (name === 'slipAlertEnabled') target.touched.slipAlertEnabled = true
    target.setFormValue(name as keyof HabitFormData, value)
  }
  if (tagIds) {
    target.touched.tagIds = true
    target.replaceTags(tagIds)
  }
  if (goalIds) {
    target.touched.goalIds = true
    target.setGoalIds(goalIds)
  }
  if (reminderTimes) target.setReminderTimes(reminderTimes)
  if (pendingChecklistItem !== undefined) target.setPendingChecklistItem(pendingChecklistItem)
  if (newTagName !== undefined) target.setNewTagName(newTagName)
}
