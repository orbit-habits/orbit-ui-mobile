import '@testing-library/jest-dom/vitest'
import { AsyncLocalStorage } from 'node:async_hooks'
import { afterEach, beforeAll, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/hooks/use-flag', async () => ({ useFlag: (await import('@orbit/shared/test-support/flag-state')).readTestFlag }))

// WHY: the app brings the engine of the long lists and the toast with the first input of a person, and a test starts after that input. A test of a part that does not load replaces the part itself. https://react.dev/reference/react/use
if (typeof window !== 'undefined') beforeAll(async () => { await Promise.allSettled([import('@/components/ui/virtual-rows'), import('@/components/ui/toast')]) })
// WHY: a test also starts with the modules of lib/on-demand.ts loaded, as a page is after their first use, so its clock never includes an import. https://vitest.dev/api/#beforeall
beforeAll(async () => { await (await import('@/lib/on-demand')).loadEveryOnDemand() })

afterEach(async () => {
  await vi.dynamicImportSettled()
  // WHY: a check that a test leaves unsent stays in the browser storage by design , so each test starts with none, https://github.com/orbit-habits/orbit-tickets/issues/3160
  if (typeof localStorage !== 'undefined') {
    for (const key of Object.keys(localStorage)) if (key.startsWith('orbit_kept_checks:')) localStorage.removeItem(key)
  }
})

Object.defineProperty(globalThis, 'AsyncLocalStorage', {
  value: AsyncLocalStorage,
  configurable: true,
})

if (typeof HTMLElement !== 'undefined') {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    writable: true,
    configurable: true,
    value: vi.fn(),
  })
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
    writable: true,
    configurable: true,
    value: vi.fn(),
  })
}

if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  })
}

if (typeof SVGElement !== 'undefined') {
  Object.defineProperty(SVGElement.prototype, 'getTotalLength', {
    configurable: true,
    value: function (this: SVGElement) {
      if (this.tagName !== 'circle') throw new Error('Only circle geometry is supported by this test double')
      return 2 * Math.PI * Number(this.getAttribute('r'))
    },
  })
}

if (typeof document !== 'undefined' && !('fonts' in document)) {
  const fontFaceSet = new EventTarget()
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(fontFaceSet, { ready: Promise.resolve(fontFaceSet) }),
  })
}

if (typeof window !== 'undefined') {
  for (const name of ['ResizeObserver', 'IntersectionObserver']) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } })
}

// WHY: jsdom has no layout, so a range of text has no lines. https://github.com/jsdom/jsdom#unimplemented-parts-of-the-web-platform
if (typeof Range !== 'undefined' && !('getClientRects' in Range.prototype)) Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })

// WHY: jsdom has no Web Animations API. The double stands on HTMLElement, so that motion, which reads Element.prototype, keeps its own timer. https://github.com/motiondivision/motion/blob/main/packages/motion-dom/src/animation/waapi/supports/waapi.ts
if (typeof HTMLElement !== 'undefined' && !('animate' in Element.prototype)) {
  // WHY: jsdom has no layout, so a row of a long list would measure 0 and the list would never fill its window. https://github.com/jsdom/jsdom#unimplemented-parts-of-the-web-platform
  const rowHeight = 56
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get(this: HTMLElement) { return this.matches('.k-virtual-row') ? rowHeight : 0 } })
  HTMLElement.prototype.animate = () => ({ finished: Promise.resolve(), cancel() {}, finish() {} }) as unknown as Animation
}
