import { useEffect, useSyncExternalStore } from 'react'

const FALLBACK_MS = 2500
const listeners = new Set<() => void>()
let shown = false

/** The first page of a cold start calls this when it is on the screen, so the bar and the page appear in one frame. */
export function markFirstPageShown() {
  if (shown) return
  shown = true
  listeners.forEach((listener) => listener())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** False until the first page stands on the screen. A page that never reports leaves the bar hidden for at most 2.5 s. */
export function useFirstPageShown(): boolean {
  useEffect(() => {
    if (shown) return undefined
    const timer = setTimeout(markFirstPageShown, FALLBACK_MS)
    return () => clearTimeout(timer)
  }, [])
  return useSyncExternalStore(subscribe, () => shown, () => true)
}
