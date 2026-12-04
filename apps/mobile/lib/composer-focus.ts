import type { RefObject } from 'react'
import { TextInput } from 'react-native'

const composerInputs = new Set<RefObject<TextInput | null>>()

/** Registers a mounted composer input and returns a cleanup that removes it. */
export function registerComposerInput(input: RefObject<TextInput | null>): () => void {
  composerInputs.delete(input)
  composerInputs.add(input)
  return () => { composerInputs.delete(input) }
}

/** True when a registered composer input holds the focus. A mounted card input never counts, because it blurs when it unmounts. */
export function composerInputHasFocus(): boolean {
  const focused: unknown = TextInput.State.currentlyFocusedInput()
  return focused !== null && [...composerInputs].some(input => Object.is(input.current, focused))
}

/** Moves focus to the most recently mounted composer input. */
export function focusComposerInput(): void {
  const inputs = [...composerInputs]
  inputs.at(-1)?.current?.focus()
}
