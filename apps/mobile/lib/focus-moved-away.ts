import type { RefObject } from 'react'
import { TextInput, type HostInstance, type View } from 'react-native'

/**
 * Returns a predicate that is true when a text field outside `root` holds the focus.
 * No focused field, or one inside `root`, means the focus did not leave the card, so the closed line takes it.
 */
export function focusMovedAwayFrom(root: RefObject<View | null>): () => boolean {
  return () => {
    // WHY: TextInput.d.ts types this return as non-null, but TextInputState.js returns null when no field has the focus https://github.com/facebook/react-native/blob/main/packages/react-native/Libraries/Components/TextInput/TextInputState.js
    const focused = TextInput.State.currentlyFocusedInput() as HostInstance | null
    return focused !== null && !root.current?.contains(focused)
  }
}
