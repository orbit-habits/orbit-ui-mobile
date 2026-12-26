import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { choiceBlockFixture, pickListBlockFixture, questionBlockFixture as block, questionAnswersFixture } from '@orbit/shared/test-support/chat-fixtures'
import type { BlockAnswerInteraction, QuestionBlockProps } from '@orbit/shared/chat'
import { questionBlockSchema } from '@orbit/shared/types/question-block'
import { QuestionBlock } from '@/components/chat/question-block'
import { ChoiceBlock } from '@/components/chat/choice-block'
import { PickListBlock } from '@/components/chat/pick-list-block'
import { ChatBlock } from '@/components/chat/block-registry'
import { canReloadDesktopWeb } from '@/lib/desktop-web-release'
import { pressRadioKey } from '@/__tests__/support/radio-key'

afterEach(cleanup)
const interaction = (overrides: Partial<BlockAnswerInteraction> = {}): BlockAnswerInteraction => ({ isOnline: true, isSending: false, atMessageLimit: false, allowance: 5, send: vi.fn(async () => ({ ok: true as const })), ...overrides })
function element(props: Partial<QuestionBlockProps> = {}, locale = 'en') {
  return <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : pt}><QuestionBlock block={block} interaction={interaction()} {...props} /></NextIntlClientProvider>
}
const group = (prompt: string) => screen.getByRole('radiogroup', { name: prompt })
async function submit() { await act(async () => { fireEvent.click(screen.getByRole('button', { name: en.chat.choice.submit })) }) }
const next = () => fireEvent.click(screen.getByRole('button', { name: en.chat.question.next }))
const toLast = () => { for (let step = 1; step < block.questions.length; step++) next() }
function ownWords(text: string) {
  const open = screen.queryByRole('button', { name: en.chat.choice.freeText })
  if (open) fireEvent.click(open)
  fireEvent.change(screen.getByLabelText(en.chat.choice.freeText), { target: { value: text } })
}
function complete() {
  fireEvent.click(within(group('When?')).getByRole('radio', { name: /Morning/ }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Walking' }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Reading' }))
  ownWords('Swimming')
  next()
  fireEvent.click(within(group('How much energy?')).getByRole('radio', { name: '3' }))
  next()
  fireEvent.keyDown(screen.getByRole('slider'), { key: 'Home' })
  for (let index = 0; index < 3; index++) fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' })
  next()
  fireEvent.click(within(group('Add a reminder?')).getByRole('radio', { name: en.common.no }))
}

it.each(['en', 'pt-BR'])('shows one question of all five types with its position, a recommendation and end labels in %s', locale => {
  render(element({}, locale))
  const words = locale === 'en' ? en : pt
  const position = (index: number) => locale === 'en' ? `${index} of ${block.questions.length} · 2 of 8` : `${index} de ${block.questions.length} · 2 de 8`
  expect(document.querySelectorAll('[data-question-invalid]')).toHaveLength(1)
  expect(screen.getByText(words.chat.placement.recommended)).toBeInTheDocument()
  expect(screen.getByText(new RegExp(position(1)))).toBeInTheDocument()
  expect(screen.getAllByRole('radio').every(radio => radio.getAttribute('aria-checked') === 'false')).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: words.chat.question.next }))
  expect(screen.getByText(new RegExp(position(2)))).toBeInTheDocument()
  expect(screen.getAllByRole('checkbox')).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: words.chat.question.next }))
  expect(within(group('How much energy?')).getAllByRole('radio')).toHaveLength(5)
  expect(screen.getByText('Low')).toBeInTheDocument()
  expect(screen.getByText('High')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: words.chat.question.next }))
  expect(screen.getByRole('slider', { name: 'How long?' })).toHaveAttribute('aria-valuetext', `${locale === 'en' ? '-0.3' : '-0,3'} hours`)
  fireEvent.click(screen.getByRole('button', { name: words.chat.question.next }))
  expect(screen.getAllByRole('radio').map(radio => radio.textContent)).toEqual([words.common.yes, words.common.no])
  expect(screen.getByText(new RegExp(position(5)))).toBeInTheDocument()
})
it('steps an offset decimal slider in both directions and supports Home and End', () => {
  const supplied = questionBlockSchema.parse({ ...block, questions: [{ ...block.questions[3], min: 0.05, max: 0.25, step: 0.1 }] })
  render(element({ block: supplied }))
  const slider = screen.getByRole('slider')
  const expectValue = (value: string) => {
    expect(slider).toHaveAttribute('aria-valuenow', value)
    expect(slider).toHaveAttribute('aria-valuetext', `${value} hours`)
    expect(slider).toHaveAttribute('aria-valuemin', '0.05')
    expect(slider).toHaveAttribute('aria-valuemax', '0.25')
  }
  expectValue('0.05')
  for (const [key, value] of [['ArrowRight', '0.15'], ['ArrowRight', '0.25'], ['ArrowRight', '0.25'], ['ArrowLeft', '0.15'], ['ArrowLeft', '0.05'], ['ArrowLeft', '0.05'], ['End', '0.25'], ['Home', '0.05']]) {
    fireEvent.keyDown(slider, { key })
    expectValue(value!)
    expect(screen.getByText(`${value} hours`)).toBeInTheDocument()
  }
})
it('formats slider limits, selection, announcements and the submitted summary in pt-BR', async () => {
  const context = interaction()
  const supplied = questionBlockSchema.parse({ ...block, questions: [{ ...block.questions[3], min: 0.05, max: 0.25, step: 0.1 }] })
  render(element({ block: supplied, interaction: context }, 'pt-BR'))
  expect(screen.getByText('0,05 hours / 0,25 hours')).toBeInTheDocument()
  expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext', '0,05 hours')
  fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' })
  expect(screen.getByText('0,15 hours')).toBeInTheDocument()
  expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '0.15')
  expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext', '0,15 hours')
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: pt.chat.choice.submit })) })
  expect(context.send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ labels: ['0,15 hours'], answer: { blockId: block.blockId, selectedIds: [], answers: [{ questionId: 'duration', number: 0.15 }] } }))
  expect(screen.queryByRole('slider')).not.toBeInTheDocument()
  expect(screen.getByText(pt.chat.choice.answered.replace('{options}', '0,15 hours'))).toBeInTheDocument()
  expect(screen.getByText('How long?', { exact: true })).toBeInTheDocument()
})
it('blocks incomplete submission, links required hints and returns to the first unanswered question', async () => {
  const context = interaction()
  render(element({ interaction: context }))
  toLast()
  await submit()
  expect(screen.getByText(en.chat.question.required)).toBeInTheDocument()
  expect(screen.getByText(new RegExp(`1 of ${block.questions.length}`))).toBeInTheDocument()
  expect(within(group('When?')).getAllByRole('radio')[0]).toHaveFocus()
  expect(screen.getByRole('group', { name: 'When?' })).toHaveAttribute('aria-invalid', 'true')
  expect(context.send).not.toHaveBeenCalled()
})
it('round trips every typed answer through the owning registry, then locks and shows the chosen values', async () => {
  const context = interaction()
  render(<NextIntlClientProvider locale="en" messages={en}><ChatBlock part={{ kind: 'question', block }} onActionChipClick={undefined} interaction={context} /></NextIntlClientProvider>)
  complete()
  expect(screen.getByText(new RegExp(`5 of ${block.questions.length}`))).toBeInTheDocument()
  expect(canReloadDesktopWeb()).toBe(false)
  await submit()
  expect(context.send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'question', answer: { blockId: block.blockId, selectedIds: [], answers: questionAnswersFixture } }))
  expect(screen.queryByRole('slider')).not.toBeInTheDocument()
  const settled = screen.getByText('You chose Morning, Walking, Reading, Swimming, 3, 0 hours, and No')
  expect(settled.parentElement).toHaveFocus()
  expect(screen.getByText(block.title!)).toBeInTheDocument()
  expect(canReloadDesktopWeb()).toBe(true)
})
it('keeps custom text while typing, replaces exclusive choices, and permits a custom multiple answer', () => {
  render(element())
  ownWords('After work ')
  expect(screen.getByLabelText(en.chat.choice.freeText)).toHaveValue('After work ')
  expect(within(group('When?')).getAllByRole('radio').every(row => row.getAttribute('aria-checked') === 'false')).toBe(true)
  fireEvent.click(within(group('When?')).getByRole('radio', { name: /Morning/ }))
  ownWords('Ask me later')
  expect(screen.getByLabelText(en.chat.choice.freeText)).toHaveValue('Ask me later')
  next()
  next()
  next()
  ownWords('Maybe')
  expect(screen.getByLabelText(en.chat.choice.freeText)).toHaveValue('Maybe')
  fireEvent.click(within(group('Add a reminder?')).getByRole('radio', { name: en.common.no }))
  expect(screen.getByLabelText(en.chat.choice.freeText)).toHaveValue('')
})
it('selects the scale with arrow keys without submitting and permits the slider minimum', async () => {
  const context = interaction()
  render(element({ interaction: context }))
  next()
  next()
  const radios = within(group('How much energy?')).getAllByRole('radio')
  expect(radios.map(radio => radio.tabIndex)).toEqual([0, -1, -1, -1, -1])
  radios[0]!.focus()
  await pressRadioKey(radios[0]!, 'ArrowRight')
  expect(radios[1]).toHaveAttribute('aria-checked', 'true')
  next()
  fireEvent.keyDown(screen.getByRole('slider'), { key: 'Home' })
  expect(screen.getByText('-0.3 hours')).toBeInTheDocument()
  expect(context.send).not.toHaveBeenCalled()
})
it('guards double submission, disables the inputs while acting and retains answers for retry', async () => {
  let finish!: (value: { ok: false; status: number }) => void
  const context = interaction({ send: vi.fn<BlockAnswerInteraction['send']>(() => new Promise(resolve => { finish = resolve })) })
  render(element({ interaction: context }))
  complete()
  await submit()
  await submit()
  expect(context.send).toHaveBeenCalledTimes(1)
  expect(screen.getAllByRole('radio').every(radio => radio.hasAttribute('disabled') || radio.getAttribute('aria-disabled') === 'true')).toBe(true)
  await act(async () => { finish({ ok: false, status: 500 }) })
  expect(screen.getByText(en.chat.choice.error)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: en.chat.choice.submit })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: en.chat.question.previous }))
  expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '0')
})
it('disables the free text line and the slider while the block acts', async () => {
  for (const [index, answer] of [[1, () => { fireEvent.click(screen.getByRole('checkbox', { name: 'Walking' })); ownWords('Swimming') }], [3, () => { fireEvent.keyDown(screen.getByRole('slider'), { key: 'Home' }) }]] as const) {
    const context = interaction({ send: vi.fn(() => new Promise<never>(() => undefined)) })
    const view = render(element({ interaction: context, block: questionBlockSchema.parse({ ...block, questions: [block.questions[index]] }) }))
    answer()
    await submit()
    if (index === 1) expect(screen.getByRole('textbox')).toBeDisabled()
    else expect(screen.getByRole('slider')).toHaveAttribute('aria-disabled', 'true')
    view.unmount()
  }
})
it.each(['offline', 'limit', 'expired', 'saved'] as const)('retains the %s guard', async mode => {
  const context = interaction({ isOnline: mode !== 'offline', atMessageLimit: mode === 'limit' })
  render(element({ interaction: context, expired: mode === 'expired', savedAnswer: mode === 'saved' ? { text: 'Saved answers', answered: true } : undefined }))
  if (mode === 'expired' || mode === 'saved') expect(screen.queryByRole('button', { name: en.chat.choice.submit })).not.toBeInTheDocument()
  else { toLast(); expect(screen.getByRole('button', { name: en.chat.choice.submit })).toBeDisabled() }
  expect(context.send).not.toHaveBeenCalled()
})
it.each([
  { label: 'closedAtUtc', supplied: { ...block, closedAtUtc: '2026-11-27T10:00:00Z' } },
  { label: 'past expiresAtUtc', supplied: { ...block, expiresAtUtc: '2020-01-01T00:00:00Z' } },
])('mounts a block with $label closed without taking focus from the composer', ({ supplied }) => {
  const { rerender } = render(<NextIntlClientProvider locale="en" messages={en}><textarea aria-label="Composer" />{null}</NextIntlClientProvider>)
  const composer = screen.getByLabelText('Composer')
  composer.focus()
  expect(composer).toHaveFocus()
  rerender(<NextIntlClientProvider locale="en" messages={en}><textarea aria-label="Composer" /><QuestionBlock block={supplied} interaction={interaction()} /></NextIntlClientProvider>)
  expect(screen.getByText(en.chat.choice.closed)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: en.chat.choice.submit })).not.toBeInTheDocument()
  expect(composer).toHaveFocus()
})
it('leaves focus in the composer when a typed reply expires an open block', () => {
  const view = (expired: boolean) => <><textarea aria-label="Composer" />{element({ expired })}</>
  const { rerender } = render(view(false))
  screen.getByLabelText('Composer').focus()
  rerender(view(true))
  expect(screen.getByText(en.chat.choice.closed)).toBeInTheDocument()
  expect(screen.getByLabelText('Composer')).toHaveFocus()
})
it('focuses the closed line when the saved answer arrives before the submit resolves', async () => {
  let finish!: (value: { ok: true }) => void
  const context = interaction({ send: vi.fn<BlockAnswerInteraction['send']>(() => new Promise(resolve => { finish = resolve })) })
  const { rerender } = render(element({ interaction: context }))
  complete()
  await submit()
  rerender(element({ interaction: context, savedAnswer: { text: 'Saved answers', answered: true } }))
  await act(async () => { finish({ ok: true }) })
  expect(screen.getByText('Saved answers').parentElement).toHaveFocus()
})
it.each(['en', 'pt-BR'])('closes the card with the X in %s, shows the closed line and focuses the conversation composer', async locale => {
  const words = locale === 'en' ? en : pt
  const close = vi.fn(async () => ({ ok: true as const }))
  render(<div data-shell-conversation="overlay"><textarea data-composer-input="" aria-label="Composer" />{element({ interaction: interaction({ close }) }, locale)}</div>)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: words.chat.question.skip })) })
  expect(close).toHaveBeenCalledExactlyOnceWith(block.blockId)
  expect(screen.getByText(words.chat.choice.closed)).toBeInTheDocument()
  expect(screen.getByLabelText('Composer')).toHaveFocus()
})
it('shows no X without a close request and disables it offline and while the block acts', async () => {
  const { unmount } = render(element())
  expect(screen.queryByRole('button', { name: en.chat.question.skip })).not.toBeInTheDocument()
  unmount()
  const offline = render(element({ interaction: interaction({ isOnline: false, close: vi.fn() }) }))
  expect(screen.getByRole('button', { name: en.chat.question.skip })).toBeDisabled()
  offline.unmount()
  render(element({ interaction: interaction({ close: vi.fn(), send: vi.fn(() => new Promise<never>(() => undefined)) }) }))
  complete()
  await submit()
  expect(screen.getByRole('button', { name: en.chat.question.skip })).toBeDisabled()
})

describe.each([
  { name: 'question block', pick: () => complete(), card: (context: BlockAnswerInteraction) => <QuestionBlock block={block} interaction={context} />, send: en.chat.choice.submit },
  { name: 'choice block', pick: () => fireEvent.click(screen.getAllByRole('radio')[0]!), card: (context: BlockAnswerInteraction) => <ChoiceBlock block={choiceBlockFixture} interaction={context} />, send: en.chat.choice.submit },
  { name: 'pick list block', pick: () => fireEvent.click(screen.getAllByRole('checkbox')[0]!), card: (context: BlockAnswerInteraction) => <PickListBlock block={pickListBlockFixture} interaction={context} />, send: en.chat.choice.review },
])('terminal focus of the $name when the reply stream ends', ({ pick, card, send }) => {
  async function settleWith(focusOutside: ((composer: HTMLTextAreaElement, other: HTMLButtonElement) => void) | null, sendHoldsFocus = false) {
    let finish!: (value: { ok: true }) => void
    const context = interaction({ send: vi.fn<BlockAnswerInteraction['send']>(() => new Promise(resolve => { finish = resolve })) })
    render(<NextIntlClientProvider locale="en" messages={en}><textarea aria-label="Composer" /><button type="button">Other</button>{card(context)}</NextIntlClientProvider>)
    pick()
    const sendButton = screen.getByRole('button', { name: send })
    if (sendHoldsFocus) sendButton.focus()
    await act(async () => { fireEvent.click(sendButton) })
    expect(context.send).toHaveBeenCalledTimes(1)
    const composer = screen.getByLabelText<HTMLTextAreaElement>('Composer')
    const other = screen.getByRole<HTMLButtonElement>('button', { name: 'Other' })
    focusOutside?.(composer, other)
    await act(async () => { finish({ ok: true }) })
    return { composer, other }
  }
  it('keeps the focus in the composer that the person typed into', async () => {
    const { composer } = await settleWith(composer => composer.focus())
    expect(document.querySelector('[data-answer-block] p[tabindex="-1"]')).not.toBeNull()
    expect(composer).toHaveFocus()
  })
  it('takes no focus from another control that the person pressed', async () => {
    const { other } = await settleWith((_composer, other) => other.focus())
    expect(other).toHaveFocus()
  })
  it.each([false, true])('focuses the closed line when the person did not move the focus, with the focus on Send %s', async sendHoldsFocus => {
    await settleWith(null, sendHoldsFocus)
    expect(document.querySelector('[data-answer-block] p[tabindex="-1"]')).toHaveFocus()
  })
})
