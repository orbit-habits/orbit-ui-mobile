import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { Scene } from '@/components/scene/scene'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function watchReads() {
  const reads: string[] = []
  const computeStyle = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    reads.push('style')
    return computeStyle(element, pseudo)
  })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => { reads.push('width'); return 390 })
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => { reads.push('height'); return 844 })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => { reads.push('box'); return new DOMRect(26, 400, 300, 40) })
  return reads
}

const page = (spec: Partial<SceneSpec> = {}) => (
  <main data-screen=""><h1 data-scene="title">Today</h1><Scene spec={{ act: 'perch', options: { target: 'title' }, ...spec }} talk /></main>
)

it('reads no size and no style of the page in the press that brings Orbit, and shows Orbit after the next picture', async () => {
  const reads = watchReads()

  render(page())
  await Promise.resolve()

  expect(reads).toEqual([])
  expect(await screen.findByRole('button', { name: 'shell.conversationEntry.open' }, { timeout: 4000 })).toBeInTheDocument()
})

it('reads no size of the page in the press that changes the colors of Orbit, and follows after the next picture', async () => {
  const reads = watchReads()
  const { rerender } = render(page())
  await screen.findByRole('button', { name: 'shell.conversationEntry.open' }, { timeout: 4000 })
  await waitFor(() => expect(document.querySelector('.k-scene-flat')).toHaveAttribute('data-paper', 'page'))
  await new Promise((resolve) => setTimeout(resolve, 900))
  reads.length = 0

  rerender(page({ flip: true }))

  expect(reads).toEqual([])
  await waitFor(() => expect(document.querySelector('.k-scene-flat')).toHaveAttribute('data-paper', 'flip'))
})

it('starts the next scene only after the next picture, also when its code is already here', async () => {
  const reads = watchReads()
  const { rerender } = render(page())
  await screen.findByRole('button', { name: 'shell.conversationEntry.open' }, { timeout: 4000 })
  await new Promise((resolve) => setTimeout(resolve, 900))
  vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(0)
  reads.length = 0

  rerender(page({ act: 'search' }))
  await new Promise((resolve) => setTimeout(resolve, 100))

  expect(reads).toEqual([])
})

it('lets no error out of a page whose graphics driver cannot start', async () => {
  const errors: unknown[] = []
  const keep = (error: unknown) => { errors.push(error) }
  const surface = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => { throw new Error('the driver is gone') })
  process.on('uncaughtException', keep)
  process.on('unhandledRejection', keep)

  render(page())
  await waitFor(() => expect(surface).toHaveBeenCalled(), { timeout: 4000 })
  await new Promise((resolve) => setTimeout(resolve, 50))
  process.off('uncaughtException', keep)
  process.off('unhandledRejection', keep)

  expect(errors).toEqual([])
})
