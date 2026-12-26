import { flushSync } from 'react-dom'

const callbacks = new WeakMap<Element, Set<() => void>>()
let shared: ResizeObserver | null = null

function observer() {
  shared ??= new ResizeObserver((entries) => {
    flushSync(() => {
      for (const { target } of entries) callbacks.get(target)?.forEach((run) => run())
    })
  })
  return shared
}

/**
 * Drops the page's observer, so the next watch builds one from the `ResizeObserver` of that moment.
 * A test that replaces `ResizeObserver` calls it, because the observer of an earlier test would otherwise stay for the whole file.
 */
export function resetSharedResizeObserver(): void {
  shared?.disconnect()
  shared = null
}

/**
 * Calls `onResize` when `element` changes size, with one `ResizeObserver` for the whole page, so a long list of texts does not make one observer for each text.
 * The first call comes after the browser places the element and before it paints, so a caller reads sizes there and never forces a layout of its own.
 * It returns the function that stops the watch.
 * https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver
 */
export function observeResize(element: Element, onResize: () => void): () => void {
  const runs = callbacks.get(element) ?? new Set<() => void>()
  callbacks.set(element, runs)
  runs.add(onResize)
  observer().unobserve(element)
  observer().observe(element)
  return () => {
    runs.delete(onResize)
    if (runs.size > 0) return
    callbacks.delete(element)
    shared?.unobserve(element)
  }
}
