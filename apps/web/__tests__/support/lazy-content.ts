import { act } from '@testing-library/react'
import { vi } from 'vitest'

/** Tells if a module import has settled one macrotask after the call, so a test can prove that a wait covered the import. */
export async function settlesInOneTask(load: Promise<unknown>) {
  let settled = false
  void load.then(() => { settled = true }, () => { settled = true })
  await new Promise((resolve) => setTimeout(resolve, 0))
  return settled
}

export async function waitForLazyContent(ready?: Promise<unknown>) {
  await act(async () => {
    await ready
    await vi.dynamicImportSettled()
  })
}
