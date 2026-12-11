import { vi } from 'vitest'

/** Imports the real palette dialog and returns the delay of each timer that the import arms. */
export async function paletteDialogImportTimers() {
  const timer = vi.spyOn(globalThis, 'setTimeout')
  await import('@/components/command/command-palette-dialog')
  const delays = timer.mock.calls.map(([, delay]) => delay)
  timer.mockRestore()
  return delays
}
