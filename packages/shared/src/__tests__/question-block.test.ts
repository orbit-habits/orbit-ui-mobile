import { describe, expect, it, vi } from 'vitest'
import { questionBlockSchema, questionSliderTick, questionSliderValue, questionSliderValueAtTick } from '../types/question-block'
import { blockAnswerSchema, chatPartSchema } from '../types/chat'
import type { BlockAnswerInteraction } from '../chat/block-answer'
import { closeBlock, isSameBlockAnswer } from '../chat/block-answer'
import { QuestionBlockController, formatQuestionNumber, isQuestionAnswered, questionAnswerLabels, questionBlockStatus, type QuestionWords } from '../chat/question-block-core'
import { questionBlockFixture as block, questionAnswersFixture as answers } from '../test-support/question-fixtures'

const words: QuestionWords = { yes: 'Yes', no: 'No', answered: options => `You chose ${options}`, closed: 'Closed', alreadyAnswered: 'Answered', invalid: 'Invalid', error: 'Error', offline: 'Offline', limit: 'Limit', acting: 'Sending' }
const interaction = () => ({ isOnline: true, isSending: false, atMessageLimit: false, allowance: 5, send: vi.fn<BlockAnswerInteraction['send']>(async () => ({ ok: true as const })) })
function complete(controller: QuestionBlockController) { block.questions.forEach((question, index) => controller.setAnswer(question, answers[index]!)) }

describe('question block contract and state', () => {
  it('retains a question part at the chat boundary', () => {
    const part = { type: 'block', kind: 'question', block }
    expect(chatPartSchema.parse(part)).toEqual(part)
  })
  it.each(block.questions.map((question, index) => ({ question, answer: answers[index]! })))('validates the $question.type answer and rejects a missing value', ({ question, answer }) => {
    expect(isQuestionAnswered(question, answer)).toBe(true)
    expect(isQuestionAnswered(question, { questionId: question.id })).toBe(false)
  })
  it('requires every question, including false and zero as valid answers, and sends one structured turn', async () => {
    const controller = new QuestionBlockController()
    const props = { block, interaction: interaction() }
    await controller.submit(props, words, 'en')
    expect(controller.getSnapshot().invalidIds).toEqual(block.questions.map(question => question.id))
    expect(props.interaction.send).not.toHaveBeenCalled()
    complete(controller)
    expect(questionBlockStatus(props, controller.getSnapshot(), words).completed).toBe(5)
    await controller.submit(props, words, 'en')
    const request = props.interaction.send.mock.calls[0]![0]
    expect(request).toMatchObject({ kind: 'question', answer: { blockId: block.blockId, selectedIds: [], answers } })
    expect(blockAnswerSchema.parse(JSON.parse(JSON.stringify(request.answer)))).toEqual(request.answer)
    expect(request.labels).toEqual(['Morning', 'Walking', 'Reading', 'Swimming', '3', '0 hours', 'No'])
    controller.select(block.questions[0]!, 'evening')
    await controller.submit(props, words, 'en')
    expect(props.interaction.send).toHaveBeenCalledTimes(1)
  })
  it('uses custom text exclusively for single choice and yes/no, and alongside multiple choices', () => {
    const controller = new QuestionBlockController()
    complete(controller)
    for (const question of [block.questions[0]!, block.questions[1]!, block.questions[4]!]) controller.setFreeText(question, 'Custom answer ')
    expect(controller.getSnapshot().answers.time).toEqual({ questionId: 'time', freeText: 'Custom answer ' })
    expect(controller.getSnapshot().answers.reminder).toEqual({ questionId: 'reminder', freeText: 'Custom answer ' })
    expect(controller.getSnapshot().answers.activities?.selectedIds).toEqual(['walk', 'read'])
    controller.select(block.questions[0]!, 'morning')
    expect(controller.getSnapshot().answers.time?.freeText).toBeUndefined()
  })
  it('rejects cross-type values, unknown options, duplicate selections, and off-step numbers', () => {
    const invalid = [{ ...answers[0]!, number: 1 }, { ...answers[1]!, selectedIds: ['unknown'] }, { ...answers[2]!, number: 2.5 }, { ...answers[3]!, number: 0.05 }, { ...answers[4]!, freeText: 'Both' }]
    block.questions.forEach((question, index) => expect(isQuestionAnswered(question, invalid[index]!)).toBe(false))
    expect(isQuestionAnswered(block.questions[1]!, { questionId: 'activities', selectedIds: ['walk', 'walk'] })).toBe(false)
  })
  it('retains a slider whose decimal span equals its step through the chat parser', () => {
    const part = { type: 'block', kind: 'question', block: { ...block, questions: [{ ...block.questions[3]!, min: 0.1, max: 0.3, step: 0.2 }] } }
    expect(chatPartSchema.parse(part)).toEqual(part)
    expect(questionSliderValue(0.1, 0.3, 0.2, 1)).toBeCloseTo(0.3)
  })
  it('snaps fractional slider positions to decimal steps from a negative minimum', () => {
    expect(Array.from({ length: 7 }, (_, index) => questionSliderValue(-0.3, 0.3, 0.1, index / 6))).toEqual([-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3])
  })
  it.each([
    { min: 0.05, max: 0.25, step: 0.1, values: [0.05, 0.15, 0.25] },
    { min: -0.15, max: 0.05, step: 0.1, values: [-0.15, -0.05, 0.05] },
    { min: 1e-8, max: 3e-8, step: 1e-8, values: [1e-8, 2e-8, 3e-8] },
  ])('round trips exact tick indices for a slider starting at $min', ({ min, max, step, values }) => {
    const ticks = questionSliderTick(max, min, step)
    expect(ticks).toBe(values.length - 1)
    values.forEach((value, tick) => {
      expect(questionSliderTick(value, min, step)).toBe(tick)
      expect(questionSliderValueAtTick(min, step, tick)).toBe(value)
      expect(questionSliderValue(min, max, step, tick / ticks)).toBe(value)
    })
  })
  it('shares localized decimal formatting with answer labels', () => {
    const supplied = questionBlockSchema.parse({ ...block, questions: [{ ...block.questions[3], min: 0.05, max: 0.25, step: 0.1 }] })
    expect(formatQuestionNumber(0.15, 'pt-BR')).toBe('0,15')
    expect(formatQuestionNumber(0.00000001, 'pt-BR')).toBe('0,00000001')
    expect(questionAnswerLabels(supplied, { duration: { questionId: 'duration', number: 0.15 } }, words, 'pt-BR')).toEqual(['0,15 hours'])
  })
  it('names only the answers, and keeps the question of the answered card as its title', () => {
    const one = questionBlockSchema.parse({ ...block, title: undefined, questions: [block.questions[0]] })
    expect(questionAnswerLabels(block, Object.fromEntries(answers.map(answer => [answer.questionId, answer])), words, 'en'))
      .toEqual(['Morning', 'Walking', 'Reading', 'Swimming', '3', '0 hours', 'No'])
    expect(questionAnswerLabels(one, { time: { questionId: 'time', selectedIds: [], freeText: '  After work ' } }, words, 'en')).toEqual(['After work'])
    const answered = { text: 'You chose Morning', answered: true }
    expect(questionBlockStatus({ block: one, savedAnswer: answered }, new QuestionBlockController().getSnapshot(), words).title).toBe('When?')
    expect(questionBlockStatus({ block, savedAnswer: answered }, new QuestionBlockController().getSnapshot(), words).title).toBe('Your routine')
    expect(questionBlockStatus({ block: questionBlockSchema.parse({ ...block, title: undefined }), savedAnswer: answered }, new QuestionBlockController().getSnapshot(), words).title).toBeNull()
    expect(questionBlockStatus({ block: one, savedAnswer: { text: 'Closed', answered: false } }, new QuestionBlockController().getSnapshot(), words).title).toBeNull()
    expect(questionBlockStatus({ block: one }, new QuestionBlockController().getSnapshot(), words).title).toBeNull()
  })
  it('shows the answer that the history keeps after a reload, under the question, instead of the closed line', () => {
    const state = new QuestionBlockController().getSnapshot()
    const stored = questionBlockSchema.parse({ ...block, answer: { selectedIds: [], answers } })
    expect(questionBlockStatus({ block: stored, expired: true }, state, words, 'pt-BR'))
      .toMatchObject({ closed: 'You chose Morning, Walking, Reading, Swimming, 3, 0 hours e No', answered: true, title: 'Your routine', submitDisabled: true, closeDisabled: true })
    expect(questionBlockStatus({ block: stored, savedAnswer: { text: 'Saved', answered: true } }, state, words).closed).toBe('Saved')
    expect(questionBlockStatus({ block: questionBlockSchema.parse({ ...block, answer: { selectedIds: [] } }), expired: true }, state, words))
      .toMatchObject({ closed: 'Closed', answered: false })
    expect(chatPartSchema.parse({ type: 'block', kind: 'question', block: { ...block, answer: { answers: 'Morning' } } }))
      .toEqual({ type: 'block', kind: 'question', block })
  })
  it('retains typed answers through failures and enables only identical recovery at the limit', async () => {
    const controller = new QuestionBlockController()
    complete(controller)
    const props = { block, interaction: { ...interaction(), send: vi.fn(async () => ({ ok: false as const, status: 500 })) } }
    await controller.submit(props, words, 'en')
    props.interaction.atMessageLimit = true
    expect(questionBlockStatus(props, controller.getSnapshot(), words).submitDisabled).toBe(false)
    controller.setAnswer(block.questions[4]!, { boolean: true })
    expect(questionBlockStatus(props, controller.getSnapshot(), words).submitDisabled).toBe(true)
    expect(controller.getSnapshot().error).toBe('Error')
  })
  it.each([404, 409, 410])('locks terminal status %s and keeps saved or expired blocks closed', async status => {
    const controller = new QuestionBlockController()
    complete(controller)
    const props = { block, interaction: { ...interaction(), send: vi.fn(async () => ({ ok: false as const, status })) } }
    await controller.submit(props, words, 'en')
    expect(questionBlockStatus(props, controller.getSnapshot(), words).closed).toBe(status === 409 ? 'Answered' : 'Closed')
    expect(questionBlockStatus({ ...props, savedAnswer: { text: 'Saved', answered: true } }, controller.getSnapshot(), words).closed).toBe('Saved')
    const fresh = new QuestionBlockController()
    await fresh.submit({ ...props, expired: true }, words, 'en')
    expect(props.interaction.send).toHaveBeenCalledTimes(1)
  })
  it('compares all typed values while ignoring question and selection order for recovery', () => {
    const answer = { blockId: block.blockId, selectedIds: [], answers }
    expect(isSameBlockAnswer(answer, { ...answer, answers: [...answers].reverse().map(value => ({ ...value, ...('selectedIds' in value ? { selectedIds: [...(value.selectedIds ?? [])].reverse() } : {}) })) })).toBe(true)
    expect(isSameBlockAnswer(answer, { ...answer, answers: answers.map(value => value.questionId === 'reminder' ? { ...value, boolean: true } : value) })).toBe(false)
  })
  it('rejects malformed definitions and accepts omitted optional headings and recommendation', () => {
    expect(questionBlockSchema.safeParse({ ...block, title: undefined, intro: undefined, progress: undefined }).success).toBe(true)
    for (const questions of [[], [block.questions[0], block.questions[0]], [{ ...block.questions[2], options: [] }], [{ ...block.questions[3], step: 0.4 }], [{ ...block.questions[1], options: [{ id: 'a', label: 'A', recommended: true }, { id: 'b', label: 'B' }] }]]) {
      expect(questionBlockSchema.safeParse({ ...block, questions }).success).toBe(false)
    }
  })
})

describe('question block terminal focus', () => {
  it.each([{ ok: true as const }, { ok: false as const, status: 409 }, { ok: false as const, status: 410 }])('takes focus after its own submit settles with %o', async result => {
    const props = { block, interaction: { ...interaction(), send: vi.fn(async () => result) } }
    const controller = new QuestionBlockController()
    complete(controller)
    const flags: boolean[] = []
    controller.subscribe(() => { if (controller.getSnapshot().settled) flags.push(controller.focusWhenClosed) })
    expect(controller.focusWhenClosed).toBe(false)
    await controller.submit(props, words, 'en')
    expect(flags[0]).toBe(true)
  })
  it.each([
    { result: { ok: true as const }, moved: true, expected: false },
    { result: { ok: false as const, status: 409 }, moved: true, expected: false },
    { result: { ok: false as const, status: 410 }, moved: true, expected: false },
    { result: { ok: true as const }, moved: false, expected: true },
    { result: { ok: false as const, status: 409 }, moved: false, expected: true },
    { result: { ok: false as const, status: 410 }, moved: false, expected: true },
    { result: { ok: true as const }, moved: undefined, expected: true },
    { result: { ok: false as const, status: 409 }, moved: undefined, expected: true },
    { result: { ok: false as const, status: 410 }, moved: undefined, expected: true },
  ])('sets focusWhenClosed to $expected when focus moved away is $moved and the submit settles with $result', async ({ result, moved, expected }) => {
    const props = { block, interaction: { ...interaction(), send: vi.fn(async () => result) } }
    const controller = new QuestionBlockController()
    complete(controller)
    const flags: boolean[] = []
    controller.subscribe(() => { if (controller.getSnapshot().settled) flags.push(controller.focusWhenClosed) })
    await controller.submit(props, words, 'en', moved === undefined ? undefined : () => moved)
    expect(flags[0]).toBe(expected)
  })
  it('reads the focus predicate once, at settle, and not while the reply is still streaming', async () => {
    let finish!: (value: { ok: true }) => void
    const send = vi.fn(() => new Promise<{ ok: true }>(resolve => { finish = resolve }))
    const composerHasFocus = vi.fn(() => false)
    const controller = new QuestionBlockController()
    complete(controller)
    const pending = controller.submit({ block, interaction: { ...interaction(), send } }, words, 'en', composerHasFocus)
    composerHasFocus.mockReturnValue(true)
    expect(composerHasFocus).not.toHaveBeenCalled()
    finish({ ok: true })
    await pending
    expect(composerHasFocus).toHaveBeenCalledTimes(1)
    expect(controller.focusWhenClosed).toBe(false)
  })
  it.each([{ status: 500 }, { status: 400 }, { throws: true }, { status: 429, dailyBudgetReached: true as const }])('takes no focus after a submit that leaves the card open %o', async failure => {
    const send = vi.fn(async () => { if ('throws' in failure) throw new Error('offline'); return { ok: false as const, ...failure } })
    const props = { block, interaction: { ...interaction(), send } }
    const controller = new QuestionBlockController()
    complete(controller)
    await controller.submit(props, words, 'en')
    expect(send).toHaveBeenCalledTimes(1)
    expect(controller.focusWhenClosed).toBe(false)
  })
  it('takes no focus when the expired prop closes an open block', () => {
    const props = { block, interaction: interaction() }
    const controller = new QuestionBlockController()
    expect(questionBlockStatus({ ...props, expired: true }, controller.getSnapshot(), words).closed).toBe('Closed')
    expect(controller.focusWhenClosed).toBe(false)
  })
})

describe('question block close', () => {
  const closing = (close: NonNullable<BlockAnswerInteraction['close']>) => ({ block, interaction: { ...interaction(), close } })
  it('settles the block closed at once and calls the request once with the block id', async () => {
    const close = vi.fn<NonNullable<BlockAnswerInteraction['close']>>(async () => ({ ok: true as const }))
    const props = closing(close)
    const controller = new QuestionBlockController()
    const pending = controller.close(props, words)
    expect(questionBlockStatus(props, controller.getSnapshot(), words).closed).toBe('Closed')
    expect(controller.focusWhenClosed).toBe(false)
    await pending
    await controller.close(props, words)
    expect(close).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledWith(block.blockId)
    expect(props.interaction.send).not.toHaveBeenCalled()
    expect(controller.getSnapshot().settled).toEqual({ text: 'Closed', answered: false })
  })
  it.each([{ status: 500 }, { status: null }, { throws: true }])('reopens with the answers kept and the error after %o', async failure => {
    const close = vi.fn(async () => { if ('throws' in failure) throw new Error('offline'); return { ok: false as const, status: failure.status ?? null } })
    const props = closing(close)
    const controller = new QuestionBlockController()
    complete(controller)
    await controller.close(props, words)
    const view = questionBlockStatus(props, controller.getSnapshot(), words)
    expect(view).toMatchObject({ closed: null, status: 'Error', statusError: true, completed: 5 })
    expect(Object.keys(controller.getSnapshot().answers)).toHaveLength(5)
    expect(controller.focusWhenClosed).toBe(false)
  })
  it('settles an already answered block with its own line', async () => {
    const props = closing(async () => ({ ok: false as const, status: 409 }))
    const controller = new QuestionBlockController()
    await controller.close(props, words)
    expect(questionBlockStatus(props, controller.getSnapshot(), words).closed).toBe('Answered')
  })
  it.each([
    { block: { ...block, closedAtUtc: '2026-11-27T10:00:00Z' } },
    { block: { ...block, expiresAtUtc: '2020-01-01T00:00:00Z' } },
    { block, expired: true },
    { block, savedAnswer: { text: 'Saved', answered: true } },
  ])('renders a block closed on mount without terminal focus', supplied => {
    const props = { interaction: interaction(), ...supplied }
    const controller = new QuestionBlockController()
    expect(questionBlockStatus(props, controller.getSnapshot(), words)).toMatchObject({ closeDisabled: true, closed: supplied.savedAnswer?.text ?? 'Closed' })
    expect(controller.focusWhenClosed).toBe(false)
  })
  it('disables the close offline, while acting, and without a close request', () => {
    const state = new QuestionBlockController().getSnapshot()
    const base = closing(async () => ({ ok: true as const }))
    expect(questionBlockStatus(base, state, words).closeDisabled).toBe(false)
    expect(questionBlockStatus({ ...base, interaction: { ...base.interaction, isOnline: false } }, state, words).closeDisabled).toBe(true)
    expect(questionBlockStatus({ ...base, interaction: interaction() }, state, words).closeDisabled).toBe(true)
    expect(questionBlockStatus(base, { ...state, acting: true }, words).closeDisabled).toBe(true)
  })
  it('keeps the close available at the message limit because a close costs no message', () => {
    const base = closing(async () => ({ ok: true as const }))
    expect(questionBlockStatus({ ...base, interaction: { ...base.interaction, atMessageLimit: true, dailyBudgetReached: true } }, new QuestionBlockController().getSnapshot(), words).closeDisabled).toBe(false)
  })
})

describe('closeBlock', () => {
  const chat = () => ({ transitionMessage: vi.fn(), messages: [{ id: 'm1', role: 'assistant', content: '', timestamp: new Date(), parts: [{ type: 'block', kind: 'question', block }] }] as never })
  it.each([[{ ok: true as const }, 'Closed'], [{ ok: false as const, status: 409 }, 'Answered']])('keeps the line for %o in the chat store', async (result, text) => {
    const store = chat()
    await expect(closeBlock(store, block.blockId, async () => result, 'Closed', 'Answered')).resolves.toBe(result)
    const [, update] = store.transitionMessage.mock.calls[0]!
    expect(update({ id: 'm1' }).blockAnswers[block.blockId]).toEqual({ text, answered: false })
  })
  it('records nothing after a failure that reopens the card', async () => {
    const store = chat()
    await closeBlock(store, block.blockId, async () => ({ ok: false, status: 500 }), 'Closed', 'Answered')
    expect(store.transitionMessage).not.toHaveBeenCalled()
  })
})
