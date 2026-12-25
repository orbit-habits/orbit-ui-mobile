import { act, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useHabitRowMetadataFit } from '@/components/habits/use-habit-row-large-text'

const observers: { tell: ResizeObserverCallback; elements: Element[] }[] = []

afterEach(() => { observers.length = 0; vi.unstubAllGlobals(); vi.restoreAllMocks() })

const noMeasure = () => undefined

function Row() {
  const { rowRef, narrow } = useHabitRowMetadataFit('one', false, noMeasure, false)
  return <div ref={rowRef} data-narrow={narrow}><div data-habit-row-title-block=""><span data-habit-row-meta-token="">18:00</span><span data-habit-row-meta-token="">Vitamins</span></div></div>
}

function place(title: number, token: number) {
  for (const { tell, elements } of observers) {
    act(() => { tell(elements.map((target) => ({ target, borderBoxSize: [{ inlineSize: target.hasAttribute('data-habit-row-title-block') ? title : token, blockSize: 20 }] })) as unknown as ResizeObserverEntry[], undefined as unknown as ResizeObserver) })
  }
}

it('finds the line of the facts from the sizes that the browser gives, and measures no row of the list again', () => {
  vi.stubGlobal('ResizeObserver', class {
    private readonly entry: (typeof observers)[number]
    constructor(tell: ResizeObserverCallback) { observers.push(this.entry = { tell, elements: [] }) }
    observe(element: Element) { this.entry.elements.push(element) }
    disconnect() { this.entry.elements = [] }
  })
  const { container } = render(<Row />)
  const measure = vi.spyOn(Element.prototype, 'getBoundingClientRect')
  const row = container.firstElementChild

  place(300, 60)
  expect(row).toHaveAttribute('data-narrow', 'false')
  place(100, 60)
  expect(row).toHaveAttribute('data-narrow', 'true')
  place(300, 60)
  expect(row).toHaveAttribute('data-narrow', 'false')
  expect(measure).not.toHaveBeenCalled()
})

it('gives a row its two lines before the browser paints it, so the row never grows after its first picture', () => {
  vi.stubGlobal('ResizeObserver', class {
    private readonly entry: (typeof observers)[number]
    constructor(tell: ResizeObserverCallback) { observers.push(this.entry = { tell, elements: [] }) }
    observe(element: Element) { this.entry.elements.push(element) }
    disconnect() { this.entry.elements = [] }
  })
  const { container } = render(<Row />)
  const { tell, elements } = observers.at(-1)!
  const sizes = elements.map((target) => ({ target, borderBoxSize: [{ inlineSize: target.hasAttribute('data-habit-row-title-block') ? 100 : 60, blockSize: 20 }] }))
  tell(sizes as unknown as ResizeObserverEntry[], undefined as unknown as ResizeObserver)
  expect(container.firstElementChild).toHaveAttribute('data-narrow', 'true')
})
