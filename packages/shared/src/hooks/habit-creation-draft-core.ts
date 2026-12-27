import type { HabitFormData } from '../validation/habit-form'
import { buildHabitCreationDraft, type HabitCreationDraft } from '../utils/creation-draft-storage'
import type { HabitFlowAnswers } from '../utils/habit-flow'
import type { HabitPhraseFormOwnership } from '../utils/habit-form-helpers'

export interface HabitCreationFlowDraftState {
  answers: HabitFlowAnswers
  deliberateType: 'task' | 'habit' | null
}

export const EMPTY_HABIT_CREATION_FLOW_STATE: HabitCreationFlowDraftState = { answers: { when: false, time: false }, deliberateType: null }

export interface HabitCreationDraftSaveInput {
  open: boolean
  usesDraft: boolean
  accountId: string | null
  saved: boolean
  /** The date the screen opened with: a draft that holds only this date holds nothing. */
  baselineDueDate: string
  form: { getValues: () => Partial<HabitFormData>; watch: (callback: () => void) => unknown }
  readSubHabits: () => readonly { value: string }[]
  tags: { selectedTagIds: string[]; newTagName: string }
  selectedGoalIds: string[]
  reminderTimes: number[]
  pendingChecklistItem: string
  reminderWasManuallyToggled: boolean
  phraseOwnership: { current: HabitPhraseFormOwnership }
  write: (accountId: string, draft: HabitCreationDraft, baselineDueDate: string) => void
}

export interface HabitCreationDraftSave {
  /** Puts the answers and the chosen type of the guided flow in place without a save, for a reset or a restored draft. */
  setFlowState: (state: HabitCreationFlowDraftState) => void
  /** Saves for this account only from now on: the screen calls it once the draft of the account is in place. */
  saveFor: (accountId: string | null) => void
  /** Stops saving until the next `saveFor`, so a reset or a close never writes an empty draft over the kept one. */
  stop: () => void
  onFlowStateChange: (state: HabitCreationFlowDraftState) => void
  onPhraseOwnershipChange: (ownership: HabitPhraseFormOwnership) => void
}

type Ref<Value> = { current: Value }

/**
 * Keeps the habit that a person is creating on the device after each change, so a reload or a restart of the app opens it again.
 * Android names local persistence for the state that the system drops with the process: https://developer.android.com/topic/libraries/architecture/saving-states
 */
export function createUseHabitCreationDraftSave({ useRef, useEffect, useCallback, useMemo }: {
  useRef: <Value>(initial: Value) => Ref<Value>
  useMemo: <Value>(calculate: () => Value, dependencies: readonly unknown[]) => Value
  useEffect: (effect: () => void | (() => void), dependencies?: readonly unknown[]) => void
  useCallback: <Fn extends (...args: never[]) => unknown>(fn: Fn, dependencies: readonly unknown[]) => Fn
}) {
  return function useHabitCreationDraftSave(input: HabitCreationDraftSaveInput): HabitCreationDraftSave {
    const latest = useRef(input)
    const flowState = useRef<HabitCreationFlowDraftState>(EMPTY_HABIT_CREATION_FLOW_STATE)
    const saveAccount = useRef<string | null>(null)
    const lastWritten = useRef<string | null>(null)
    const saveNow = useCallback(() => {
      const current = latest.current
      if (!current.open || !current.usesDraft || !current.accountId || saveAccount.current !== current.accountId || current.saved) return
      const draft = buildHabitCreationDraft({
        values: current.form.getValues(), subHabits: current.readSubHabits(), tags: current.tags, selectedGoalIds: current.selectedGoalIds,
        reminderTimes: current.reminderTimes, pendingChecklistItem: current.pendingChecklistItem, flow: flowState.current,
        reminderWasManuallyToggled: current.reminderWasManuallyToggled, phraseOwnership: current.phraseOwnership.current,
      })
      const serialized = JSON.stringify(draft)
      if (serialized === lastWritten.current) return
      lastWritten.current = serialized
      current.write(current.accountId, draft, current.baselineDueDate)
    }, [])
    useEffect(() => {
      latest.current = input
      saveNow()
    })
    const { form, open, usesDraft } = input
    useEffect(() => {
      if (!open || !usesDraft) return
      const subscription = form.watch(saveNow) as { unsubscribe?: () => void } | undefined
      return () => subscription?.unsubscribe?.()
    }, [form, open, usesDraft, saveNow])
    const saveFor = useCallback((accountId: string | null) => { saveAccount.current = accountId }, [])
    const stop = useCallback(() => {
      saveAccount.current = null
      lastWritten.current = null
    }, [])
    const onFlowStateChange = useCallback((state: HabitCreationFlowDraftState) => {
      flowState.current = state
      saveNow()
    }, [saveNow])
    const onPhraseOwnershipChange = useCallback((ownership: HabitPhraseFormOwnership) => {
      latest.current.phraseOwnership.current = ownership
      saveNow()
    }, [saveNow])
    const setFlowState = useCallback((state: HabitCreationFlowDraftState) => { flowState.current = state }, [])
    return useMemo(() => ({ setFlowState, saveFor, stop, onFlowStateChange, onPhraseOwnershipChange }), [setFlowState, saveFor, stop, onFlowStateChange, onPhraseOwnershipChange])
  }
}
