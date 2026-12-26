import { onTestFinished, vi } from 'vitest'
import { resetSharedResizeObserver } from '@/lib/shared-resize-observer'

export function personalText(text: string | RegExp) {
  const matches = (value: string) => typeof text === 'string' ? value.replace(/\s+/gu, ' ').trim() === text.replace(/\s+/gu, ' ').trim() : text.test(value)
  return (content: string, element: Element | null) => {
    if (element?.hasAttribute('data-personal-text')) return matches(element.textContent)
    return !element?.closest('[data-personal-text]') && matches(content)
  }
}

/**
 * Gives a person's text two lines in a room of one. jsdom has no layout, so each watched element reports its size at once, and its fonts count as loaded, so no later font pass measures it again.
 * Call it in a test or a `beforeEach`: the page comes back when the test ends, or earlier through the function that it returns.
 */
export function measureClampedPersonalText() {
  const pageObserver = globalThis.ResizeObserver
  globalThis.ResizeObserver = class implements ResizeObserver {
    constructor(private readonly report: ResizeObserverCallback) {}
    observe(target: Element) {
      const contentRect = target.getBoundingClientRect()
      this.report([{ target, contentRect, borderBoxSize: [{ inlineSize: contentRect.width, blockSize: contentRect.height }] as readonly ResizeObserverSize[] } as ResizeObserverEntry], this)
    }
    unobserve() {}
    disconnect() {}
  }
  // WHY: the page keeps one observer for all its texts, so an observer that an earlier test built would never call this stub. https://github.com/orbit-habits/orbit-tickets/issues/3116
  resetSharedResizeObserver()
  const fontsStatus = Object.getOwnPropertyDescriptor(document.fonts, 'status')
  Object.defineProperty(document.fonts, 'status', { configurable: true, value: 'loaded' })
  const scrollHeight = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute('data-personal-text') ? 60 : 0
  })
  const clientHeight = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute('data-personal-text') ? 40 : 0
  })
  let restored = false
  const restore = () => {
    if (restored) return
    restored = true
    scrollHeight.mockRestore()
    clientHeight.mockRestore()
    if (fontsStatus) Object.defineProperty(document.fonts, 'status', fontsStatus)
    else Reflect.deleteProperty(document.fonts, 'status')
    globalThis.ResizeObserver = pageObserver
    resetSharedResizeObserver()
  }
  onTestFinished(restore)
  return restore
}
