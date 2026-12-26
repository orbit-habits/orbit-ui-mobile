import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MilestoneCardPreview } from '@/components/milestone-share/milestone-card-preview'
import { MILESTONE_SHARE_CARD_WIDTH } from '@/components/milestone-share/milestone-share-card'

let notify: () => void

function size(element: Element, sizes: Readonly<Record<string, number>>) {
  for (const [name, value] of Object.entries(sizes)) Object.defineProperty(element, name, { configurable: true, value })
}

function mountAtColumnWidth(width: number) {
  const view = render(<MilestoneCardPreview><span /></MilestoneCardPreview>)
  const frame = view.container.querySelector<HTMLElement>('[data-milestone-card-preview]')!
  size(frame, { clientWidth: width })
  size(frame.firstElementChild!, { offsetHeight: 300 })
  act(() => notify())
  return { scale: Number(frame.dataset.previewScale), height: frame.style.height }
}

describe('MilestoneCardPreview fit (web)', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { constructor(callback: () => void) { notify = callback } observe() {} unobserve() {} disconnect() {} })
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('keeps the full size of the card when its column is wide enough', () => {
    expect(mountAtColumnWidth(MILESTONE_SHARE_CARD_WIDTH + 100)).toEqual({ scale: 1, height: '300px' })
  })

  it('shrinks only the preview when the column is narrower than the card', () => {
    const fit = mountAtColumnWidth(MILESTONE_SHARE_CARD_WIDTH / 2)
    expect(fit.scale).toBe(0.5)
    expect(fit.height).toBe('150px')
  })

  it('fits the frame before the browser paints the card, so the card never shrinks on the screen', () => {
    const view = render(<MilestoneCardPreview><span /></MilestoneCardPreview>)
    const frame = view.container.querySelector<HTMLElement>('[data-milestone-card-preview]')!
    size(frame, { clientWidth: MILESTONE_SHARE_CARD_WIDTH / 2 })
    size(frame.firstElementChild!, { offsetHeight: 300 })
    notify()
    expect(frame.dataset.previewScale).toBe('0.5')
  })
})
