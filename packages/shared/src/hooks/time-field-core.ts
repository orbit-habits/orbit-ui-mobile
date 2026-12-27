import type { Time24 } from '../contracts/forms'
import {
  commitTimeFieldPickerDraft,
  initialTimeFieldPickerDraft,
  presentTimeFieldValue,
  readCompleteTypedTime,
  readTypedTime,
  reconcileTimeFieldInput,
} from '../utils/time-field'
import type { TimeParts } from '../utils/time-parts'
import type { StateHook, StateSetter } from './state-adapter'

type HourCycle = 'h23' | 'h12'

/** What reading a typed hour in full gave: nothing changed, a new hour, or a text that is no hour and stays in its field. */
export type TypedTimeReading = 'ready' | 'changed' | 'invalid'

const READING_WEIGHT: Record<TypedTimeReading, number> = { ready: 0, changed: 1, invalid: 2 }
const openDrafts = new Set<{ current: () => TypedTimeReading }>()

/**
 * Reads every hour that a person is still typing, as when they leave its field. A phone keeps the keyboard open on a tap, so Continue, Add and Save call this first.
 * They stop on `invalid`. A handler that reads its values from the last render also stops on `changed`, because the new hour reaches it only on the next render.
 */
export function settleTypedTimes(): TypedTimeReading {
  let reading: TypedTimeReading = 'ready'
  for (const draft of [...openDrafts]) {
    const next = draft.current()
    if (READING_WEIGHT[next] > READING_WEIGHT[reading]) reading = next
  }
  return reading
}

export interface TimeFieldAdapters {
  useState: StateHook
  useRef: <Value>(initial: Value) => { current: Value }
  useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
}

export interface TimeFieldInput {
  value: Time24 | ''
  hourCycle: HourCycle
  disabled: boolean
  onChange: (value: Time24) => void
  onClear?: (() => void) | undefined
  onTyping?: (() => void) | undefined
  /** Runs its action after the sheet of the picker is closed. */
  closeSheet: (afterClose: () => void) => void
}

export interface TimeFieldState {
  inputValue: string
  /** True when the person left a text that is no hour. The field shows how to write it, and the text stays. */
  invalid: boolean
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

interface InputDraft { text: string; hourCycle: HourCycle; from: Time24 | '' }

/** The typed text and the picker of a time field. While the person types, only a complete hour is saved. The whole text is read when they leave the field. */
export function createUseTimeField({ useState, useRef, useEffect }: TimeFieldAdapters) {
  return function useTimeField({ value, hourCycle, disabled, onChange, onClear, onTyping, closeSheet }: TimeFieldInput): TimeFieldState {
    const presentedValue = presentTimeFieldValue(value, hourCycle)
    const [inputDraft, setInputDraft] = useState<InputDraft | null>(null)
    const [invalid, setInvalid] = useState(false)
    const previousHourCycle = useRef(hourCycle)
    if (inputDraft && inputDraft.hourCycle !== hourCycle) {
      const reconciledDraft = reconcileTimeFieldInput(inputDraft.text, inputDraft.hourCycle, hourCycle, inputDraft.from)
      setInputDraft({ ...inputDraft, text: reconciledDraft.draft, hourCycle })
    }
    const inputValue = inputDraft?.text ?? presentedValue

    useEffect(() => {
      if (previousHourCycle.current === hourCycle) return
      previousHourCycle.current = hourCycle
      const parsed = readCompleteTypedTime(inputValue, hourCycle, value)
      if (!disabled && parsed && parsed !== value) onChange(parsed)
    }, [hourCycle, inputValue, value, onChange, disabled])
    const [open, setOpen] = useState(false)
    const [pickerDraft, setPickerDraft] = useState<TimeParts>({ hour24: 9, minute: 0 })

    function readDraft(): TypedTimeReading {
      if (!inputDraft) return 'ready'
      if (inputDraft.text.trim() === '') {
        setInputDraft(null)
        if (disabled || value === '' || !onClear) return 'ready'
        onClear()
        return 'changed'
      }
      const parsed = readTypedTime(inputDraft.text, hourCycle, inputDraft.from)
      if (!parsed) {
        setInvalid(true)
        return 'invalid'
      }
      setInputDraft(null)
      if (disabled || parsed === value) return 'ready'
      onChange(parsed)
      return 'changed'
    }

    const reader = useRef(readDraft)
    reader.current = readDraft
    const typing = inputDraft !== null
    useEffect(() => {
      if (!typing) return
      openDrafts.add(reader)
      return () => { openDrafts.delete(reader) }
    }, [typing])

    return {
      inputValue,
      invalid,
      open,
      setOpen,
      pickerDraft,
      setPickerDraft,
      beginTyping: () => { if (!inputDraft) setInputDraft({ text: presentedValue, hourCycle, from: value }) },
      changeText: (text) => {
        const from = inputDraft?.from ?? value
        setInputDraft({ text, hourCycle, from })
        setInvalid(false)
        onTyping?.()
        if (text.trim() === '') {
          if (!disabled && value !== '') onClear?.()
          return
        }
        const parsed = readCompleteTypedTime(text, hourCycle, from)
        if (parsed && parsed !== value) onChange(parsed)
      },
      finishTyping: () => { readDraft() },
      clearField: () => {
        if (inputDraft) setInputDraft({ text: '', hourCycle, from: inputDraft.from })
        setInvalid(false)
        onClear?.()
      },
      openPicker: () => {
        setPickerDraft(initialTimeFieldPickerDraft(value, new Date()))
        setOpen(true)
      },
      applyDraft: () => {
        closeSheet(() => {
          setOpen(false)
          setInputDraft(null)
          setInvalid(false)
          onChange(commitTimeFieldPickerDraft(pickerDraft))
        })
      },
    }
  }
}

export interface AfterTypedTimesAdapters {
  useState: StateHook
  useRef: <Value>(initial: Value) => { current: Value }
  useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
}

/** The press of a Save that reads every open typed hour first. When an hour changed, the action runs after the render that holds it, so it never saves the old hour. */
export function createUseAfterTypedTimes({ useState, useRef, useEffect }: AfterTypedTimesAdapters) {
  return function useAfterTypedTimes(action: () => void): () => void {
    const [presses, setPresses] = useState(0)
    const latest = useRef(action)
    latest.current = action
    useEffect(() => { if (presses > 0) latest.current() }, [presses])
    return () => {
      const reading = settleTypedTimes()
      if (reading === 'changed') setPresses((count) => count + 1)
      else if (reading === 'ready') action()
    }
  }
}
