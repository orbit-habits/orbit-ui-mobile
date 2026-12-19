import { MAX_CHECKLIST_ITEMS, MAX_SUB_HABITS } from '../validation'
import type { HabitFormData } from '../validation/habit-form'
import type { HabitFormSuggestionPatch, HabitPhraseFormOwnership } from './habit-form-helpers'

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
  getValues(field: 'dueTime'): HabitFormData['dueTime']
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

function applySuggestionCadence(patch: HabitFormSuggestionPatch, target: SuggestionScheduleTarget): boolean {
  const itemType = target.form.getValues('itemType')
  const preservesType = itemType !== 'task' && !(itemType === 'habit' && patch.mode === 'oneTime') && !target.form.getValues('isGeneral')
  if (!preservesType) return false
  let changed = applySuggestionMode(patch, target)

  if (patch.mode === 'flexible' || patch.mode === 'recurring') {
    changed = applySuggestionField(target, 'frequencyUnit', patch.frequencyUnit) || changed
    changed = applySuggestionField(target, 'frequencyQuantity', patch.frequencyQuantity) || changed
  }

  if (patch.mode === 'recurring' && !hasSameDays(target.form.getValues('days'), patch.days)) {
    target.form.setValue('days', patch.days, { shouldDirty: true })
    changed = true
  }
  return changed
}

function applySuggestionDueTime(patch: HabitFormSuggestionPatch, target: SuggestionScheduleTarget): boolean {
  const replaced = applySuggestionField(target, 'dueTime', patch.dueTime)
  if (replaced) target.form.setValue('dueEndTime', '', { shouldDirty: true })
  return replaced
}

/** Writes the proposal into the form. A field the person chose keeps the value the form holds. */
export function applySuggestionSchedule(
  patch: HabitFormSuggestionPatch,
  target: SuggestionScheduleTarget,
  ownership?: HabitPhraseFormOwnership,
): boolean {
  const chose = ownership?.chose
  let changed = !chose?.emoji && applySuggestionField(target, 'emoji', patch.emoji)
  if (!chose?.cadence) changed = applySuggestionCadence(patch, target) || changed
  if (!chose?.dueTime) changed = applySuggestionDueTime(patch, target) || changed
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
