import type { UpdateGoalRequest } from '../types/goal'
import { goalAmountText } from '../utils/goal-amount'
import { buildGoalTitle, getFirstGoalDraftFieldError, getGoalDraftFieldErrorKeys, parseGoalTargetValue, type GoalDraftFieldError } from '../utils/goal-form'

/** The stored values the edit of a goal starts from. */
export interface GoalEditSource {
  title: string
  targetValue: number
  unit: string
  deadline: string | null
  type?: string
}

export interface GoalEditDraft {
  description: string
  targetValue: string
  unit: string
  deadline: string
}

export function createGoalEditDraft(goal: GoalEditSource, locale: string): GoalEditDraft {
  return { description: goal.title, targetValue: goalAmountText(goal.targetValue, locale), unit: goal.unit, deadline: goal.deadline ?? '' }
}

/** An edit is dirty only when a value differs from the stored goal, so an unchanged edit closes with no discard prompt. */
export function isGoalEditDirty(draft: GoalEditDraft, goal: GoalEditSource, locale: string): boolean {
  return draft.description !== goal.title || draft.targetValue !== goalAmountText(goal.targetValue, locale) ||
    draft.unit !== goal.unit || draft.deadline !== (goal.deadline ?? '')
}

/** The first invalid field of the draft, with the key the edit form shows for it. */
export function getGoalEditError(draft: GoalEditDraft, locale: string): GoalDraftFieldError | null {
  return getFirstGoalDraftFieldError(getGoalDraftFieldErrorKeys(draft.description, draft.targetValue, draft.unit, locale))
}

/** The update request of the edit form. Null when the target is not a number. */
export function buildGoalUpdateRequest(draft: GoalEditDraft, locale: string): UpdateGoalRequest | null {
  const targetValue = parseGoalTargetValue(draft.targetValue, locale)
  if (targetValue === null) return null
  return {
    title: buildGoalTitle(draft.description, draft.targetValue, draft.unit),
    targetValue,
    unit: draft.unit.trim(),
    deadline: draft.deadline || null,
  }
}
