import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { Sheet } from '@/components/ui/sheet'

const nextFrame = () => act(() => new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()) }))

it('opens a sheet with no measure for its drag inside the press, and a pull down closes the sheet that is on the screen', async () => {
  const depth = Error.stackTraceLimit
  Error.stackTraceLimit = 80
  const measures: string[] = []
  const native = Element.prototype.getBoundingClientRect
  const measure = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    measures.push(new Error('measure').stack ?? '')
    return native.call(this)
  })
  const closed = vi.fn()

  render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><Sheet title="Options" onClose={closed}><p>Body</p></Sheet></NextIntlClientProvider>)
  expect(measures.filter((stack) => /framer-motion/.test(stack))).toEqual([])
  measure.mockRestore()
  Error.stackTraceLimit = depth

  expect(screen.getByRole('dialog', { name: 'Options' })).toBeInTheDocument()
  const grabber = document.querySelector('.orbit-sheet-grabber-target')!
  await waitFor(async () => {
    fireEvent.pointerDown(grabber, { isPrimary: true, button: 0, clientX: 10, clientY: 10 })
    for (const clientY of [60, 160, 320]) {
      fireEvent.pointerMove(window, { isPrimary: true, clientX: 10, clientY })
      await nextFrame()
    }
    fireEvent.pointerUp(window, { isPrimary: true, clientX: 10, clientY: 320 })
    await nextFrame()
    expect(closed).toHaveBeenCalled()
  })
})
