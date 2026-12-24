import type { GoalType } from '../types/goal'
import { formatLocaleDate } from './locale-format'
import { parseGoalAmount } from './goal-amount'
import type { GoalFlowStep } from './goal-flow'
import { formatGoalHistoryNumber } from './goal-metrics'

type Translate = (key: string, values?: Record<string, string | number>) => string

/** The steps that the sentence of a goal shows, in order. The sentence grows with the step. */
export const GOAL_SENTENCE_ORDER: readonly GoalFlowStep[] = ['what', 'amount', 'deadline', 'track', 'habits']

/** The line of help of each step, shown on the desk. */
export const GOAL_SENTENCE_NOTES: Partial<Record<GoalFlowStep, string>> = { what: 'goals.flow.what.line', amount: 'goals.flow.amount.line', deadline: 'goals.flow.deadline.line', track: 'goals.flow.track.line', habits: 'goals.form.habitsExplainer' }

/** The part of the sentence that each step changes, for the name of its word. */
export const GOAL_SENTENCE_PARTS: Record<GoalFlowStep, string> = { what: 'goals.flow.summary.what', track: 'goals.flow.summary.track', amount: 'goals.flow.summary.amount', deadline: 'goals.flow.summary.deadline', habits: 'goals.linkedHabits', summary: 'goals.flow.summary.what' }

const QUESTIONS: Partial<Record<GoalFlowStep, string>> = { track: 'goals.form.typeQuestion', amount: 'goals.form.targetValueQuestion', deadline: 'goals.form.deadlineQuestion', habits: 'goals.flow.habits.question' }

export type GoalSentencePiece =
  | { kind: 'text'; text: string }
  | { kind: 'word'; id: GoalFlowStep; text: string; end?: string; disabled: boolean }
  | { kind: 'question'; text: string }

export interface GoalSentenceInput {
  mode: 'create' | 'edit'
  step: GoalFlowStep
  /** The person came back from the summary to change one word. */
  returning: boolean
  goalType: GoalType
  description: string
  targetValue: string
  unit: string
  deadline: string
  /** The names of the linked habits. Absent when the sentence has no habits word. */
  habitNames?: readonly string[]
  habitsEditable?: boolean
  locale: string
  translate: Translate
}

/** How many words of the sentence the step has reached. The summary and the edit show them all. */
export function goalSentenceReach({ step, mode, returning }: Pick<GoalSentenceInput, 'step' | 'mode' | 'returning'>): number {
  return step === 'summary' || returning || mode === 'edit' ? GOAL_SENTENCE_ORDER.length : GOAL_SENTENCE_ORDER.indexOf(step) + 1
}

function deadlinePieces(input: GoalSentenceInput, word: WordMaker, text: (value: string) => GoalSentencePiece): GoalSentencePiece[] {
  const { translate: t } = input
  if (input.deadline) return [text(t('goalSentence.by')), word('deadline', formatLocaleDate(input.deadline, input.locale, { month: 'long', day: 'numeric' }))]
  return [text(t('goalSentence.has')), word('deadline', t('goalSentence.none'))]
}

function amountWords(text: string, locale: string): string {
  const amount = parseGoalAmount(text)
  return amount === null ? text.trim() || '0' : formatGoalHistoryNumber(amount, locale)
}

type WordMaker = (id: GoalFlowStep, text: string, disabled?: boolean) => GoalSentencePiece

/** The goal as one complete sentence, with the word in change as a piece of its own. Web and phone draw the same pieces. */
export function buildGoalSentence(input: GoalSentenceInput): GoalSentencePiece[] {
  const { step, goalType, translate: t } = input
  const reach = goalSentenceReach(input)
  const streak = goalType === 'Streak'
  const word: WordMaker = (id, text, disabled = false) => ({ kind: 'word', id, text, end: '.', disabled })
  const text = (value: string): GoalSentencePiece => ({ kind: 'text', text: value })
  const amount = streak ? t('goalSentence.streakTarget', { count: Number(input.targetValue) || 0 }) : `${amountWords(input.targetValue, input.locale)} ${input.unit}`.trim()
  const names = input.habitNames?.length ? input.habitNames.join(', ') : t('goalSentence.noHabits')
  const question = step === 'summary' ? undefined : QUESTIONS[step]
  return [
    text(t('goalSentence.my')), word('what', input.description),
    ...(reach > 1 ? [text(t('goalSentence.target')), word('amount', amount)] : []),
    ...(reach > 2 ? deadlinePieces(input, word, text) : []),
    ...(reach > 3 ? [text(t('goalSentence.measures')), word('track', t(streak ? 'goalSentence.streak' : 'goalSentence.progress'), input.mode === 'edit')] : []),
    ...(reach > 4 && input.habitNames ? [text(t('goalSentence.habits')), word('habits', names, input.habitsEditable === false)] : []),
    ...(question ? [{ kind: 'question', text: t(streak && step === 'amount' ? 'goals.form.streakTarget' : question) } as const] : []),
  ]
}
