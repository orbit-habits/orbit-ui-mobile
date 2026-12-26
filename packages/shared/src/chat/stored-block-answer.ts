import type { ChoiceBlock, PickListBlock } from '../types/chat'
import type { QuestionAnswer, QuestionBlock } from '../types/question-block'
import { formatBlockAnswer, type AnswerBlockProps } from './block-answer'
import { questionAnswerLabels, type QuestionWords } from './question-block-core'

function questionLabels(block: QuestionBlock, words: Pick<QuestionWords, 'yes' | 'no'>, locale: string): string[] {
  const answers = block.answer?.answers ?? []
  const byQuestion: Record<string, QuestionAnswer> = Object.fromEntries(answers.map(answer => [answer.questionId, answer]))
  return questionAnswerLabels(block, byQuestion, words, locale)
}

function optionLabels(block: ChoiceBlock | PickListBlock): string[] {
  const selected = block.answer?.selectedIds ?? []
  const options: readonly { id: string; label: string }[] = 'options' in block ? block.options : block.items
  return options.filter(option => selected.includes(option.id)).map(option => option.label)
}

/**
 * The answer line of a card that the history read gives back with its saved answer, in the words that the card wrote when the person sent it.
 * A live card keeps the line of its own send, so this only fills the card after a reload.
 */
export function storedBlockAnswer(part: { kind: string; block: unknown }, words: Pick<QuestionWords, 'answered' | 'yes' | 'no'>, locale: string): AnswerBlockProps['savedAnswer'] {
  if (part.kind !== 'question' && part.kind !== 'choice' && part.kind !== 'pickList') return undefined
  const block = part.block as QuestionBlock | ChoiceBlock | PickListBlock
  if (!block.answer) return undefined
  const text = part.kind === 'question'
    ? formatBlockAnswer(questionLabels(block as QuestionBlock, words, locale), undefined, locale)
    : formatBlockAnswer(optionLabels(block as ChoiceBlock | PickListBlock), (block as ChoiceBlock).answer?.freeText, locale)
  return text ? { text: words.answered(text), answered: true } : undefined
}
