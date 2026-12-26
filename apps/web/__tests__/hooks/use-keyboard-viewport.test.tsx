import { useRef } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isKeyboardViewportOpen, subscribeKeyboardViewport, useKeyboardViewport } from '@/hooks/use-keyboard-viewport'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

function KeyboardForm({ footRoom }: Readonly<{ footRoom?: number }>) {
  const rootRef = useRef<HTMLDivElement>(null)
  useKeyboardViewport(rootRef)
  return <div ref={rootRef} data-testid="keyboard-form">
    <div data-testid="fields" style={{ overflowY: 'auto', scrollPaddingBottom: footRoom }}><textarea aria-label="Message" /></div>
    <footer><button type="button">Send</button></footer>
  </div>
}

function createViewport() {
  let width = 360
  let height = 740
  let offsetTop = 0
  let scale = 1
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(740)
  const element = document.createElement('div')
  Object.defineProperties(element, {
    height: { configurable: true, get: () => height }, width: { configurable: true, get: () => width },
    offsetTop: { get: () => offsetTop }, offsetLeft: { value: 0 },
    pageTop: { value: 0 }, pageLeft: { value: 0 }, scale: { get: () => scale },
  })
  const viewport = element as unknown as VisualViewport
  vi.stubGlobal('visualViewport', viewport)
  return {
    viewport,
    resize: (nextHeight: number, nextTop = 0, nextScale = 1) => {
      scale = nextScale
      height = nextHeight
      offsetTop = nextTop
      viewport.dispatchEvent(new Event('resize'))
    },
    rotate: (nextWidth: number, nextHeight: number) => {
      width = nextWidth
      height = nextHeight
      viewport.dispatchEvent(new Event('resize'))
    },
  }
}

function layoutViewportHeight(height: number) {
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(height)
}

describe('Keyboard viewport', () => {
  it('shrinks the screen above pinned actions and reveals a focused field again when it grows', () => {
    let resizeCallback: ResizeObserverCallback | undefined
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { resizeCallback = callback }
      observe() {}
      unobserve() {}
      disconnect() {}
    })
    const { viewport, resize } = createViewport()
    render(<KeyboardForm />)
    const root = screen.getByTestId('keyboard-form')
    const scroller = screen.getByTestId('fields')
    const field = screen.getByRole('textbox', { name: 'Message' })
    let fieldHeight = 54
    Object.defineProperty(scroller, 'clientHeight', { get: () => (Number.parseFloat(root.style.height) || document.documentElement.clientHeight) - 100 })
    vi.spyOn(scroller, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, viewport.offsetTop, 360, scroller.clientHeight))
    vi.spyOn(field, 'getBoundingClientRect').mockImplementation(() => new DOMRect(16, 580 - scroller.scrollTop, 328, fieldHeight))
    act(() => { field.focus(); resize(420) })
    expect(root.style.height).toBe('420px')
    expect(root.style.minHeight).toBe('420px')
    expect(field.getBoundingClientRect().bottom).toBeLessThanOrEqual(420 - 100 - 24)
    fieldHeight = 96
    fireEvent.change(field, { target: { value: 'A longer message' } })
    act(() => resizeCallback?.([], {} as ResizeObserver))
    expect(field.getBoundingClientRect().bottom).toBeLessThanOrEqual(420 - 100 - 24)
    act(() => resize(740))
    expect(root.style.height).toBe('')
    expect(root.style.minHeight).toBe('')
  })

  it('leaves CSS in charge and reveals the field when both viewports shrink', () => {
    let resizeCallback: ResizeObserverCallback | undefined
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { resizeCallback = callback }
      observe() {}
      unobserve() {}
      disconnect() {}
    })
    const { resize } = createViewport()
    render(<KeyboardForm />)
    const root = screen.getByTestId('keyboard-form')
    const scroller = screen.getByTestId('fields')
    const field = screen.getByRole('textbox', { name: 'Message' })
    let fieldHeight = 54
    Object.defineProperty(scroller, 'clientHeight', { get: () => document.documentElement.clientHeight - 100 })
    vi.spyOn(scroller, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 360, scroller.clientHeight))
    vi.spyOn(field, 'getBoundingClientRect').mockImplementation(() => new DOMRect(16, 580 - scroller.scrollTop, 328, fieldHeight))
    act(() => field.focus())
    expect(root.style.height).toBe('')
    layoutViewportHeight(420)
    act(() => resize(420))
    expect(root.style.height).toBe('')
    expect(root.style.minHeight).toBe('')
    expect(root.style.getPropertyValue('--keyboard-viewport-height')).toBe('')
    expect(field.getBoundingClientRect().bottom).toBeLessThanOrEqual(420 - 100 - 24)
    fieldHeight = 96
    fireEvent.change(field, { target: { value: 'A longer message' } })
    act(() => resizeCallback?.([], {} as ResizeObserver))
    expect(field.getBoundingClientRect().bottom).toBeLessThanOrEqual(420 - 100 - 24)
    act(() => resize(740))
    expect(root.style.height).toBe('')
  })

  it('keeps the field above the room that the scroller saves for its sticky main button', () => {
    const { resize } = createViewport()
    render(<KeyboardForm footRoom={72} />)
    const scroller = screen.getByTestId('fields')
    const field = screen.getByRole('textbox', { name: 'Message' })
    Object.defineProperty(scroller, 'clientHeight', { get: () => document.documentElement.clientHeight - 100 })
    vi.spyOn(scroller, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 360, scroller.clientHeight))
    vi.spyOn(field, 'getBoundingClientRect').mockImplementation(() => new DOMRect(16, 220 - scroller.scrollTop, 328, 72))
    act(() => field.focus())
    layoutViewportHeight(420)
    act(() => resize(420))
    expect(field.getBoundingClientRect().bottom).toBeLessThanOrEqual(420 - 100 - 72)
  })

  it('clears a keyboard height when pinch zoom takes over', () => {
    const { resize } = createViewport()
    render(<KeyboardForm />)
    const root = screen.getByTestId('keyboard-form')
    act(() => resize(420))
    expect(root.style.height).toBe('420px')
    act(() => resize(210, 10, 2))
    expect(root.style.height).toBe('')
    expect(root.style.minHeight).toBe('')
  })

  it('sees a keyboard that shortens both viewports at the same width as open', () => {
    const { viewport, resize } = createViewport()
    expect(isKeyboardViewportOpen(viewport)).toBe(false)
    layoutViewportHeight(420)
    resize(420)
    expect(isKeyboardViewportOpen(viewport)).toBe(true)
  })

  it('starts the full height again when a rotation or a window resize changes the width, and still sees a keyboard after it', () => {
    const { viewport, resize, rotate } = createViewport()
    expect(isKeyboardViewportOpen(viewport)).toBe(false)
    layoutViewportHeight(360)
    rotate(740, 360)
    expect(isKeyboardViewportOpen(viewport)).toBe(false)
    layoutViewportHeight(200)
    resize(200)
    expect(isKeyboardViewportOpen(viewport)).toBe(true)
  })

  it('opens a page and takes a focus with no read of the page size, and fits a page that opens over the keyboard at once', () => {
    const { resize } = createViewport()
    const size = vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(740)
    const page = render(<KeyboardForm />)
    act(() => screen.getByRole('textbox', { name: 'Message' }).focus())
    expect(size).not.toHaveBeenCalled()

    act(() => resize(420))
    page.unmount()
    render(<KeyboardForm />)
    expect(screen.getByTestId('keyboard-form').style.height).toBe('420px')
  })

  it('reads the size of the window for the first page only, and still knows the full height when it grew with no page open', () => {
    const { viewport, rotate, resize } = createViewport()
    render(<KeyboardForm />).unmount()
    const width = vi.spyOn(viewport, 'width', 'get')
    const height = vi.spyOn(viewport, 'height', 'get')
    render(<KeyboardForm />).unmount()
    expect(width).not.toHaveBeenCalled()
    expect(height).not.toHaveBeenCalled()
    layoutViewportHeight(900)
    rotate(500, 900)
    layoutViewportHeight(500)
    resize(500)
    expect(isKeyboardViewportOpen(viewport)).toBe(true)
  })

  it('keeps event subscriptions when another owner replaces onscroll', () => {
    const { viewport } = createViewport()
    const listener = vi.fn()
    const release = subscribeKeyboardViewport(viewport, listener)
    const otherOwner = vi.fn()
    viewport.onscroll = otherOwner
    viewport.dispatchEvent(new Event('scroll'))
    expect(listener).toHaveBeenCalledOnce()
    expect(otherOwner).toHaveBeenCalledOnce()
    release()
    expect(viewport.onscroll).toBe(otherOwner)
    viewport.dispatchEvent(new Event('scroll'))
    expect(listener).toHaveBeenCalledOnce()
    expect(otherOwner).toHaveBeenCalledTimes(2)
  })

  it('retains remaining subscribers when nested hosts unmount in either order', () => {
    const { viewport } = createViewport()
    const previousScroll = vi.fn()
    viewport.onscroll = previousScroll
    const first = vi.fn()
    const second = vi.fn()
    const releaseFirst = subscribeKeyboardViewport(viewport, first)
    const releaseSecond = subscribeKeyboardViewport(viewport, second)
    releaseFirst()
    viewport.dispatchEvent(new Event('scroll'))
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledOnce()
    expect(previousScroll).toHaveBeenCalledOnce()
    releaseSecond()
    expect(viewport.onscroll).toBe(previousScroll)
    viewport.dispatchEvent(new Event('resize'))
    expect(second).toHaveBeenCalledOnce()
  })
})
