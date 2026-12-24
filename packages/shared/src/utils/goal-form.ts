import { formatAPIDate } from './dates'
import {
  MAX_GOAL_TITLE_LENGTH,
  MAX_GOAL_UNIT_LENGTH,
} from '../validation/constants'
import {
  validateGoalProgressValue,
} from '../validation/goal-form'

export interface GoalDraftFieldErrorKeys {
  description?: string
  targetValue?: string
  unit?: string
}

export interface GoalDraftFieldError {
  field: keyof GoalDraftFieldErrorKeys
  key: string
}

export function parseGoalTargetValue(value: string): number | null {
  const trimmedValue = value.trim()
  if (!trimmedValue) return null

  const parsedValue = Number(trimmedValue)
  return Number.isFinite(parsedValue) ? parsedValue : null
}

export function buildGoalTitle(
  description: string,
  targetValue: string | number,
  unit: string,
): string {
  const trimmedDescription = description.trim()
  if (trimmedDescription) return trimmedDescription

  const normalizedTargetValue =
    typeof targetValue === 'number' ? String(targetValue) : targetValue.trim()

  return `${normalizedTargetValue} ${unit.trim()}`.trim()
}

export function getGoalDraftFieldErrorKeys(
  description: string,
  targetValue: string | number | null | undefined,
  unit: string,
): GoalDraftFieldErrorKeys {
  const errors: GoalDraftFieldErrorKeys = {}
  const parsedTargetValue = typeof targetValue === 'number'
    ? targetValue
    : parseGoalTargetValue(targetValue ?? '')
  const trimmedDescription = description.trim()
  const trimmedUnit = unit.trim()
  const title = buildGoalTitle(description, targetValue ?? '', unit)

  if (trimmedDescription.length > MAX_GOAL_TITLE_LENGTH) errors.description = 'goals.form.titleTooLong'

  if (!parsedTargetValue || parsedTargetValue <= 0) errors.targetValue = 'goals.form.targetValueRequired'
  else if (!trimmedDescription && title.length > MAX_GOAL_TITLE_LENGTH) errors.targetValue = 'goals.form.titleTooLong'

  if (!trimmedUnit) errors.unit = 'goals.form.unitRequired'
  else if (trimmedUnit.length > MAX_GOAL_UNIT_LENGTH) errors.unit = 'goals.form.unitTooLong'

  return errors
}

export function getFirstGoalDraftFieldError(
  errors: GoalDraftFieldErrorKeys,
): GoalDraftFieldError | null {
  const firstError = Object.entries(errors)[0] as [keyof GoalDraftFieldErrorKeys, string] | undefined
  return firstError ? { field: firstError[0], key: firstError[1] } : null
}

export function validateGoalProgressInput(
  value: string | number | null | undefined,
): string | null {
  if (typeof value === 'number') {
    return validateGoalProgressValue(value)
  }

  if (typeof value === 'string') {
    const trimmedValue = value.trim()
    if (!trimmedValue) return validateGoalProgressValue(null)

    const parsedValue = Number(trimmedValue)
    return validateGoalProgressValue(
      Number.isFinite(parsedValue) ? parsedValue : Number.NaN,
    )
  }

  return validateGoalProgressValue(value)
}

export function isGoalDeadlinePast(
  deadline: string,
  today = formatAPIDate(new Date()),
): boolean {
  return deadline < today
}

export function isStreakGoal(type?: string): boolean {
  return type === 'Streak'
}

export function hasGoalFollowUpAnswer(draft: { description: string; targetValue: string; unit: string; deadline: string }): boolean {
  return [draft.description.trim(), draft.targetValue, draft.unit, draft.deadline].some(Boolean)
}
