/** Runs `start` one time, with the first input of the person: code that only an action needs then never delays the first page. The returned function stops the wait. */
export function onFirstInput(start: () => void) {
  const inputs = new AbortController()
  const run = () => {
    inputs.abort()
    start()
  }
  for (const input of ['pointermove', 'pointerdown', 'keydown'] as const) window.addEventListener(input, run, { signal: inputs.signal, passive: true })
  return () => inputs.abort()
}
