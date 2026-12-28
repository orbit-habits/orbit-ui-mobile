type OverlayCloseReason =
  | 'backdrop'
  | 'close-button'
  | 'navigation'
  | 'system-back'

interface OverlayEntry {
  id: string
  dismiss: (reason: OverlayCloseReason) => boolean
}

const overlayStack: OverlayEntry[] = []
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of listeners) listener()
}

/** Calls `listener` each time a layer opens or closes. Gives the function that stops it. */
export function subscribeOverlayStack(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function hasOpenOverlay(): boolean {
  return overlayStack.length > 0
}

function getOverlayIndex(id: string): number {
  return overlayStack.findIndex((entry) => entry.id === id)
}

export function registerOverlay(entry: OverlayEntry): void {
  const index = getOverlayIndex(entry.id)
  if (index >= 0) {
    overlayStack[index] = entry
    return
  }

  overlayStack.push(entry)
  notify()
}

export function unregisterOverlay(id: string): void {
  const index = getOverlayIndex(id)
  if (index >= 0) {
    overlayStack.splice(index, 1)
    notify()
  }
}

export function isTopOverlay(id: string): boolean {
  return overlayStack.at(-1)?.id === id
}

export function dismissTopOverlay(reason: OverlayCloseReason): boolean {
  const topOverlay = overlayStack.at(-1)
  if (!topOverlay) return false
  return topOverlay.dismiss(reason)
}
