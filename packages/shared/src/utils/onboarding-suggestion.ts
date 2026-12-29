import type { FrequencyUnit, HabitSetupSuggestion } from '../types/habit'
import type { HabitPhraseFormOwnership } from './habit-form-helpers'
import {
  buildOnboardingProposal,
  buildOnboardingScheduleFromPhrase,
  changeOnboardingScheduleMode,
  clampOnboardingRepeatWeeks,
  shouldRequestOnboardingSuggestion,
  toggleOnboardingScheduleDay,
  type OnboardingProposal,
  type OnboardingSchedule,
  type OnboardingScheduleMode,
} from './onboarding'
import { keepOnboardingChoices, markHabitChoice, type HabitChosenField } from './suggestion-ownership'

export interface OnboardingSuggestionState {
  schedule: OnboardingSchedule
  emoji: string
  emojiProposed: boolean
  proposed: boolean
  correcting: boolean
  pending: boolean
  /** An answer or an error counts only when it carries this number. */
  revision: number
  /** The phrase of the last read, open or settled. */
  readPhrase: string | null
  readFailed: boolean
  ownership: HabitPhraseFormOwnership
}

export type OnboardingPersonEdit =
  | { kind: 'toggleDay'; day: string }
  | { kind: 'time'; dueTime: string }
  | { kind: 'mode'; mode: OnboardingScheduleMode }
  | { kind: 'frequencyUnit'; frequencyUnit: FrequencyUnit }
  | { kind: 'quantity'; frequencyQuantity: number }
  | { kind: 'intervalWeeks'; intervalWeeks: number }
  | { kind: 'emoji'; emoji: string }

export type OnboardingSuggestionEvent =
  | { type: 'ask'; phrase: string; schedule: OnboardingSchedule }
  | { type: 'edit'; edit: OnboardingPersonEdit }
  | { type: 'answer'; revision: number; proposal: OnboardingProposal }
  | { type: 'fail'; revision: number }
  | { type: 'drop' }
  | { type: 'unread' }
  | { type: 'correct' }

export function createOnboardingSuggestionState(schedule: OnboardingSchedule): OnboardingSuggestionState {
  return {
    schedule,
    emoji: '',
    emojiProposed: false,
    proposed: false,
    correcting: false,
    pending: false,
    revision: 0,
    readPhrase: null,
    readFailed: false,
    ownership: { cadence: false, dueTime: false },
  }
}

export function onboardingUsedAiRead(state: OnboardingSuggestionState): boolean {
  return state.proposed || state.emojiProposed
}

function editSchedule(
  schedule: OnboardingSchedule,
  edit: Exclude<OnboardingPersonEdit, { kind: 'emoji' }>,
): OnboardingSchedule {
  switch (edit.kind) {
    case 'toggleDay':
      return toggleOnboardingScheduleDay(schedule, edit.day)
    case 'time':
      return { ...schedule, dueTime: edit.dueTime }
    case 'mode':
      return changeOnboardingScheduleMode(schedule, edit.mode)
    case 'frequencyUnit':
      return { ...schedule, frequencyUnit: edit.frequencyUnit, days: [], monthDays: undefined, dueDate: edit.frequencyUnit === 'Year' ? schedule.dueDate : undefined, isGeneral: false }
    case 'quantity':
      return { ...schedule, frequencyQuantity: edit.frequencyQuantity }
    case 'intervalWeeks':
      return { ...schedule, intervalWeeks: edit.intervalWeeks }
  }
}

function applyEdit(state: OnboardingSuggestionState, edit: OnboardingPersonEdit): OnboardingSuggestionState {
  const field: HabitChosenField = edit.kind === 'emoji' ? 'emoji' : edit.kind === 'time' ? 'dueTime' : 'cadence'
  const ownership = markHabitChoice(state.ownership, field)
  if (edit.kind === 'emoji') return { ...state, ownership, emoji: edit.emoji, emojiProposed: false }
  return { ...state, ownership, schedule: editSchedule(state.schedule, edit) }
}

function applyAnswer(state: OnboardingSuggestionState, proposal: OnboardingProposal): OnboardingSuggestionState {
  const { chose } = state.ownership
  return {
    ...state,
    schedule: keepOnboardingChoices(proposal.schedule, state.schedule, state.ownership),
    emoji: chose?.emoji ? state.emoji : proposal.emoji,
    emojiProposed: chose?.emoji ? state.emojiProposed : Boolean(proposal.emoji),
    proposed: !chose?.cadence && !chose?.dueTime,
    pending: false,
  }
}

/** The state of the onboarding suggestion read. A choice of the person always wins over a late answer. `drop` closes an open read, and `unread` says that no read runs: the phrase stays known, so the same phrase keeps each answer. */
export function onboardingSuggestionReducer(
  state: OnboardingSuggestionState,
  event: OnboardingSuggestionEvent,
): OnboardingSuggestionState {
  switch (event.type) {
    case 'ask':
      if (event.phrase === state.readPhrase && !state.readFailed) return state
      return {
        ...createOnboardingSuggestionState(event.schedule),
        revision: state.revision + 1,
        readPhrase: event.phrase,
        pending: true,
      }
    case 'edit':
      return applyEdit(state, event.edit)
    case 'answer':
      return event.revision === state.revision ? applyAnswer(state, event.proposal) : state
    case 'fail':
      if (event.revision !== state.revision) return state
      return { ...state, correcting: true, pending: false, readFailed: true }
    case 'drop':
      return { ...state, revision: state.revision + 1, pending: false, readPhrase: null }
    case 'unread':
      return { ...state, pending: false }
    case 'correct':
      return { ...state, correcting: true }
  }
}

export function createOnboardingPhraseActions({
  suggestionState,
  dispatchSuggestion,
  suggestion,
  locale,
  isLive,
  atLimit,
  setSentence,
  onFinishPhraseRead,
  today,
}: {
  suggestionState: OnboardingSuggestionState
  dispatchSuggestion: (event: OnboardingSuggestionEvent) => void
  suggestion: {
    available: boolean
    mutateAsync: (input: { title: string; language: 'en' | 'pt-BR' }) => Promise<HabitSetupSuggestion>
    cancel: () => void
  }
  locale: 'en' | 'pt-BR'
  isLive: boolean
  atLimit: boolean
  setSentence: (phrase: string) => void
  onFinishPhraseRead: () => void
  today?: () => string
}) {
  async function continueFromWhat(phrase: string, from: OnboardingSuggestionState = suggestionState) {
    if (!phrase.trim()) return
    const accountDate = today?.()
    const ask = { type: 'ask', phrase, schedule: clampOnboardingRepeatWeeks(buildOnboardingScheduleFromPhrase(phrase, locale, accountDate), isLive) } as const
    const { revision } = onboardingSuggestionReducer(from, ask)
    const requested = shouldRequestOnboardingSuggestion({ isLive, atLimit, available: suggestion.available })
    dispatchSuggestion(ask)
    onFinishPhraseRead()
    if (revision === from.revision) return
    if (!requested) {
      dispatchSuggestion({ type: 'unread' })
      return
    }
    try {
      const result = await suggestion.mutateAsync({ title: phrase, language: locale })
      const proposal = buildOnboardingProposal(result, phrase, locale, accountDate)
      dispatchSuggestion({ type: 'answer', revision, proposal: { ...proposal, schedule: clampOnboardingRepeatWeeks(proposal.schedule, isLive) } })
    } catch {
      dispatchSuggestion({ type: 'fail', revision })
    }
  }

  function dropSuggestion(): OnboardingSuggestionState {
    dispatchSuggestion({ type: 'drop' })
    suggestion.cancel()
    return onboardingSuggestionReducer(suggestionState, { type: 'drop' })
  }

  function dropOpenRead() {
    if (suggestionState.pending) dropSuggestion()
  }

  function editChoice(edit: OnboardingPersonEdit) {
    dispatchSuggestion({ type: 'edit', edit })
  }

  function chooseStarter(phrase: string) {
    setSentence(phrase)
    const keepsOpenRead = suggestionState.pending && suggestionState.readPhrase === phrase
    void continueFromWhat(phrase, suggestionState.pending && !keepsOpenRead ? dropSuggestion() : suggestionState)
  }

  return {
    continueFromWhat,
    dropSuggestion,
    dropOpenRead,
    editChoice,
    chooseStarter,
  }
}
