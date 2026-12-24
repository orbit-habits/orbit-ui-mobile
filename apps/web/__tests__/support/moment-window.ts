import type { Page } from 'playwright-core'

export interface WindowInsets { top: number; bottom: number; left: number; right: number }
export const NO_INSETS: WindowInsets = { top: 0, bottom: 0, left: 0, right: 0 }

/** Measures one screen of the kit in a real window: what a person sees must stay inside the safe area, off the other parts, and reachable by a press. */
export async function measureMomentWindow(page: Page, insets: WindowInsets = NO_INSETS) {
  return page.evaluate((safe) => {
    const view = { width: document.documentElement.clientWidth, height: window.innerHeight }
    const visible = (element: Element) => {
      const box = element.getBoundingClientRect()
      return box.width > 1 && box.height > 1 && box.right > 0 && box.left < view.width
        && getComputedStyle(element).visibility !== 'hidden' && !element.closest('.sr-only, [aria-hidden="true"]:not([data-scene])')
    }
    const scrolls = (element: Element) => {
      for (let node = element.parentElement; node; node = node.parentElement) {
        const overflow = getComputedStyle(node).overflowY
        if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight + 1) return true
      }
      return false
    }
    const shown = (element: Element) => {
      const box = element.getBoundingClientRect()
      let { left, right, top, bottom } = box
      for (let node = element.parentElement; node; node = node.parentElement) {
        const overflow = getComputedStyle(node).overflowY
        if (overflow !== 'auto' && overflow !== 'scroll') continue
        const frame = node.getBoundingClientRect()
        left = Math.max(left, frame.left); right = Math.min(right, frame.right); top = Math.max(top, frame.top); bottom = Math.min(bottom, frame.bottom)
      }
      return { left, right, top, bottom, empty: right - left < 1 || bottom - top < 1 }
    }
    const name = (element: Element) => element.getAttribute('aria-label') ?? (element.textContent.trim().slice(0, 30) || element.tagName)
    const controls = [...document.querySelectorAll('button, [role="radio"], a[href]')].filter((element) => visible(element) && !element.closest('p'))
    const words = [...document.querySelectorAll('h1, h2, p, small, [data-scene="huge"], .k-cap')].filter((element) => visible(element) && element.textContent.trim() !== '')
    const parts = [...controls, ...words].map((element) => {
      const box = element.getBoundingClientRect()
      return { element, name: name(element), control: controls.includes(element), left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height, scrolls: scrolls(element), shown: shown(element) }
    })
    const sides = parts.filter((part) => part.left < safe.left - 0.5 || part.right > view.width - safe.right + 0.5).map((part) => part.name)
    const toastActionOverhang = 2
    const vertical = parts.filter((part) => (part.control || part.element.tagName === 'H1') && !part.scrolls
      && (part.top < safe.top - toastActionOverhang - 0.5 || part.bottom > view.height - safe.bottom + toastActionOverhang + 0.5)).map((part) => `${part.name} ${Math.round(part.top)}..${Math.round(part.bottom)}`)
    const seen = parts.filter((part) => !part.shown.empty)
    const overlaps = seen.flatMap((first, index) => seen.slice(index + 1)
      .filter((second) => !first.element.contains(second.element) && !second.element.contains(first.element)
        && first.shown.left < second.shown.right - 1 && second.shown.left < first.shown.right - 1 && first.shown.top < second.shown.bottom - 1 && second.shown.top < first.shown.bottom - 1)
      .map((second) => `${first.name} / ${second.name}`))
    const covered = seen.filter((part) => {
      if (!part.control || part.shown.top < 0 || part.shown.bottom > view.height) return false
      const hit = document.elementFromPoint((part.shown.left + part.shown.right) / 2, (part.shown.top + part.shown.bottom) / 2)
      return !hit || !(part.element.contains(hit) || hit.contains(part.element))
    }).map((part) => part.name)
    const small = parts.filter((part) => part.control && (part.height < 44 || (part.width < 44 && part.element.textContent.trim() === ''))).map((part) => `${part.name} ${Math.round(part.width)}x${Math.round(part.height)}`)
    const cutText = [...document.querySelectorAll('h1, p, button')].filter((node) => visible(node) && node.scrollWidth > node.clientWidth + 1
      && getComputedStyle(node).overflowX !== 'visible').map((node) => node.textContent.trim().slice(0, 30))
    const outsideText: string[] = []
    for (const part of parts) {
      const walker = document.createTreeWalker(part.element, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim()) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        if ([...range.getClientRects()].some((rect) => rect.width > 0 && (rect.left < safe.left - 0.5 || rect.right > view.width - safe.right + 0.5))) outsideText.push(node.textContent.trim().slice(0, 30))
      }
    }
    return {
      view, sides, vertical, overlaps, covered, small, cutText, outsideText,
      pageOverflowX: document.documentElement.scrollWidth - view.width,
      boxes: Object.fromEntries(parts.map((part) => [part.name, { left: part.left, right: part.right, top: part.top, bottom: part.bottom }])),
    }
  }, insets)
}

/** One expectation for each rule of `measureMomentWindow`. */
export function windowProblems(measured: Awaited<ReturnType<typeof measureMomentWindow>>) {
  return {
    sides: measured.sides, vertical: measured.vertical, overlaps: measured.overlaps, covered: measured.covered,
    small: measured.small, cutText: measured.cutText, outsideText: measured.outsideText, pageOverflowX: Math.max(0, measured.pageOverflowX),
  }
}

export const NO_WINDOW_PROBLEMS = {
  sides: [], vertical: [], overlaps: [], covered: [], small: [], cutText: [], outsideText: [], pageOverflowX: 0,
}
