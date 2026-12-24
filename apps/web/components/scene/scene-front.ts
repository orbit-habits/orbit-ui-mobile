const waiting = new Map<object, number>()
const watchers = new Set<() => void>()

function tell() {
  for (const watcher of watchers) watcher()
}

export function watchFront(watcher: () => void) {
  watchers.add(watcher)
  return () => { watchers.delete(watcher) }
}

/** One Orbit is on the screen at a time: the one of the layer on top, and the last one of that layer. */
export function isFront(owner: object) {
  let front: object | null = null
  let top = -Infinity
  for (const [each, layer] of waiting) {
    if (layer < top) continue
    front = each
    top = layer
  }
  return front === owner
}

/** Puts a scene in the line for the front. The answer takes it out. */
export function enterScene(owner: object, layer: number) {
  waiting.set(owner, layer)
  tell()
  return () => {
    waiting.delete(owner)
    tell()
  }
}
