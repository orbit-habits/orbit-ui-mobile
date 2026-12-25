import { act } from '@testing-library/react'

/**
 * Stands in for the layout of the browser, which jsdom does not have: `layout()` reports each element that is newly watched,
 * as a browser does after it places the element and before it paints. Call it one time for each file, before the first render.
 * https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver
 */
export function installLayoutStep(): () => void {
  const waiting = new Map<ResizeObserver, { report: ResizeObserverCallback; targets: Set<Element> }>()
  globalThis.ResizeObserver = class implements ResizeObserver {
    constructor(report: ResizeObserverCallback) { waiting.set(this, { report, targets: new Set() }) }
    observe(target: Element) { waiting.get(this)!.targets.add(target) }
    unobserve(target: Element) { waiting.get(this)!.targets.delete(target) }
    disconnect() { waiting.get(this)!.targets.clear() }
  }
  return () => act(() => {
    for (const [observer, { report, targets }] of waiting) {
      const entries = [...targets].filter((target) => target.isConnected).map((target) => {
        const contentRect = target.getBoundingClientRect()
        return { target, contentRect, borderBoxSize: [{ inlineSize: contentRect.width, blockSize: contentRect.height }] as readonly ResizeObserverSize[] } as ResizeObserverEntry
      })
      targets.clear()
      if (entries.length > 0) report(entries, observer)
    }
  })
}
