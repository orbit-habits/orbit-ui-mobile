import type { UpdateGoalProgressRequest } from '../types/goal'
import { MAX_GOAL_PROGRESS_NOTE_LENGTH } from '../validation/constants'
import { validateGoalProgressInput } from '../utils/goal-form'
import { goalAmountText, readTypedNumber } from '../utils/goal-amount'

export interface GoalProgressEntryState {
  initialText: string
  value: string
  note: string
  submitted: boolean
  focusRequest: number
  noteFocusRequest: number
  busy: boolean
  failure: unknown
}

type GoalProgressEntryAction =
  | { type: 'value'; value: string }
  | { type: 'note'; note: string }
  | { type: 'invalid'; field?: 'note' }
  | { type: 'begin' }
  | { type: 'failure'; failure: unknown }
  | { type: 'finish' }

export function createGoalProgressEntry(initialValue: number, locale = 'en'): GoalProgressEntryState {
  const text = goalAmountText(initialValue, locale)
  return { initialText: text, value: text, note: '', submitted: false, focusRequest: 0, noteFocusRequest: 0, busy: false, failure: null }
}

export function reduceGoalProgressEntry(state: GoalProgressEntryState, action: GoalProgressEntryAction): GoalProgressEntryState {
  switch (action.type) {
    case 'value': return { ...state, value: action.value }
    case 'note': return { ...state, note: action.note }
    case 'invalid': return action.field === 'note'
      ? { ...state, submitted: true, noteFocusRequest: state.noteFocusRequest + 1 }
      : { ...state, submitted: true, focusRequest: state.focusRequest + 1 }
    case 'begin': return { ...state, submitted: true, busy: true, failure: null }
    case 'failure': return { ...state, failure: action.failure }
    case 'finish': return { ...state, busy: false }
  }
}

export function getGoalProgressEntryRequest(value: string, note: string, targetValue: number, locale: string): { errorKey: string; errorField?: 'note'; request: null } | { errorKey: null; request: UpdateGoalProgressRequest } {
  const amount = readTypedNumber(value, locale)
  const errorKey = validateGoalProgressInput(value, locale)
  if (errorKey || amount === null) return { errorKey: errorKey ?? 'goals.form.progressValueInvalid', request: null }
  const trimmedNote = note.trim()
  if (trimmedNote.length > MAX_GOAL_PROGRESS_NOTE_LENGTH) return { errorKey: 'goals.form.progressNoteTooLong', errorField: 'note', request: null }
  return { errorKey: null, request: { currentValue: Math.min(amount, targetValue), note: trimmedNote || undefined } }
}

export interface GoalProgressEntryAdapters {
  useReducer: (reducer: typeof reduceGoalProgressEntry, initialValue: number, create: (initialValue: number) => GoalProgressEntryState) => [GoalProgressEntryState, (action: GoalProgressEntryAction) => void]
  useRef: <Value>(initial: Value) => { current: Value }
}

export interface GoalProgressEntry extends GoalProgressEntryState {
  submit: () => Promise<boolean>
  setValue: (value: string) => void
  setNote: (note: string) => void
  errorKey: string | null
  noteErrorKey: string | null
  exceedsTarget: boolean
  isDirty: boolean
}

export function createUseGoalProgressEntry({ useReducer, useRef }: GoalProgressEntryAdapters) {
  return function useGoalProgressEntry(initialValue: number, targetValue: number, save: (request: UpdateGoalProgressRequest) => Promise<unknown>, refetchDetail: () => Promise<unknown>, locale: string): GoalProgressEntry {
    const [draft, dispatch] = useReducer(reduceGoalProgressEntry, initialValue, (value) => createGoalProgressEntry(value, locale))
    const pending = useRef(false)
    const parsed = getGoalProgressEntryRequest(draft.value, draft.note, targetValue, locale)

    const noteInvalid = 'errorField' in parsed && parsed.errorField === 'note'

    async function submit(): Promise<boolean> {
      if (pending.current) return false
      if (!parsed.request) {
        dispatch({ type: 'invalid', field: noteInvalid ? 'note' : undefined })
        return false
      }
      pending.current = true
      dispatch({ type: 'begin' })
      try {
        await save(parsed.request)
        void refetchDetail()
        return true
      } catch (failure: unknown) {
        dispatch({ type: 'failure', failure })
        pending.current = false
        dispatch({ type: 'finish' })
        return false
      }
    }

    return {
      ...draft, submit,
      setValue: (value: string) => dispatch({ type: 'value', value }),
      setNote: (note: string) => dispatch({ type: 'note', note }),
      errorKey: draft.submitted && !noteInvalid ? parsed.errorKey : null,
      noteErrorKey: draft.submitted && noteInvalid ? parsed.errorKey : null,
      exceedsTarget: (readTypedNumber(draft.value, locale) ?? 0) > targetValue,
      isDirty: draft.value !== draft.initialText || draft.note.trim().length > 0,
    }
  }
}
