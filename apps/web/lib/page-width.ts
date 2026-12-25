let width: number | null = null

function watch() {
  if (typeof ResizeObserver === 'undefined') return
  new ResizeObserver(([entry]) => { width = entry!.contentRect.width }).observe(document.documentElement)
}

if (typeof document !== 'undefined') watch()

/**
 * The width of the page without its scroll bar. It comes from the last layout of the browser, so a menu that opens reads it and never forces a layout of its own.
 * https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver
 */
export function pageWidth(): number {
  return width ?? document.documentElement.clientWidth
}
