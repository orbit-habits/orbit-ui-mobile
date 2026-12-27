import { Keyboard, TextInput, type HostInstance } from 'react-native'

let focusedField: object | null = null

export function markFieldFocused(field: object) {
  focusedField = field
}

export function markFieldBlurred(field: object) {
  if (focusedField === field) focusedField = null
}

export function isFieldFocused() {
  return focusedField !== null
}

export function currentFocusedInput(): HostInstance | null {
  // WHY: TextInput.d.ts types currentlyFocusedInput as non-null, and partial test mocks omit TextInput.State https://github.com/facebook/react-native/blob/main/packages/react-native/Libraries/Components/TextInput/TextInputState.js
  const state = (TextInput as { State?: { currentlyFocusedInput?: () => HostInstance | null | undefined } } | undefined)?.State
  return state?.currentlyFocusedInput?.() ?? null
}

export function dismissFocusedInput() {
  currentFocusedInput()?.blur()
  const keyboard = Keyboard as { dismiss?: () => void } | undefined
  keyboard?.dismiss?.()
}

export function blurFocusedInputIfSame(target: HostInstance | null) {
  const current = currentFocusedInput()
  if (target !== null && current !== null && (current === target || target.contains(current))) {
    dismissFocusedInput()
  }
}
