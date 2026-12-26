import { describe, expect, it } from 'vitest'
import { restoreConversationPage } from '../chat/conversation-restore'
import { storedBlockAnswer } from '../chat/stored-block-answer'
import { choiceBlockFixture, pickListBlockFixture } from '../test-support/choice-fixtures'
import { questionBlockFixture } from '../test-support/question-fixtures'
import type { ChatBlockPart } from '../types/chat'

const words = { yes: 'Yes', no: 'No', answered: (options: string) => `You chose ${options}` }

function restoredParts(blocks: { kind: string; block: object }[]): ChatBlockPart[] {
  const [message] = restoreConversationPage({
    conversationId: '22222222-2222-4222-8222-222222222222', beforeOrder: null,
    turns: [{ turnId: '33333333-3333-4333-8333-333333333333', order: 1, role: 'assistant', createdAtUtc: '2026-12-26T10:00:00Z',
      content: 'Reply', previewOutcomesJson: '[]', image: null,
      responseJson: JSON.stringify({ aiMessage: 'Reply', actions: [], parts: blocks.map(block => ({ type: 'block', ...block })) }) }],
  })
  return message!.parts as ChatBlockPart[]
}

describe('the answer line of a card read from history', () => {
  it('writes the saved answer of each card kind as the card wrote it on send', () => {
    const parts = restoredParts([
      { kind: 'question', block: { ...questionBlockFixture, answer: { blockId: questionBlockFixture.blockId, selectedIds: [], answers: [
        { questionId: 'activities', selectedIds: ['read', 'walk'], freeText: 'Swimming' }, { questionId: 'time', selectedIds: ['morning'] },
        { questionId: 'reminder', selectedIds: [], boolean: false }] } } },
      { kind: 'choice', block: { ...choiceBlockFixture, answer: { blockId: choiceBlockFixture.blockId, selectedIds: ['evening'], freeText: 'After work' } } },
      { kind: 'pickList', block: { ...pickListBlockFixture, answer: { blockId: pickListBlockFixture.blockId, selectedIds: ['3', '1'] } } },
    ])
    expect(parts.map(part => storedBlockAnswer(part, words, 'en'))).toEqual([
      { text: 'You chose Morning, Walking, Reading, Swimming, and No', answered: true },
      { text: 'You chose Caminhar no almoço and After work', answered: true },
      { text: 'You chose Caminhar por alguns minutos pela manhã and Ler algumas páginas durante a pausa', answered: true },
    ])
  })

  it('formats numbers and lists in the language of the person', () => {
    const [part] = restoredParts([{ kind: 'question', block: { ...questionBlockFixture, answer: { selectedIds: [], answers: [
      { questionId: 'duration', number: 0.1 }, { questionId: 'energy', number: 4 }] } } }])
    expect(storedBlockAnswer(part!, { yes: 'Sim', no: 'Não', answered: options => `Você escolheu ${options}` }, 'pt-BR'))
      .toEqual({ text: 'Você escolheu 4 e 0,1 hours', answered: true })
  })

  it('leaves a card without a readable saved answer to its own closed or open state', () => {
    const parts = restoredParts([
      { kind: 'question', block: questionBlockFixture },
      { kind: 'choice', block: { ...choiceBlockFixture, answer: { selectedIds: 'evening' } } },
      { kind: 'choice', block: { ...choiceBlockFixture, blockId: '44444444-4444-4444-8444-444444444444', answer: { selectedIds: ['gone'] } } },
    ])
    expect(parts.map(part => storedBlockAnswer(part, words, 'en'))).toEqual([undefined, undefined, undefined])
    expect(parts[1]!.block).toMatchObject({ blockId: choiceBlockFixture.blockId, answer: undefined })
  })
})
