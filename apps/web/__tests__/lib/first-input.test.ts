import { expect, it, vi } from 'vitest'
import { onFirstInput } from '@/lib/first-input'

const press = () => { window.dispatchEvent(new Event('pointerdown')) }

it('starts one time, after the picture that answers the first press', async () => {
  const start = vi.fn()
  const stop = onFirstInput(start)
  press()
  press()
  expect(start).not.toHaveBeenCalled()
  await vi.waitFor(() => expect(start).toHaveBeenCalledOnce())
  stop()
})

it('starts nothing for a page that went away before the picture', async () => {
  const start = vi.fn()
  const stop = onFirstInput(start)
  press()
  stop()
  await new Promise((resolve) => setTimeout(resolve, 60))
  expect(start).not.toHaveBeenCalled()
})
