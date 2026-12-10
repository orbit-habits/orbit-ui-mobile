import type { RefObject } from 'react'
import { TextInput, type View } from 'react-native'

/** The element node method that the installed `View` type does not declare. https://reactnative.dev/docs/element-nodes */
type ElementNode = { contains: (node: unknown) => boolean }

function isElementNode(node: unknown): node is ElementNode {
  return typeof node === 'object' && node !== null && 'contains' in node && typeof node.contains === 'function'
}

/**
 * Returns a predicate that is true when a text field outside `root` holds the focus.
 * No focused field, or one inside `root`, means the focus did not leave the card, so the closed line takes it.
 */
export function focusMovedAwayFrom(root: RefObject<View | null>): () => boolean {
  return () => {
    const focused: unknown = TextInput.State.currentlyFocusedInput()
    const card: unknown = root.current
    return focused !== null && !(isElementNode(card) && card.contains(focused))
  }
}
