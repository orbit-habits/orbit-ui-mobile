import {
  MAX_GOAL_TITLE_LENGTH,
  MAX_GOAL_UNIT_LENGTH,
} from './constants'

export function validateGoalForm(
  title: string,
  targetValue: number | null | undefined,
  unit: string,
): string | null {
  if (!targetValue || targetValue <= 0) {
    return 'goals.form.targetValueRequired'
  }
  if (!unit.trim()) {
    return 'goals.form.unitRequired'
  }
  if (unit.trim().length > MAX_GOAL_UNIT_LENGTH) {
    return 'goals.form.unitTooLong'
  }
  if (!title.trim()) {
    return 'goals.form.titleRequired'
  }
  if (title.trim().length > MAX_GOAL_TITLE_LENGTH) {
    return 'goals.form.titleTooLong'
  }
  return null
}

export function validateGoalProgressValue(value: number | null | undefined): string | null {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return 'goals.form.progressValueInvalid'
  }
  if (value < 0) {
    return 'goals.form.progressValueInvalid'
  }
  return null
}
