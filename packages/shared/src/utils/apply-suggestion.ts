import { MAX_CHECKLIST_ITEMS, MAX_SUB_HABITS } from '../validation'
import type { HabitFormData } from '../validation/habit-form'
import type { HabitFormSuggestionPatch } from './habit-form-helpers'

type SuggestionValueField = 'emoji' | 'frequencyUnit' | 'frequencyQuantity' | 'dueTime'
type SuggestionField =
  | SuggestionValueField
  | 'itemType'
  | 'isGeneral'
  | 'days'
  | 'dueEndTime'
  | 'checklistItems'

export interface SuggestionForm {
  getValues(field: 'days'): HabitFormData['days']
  getValues(field: 'checklistItems'): HabitFormData['checklistItems'] | undefined
  getValues(field: SuggestionField): HabitFormData[SuggestionField]
  setValue(
    field: SuggestionField,
    value: HabitFormData[SuggestionField],
    options: { shouldDirty: boolean },
  ): void
}

export interface SuggestionScheduleTarget {
  form: SuggestionForm
  isFlexible: boolean
  isRecurring: boolean
  isOneTime: boolean
  setFlexible: () => void
  setRecurring: () => void
  setOneTime: () => void
}

function matchesSuggestionMode(
  patch: HabitFormSuggestionPatch,
  target: SuggestionScheduleTarget,
): boolean {
  if (patch.mode === 'flexible') return target.isFlexible
  if (patch.mode === 'recurring') return target.isRecurring
  return target.isOneTime
}

function hasSameDays(current: string[] | undefined, proposed: string[]): boolean {
  return current?.length === proposed.length && proposed.every((day) => current.includes(day))
}

function applySuggestionMode(
  patch: HabitFormSuggestionPatch,
  target: SuggestionScheduleTarget,
): boolean {
  if (matchesSuggestionMode(patch, target)) return false
  if (patch.mode === 'oneTime') target.setOneTime()
  else if (patch.mode === 'flexible') target.setFlexible()
  else target.setRecurring()
  return true
}

function applySuggestionField(
  target: SuggestionScheduleTarget,
  field: SuggestionValueField,
  value: string | number | null,
): boolean {
  if (!value || target.form.getValues(field) === value) return false
  target.form.setValue(field, value, { shouldDirty: true })
  return true
}

export function applySuggestionSchedule(
  patch: HabitFormSuggestionPatch,
  target: SuggestionScheduleTarget,
): boolean {
  let changed = applySuggestionField(target, 'emoji', patch.emoji)
  const itemType = target.form.getValues('itemType')
  const preservesType = itemType !== 'task' && !(itemType === 'habit' && patch.mode === 'oneTime') && !target.form.getValues('isGeneral')
  if (preservesType) changed = applySuggestionMode(patch, target) || changed

  if (preservesType && (patch.mode === 'flexible' || patch.mode === 'recurring')) {
    changed = applySuggestionField(target, 'frequencyUnit', patch.frequencyUnit) || changed
    changed = applySuggestionField(target, 'frequencyQuantity', patch.frequencyQuantity) || changed
  }

  if (preservesType && patch.mode === 'recurring' && !hasSameDays(target.form.getValues('days'), patch.days)) {
    target.form.setValue('days', patch.days, { shouldDirty: true })
    changed = true
  }

  const replacedDueTime = applySuggestionField(target, 'dueTime', patch.dueTime)
  if (replacedDueTime) target.form.setValue('dueEndTime', '', { shouldDirty: true })
  changed = replacedDueTime || changed

  return changed
}

export function applySuggestionChecklist(
  patch: HabitFormSuggestionPatch,
  form: SuggestionForm,
): number {
  if (patch.checklistItems.length === 0) return 0
  const existingChecklist = form.getValues('checklistItems') ?? []
  const suggestedChecklist = patch.checklistItems.slice(0, MAX_CHECKLIST_ITEMS - existingChecklist.length)
  if (suggestedChecklist.length === 0) return 0
  form.setValue('checklistItems', [...existingChecklist, ...suggestedChecklist], {
    shouldDirty: true,
  })
  return suggestedChecklist.length
}

export function selectSuggestedSubHabitTitles(
  existingValues: string[],
  suggestedTitles: string[],
): string[] {
  const occupiedSlots = existingValues.filter((value) => value.trim().length > 0).length
  return suggestedTitles.slice(0, Math.max(0, MAX_SUB_HABITS - occupiedSlots))
}
