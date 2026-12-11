import type { RefObject } from 'react'

/**
 * Returns a predicate that is true when focus already sits on an element outside `root`.
 * Focus on the body or inside `root` means the Send button held it, so the closed line takes it.
 */
export function focusMovedAwayFrom(root: RefObject<HTMLElement | null>): () => boolean {
  return () => {
    const active = document.activeElement
    return active instanceof Element && active !== document.body && !(root.current?.contains(active) ?? false)
  }
}
