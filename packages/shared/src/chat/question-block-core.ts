import type { Question, QuestionAnswer, QuestionBlock } from '../types/question-block'
import { isOnQuestionStep, questionAnswerSchema } from '../types/question-block'
import type { BlockAnswer } from '../types/chat'
import { blockAnswerErrorKey, formatBlockAnswer, isSameBlockAnswer, type AnswerBlockProps } from './block-answer'
import { AnswerCardStore } from './state-store'
import { getNumberFormat } from '../utils/intl-format-cache'

export type QuestionBlockProps = Omit<AnswerBlockProps, 'definition'> & { block: QuestionBlock }
export type QuestionWords = { yes: string; no: string; answered: (options: string) => string; closed: string; alreadyAnswered: string; invalid: string; error: string; offline: string; limit: string; acting: string }
export interface QuestionControlProps {
  readonly question: Question
  readonly answer?: QuestionAnswer
  readonly disabled: boolean
  readonly controller: QuestionBlockController
  readonly words: { yes: string; no: string; recommended: string; freeText: string; required: string }
}

export function isQuestionAnswered(question: Question, answer: QuestionAnswer | undefined): boolean {
  if (!answer || answer.questionId !== question.id || !questionAnswerSchema.safeParse(answer).success) return false
  const selected = answer.selectedIds ?? []
  const custom = Boolean(answer.freeText?.trim())
  if (custom && !question.allowFreeText) return false
  if (question.type === 'singleChoice' || question.type === 'multipleChoice') {
    return answer.number === undefined && answer.boolean === undefined && selected.every(id => question.options.some(option => option.id === id)) &&
      (question.type === 'singleChoice' ? selected.length + Number(custom) === 1 : selected.length > 0 || custom)
  }
  if (selected.length || (custom && question.type !== 'yesNo')) return false
  if (question.type === 'yesNo') return answer.number === undefined && ((answer.boolean !== undefined) !== custom)
  if (answer.boolean !== undefined || answer.number === undefined) return false
  if (question.type === 'scale') return Number.isInteger(answer.number) && answer.number >= 1 && answer.number <= 5
  return answer.number >= question.min && answer.number <= question.max && isOnQuestionStep(answer.number, question.min, question.step)
}

/** The most options that render as quick options. A longer list keeps the list presentation. */
export const QUICK_OPTION_LIMIT = 4

/** The most words in the label of a quick option. A longer label does not hold one line in the card at 320. */
export const QUICK_OPTION_WORD_LIMIT = 4

/**
 * The one rule of the quick option grid: 2 to 4 options, no detail line on any option, and each label of 4 words or fewer.
 * The option card holds a label only, so each other set keeps the row layout.
 */
export function fitsQuickOptions(options: readonly { readonly label: string; readonly description?: string | null }[]): boolean {
  return options.length >= 2 && options.length <= QUICK_OPTION_LIMIT &&
    options.every((option) => !option.description && option.label.trim().split(/\s+/u).length <= QUICK_OPTION_WORD_LIMIT)
}

/** A yes/no question, or a single-choice question whose options fit the quick option grid, answers with quick options. A multiple-choice question takes several answers and keeps its check list. */
export function usesQuickOptions(question: Question): boolean {
  if (question.type === 'yesNo') return true
  return question.type === 'singleChoice' && fitsQuickOptions(question.options)
}

export function formatQuestionNumber(value: number, locale: string): string {
  return getNumberFormat(locale, { maximumFractionDigits: 20 }).format(value)
}

/** The words of the answers alone: the card keeps each question as its title, so the closed line and the message of the person do not repeat it. */
export function questionAnswerLabels(block: QuestionBlock, answers: Record<string, QuestionAnswer>, words: Pick<QuestionWords, 'yes' | 'no'>, locale: string): string[] {
  return block.questions.flatMap(question => {
    const answer = answers[question.id]
    if (!answer) return []
    const labels = question.type === 'singleChoice' || question.type === 'multipleChoice'
      ? question.options.filter(option => answer.selectedIds?.includes(option.id)).map(option => option.label) : []
    if (answer.number !== undefined) labels.push(`${formatQuestionNumber(answer.number, locale)}${question.type === 'slider' ? ` ${question.unit}` : ''}`)
    if (answer.boolean !== undefined) labels.push(answer.boolean ? words.yes : words.no)
    const freeText = answer.freeText?.trim()
    return freeText ? [...labels, freeText] : labels
  })
}

/** The title above the closed line of an answered card: the question of a card with one question, or the title of a card with several. */
export function answeredQuestionTitle(block: QuestionBlock): string | null {
  return block.questions.length === 1 ? block.questions[0]!.prompt : block.title?.trim() || null
}

export interface QuestionBlockState {
  answers: Record<string, QuestionAnswer>
  invalidIds: string[]
  validationAttempt: number
  acting: boolean
  settled: { text: string; answered: boolean } | null
  error: string | null
  uncertainAnswer: BlockAnswer | null
}

function payload(block: QuestionBlock, answers: QuestionBlockState['answers']): BlockAnswer {
  return { blockId: block.blockId, selectedIds: [], answers: block.questions.flatMap(question => {
    const answer = answers[question.id]
    return answer ? [{ ...answer, ...(answer.freeText !== undefined ? { freeText: answer.freeText.trim() || undefined } : {}) }] : []
  }) }
}

function storedAnswer(block: QuestionBlock, words: QuestionWords, locale: string): { text: string; answered: boolean } | null {
  if (!block.answer?.answers?.length) return null
  const answers = Object.fromEntries(block.answer.answers.map(answer => [answer.questionId, answer]))
  return { text: words.answered(formatBlockAnswer(questionAnswerLabels(block, answers, words, locale), undefined, locale)), answered: true }
}

function closedByProps(props: QuestionBlockProps): boolean {
  return Boolean(props.expired || props.block.closedAtUtc !== undefined || Date.parse(props.block.expiresAtUtc) <= Date.now())
}

export function questionBlockStatus(props: QuestionBlockProps, state: QuestionBlockState, words: QuestionWords, locale = 'en'): { closed: string | null; answered: boolean; title: string | null; status: string; statusError: boolean; disabled: boolean; submitDisabled: boolean; closeDisabled: boolean; completed: number } {
  const { interaction } = props
  const settled = props.savedAnswer ?? state.settled ?? storedAnswer(props.block, words, locale)
  const closed = settled?.text ?? (closedByProps(props) && !state.acting ? words.closed : null)
  const recovery = isSameBlockAnswer(payload(props.block, state.answers), state.uncertainAnswer)
  const status = state.acting ? words.acting : interaction && !interaction.isOnline ? words.offline
    : interaction?.atMessageLimit && !recovery ? words.limit : state.error ?? ''
  const answered = closed !== null && settled?.answered === true
  return { closed, answered, title: answered ? answeredQuestionTitle(props.block) : null, status, statusError: Boolean(state.error && status === state.error),
    disabled: Boolean(closed || state.acting || interaction?.isSending || interaction?.dailyBudgetReached),
    submitDisabled: Boolean(closed || !interaction || state.acting || interaction.isSending || interaction.dailyBudgetReached || !interaction.isOnline || (interaction.atMessageLimit && !recovery)),
    closeDisabled: Boolean(closed || !interaction?.close || state.acting || !interaction.isOnline),
    completed: props.block.questions.filter(question => isQuestionAnswered(question, state.answers[question.id])).length }
}

export class QuestionBlockController extends AnswerCardStore<QuestionBlockState> {
  constructor() {
    super({ answers: {}, invalidIds: [], validationAttempt: 0, acting: false, settled: null, error: null, uncertainAnswer: null })
  }
  setAnswer = (question: Question, value: Omit<QuestionAnswer, 'questionId'>): void => {
    if (this.state.acting || this.state.settled) return
    this.update({ answers: { ...this.state.answers, [question.id]: { ...value, questionId: question.id } }, invalidIds: this.state.invalidIds.filter(id => id !== question.id) })
  }
  select = (question: Question, id: string): void => {
    const previous = this.state.answers[question.id]
    const selected = previous?.selectedIds ?? []
    this.setAnswer(question, question.type === 'multipleChoice'
      ? { ...previous, selectedIds: selected.includes(id) ? selected.filter(value => value !== id) : [...selected, id] }
      : { selectedIds: [id] })
  }
  setFreeText = (question: Question, freeText: string): void => {
    const previous = question.type === 'multipleChoice' ? this.state.answers[question.id] : undefined
    this.setAnswer(question, { ...previous, freeText: freeText || undefined })
  }
  async close(props: QuestionBlockProps, words: QuestionWords): Promise<void> {
    if (questionBlockStatus(props, this.state, words).closeDisabled) return
    await this.closeCard(() => props.interaction!.close!(props.block.blockId), words)
  }
  /** `focusMovedAway` reads once, when the card settles, whether the person already took focus out of the card. */
  async submit(props: QuestionBlockProps, words: QuestionWords, locale: string, focusMovedAway?: () => boolean): Promise<void> {
    if (questionBlockStatus(props, this.state, words).submitDisabled) return
    const invalidIds = props.block.questions.filter(question => !isQuestionAnswered(question, this.state.answers[question.id])).map(question => question.id)
    if (invalidIds.length) { this.update({ invalidIds, validationAttempt: this.state.validationAttempt + 1 }); return }
    const answer = payload(props.block, this.state.answers)
    this.update({ acting: true, error: null, uncertainAnswer: answer })
    const labels = questionAnswerLabels(props.block, this.state.answers, words, locale)
    try {
      const result = await props.interaction!.send({ kind: 'question', answer, labels })
      if (result.ok) this.settleSubmit(words.answered(formatBlockAnswer(labels, undefined, locale)), true, focusMovedAway)
      else if (result.dailyBudgetReached || result.allowanceReached) this.update({ error: null, uncertainAnswer: null })
      else {
        const key = blockAnswerErrorKey(result.status, result.code)
        if (key === 'closed' || key === 'alreadyAnswered') this.settleSubmit(words[key], false, focusMovedAway)
        else this.update({ error: words[key] })
      }
    } catch { this.update({ error: words.error }) }
    finally { this.update({ acting: false }) }
  }
}
