import type { RefObject } from 'react'
import type { TextInput } from 'react-native'

const composerInputs = new Set<RefObject<TextInput | null>>()

/** Registers a mounted composer input and returns a cleanup that removes it. */
export function registerComposerInput(input: RefObject<TextInput | null>): () => void {
  composerInputs.delete(input)
  composerInputs.add(input)
  return () => { composerInputs.delete(input) }
}

/** Moves focus to the most recently mounted composer input. */
export function focusComposerInput(): void {
  const inputs = [...composerInputs]
  inputs[inputs.length - 1]?.current?.focus()
}
