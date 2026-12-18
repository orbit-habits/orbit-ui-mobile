import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MilestoneCardPreview } from '@/components/milestone-share/milestone-share-dialog'

let notify: () => void
let observed: Element[]

function size(element: Element, sizes: Readonly<Record<string, number>>) {
  for (const [name, value] of Object.entries(sizes)) Object.defineProperty(element, name, { configurable: true, value })
}

function resize(element: Element, sizes: Readonly<Record<string, number>>) {
  size(element, sizes)
  if (observed.includes(element)) act(() => notify())
}

function mountInSheetCappedAt500WithChrome150({ width, rest, promptSheet = true }: Readonly<{ width: number; rest: number; promptSheet?: boolean }>) {
  const view = render(
    <div role="dialog" style={{ maxHeight: '500px' }}>
      <div data-slot="sheet-body">
        <div data-prompt-sheet={promptSheet ? '' : undefined}>
          <MilestoneCardPreview><span /></MilestoneCardPreview>
        </div>
      </div>
    </div>,
  )
  const dialog = view.getByRole('dialog')
  const body = view.container.querySelector('[data-slot="sheet-body"]')!
  const frame = view.container.querySelector<HTMLElement>('[data-milestone-card-preview]')!
  size(dialog, { clientHeight: 500 })
  size(body, { clientHeight: 350, scrollHeight: rest + 300 })
  size(frame, { clientWidth: width, offsetHeight: 300 })
  size(frame.firstElementChild!, { offsetHeight: 300 })
  act(() => notify())
  return { dialog, body, fit: () => ({ scale: Number(frame.dataset.previewScale), height: frame.style.height }) }
}

describe('MilestoneCardPreview fit (web)', () => {
  beforeEach(() => {
    observed = []
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { notify = callback }
      observe(element: Element) { observed.push(element) }
      disconnect() {}
    })
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('scales to the column width when the sheet has room', () => {
    expect(mountInSheetCappedAt500WithChrome150({ width: 270, rest: 50 }).fit()).toEqual({ scale: 0.75, height: '225px' })
  })

  it('scales to the height that the sheet leaves, below the width scale', () => {
    const { fit } = mountInSheetCappedAt500WithChrome150({ width: 360, rest: 250 })
    expect(fit().scale).toBeCloseTo(100 / 300)
    expect(fit().height).toBe('100px')
  })

  it('fits again when the rest of the sheet grows', () => {
    const { body, fit } = mountInSheetCappedAt500WithChrome150({ width: 360, rest: 250 })
    resize(body, { scrollHeight: 300 + 300 })
    expect(fit().height).toBe('50px')
  })

  it('keeps the width scale outside a prompt sheet', () => {
    const { fit } = mountInSheetCappedAt500WithChrome150({ width: 360, rest: 250, promptSheet: false })
    expect(fit()).toEqual({ scale: 1, height: '300px' })
  })

  it('takes no height when the rest of the sheet fills the cap', () => {
    expect(mountInSheetCappedAt500WithChrome150({ width: 360, rest: 500 }).fit()).toEqual({ scale: 0, height: '0px' })
  })

  it('leaves the card as it is while the frame has no width', () => {
    expect(mountInSheetCappedAt500WithChrome150({ width: 0, rest: 250 }).fit()).toEqual({ scale: 1, height: '' })
  })

  it('measures again when the window grows, because a sheet under its cap does not resize', () => {
    const { dialog, fit } = mountInSheetCappedAt500WithChrome150({ width: 360, rest: 250 })
    dialog.style.maxHeight = '600px'
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(fit().height).toBe('200px')
  })
})
