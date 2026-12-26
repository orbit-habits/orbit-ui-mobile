import {
  blockAnswerErrorKey, blockAnswerOptions, formatBlockAnswer, hasBlockAnswer, isSameBlockAnswer,
  type AnswerBlockProps,
} from './block-answer'
import { AnswerCardStore } from './state-store'
import type { BlockAnswer } from '../types/chat'

type AnswerTranslationKey = 'answered' | 'closed' | 'alreadyAnswered' | 'invalid' | 'error' |
  'acting' | 'reviewing' | 'offline' | 'limit' | 'position' | 'proposed' | 'freeText' | 'submit' | 'review'
export type AnswerTranslator = (key: AnswerTranslationKey, values?: Record<string, string | number>) => string

export interface AnswerBlockState {
  selectedIds: string[]
  freeText: string
  expandedIds: string[]
  acting: boolean
  settled: { text: string; answered: boolean } | null
  error: string | null
  uncertainAnswer: BlockAnswer | null
}

function closedByHistory(props: AnswerBlockProps): boolean {
  return props.definition.kind === 'choice' && props.definition.block.closedAtUtc !== undefined
}

function storedAnswer(props: AnswerBlockProps, t: AnswerTranslator, locale: string): { text: string; answered: boolean } | null {
  const answer = props.definition.block.answer
  if (!answer) return null
  const labels = blockAnswerOptions(props.definition).filter(option => answer.selectedIds.includes(option.id)).map(option => option.label)
  return { text: t('answered', { options: formatBlockAnswer(labels, answer.freeText, locale) }), answered: true }
}

function answerSnapshot(props: AnswerBlockProps, state: AnswerBlockState): BlockAnswer {
  const freeText = state.freeText.trim()
  return { blockId: props.definition.block.blockId, selectedIds: [...state.selectedIds], ...(freeText ? { freeText } : {}) }
}

export class AnswerBlockController extends AnswerCardStore<AnswerBlockState> {
  constructor() {
    super({ selectedIds: [], freeText: '', expandedIds: [], acting: false, settled: null, error: null, uncertainAnswer: null })
  }

  setFreeText = (freeText: string): void => { this.update({ freeText }) }
  select = (id: string): void => { this.update({ selectedIds: [id] }) }
  check = (id: string, checked: boolean): void => {
    this.update({ selectedIds: checked ? [...this.state.selectedIds, id] : this.state.selectedIds.filter(selected => selected !== id) })
  }

  toggleExpanded = (id: string): void => {
    this.update({ expandedIds: this.state.expandedIds.includes(id) ? this.state.expandedIds.filter(expanded => expanded !== id) : [...this.state.expandedIds, id] })
  }

  async close(props: AnswerBlockProps, t: AnswerTranslator): Promise<void> {
    if (getAnswerBlockView(props, this.state, t).closeDisabled) return
    await this.closeCard(
      () => props.interaction!.close!(props.definition.block.blockId),
      { closed: t('closed'), alreadyAnswered: t('alreadyAnswered'), error: t('error') },
    )
  }

  /** `focusMovedAway` reads once, when the card settles, whether the person already took focus out of the card. */
  async submit(props: AnswerBlockProps, t: AnswerTranslator, locale: string, focusMovedAway?: () => boolean): Promise<void> {
    const { definition, interaction } = props
    const { selectedIds, freeText, acting } = this.state
    const answer = answerSnapshot(props, this.state)
    const recovery = isSameBlockAnswer(answer, this.state.uncertainAnswer)
    if (acting || !interaction || interaction.dailyBudgetReached || !interaction.isOnline || interaction.isSending ||
      (definition.kind === 'choice' && interaction.atMessageLimit && !recovery) || !hasBlockAnswer(definition, selectedIds, freeText)) return
    this.update({ acting: true, error: null, uncertainAnswer: answer })
    const labels = blockAnswerOptions(definition).filter(option => selectedIds.includes(option.id)).map(option => option.label)
    try {
      const result = await interaction.send({ kind: definition.kind, labels, answer })
      if (result.ok) this.settleSubmit(t('answered', { options: formatBlockAnswer(labels, freeText, locale) }), true, focusMovedAway)
      else if (result.dailyBudgetReached || result.allowanceReached) this.update({ error: null, uncertainAnswer: null })
      else {
        const key = blockAnswerErrorKey(result.status, result.code)
        if (key === 'closed' || key === 'alreadyAnswered') this.settleSubmit(t(key), false, focusMovedAway)
        else this.update({ error: t(key) })
      }
    } catch {
      this.update({ error: t('error') })
    } finally {
      this.update({ acting: false })
    }
  }
}

function getAnswerStatus(props: AnswerBlockProps, state: AnswerBlockState, t: AnswerTranslator) {
  const { definition, interaction } = props
  if (interaction?.dailyBudgetReached) return { text: (definition.kind === 'choice' && interaction.limitReason) || '', error: false, blocked: true }
  if (state.acting) return { text: t(definition.kind === 'choice' ? 'acting' : 'reviewing'), error: false, blocked: true }
  if (interaction && !interaction.isOnline) return { text: t('offline'), error: false, blocked: true }
  if (definition.kind === 'choice' && interaction?.atMessageLimit && !isSameBlockAnswer(answerSnapshot(props, state), state.uncertainAnswer)) return { text: interaction.limitReason ?? t('limit', { allowance: interaction.allowance }), error: false, blocked: true }
  return { text: state.error ?? '', error: Boolean(state.error), blocked: false }
}

export interface AnswerBlockView {
  title: string
  single: boolean
  disabled: boolean
  acting: boolean
  closed: string | null
  answered: boolean
  options: { id: string; label: string; description: string | undefined; selected: boolean; personal: boolean; expanded: boolean; proposed: boolean; position: string }[]
  freeTextLabel: string | null
  proposedLabel: string
  submitLabel: string
  submitDisabled: boolean
  /** True for a choice block whose interaction can close it. A pick list has no close. */
  closable: boolean
  closeDisabled: boolean
  statusError: boolean
  status: string
}

export function getAnswerBlockView(props: AnswerBlockProps, state: AnswerBlockState, t: AnswerTranslator, locale = 'en'): AnswerBlockView {
  const { definition, interaction } = props
  const isChoice = definition.kind === 'choice'
  const single = isChoice && !definition.block.multiSelect
  const status = getAnswerStatus(props, state, t)
  const settled = props.savedAnswer ?? state.settled ?? storedAnswer(props, t, locale)
  const closed = settled?.text ?? ((props.expired || closedByHistory(props)) && !state.acting ? t('closed') : null)
  const disabled = interaction?.dailyBudgetReached === true || state.acting || interaction?.isSending === true
  return {
    title: isChoice ? definition.block.question : definition.block.title,
    single,
    disabled,
    acting: state.acting,
    closed,
    answered: settled?.answered === true,
    options: blockAnswerOptions(definition).map((option, index, options) => ({
      ...option,
      description: option.description ?? undefined,
      selected: state.selectedIds.includes(option.id),
      personal: !isChoice,
      expanded: state.expandedIds.includes(option.id),
      proposed: !isChoice && !state.selectedIds.includes(option.id),
      position: t('position', { position: index + 1, total: options.length }),
    })),
    freeTextLabel: isChoice && definition.block.allowFreeText ? t('freeText') : null,
    proposedLabel: t('proposed'),
    submitLabel: t(isChoice ? 'submit' : 'review'),
    submitDisabled: disabled || !interaction || status.blocked || !hasBlockAnswer(definition, state.selectedIds, state.freeText),
    closable: isChoice && interaction?.close !== undefined,
    closeDisabled: Boolean(closed || !interaction?.close || !isChoice || state.acting || !interaction.isOnline),
    statusError: status.error,
    status: status.text,
  }
}

