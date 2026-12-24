import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { questionAnswersFixture, questionBlockFixture as block } from '@orbit/shared/test-support/chat-fixtures'
import type { BlockAnswerInteraction } from '@orbit/shared/chat'
import { pressRadioKey } from '@/__tests__/support/radio-key'
import { QuestionBlock } from '@/components/chat/question-block'

afterEach(cleanup)
const interaction = (): BlockAnswerInteraction => ({ isOnline: true, isSending: false, atMessageLimit: false, allowance: 5, send: vi.fn(async () => ({ ok: true as const })) })
const question = (prompt: string) => document.querySelector(`[data-question-invalid][aria-label="${prompt}"]`)
const heading = (prompt: string) => screen.getByRole('heading', { name: prompt, level: 2 })
const optionGroup = (prompt: string) => screen.getByRole('radiogroup', { name: prompt })
const element = (send: BlockAnswerInteraction, locale = 'en') => <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : pt}><QuestionBlock block={block} interaction={send} /></NextIntlClientProvider>

function ownWords(text: string) {
  const open = screen.queryByRole('button', { name: en.chat.choice.freeText })
  if (open) fireEvent.click(open)
  fireEvent.change(screen.getByLabelText(en.chat.choice.freeText), { target: { value: text } })
}

async function answerEverything() {
  const send = interaction()
  render(element(send))
  const next = () => fireEvent.click(screen.getByRole('button', { name: en.chat.question.next }))
  fireEvent.click(within(optionGroup('When?')).getByRole('radio', { name: /Morning/ }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Walking' }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Reading' }))
  ownWords('Swimming')
  next()
  fireEvent.click(within(optionGroup('How much energy?')).getByRole('radio', { name: '3' }))
  next()
  fireEvent.keyDown(screen.getByRole('slider'), { key: 'Home' })
  for (let index = 0; index < 3; index++) fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' })
  next()
  fireEvent.click(within(optionGroup('Add a reminder?')).getByRole('radio', { name: en.common.no }))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: en.chat.choice.submit })) })
  return send.send as ReturnType<typeof vi.fn>
}

it('answers a single-choice and a yes or no question with quick options and sends every typed answer once', async () => {
  const send = await answerEverything()
  expect(send).toHaveBeenCalledTimes(1)
  expect(send.mock.calls[0]![0]).toEqual(expect.objectContaining({ answer: { blockId: block.blockId, selectedIds: [], answers: questionAnswersFixture } }))
})

it('marks the pressed quick option as selected, moves to the next question, and keeps the answer on the way back', () => {
  render(element(interaction()))
  fireEvent.click(within(optionGroup('When?')).getByRole('radio', { name: /Morning/ }))
  expect(question('When?')).toBeNull()
  expect(question('Which activities?')).not.toBeNull()
  fireEvent.click(screen.getByRole('button', { name: en.chat.question.previous }))
  const when = optionGroup('When?')
  expect(within(when).getByRole('radio', { name: /Morning/ })).toHaveAttribute('aria-checked', 'true')
  expect(within(when).getAllByRole('radio').filter(option => option.getAttribute('aria-checked') === 'true')).toHaveLength(1)
})

it('shows one question in view with its position, in pt-BR too', () => {
  render(element(interaction(), 'pt-BR'))
  expect(document.querySelectorAll('[data-question-invalid]')).toHaveLength(1)
  expect(screen.getByText(new RegExp(`1 de ${block.questions.length}`))).toBeInTheDocument()
  expect(screen.queryByText(/perguntas respondidas/)).toBeNull()
  expect(screen.queryByRole('button', { name: pt.chat.question.previous })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: pt.chat.question.next }))
  expect(screen.getByText(new RegExp(`2 de ${block.questions.length}`))).toBeInTheDocument()
  expect(document.querySelectorAll('[data-question-invalid]')).toHaveLength(1)
})

it('shows the first question that still needs an answer after a submit with gaps', async () => {
  const send = interaction()
  render(element(send))
  for (let step = 1; step < block.questions.length; step++) fireEvent.click(screen.getByRole('button', { name: en.chat.question.next }))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: en.chat.choice.submit })) })
  expect(send.send).not.toHaveBeenCalled()
  expect(question('When?')).not.toBeNull()
  expect(screen.getByText(new RegExp(`1 of ${block.questions.length}`))).toBeInTheDocument()
})

it('moves focus between quick options with the arrow keys, which choose the option and show the next question', async () => {
  render(element(interaction()))
  const options = within(optionGroup('When?')).getAllByRole('radio')
  options[0]!.focus()
  await pressRadioKey(options[0]!, 'ArrowDown')
  expect(question('When?')).toBeNull()
  expect(heading('Which activities?')).toHaveFocus()
  fireEvent.click(screen.getByRole('button', { name: en.chat.question.previous }))
  expect(within(optionGroup('When?')).getByRole('radio', { name: 'Evening' })).toHaveAttribute('aria-checked', 'true')
})

it('shows the recommended note under the word of the option', () => {
  render(element(interaction()))
  expect(within(question('When?') as HTMLElement).getByText(new RegExp(`${en.chat.placement.recommended}$`))).toBeInTheDocument()
})

it('moves focus to the new question and announces its position after a quick option answer advances', () => {
  render(element(interaction()))
  expect(document.body).toHaveFocus()
  fireEvent.click(within(optionGroup('When?')).getByRole('radio', { name: /Morning/ }))
  expect(heading('Which activities?')).toHaveFocus()
  expect(screen.getByText(new RegExp(`2 of ${block.questions.length}`))).toHaveAttribute('role', 'status')
})

it('moves focus to the new question after the previous and the next control, and never leaves it on a control that turns disabled', () => {
  render(element(interaction()))
  const next = () => screen.getByRole('button', { name: en.chat.question.next })
  for (let step = 1; step < block.questions.length; step++) {
    next().focus()
    fireEvent.click(next())
    expect(heading(block.questions[step]!.prompt)).toHaveFocus()
  }
  expect(screen.queryByRole('button', { name: en.chat.question.next })).toBeNull()
  expect(screen.getByRole('button', { name: en.chat.choice.submit })).toBeInTheDocument()
  const previous = screen.getByRole('button', { name: en.chat.question.previous })
  previous.focus()
  fireEvent.click(previous)
  expect(heading(block.questions.at(-2)!.prompt)).toHaveFocus()
})

it('keeps the arrow keys working on a slider that the person reaches after the focus moved to its question', () => {
  render(element(interaction()))
  for (let step = 0; step < 3; step++) fireEvent.click(screen.getByRole('button', { name: en.chat.question.next }))
  const slider = screen.getByRole('slider')
  slider.focus()
  fireEvent.keyDown(slider, { key: 'Home' })
  fireEvent.keyDown(slider, { key: 'ArrowRight' })
  expect(Number(slider.getAttribute('aria-valuenow'))).toBeGreaterThan(Number(slider.getAttribute('aria-valuemin')))
})
