import type { Time24 } from '../contracts/forms'
import {
  changeTimeFieldInput,
  commitTimeFieldPickerDraft,
  initialTimeFieldPickerDraft,
  parseTypedTimeFieldValue,
  presentTimeFieldValue,
  reconcileTimeFieldInput,
} from '../utils/time-field'
import type { TimeParts } from '../utils/time-parts'
import type { StateHook, StateSetter } from './state-adapter'

type HourCycle = 'h23' | 'h12'

export interface TimeFieldAdapters {
  useState: StateHook
  useRef: <Value>(initial: Value) => { current: Value }
  useEffect: (effect: () => void, dependencies: readonly unknown[]) => void
}

export interface TimeFieldInput {
  value: Time24 | ''
  hourCycle: HourCycle
  disabled: boolean
  commitOnBlur: boolean
  commitTypedClearOnBlur: boolean
  onChange: (value: Time24) => void
  onClear?: (() => void) | undefined
  onTyping?: (() => void) | undefined
  /** Runs its action after the sheet of the picker is closed. */
  closeSheet: (afterClose: () => void) => void
}

export interface TimeFieldState {
  inputValue: string
  open: boolean
  setOpen: StateSetter<boolean>
  pickerDraft: TimeParts
  setPickerDraft: StateSetter<TimeParts>
  beginTyping: () => void
  changeText: (text: string) => void
  finishTyping: () => void
  /** Empties the field from its clear button, also while the person types. */
  clearField: () => void
  openPicker: () => void
  applyDraft: () => void
}

/** The typed text and the picker of a time field. */
export function createUseTimeField({ useState, useRef, useEffect }: TimeFieldAdapters) {
  return function useTimeField({ value, hourCycle, disabled, commitOnBlur, commitTypedClearOnBlur, onChange, onClear, onTyping, closeSheet }: TimeFieldInput): TimeFieldState {
    const presentedValue = presentTimeFieldValue(value, hourCycle)
    const [inputDraft, setInputDraft] = useState<{ text: string; hourCycle: HourCycle } | null>(null)
    const previousHourCycle = useRef(hourCycle)
    const pendingCommit = useRef(false)
    if (inputDraft && inputDraft.hourCycle !== hourCycle) {
      const reconciledDraft = reconcileTimeFieldInput(inputDraft.text, inputDraft.hourCycle, hourCycle)
      setInputDraft({ text: reconciledDraft.draft, hourCycle })
    }
    const inputValue = inputDraft?.text ?? presentedValue

    useEffect(() => {
      if (previousHourCycle.current === hourCycle) return
      previousHourCycle.current = hourCycle
      const parsed = parseTypedTimeFieldValue(inputValue, hourCycle)
      if (!disabled && !commitOnBlur && parsed && parsed !== value) onChange(parsed)
    }, [hourCycle, inputValue, value, onChange, disabled, commitOnBlur])
    const [open, setOpen] = useState(false)
    const [pickerDraft, setPickerDraft] = useState<TimeParts>({ hour24: 9, minute: 0 })

    return {
      inputValue,
      open,
      setOpen,
      pickerDraft,
      setPickerDraft,
      beginTyping: () => setInputDraft({ text: presentedValue, hourCycle }),
      changeText: (text) => {
        const change = changeTimeFieldInput(text, inputValue, hourCycle)
        setInputDraft({ text: change.draft, hourCycle })
        pendingCommit.current = true
        onTyping?.()
        if (change.clear) {
          if (!commitTypedClearOnBlur) onClear?.()
          return
        }
        if (!commitOnBlur && change.parsed) onChange(change.parsed)
      },
      finishTyping: () => {
        const parsed = parseTypedTimeFieldValue(inputValue, hourCycle)
        if (!disabled && commitOnBlur && pendingCommit.current && parsed) onChange(parsed)
        pendingCommit.current = false
        if (!disabled && commitTypedClearOnBlur && inputDraft?.text === '') onClear?.()
        setInputDraft(null)
      },
      clearField: () => {
        pendingCommit.current = false
        if (inputDraft) setInputDraft({ text: '', hourCycle })
        onClear?.()
      },
      openPicker: () => {
        setPickerDraft(initialTimeFieldPickerDraft(value, new Date()))
        setOpen(true)
      },
      applyDraft: () => {
        closeSheet(() => {
          setOpen(false)
          pendingCommit.current = false
          setInputDraft(null)
          onChange(commitTimeFieldPickerDraft(pickerDraft))
        })
      },
    }
  }
}
