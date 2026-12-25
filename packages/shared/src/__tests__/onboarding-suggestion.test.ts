import { describe, expect, it } from 'vitest'
import * as shared from '../utils'
import type { OnboardingSchedule } from '../utils/onboarding'
import type {
  OnboardingPersonEdit,
  OnboardingSuggestionEvent,
  OnboardingSuggestionState,
} from '../utils/onboarding-suggestion'

function exported<K extends 'createOnboardingSuggestionState' | 'onboardingSuggestionReducer' | 'onboardingUsedAiRead'>(name: K): (typeof shared)[K] {
  expect(shared[name], `the shared barrel exports ${name}`).toBeTypeOf('function')
  return shared[name]
}
const createOnboardingSuggestionState: typeof shared.createOnboardingSuggestionState = (schedule) => exported('createOnboardingSuggestionState')(schedule)
const onboardingSuggestionReducer: typeof shared.onboardingSuggestionReducer = (state, event) => exported('onboardingSuggestionReducer')(state, event)
const onboardingUsedAiRead: typeof shared.onboardingUsedAiRead = (state) => exported('onboardingUsedAiRead')(state)

const local: OnboardingSchedule = { frequencyUnit: 'Week', frequencyQuantity: 2, intervalWeeks: 1, days: [], isGeneral: false, isFlexible: false, dueTime: '09:00' }
const answered: OnboardingSchedule = { frequencyUnit: 'Day', frequencyQuantity: 1, intervalWeeks: 1, days: ['Friday'], isGeneral: false, isFlexible: false, dueTime: '07:00' }
const proposal = { schedule: answered, emoji: '📚' }
const ask: OnboardingSuggestionEvent = { type: 'ask', phrase: 'Ler', schedule: local }
const untouched = { cadence: false, dueTime: false }

function run(...events: OnboardingSuggestionEvent[]): OnboardingSuggestionState {
  return events.reduce(onboardingSuggestionReducer, createOnboardingSuggestionState(local))
}
const edit = (change: OnboardingPersonEdit): OnboardingSuggestionEvent => ({ type: 'edit', edit: change })
const answer = (revision = 1, value = proposal): OnboardingSuggestionEvent => ({ type: 'answer', revision, proposal: value })
const fail = (revision = 1): OnboardingSuggestionEvent => ({ type: 'fail', revision })
const chosenTime = edit({ kind: 'time', dueTime: '21:00' })
const chosenEmoji = edit({ kind: 'emoji', emoji: '🎯' })

describe('onboardingSuggestionReducer ask', () => {
  it('opens a read of a new phrase with the local schedule', () => {
    expect(run(ask)).toEqual({ ...createOnboardingSuggestionState(local), pending: true, revision: 1, readPhrase: 'Ler' })
  })

  it.each<[string, OnboardingSuggestionEvent[]]>([
    ['open', [ask, chosenTime]],
    ['answered', [ask, chosenTime, answer()]],
  ])('changes nothing for the same phrase while the read is %s', (_name, events) => {
    const state = run(...events)
    expect(onboardingSuggestionReducer(state, ask)).toBe(state)
  })

  it.each<[string, OnboardingSuggestionEvent[], string]>([
    ['another phrase', [], 'Correr'],
    ['the same phrase after a failed read', [fail()], 'Ler'],
  ])('resets the choices and the proposal for %s', (_name, settled, phrase) => {
    const state = run(ask, answer(), chosenTime, chosenEmoji, ...settled, { type: 'ask', phrase, schedule: answered })
    expect(state).toEqual({ ...createOnboardingSuggestionState(answered), pending: true, revision: 2, readPhrase: phrase })
  })
})

describe('onboardingSuggestionReducer edit', () => {
  it.each<[OnboardingPersonEdit, Partial<OnboardingSchedule>]>([
    [{ kind: 'toggleDay', day: 'Monday' }, { frequencyUnit: 'Day', frequencyQuantity: 1, days: ['Monday'] }],
    [{ kind: 'mode', mode: 'flexible' }, { frequencyQuantity: 3, isFlexible: true }],
    [{ kind: 'frequencyUnit', frequencyUnit: 'Month' }, { frequencyUnit: 'Month' }],
    [{ kind: 'quantity', frequencyQuantity: 5 }, { frequencyQuantity: 5 }],
    [{ kind: 'intervalWeeks', intervalWeeks: 3 }, { intervalWeeks: 3 }],
  ])('keeps the repeat of the edit %j after the answer', (change, expected) => {
    const state = run(ask, edit(change), answer())
    expect(state.schedule).toEqual({ ...local, ...expected, dueTime: '07:00' })
    expect(state.ownership).toEqual({ ...untouched, chose: { cadence: true } })
    expect(state.proposed).toBe(false)
  })

  it('takes the days of a unit edit away and ends a general habit', () => {
    const general = { ...local, days: ['Monday'], isGeneral: true }
    const state = run({ ...ask, schedule: general }, edit({ kind: 'frequencyUnit', frequencyUnit: 'Month' }))
    expect(state.schedule).toEqual({ ...local, frequencyUnit: 'Month' })
  })

  it('keeps the time the person chose and takes the repeat of the answer', () => {
    const state = run(ask, chosenTime, answer())
    expect(state.schedule).toEqual({ ...answered, dueTime: '21:00' })
    expect(state.ownership).toEqual({ ...untouched, chose: { dueTime: true } })
    expect(state.proposed).toBe(false)
  })

  it('keeps the emoji the person chose and takes the schedule of the answer', () => {
    const state = run(ask, chosenEmoji, answer())
    expect(state).toMatchObject({ emoji: '🎯', emojiProposed: false, proposed: true, schedule: answered })
    expect(state.ownership).toEqual({ ...untouched, chose: { emoji: true } })
  })

  it('removes the proposal mark of an emoji the person replaces', () => {
    expect(run(ask, answer(), chosenEmoji)).toMatchObject({ emoji: '🎯', emojiProposed: false })
  })
})

describe('onboardingSuggestionReducer answer and fail', () => {
  it('fills an untouched form and keeps the phrase of the read', () => {
    expect(run(ask, answer())).toMatchObject({
      schedule: answered, emoji: '📚', emojiProposed: true, proposed: true, pending: false, readPhrase: 'Ler',
    })
  })

  it('marks no emoji as proposed when the answer has none', () => {
    expect(run(ask, answer(1, { schedule: answered, emoji: '' }))).toMatchObject({ emoji: '', emojiProposed: false })
  })

  it('opens the controls of a failed read', () => {
    expect(run(ask, fail())).toMatchObject({ correcting: true, pending: false, readFailed: true, schedule: local })
  })

  it.each<[string, OnboardingSuggestionEvent]>([['answer', answer()], ['error', fail()]])('ignores the %s of a stale revision', (_name, event) => {
    const state = run(ask, { type: 'ask', phrase: 'Correr', schedule: local })
    expect(onboardingSuggestionReducer(state, event)).toBe(state)
  })
})

describe('onboardingSuggestionReducer drop and correct', () => {
  it('ignores the open answer and reads the same phrase again after a drop', () => {
    const dropped = run(ask, { type: 'drop' })
    expect(dropped).toMatchObject({ revision: 2, pending: false, readPhrase: null })
    expect(onboardingSuggestionReducer(dropped, answer())).toBe(dropped)
    expect(onboardingSuggestionReducer(dropped, ask)).toMatchObject({ revision: 3, pending: true })
  })

  it('keeps each answer when the same phrase is asked again after a phrase that no model reads', () => {
    const chosen = run(ask, { type: 'unread' }, { type: 'edit', edit: { kind: 'time', dueTime: '20:00' } })
    expect(chosen).toMatchObject({ pending: false, schedule: { dueTime: '20:00' } })
    expect(onboardingSuggestionReducer(chosen, ask)).toBe(chosen)
  })

  it('keeps the controls open when the answer arrives', () => {
    expect(run(ask, { type: 'correct' }, answer())).toMatchObject({ correcting: true, proposed: true })
  })
})

describe('onboardingUsedAiRead', () => {
  it.each<[string, OnboardingSuggestionEvent[], boolean]>([
    ['no answer', [ask], false],
    ['a proposed schedule', [ask, answer(1, { schedule: answered, emoji: '' })], true],
    ['only a proposed emoji', [ask, chosenTime, answer()], true],
    ['nothing of the answer', [ask, chosenTime, chosenEmoji, answer()], false],
  ])('reads %s', (_name, events, expected) => {
    expect(onboardingUsedAiRead(run(...events))).toBe(expected)
  })
})
