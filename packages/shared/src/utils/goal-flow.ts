import { MAX_GOAL_TITLE_LENGTH } from '../validation/constants'
import type { GoalEditDraft, GoalEditSource } from '../hooks/goal-edit-core'
import type { GoalType } from '../types/goal'
import { getGoalDraftFieldErrorKeys, isStreakGoal } from './goal-form'

/** The questions of the goal flow, in order. The summary is the last step and the place edit opens on. */
export type GoalFlowStep = 'what' | 'amount' | 'deadline' | 'track' | 'habits' | 'summary'

export interface GoalFlowNavigation {
  step: GoalFlowStep
  /** The steps the person came from when the summary opened a step. Back and an answer pop it. */
  trail: readonly GoalFlowStep[]
  direction: 1 | -1
}

export interface GoalFlowOptions {
  mode: 'create' | 'edit'
  /** A goal that starts from a habit already holds its linked habit, so "Which habits" is skipped. */
  fromHabit: boolean
}

/** The steps that remain for this draft. Edit opens on the summary and shows no other step until the person opens one. */
export function goalFlowSteps({ mode, fromHabit }: GoalFlowOptions): GoalFlowStep[] {
  if (mode === 'edit') return ['summary']
  return fromHabit ? ['what', 'amount', 'deadline', 'track', 'summary'] : ['what', 'amount', 'deadline', 'track', 'habits', 'summary']
}

export function startGoalFlow(mode: GoalFlowOptions['mode']): GoalFlowNavigation {
  return { step: mode === 'edit' ? 'summary' : 'what', trail: [], direction: 1 }
}

/** An answer returns to the summary when the summary opened the step. Otherwise the flow moves to the next step. */
export function advanceGoalFlow(navigation: GoalFlowNavigation, steps: readonly GoalFlowStep[]): GoalFlowNavigation {
  const returnTo = navigation.trail.at(-1)
  if (returnTo !== undefined) return { step: returnTo, trail: navigation.trail.slice(0, -1), direction: 1 }
  const next = steps[steps.indexOf(navigation.step) + 1]
  return next === undefined ? navigation : { step: next, trail: [], direction: 1 }
}

/** Back keeps every answer. Null on the first step: the flow then asks to leave. */
export function retreatGoalFlow(navigation: GoalFlowNavigation, steps: readonly GoalFlowStep[]): GoalFlowNavigation | null {
  const returnTo = navigation.trail.at(-1)
  if (returnTo !== undefined) return { step: returnTo, trail: navigation.trail.slice(0, -1), direction: -1 }
  const previous = steps[steps.indexOf(navigation.step) - 1]
  return previous === undefined ? null : { step: previous, trail: [], direction: -1 }
}

/** A press on a value of the summary opens its step, and the answer returns to the summary. A press on the open step changes nothing, and a step that is open below returns once. */
export function openGoalFlowStep(navigation: GoalFlowNavigation, step: GoalFlowStep): GoalFlowNavigation {
  if (navigation.step === step) return navigation
  const open = navigation.trail.indexOf(step)
  return { step, trail: open < 0 ? [...navigation.trail, navigation.step] : navigation.trail.slice(0, open), direction: 1 }
}

/** Progress counts only the steps that remain. A step the summary opened shows the position of the summary. */
export function goalFlowPosition(navigation: GoalFlowNavigation, steps: readonly GoalFlowStep[]): { position: number; total: number } {
  const index = navigation.trail.length > 0 ? steps.indexOf('summary') : steps.indexOf(navigation.step)
  return { position: Math.max(0, index) + 1, total: steps.length }
}

export interface GoalFlowStepDraft {
  description: string
  targetValue: string
  unit: string
}

export interface GoalFlowStepError {
  field: 'description' | 'targetValue' | 'unit'
  key: string
}

/**
 * The hint a step shows on an empty or invalid continue. The same keys the current form shows for the same values:
 * the create sheet requires a title, and the edit modal builds one from the target and the unit when it is empty.
 * `complete` is the check before the goal saves: only then an empty unit is a fault.
 */
export function getGoalFlowStepError(step: GoalFlowStep, draft: GoalFlowStepDraft, mode: GoalFlowOptions['mode'] = 'create', complete = false): GoalFlowStepError | null {
  if (step === 'what') {
    const description = draft.description.trim()
    if (description.length === 0) return mode === 'create' ? { field: 'description', key: 'goals.form.titleRequired' } : null
    return description.length > MAX_GOAL_TITLE_LENGTH ? { field: 'description', key: 'goals.form.titleTooLong' } : null
  }
  if (step !== 'amount') return null
  const keys = getGoalDraftFieldErrorKeys(draft.description, draft.targetValue, draft.unit)
  if (keys.targetValue) return { field: 'targetValue', key: keys.targetValue }
  return keys.unit && (complete || draft.unit.trim().length > 0) ? { field: 'unit', key: keys.unit } : null
}

/** The step a field belongs to: a hint on the summary opens that step. */
export function goalFlowStepOfField(field: GoalFlowStepError['field']): GoalFlowStep {
  return field === 'description' ? 'what' : 'amount'
}

/** The draft a goal flow answers. Create and edit each hold their own owner and pass this view of it. */
export interface GoalDraftPort {
  goalType: GoalType
  description: string
  targetValue: string
  unit: string
  deadline: string
  setDescription: (value: string) => void
  setTargetValue: (value: string) => void
  setUnit: (value: string) => void
  setDeadline: (value: string) => void
  /** Absent on edit: the type of a stored goal is shown, not changed. */
  chooseType?: (type: GoalType) => void
}

/** The draft port of a goal edit. The type of the stored goal is shown and never changed. */
export function createGoalEditPort(goal: GoalEditSource, draft: GoalEditDraft, update: (change: Partial<GoalEditDraft>) => void): GoalDraftPort {
  return {
    goalType: isStreakGoal(goal.type) ? 'Streak' : 'Standard', ...draft,
    setDescription: (description) => update({ description }),
    setTargetValue: (targetValue) => update({ targetValue }),
    setUnit: (unit) => update({ unit }),
    setDeadline: (deadline) => update({ deadline }),
  }
}

/** The hint of an empty or invalid continue. `request` moves focus to the field each time it changes. */
export interface GoalStepHint {
  field: GoalFlowStepError['field']
  message: string
  request: number
}

/** The error and focus request of one field: only the field the hint names shows it. */
export function goalStepHintFor(hint: GoalStepHint | null, field: GoalStepHint['field']): { error?: string; focusRequest?: number } {
  return hint?.field === field ? { error: hint.message, focusRequest: hint.request } : {}
}

export const GOAL_RESULT_DATE_FORMAT: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }

/** The sentence key of the result dialog of a saved goal: with its deadline, or the sentence that it has none. */
export function goalResultSentenceKey(change: 'created' | 'updated', deadline: string): string {
  const sentences = {
    created: { dated: 'result.goal.created', undated: 'result.goal.createdNoDeadline' },
    updated: { dated: 'result.goal.updated', undated: 'result.goal.updatedNoDeadline' },
  } as const
  return sentences[change][deadline ? 'dated' : 'undated']
}
