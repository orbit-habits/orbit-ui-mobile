const callbacks = new WeakMap<Element, Set<() => void>>()
let shared: ResizeObserver | null = null

function observer() {
  shared ??= new ResizeObserver((entries) => {
    for (const { target } of entries) callbacks.get(target)?.forEach((run) => run())
  })
  return shared
}

/**
 * Calls `onResize` when `element` changes size, with one `ResizeObserver` for the whole page, so a long list of texts does not make one observer for each text.
 * It returns the function that stops the watch.
 * https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver
 */
export function observeResize(element: Element, onResize: () => void): () => void {
  const runs = callbacks.get(element) ?? new Set<() => void>()
  if (runs.size === 0) {
    callbacks.set(element, runs)
    observer().observe(element)
  }
  runs.add(onResize)
  return () => {
    runs.delete(onResize)
    if (runs.size > 0) return
    callbacks.delete(element)
    shared?.unobserve(element)
  }
}
