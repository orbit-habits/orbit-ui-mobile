/**
 * Calls `run` after the next picture is on the screen, and returns the function that stops the call.
 * The browser has already placed each element then, so a caller reads sizes and styles there and never forces a layout inside the press that changed the page.
 * https://web.dev/articles/optimize-inp#avoid_layout_thrashing
 */
export function afterPaint(run: () => void): () => void {
  let timer: number | undefined
  const frame = requestAnimationFrame(() => { timer = window.setTimeout(run, 0) })
  return () => {
    cancelAnimationFrame(frame)
    window.clearTimeout(timer)
  }
}
