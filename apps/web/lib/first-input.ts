import { afterPaint } from '@/lib/after-paint'

/** Runs `start` one time, after the picture that answers the first input of the person: code that only an action needs then never delays the first page, and never delays the first press either. The returned function stops the wait. */
export function onFirstInput(start: () => void) {
  const inputs = new AbortController()
  let stopStart = () => {}
  const run = () => {
    inputs.abort()
    stopStart = afterPaint(start)
  }
  for (const input of ['pointermove', 'pointerdown', 'keydown'] as const) window.addEventListener(input, run, { signal: inputs.signal, passive: true })
  return () => {
    inputs.abort()
    stopStart()
  }
}
